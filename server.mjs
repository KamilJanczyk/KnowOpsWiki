import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import { createWikiBackup, exportWikiZip, rotateBackups, BACKUPS_DIR, initBackupScheduler, executeBackupJob, getBackupSchedulerStatus, checkBackupsDirWritable } from './backup_wiki.mjs';
import { generateNavigation, extractMarkdownTags, extractMarkdownStatus } from './build_navigation.mjs';
import { analyzeDocsFilenames, extractFirstH1, computeTargetFilename } from './scripts/sync_markdown_filenames.mjs';
import { initFilenameSyncScheduler, getFilenameSyncSchedulerStatus, executeFilenameSyncJob, stopFilenameSyncScheduler } from './scripts/sync_filenames_scheduler.mjs';
import { fetchCveFeed, getCveWatchlist, saveCveWatchlist, setCveAuditStatus, translateLiveText, batchTranslateLive, getTranslationsCache, lookupCveGlobal } from './cve_engine.mjs';

// Global uncaught exception handlers to prevent container crashes
process.on('uncaughtException', (err) => {
  console.error('[Wiki API Exception Handler] Wykryto nieobsłużony błąd (zamykanie procesu):', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Wiki API Exception Handler] Wykryto nieobsłużoną obietnicę:', reason);
});

let searchCache = [];

const PORT = process.env.API_PORT || 9000;
const rawAdminPassword = (process.env.ADMIN_PASSWORD || '').trim();
const ADMIN_PASSWORD = rawAdminPassword.length > 0 ? rawAdminPassword : null;
const SESSION_HOURS = parseInt(process.env.SESSION_HOURS || '6', 10) || 6;
const SESSION_TTL_MS = SESSION_HOURS * 60 * 60 * 1000;
if (!ADMIN_PASSWORD) {
  console.log('[Wiki API] Tryb Single-User aktywny (brak ADMIN_PASSWORD w środowisku - autoryzacja wyłączona)');
} else {
  console.log(`[Wiki API] Ochrona autoryzacji aktywna (czas ważności sesji: ${SESSION_HOURS}h)`);
}
const DOCS_DIR = path.resolve('docs');
const DOCS_EXAMPLE_DIR = path.resolve('docs.example');
if (!fs.existsSync(DOCS_DIR) || fs.readdirSync(DOCS_DIR).length === 0) {
  if (fs.existsSync(DOCS_EXAMPLE_DIR)) {
    console.log('[Wiki API] Inicjalizacja katalogu docs/ z szablonu docs.example/...');
    fs.cpSync(DOCS_EXAMPLE_DIR, DOCS_DIR, { recursive: true });
  } else {
    fs.mkdirSync(DOCS_DIR, { recursive: true });
  }
}
const TRASH_DIR = path.join(DOCS_DIR, '.trash');
if (!fs.existsSync(TRASH_DIR)) {
  try { fs.mkdirSync(TRASH_DIR, { recursive: true }); } catch (e) {}
}

// Ścisła weryfikacja granic katalogu docs (ochrona przed Path Traversal i katalogami siostrzanymi)
export function validateExternalHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch (e) {
    return { ok: false, error: "Nieprawidłowy format adresu URL." };
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    return { ok: false, error: "Dozwolone są wyłącznie protokoły HTTP i HTTPS." };
  }
  const host = parsed.hostname.toLowerCase();
  const blocked = [
    host === "localhost", host === "127.0.0.1", host === "0.0.0.0", host === "::1",
    host.startsWith("127."), host.startsWith("192.168."), host.startsWith("10."), host.startsWith("169.254."),
    /^172\.(1[6-9]|2\d|3[01])\./.test(host),
    host.endsWith(".local"), host.endsWith(".internal")
  ];
  if (blocked.some(Boolean)) {
    return { ok: false, error: "Niedozwolony adres docelowy (ochrona SSRF)." };
  }
  return { ok: true, parsed };
}

function isPathInsideDocs(targetPath, baseDir = DOCS_DIR) {
  if (!targetPath) return false;
  const resolvedTarget = path.resolve(targetPath);
  const resolvedBase = path.resolve(baseDir);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep);
}

// Atomowy zapis pliku (ochrona przed uszkodzeniem przy nagłym restarcie hosta/kontenera) + spójne uprawnienia
function atomicWriteFile(filePath, data, encoding = 'utf8') {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp.${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  fs.writeFileSync(tmpPath, data, encoding);
  try {
    const resolvedTarget = path.resolve(filePath);
    const resolvedDataDir = path.resolve(DATA_DIR);
    const isDataFile = resolvedTarget.startsWith(resolvedDataDir + path.sep);
    fs.chmodSync(tmpPath, isDataFile ? 0o666 : 0o664);
  } catch (chmodErr) {}
  fs.renameSync(tmpPath, filePath);
}

// Synchronizacja kolejności w sidebar_order.json po zmianie nazwy, przeniesieniu lub usunięciu pliku/folderu
function syncSidebarOrderOnChange({ oldRel, newRel = '', isDirectory = false, isDelete = false }) {
  try {
    const orderFile = path.join(DATA_DIR, 'sidebar_order.json');
    if (!fs.existsSync(orderFile)) return;
    const orderMap = JSON.parse(fs.readFileSync(orderFile, 'utf8'));
    if (!orderMap || typeof orderMap !== 'object' || Array.isArray(orderMap)) return;

    const normOld = String(oldRel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const normNew = String(newRel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!normOld) return;

    const oldParent = normOld.includes('/') ? normOld.slice(0, normOld.lastIndexOf('/')) : '';
    const oldName = normOld.split('/').pop();
    const newParent = normNew.includes('/') ? normNew.slice(0, normNew.lastIndexOf('/')) : '';
    const newName = normNew ? normNew.split('/').pop() : '';

    let changed = false;

    if (oldParent && Array.isArray(orderMap[oldParent])) {
      if (!isDelete && normNew && oldParent === newParent) {
        const idx = orderMap[oldParent].indexOf(oldName);
        if (idx !== -1 && newName && oldName !== newName) {
          orderMap[oldParent][idx] = newName;
          changed = true;
        }
      } else {
        const filtered = orderMap[oldParent].filter(n => n !== oldName);
        if (filtered.length !== orderMap[oldParent].length) {
          if (filtered.length > 0) {
            orderMap[oldParent] = filtered;
          } else {
            delete orderMap[oldParent];
          }
          changed = true;
        }
      }
    }

    if (isDirectory) {
      const keysToUpdate = Object.keys(orderMap).filter(k => k === normOld || k.startsWith(normOld + '/'));
      for (const k of keysToUpdate) {
        const val = orderMap[k];
        delete orderMap[k];
        if (!isDelete && normNew) {
          const suffix = k.slice(normOld.length);
          orderMap[normNew + suffix] = val;
        }
        changed = true;
      }
    }

    if (changed) {
      atomicWriteFile(orderFile, JSON.stringify(orderMap, null, 2), 'utf8');
    }
  } catch (err) {
    console.warn('[Wiki API] Błąd aktualizacji sidebar_order.json:', err.message);
  }
}
export const DOCS_TRASH_MANIFEST_FILE = path.join(TRASH_DIR, 'trash_manifest.json');

export function getTrashManifest() {
  let manifest = [];
  if (fs.existsSync(DOCS_TRASH_MANIFEST_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DOCS_TRASH_MANIFEST_FILE, 'utf8'));
      if (Array.isArray(parsed)) manifest = parsed;
    } catch (e) {
      console.error('[Trash Manifest] Błąd odczytu manifestu:', e);
      manifest = [];
    }
  }

  // Weryfikacja spójności fizycznej w katalogu .trash
  if (fs.existsSync(TRASH_DIR)) {
    let physicalEntries = [];
    try {
      physicalEntries = fs.readdirSync(TRASH_DIR).filter(f => f !== 'trash_manifest.json');
    } catch (e) {
      physicalEntries = [];
    }
    const existingTrashFiles = new Set(manifest.map(m => m.trashFilename));

    // Auto-odkrywanie ewentualnych starszych elementów bez wpisu w manifeście
    for (const file of physicalEntries) {
      if (!existingTrashFiles.has(file)) {
        const fullPath = path.join(TRASH_DIR, file);
        let isDir = false;
        try { isDir = fs.statSync(fullPath).isDirectory(); } catch (e) {}
        manifest.push({
          id: `legacy_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          trashFilename: file,
          originalRelPath: file.replace(/^\d+_DIR_/, '').replace(/^\d+_/, ''),
          name: file.replace(/^\d+_DIR_/, '').replace(/^\d+_/, ''),
          type: isDir ? 'directory' : 'file',
          deletedAt: new Date().toISOString()
        });
      }
    }
  }

  return manifest;
}

const DATA_DIR = path.resolve('data');
const OVERTIME_FILE = path.join(DATA_DIR, 'overtime.json');
const STATUSES_FILE = path.join(DATA_DIR, 'article_statuses.json');

export const HISTORY_DIR = path.join(DATA_DIR, 'history');
if (!fs.existsSync(HISTORY_DIR)) {
  try { fs.mkdirSync(HISTORY_DIR, { recursive: true }); } catch (e) {}
}

export const MAX_DOCUMENT_VERSIONS = 10;

function sanitizeHistoryRelPath(relPath) {
  let decodedPath = decodeURIComponent(relPath || '');
  let sanitized = decodedPath.replace(/^[\/\\]+/, '').replace(/\\/g, '/');
  sanitized = sanitized.replace(/[<>:"|?*\x00]/g, '_');
  sanitized = sanitized.split('/').map(part => part === '..' ? '__' : part).join('/');
  if (!sanitized.endsWith('.md')) sanitized += '.md';
  return sanitized;
}

function getDocumentHistoryDir(relPath) {
  const raw = String(relPath || '');
  if (raw.includes('..') || path.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw)) {
    throw new Error('Nieprawidłowa ścieżka dokumentu w historii (Path Traversal)');
  }
  const sanitized = sanitizeHistoryRelPath(raw);
  const dir = path.resolve(HISTORY_DIR, sanitized);
  if (!isPathInsideDocs(dir, HISTORY_DIR)) {
    throw new Error('Nieprawidłowa ścieżka dokumentu w historii (Path Traversal)');
  }
  return dir;
}

export function archiveDocumentVersion(relPath, oldContent) {
  if (!relPath || typeof oldContent !== 'string') return null;
  const docHistoryDir = getDocumentHistoryDir(relPath);

  if (!fs.existsSync(docHistoryDir)) {
    fs.mkdirSync(docHistoryDir, { recursive: true });
  }

  const timestamp = Date.now();
  const versionFilename = `version_${timestamp}.md`;
  const versionPath = path.join(docHistoryDir, versionFilename);
  atomicWriteFile(versionPath, oldContent, 'utf8');

  // Rotacja FIFO: utrzymywanie maksymalnie MAX_DOCUMENT_VERSIONS
  const files = fs.readdirSync(docHistoryDir)
    .filter(f => /^version_\d+\.md$/.test(f))
    .sort((a, b) => {
      const tsA = parseInt(a.replace(/^version_|\.md$/g, ''), 10) || 0;
      const tsB = parseInt(b.replace(/^version_|\.md$/g, ''), 10) || 0;
      return tsA - tsB;
    });

  if (files.length > MAX_DOCUMENT_VERSIONS) {
    const toRemove = files.slice(0, files.length - MAX_DOCUMENT_VERSIONS);
    for (const f of toRemove) {
      try {
        fs.unlinkSync(path.join(docHistoryDir, f));
      } catch (err) {
        console.warn('[Wiki History] Błąd usuwania starej wersji:', err.message);
      }
    }
  }

  return {
    versionFilename,
    timestamp,
    remainingVersionsCount: Math.min(files.length, MAX_DOCUMENT_VERSIONS)
  };
}

export function listDocumentVersions(relPath) {
  const docHistoryDir = getDocumentHistoryDir(relPath);
  if (!fs.existsSync(docHistoryDir)) {
    return [];
  }

  const files = fs.readdirSync(docHistoryDir).filter(f => /^version_\d+\.md$/.test(f));
  const versions = [];

  for (const f of files) {
    const filePath = path.join(docHistoryDir, f);
    const stat = fs.statSync(filePath);
    const tsMatch = f.match(/^version_(\d+)\.md$/);
    const timestamp = tsMatch ? parseInt(tsMatch[1], 10) : stat.mtimeMs;
    const dateObj = new Date(timestamp);
    versions.push({
      id: f,
      timestamp,
      date: dateObj.toISOString(),
      formattedDate: dateObj.toLocaleString('pl-PL'),
      size: stat.size
    });
  }

  versions.sort((a, b) => b.timestamp - a.timestamp);
  return versions;
}

export function getDocumentVersionContent(relPath, versionId) {
  if (!/^version_\d+\.md$/.test(versionId)) {
    throw new Error('Nieprawidłowy identyfikator wersji');
  }
  const docHistoryDir = getDocumentHistoryDir(relPath);
  const versionFilePath = path.resolve(docHistoryDir, versionId);

  if (!isPathInsideDocs(versionFilePath, docHistoryDir) || !fs.existsSync(versionFilePath)) {
    return null;
  }

  const content = fs.readFileSync(versionFilePath, 'utf8');
  const stat = fs.statSync(versionFilePath);
  const tsMatch = versionId.match(/^version_(\d+)\.md$/);
  const timestamp = tsMatch ? parseInt(tsMatch[1], 10) : stat.mtimeMs;

  return {
    versionId,
    timestamp,
    formattedDate: new Date(timestamp).toLocaleString('pl-PL'),
    size: stat.size,
    content
  };
}

export function getArticleStatuses() {
  if (fs.existsSync(STATUSES_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(STATUSES_FILE, 'utf8'));
    } catch (e) {
      console.error('[Wiki API] Błąd odczytu article_statuses.json:', e.message);
    }
  }
  return {};
}

export function saveArticleStatuses(statuses) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    atomicWriteFile(STATUSES_FILE, JSON.stringify(statuses, null, 2), 'utf8');
    return true;
  } catch (e) {
    console.error('[Wiki API] Błąd zapisu article_statuses.json:', e.message);
    return false;
  }
}

export function getOvertimeData() {
  if (fs.existsSync(OVERTIME_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(OVERTIME_FILE, 'utf8'));
      if (data && Array.isArray(data.entries)) {
        return data;
      }
    } catch (e) {
      console.error('[Overtime Error] Błąd odczytu overtime.json:', e.message);
    }
  }
  const defaultData = { entries: [] };
  try {
    atomicWriteFile(OVERTIME_FILE, JSON.stringify(defaultData, null, 2), 'utf8');
  } catch (e) {}
  return defaultData;
}

export function saveOvertimeData(data) {
  atomicWriteFile(OVERTIME_FILE, JSON.stringify(data, null, 2), 'utf8');
  return data;
}

export function calculateOvertimeStats(entries = []) {
  let totalHours = 0;
  let takenHours = 0;
  for (const e of entries) {
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours) || 0;
    totalHours += h;
    if (e.isTaken) {
      takenHours += h;
    }
  }
  const remainingHours = totalHours - takenHours;
  return {
    totalHours: Math.round(totalHours * 100) / 100,
    takenHours: Math.round(takenHours * 100) / 100,
    remainingHours: Math.round(remainingHours * 100) / 100
  };
}

const MPK_FILE = path.join(DATA_DIR, 'mpk_projects.json');

export function getMpkData() {
  if (fs.existsSync(MPK_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(MPK_FILE, 'utf8'));
      if (data && Array.isArray(data.projects) && Array.isArray(data.entries)) {
        return data;
      }
    } catch (e) {
      console.error('[MPK Error] Błąd odczytu mpk_projects.json:', e.message);
    }
  }
  const defaultData = { projects: [], entries: [] };
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    atomicWriteFile(MPK_FILE, JSON.stringify(defaultData, null, 2), 'utf8');
  } catch (e) {}
  return defaultData;
}

export function saveMpkData(data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  atomicWriteFile(MPK_FILE, JSON.stringify(data, null, 2), 'utf8');
  return data;
}

export function calculateMpkStats(projects = [], entries = []) {
  let totalAllocatedHours = 0;
  let totalLoggedHours = 0;
  let totalReportedHours = 0;
  let totalPendingHours = 0;

  const projectStatsMap = {};
  for (const p of projects) {
    const allocated = typeof p.allocatedHours === 'number' ? p.allocatedHours : parseFloat(p.allocatedHours) || 0;
    totalAllocatedHours += allocated;
    projectStatsMap[p.id] = {
      allocatedHours: Math.round(allocated * 100) / 100,
      loggedHours: 0,
      reportedHours: 0,
      pendingHours: 0,
      remainingHours: Math.round(allocated * 100) / 100,
      isExceeded: false,
      exceededHours: 0
    };
  }

  for (const e of entries) {
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours) || 0;
    totalLoggedHours += h;
    if (e.isReported) {
      totalReportedHours += h;
    } else {
      totalPendingHours += h;
    }

    if (projectStatsMap[e.projectId]) {
      const ps = projectStatsMap[e.projectId];
      ps.loggedHours += h;
      if (e.isReported) {
        ps.reportedHours += h;
      } else {
        ps.pendingHours += h;
      }
      ps.remainingHours = ps.allocatedHours - ps.loggedHours;
      if (ps.remainingHours < 0) {
        ps.isExceeded = true;
        ps.exceededHours = Math.abs(ps.remainingHours);
      }
    }
  }

  for (const pid of Object.keys(projectStatsMap)) {
    const ps = projectStatsMap[pid];
    ps.loggedHours = Math.round(ps.loggedHours * 100) / 100;
    ps.reportedHours = Math.round(ps.reportedHours * 100) / 100;
    ps.pendingHours = Math.round(ps.pendingHours * 100) / 100;
    ps.remainingHours = Math.round(ps.remainingHours * 100) / 100;
    ps.exceededHours = Math.round(ps.exceededHours * 100) / 100;
  }

  return {
    totalAllocatedHours: Math.round(totalAllocatedHours * 100) / 100,
    totalLoggedHours: Math.round(totalLoggedHours * 100) / 100,
    totalReportedHours: Math.round(totalReportedHours * 100) / 100,
    totalPendingHours: Math.round(totalPendingHours * 100) / 100,
    projectStats: projectStatsMap
  };
}

export function saveTrashManifest(items) {
  try {
    atomicWriteFile(DOCS_TRASH_MANIFEST_FILE, JSON.stringify(items, null, 2), 'utf8');
  } catch (e) {
    console.error('[Trash Manifest] Błąd zapisu manifestu:', e);
  }
}

// ================= INWENTARYZACJA SPRZĘTU (ASSET MANAGEMENT) ================= //
export const INVENTORY_FILE = path.join(DATA_DIR, 'inventory.json');
export const INVENTORY_IMAGES_DIR = path.join(path.resolve('public'), 'images', 'inventory');
if (!fs.existsSync(INVENTORY_IMAGES_DIR)) {
  try { fs.mkdirSync(INVENTORY_IMAGES_DIR, { recursive: true }); } catch (e) {}
}

export function getInventoryData() {
  if (fs.existsSync(INVENTORY_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(INVENTORY_FILE, 'utf8'));
      if (Array.isArray(data)) {
        return data;
      }
    } catch (e) {
      console.error('[Inventory Error] Błąd odczytu inventory.json:', e.message);
    }
  }
  const defaultData = [];
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    atomicWriteFile(INVENTORY_FILE, JSON.stringify(defaultData, null, 2), 'utf8');
  } catch (e) {}
  return defaultData;
}

export function saveInventoryData(items = []) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  atomicWriteFile(INVENTORY_FILE, JSON.stringify(items, null, 2), 'utf8');
  return items;
}

export function parseCapacityInGb(capacityStr) {
  if (!capacityStr || typeof capacityStr !== 'string') return 0;
  const str = capacityStr.trim().toUpperCase();
  const match = str.match(/^([\d.]+)\s*(TB|GB|MB)?/);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  if (isNaN(val)) return 0;
  const unit = match[2] || 'GB';
  if (unit === 'TB') return val * 1024;
  if (unit === 'MB') return val / 1024;
  return val;
}

export function calculateInventoryStats(items = []) {
  let totalCount = items.length;
  let freeCount = 0;
  let inUseCount = 0;
  let toTestCount = 0;
  let damagedCount = 0;
  let reservedCount = 0;
  let totalFreeRamGb = 0;
  let totalFreeDiskGb = 0;

  const categoryCounts = {};

  for (const item of items) {
    const cat = item.category || 'inne';
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;

    const status = item.status || 'wolny';
    if (status === 'wolny') {
      freeCount++;
      const capGb = parseCapacityInGb(item.capacity || (item.specs && item.specs.capacity));
      if (cat === 'ram') {
        totalFreeRamGb += capGb;
      } else if (cat === 'dyski') {
        totalFreeDiskGb += capGb;
      }
    } else if (status === 'w_uzyciu') {
      inUseCount++;
    } else if (status === 'do_testow') {
      toTestCount++;
    } else if (status === 'uszkodzony') {
      damagedCount++;
    } else if (status === 'zarezerwowany') {
      reservedCount++;
    }
  }

  const formatCapacity = (gb) => {
    if (gb >= 1024) {
      return `${Math.round((gb / 1024) * 10) / 10} TB`;
    }
    return `${Math.round(gb)} GB`;
  };

  return {
    totalCount,
    freeCount,
    inUseCount,
    toTestCount,
    damagedCount,
    reservedCount,
    categoryCounts,
    totalFreeRamGb,
    totalFreeRamFormatted: formatCapacity(totalFreeRamGb),
    totalFreeDiskGb,
    totalFreeDiskFormatted: formatCapacity(totalFreeDiskGb)
  };
}
const DIST_DIR = path.resolve('dist');
const IMAGES_DIR = path.join(path.resolve('public'), 'images');
if (!fs.existsSync(IMAGES_DIR)) {
  try { fs.mkdirSync(IMAGES_DIR, { recursive: true }); } catch (e) {}
}
export const GIFS_DIR = path.join(path.resolve('public'), 'gifs');
if (!fs.existsSync(GIFS_DIR)) {
  try { fs.mkdirSync(GIFS_DIR, { recursive: true }); } catch (e) {}
}

export function getReferencedImages() {
  const referenced = new Set();
  function scanDocs(dir) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.toLowerCase() === '.trash') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanDocs(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        try {
          const content = fs.readFileSync(fullPath, 'utf8');
          const matches = content.match(/[\w\-./\\]+\.(?:png|jpe?g|gif|webp|svg)/gi);
          if (matches) {
            for (const m of matches) {
              const clean = m.replace(/\\/g, '/').replace(/^\/+/, '');
              referenced.add(clean.toLowerCase());
              referenced.add(path.basename(clean).toLowerCase());
              const withoutImagesPrefix = clean.replace(/^(?:public\/)?images\//i, '');
              referenced.add(withoutImagesPrefix.toLowerCase());
              const withoutGifsPrefix = clean.replace(/^(?:public\/)?gifs\//i, '');
              referenced.add(withoutGifsPrefix.toLowerCase());
            }
          }
        } catch (e) {}
      }
    }
  }
  scanDocs(DOCS_DIR);

  if (fs.existsSync(INVENTORY_FILE)) {
    try {
      const invData = JSON.parse(fs.readFileSync(INVENTORY_FILE, 'utf8'));
      if (Array.isArray(invData)) {
        for (const item of invData) {
          if (Array.isArray(item.images)) {
            for (const img of item.images) {
              if (typeof img === 'string') {
                const clean = img.replace(/\\/g, '/').replace(/^\/+/, '');
                referenced.add(clean.toLowerCase());
                referenced.add(path.basename(clean).toLowerCase());
                const withoutImagesPrefix = clean.replace(/^(?:public\/)?images\//i, '');
                referenced.add(withoutImagesPrefix.toLowerCase());
                const withoutGifsPrefix = clean.replace(/^(?:public\/)?gifs\//i, '');
                referenced.add(withoutGifsPrefix.toLowerCase());
              }
            }
          }
        }
      }
    } catch (e) {}
  }

  return referenced;
}

export function getOrphanedImagesList() {
  const referenced = getReferencedImages();
  const orphaned = [];
  let totalBytes = 0;

  function scanMediaDir(dir, baseDir, storageType, prefixUrl) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;

      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanMediaDir(fullPath, baseDir, storageType, prefixUrl);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext)) continue;

        const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
        const filename = entry.name;

        const isReferenced = referenced.has(filename.toLowerCase()) || 
                             referenced.has(relPath.toLowerCase()) ||
                             referenced.has(`${prefixUrl}/${relPath}`.toLowerCase()) ||
                             referenced.has(`public/${prefixUrl}/${relPath}`.toLowerCase());

        if (!isReferenced) {
          try {
            const stat = fs.statSync(fullPath);
            totalBytes += stat.size;
            orphaned.push({
              filename: filename,
              relPath: `${prefixUrl}/${relPath}`,
              rawRelPath: relPath,
              storageType: storageType,
              size: stat.size,
              mtime: stat.mtime.toISOString(),
              url: `/public/${prefixUrl}/${relPath}`
            });
          } catch (e) {}
        }
      }
    }
  }

  if (fs.existsSync(IMAGES_DIR)) {
    scanMediaDir(IMAGES_DIR, IMAGES_DIR, 'image', 'images');
  }
  if (fs.existsSync(GIFS_DIR)) {
    scanMediaDir(GIFS_DIR, GIFS_DIR, 'gif', 'gifs');
  }

  orphaned.sort((a, b) => new Date(b.mtime) - new Date(a.mtime));

  return { orphaned, totalBytes, count: orphaned.length };
}

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const TEMPLATES_FILE = path.join(DATA_DIR, 'task_templates.json');

const defaultTaskTemplates = [
  {
    id: "tpl_vm",
    name: "Wdrożenie Nowej Maszyny Wirtualnej (VM)",
    title: "Wdrożenie Maszyny Wirtualnej [Nazwa]",
    category: "SysAdmin",
    priority: "high",
    description: "Utworzenie, sieciowanie i zabezpieczenie nowej maszyny wirtualnej w środowisku Proxmox/VMware.",
    subtasks: [
      "Utworzenie VM i przydzielenie zasobów vCPU/RAM/NVMe",
      "Instalacja systemu operacyjnego i konfiguracja IP/Netplan",
      "Instalacja agentów zarządzania (QEMU Guest Agent / Zabbix)",
      "Wykonanie wstępnego punktu przywracania (Snapshot)"
    ]
  },
  {
    id: "tpl_sec",
    name: "Audyt Bezpieczeństwa Serwera Linux",
    title: "Audyt Bezpieczeństwa i Hardening [Hostname]",
    category: "CyberSec",
    priority: "high",
    description: "Kompleksowy przegląd kont, uszczelnienie konfiguracji SSH, skanowanie Lynis oraz uaktualnienie pakietów.",
    subtasks: [
      "Weryfikacja kont użytkowników i uprawnień sudo",
      "Hardening sshd_config i weryfikacja kluczy ED25519",
      "Uruchomienie audytu podatności Lynis",
      "Zastosowanie krytycznych łatek bezpieczeństwa"
    ]
  },
  {
    id: "tpl_vpn",
    name: "Konfiguracja Tunelu VPN / Firewall",
    title: "Konfiguracja Tunelu VPN IPsec / WireGuard",
    category: "Network",
    priority: "medium",
    description: "Zestawienie zabezpieczonego połączenia VPN pomiędzy lokalizacjami lub dla użytkowników zdalnych.",
    subtasks: [
      "Wyznaczenie podsieci adresowej i bramki",
      "Wygenerowanie kluczy i certyfikatów",
      "Konfiguracja reguł przepuszczających w zaporze (Firewall)",
      "Weryfikacja połączenia i test przepustowości iperf3"
    ]
  }
];

if (!fs.existsSync(TEMPLATES_FILE)) {
  fs.writeFileSync(TEMPLATES_FILE, JSON.stringify({ templates: defaultTaskTemplates }, null, 2), 'utf-8');
}
const KANBAN_FILE = path.join(DATA_DIR, 'kanban_data.json');
const QUICK_NOTES_FILE = path.join(DATA_DIR, 'quick_notes.json');

// Migration: Copy old files from DOCS_DIR if DATA_DIR files do not exist yet
const oldKanban = path.join(DOCS_DIR, 'kanban_data.json');
if (fs.existsSync(oldKanban) && !fs.existsSync(KANBAN_FILE)) {
  fs.copyFileSync(oldKanban, KANBAN_FILE);
}

const oldNotes = path.join(DOCS_DIR, 'quick_notes.json');
if (fs.existsSync(oldNotes) && !fs.existsSync(QUICK_NOTES_FILE)) {
  fs.copyFileSync(oldNotes, QUICK_NOTES_FILE);
}




if (!fs.existsSync(IMAGES_DIR)) {
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
}

if (!fs.existsSync(KANBAN_FILE)) {
  fs.writeFileSync(KANBAN_FILE, JSON.stringify({ tasks: [] }, null, 2));
}

if (!fs.existsSync(QUICK_NOTES_FILE)) {
  fs.writeFileSync(QUICK_NOTES_FILE, JSON.stringify({ notes: [] }, null, 2));
}

const SCRATCHPAD_FILE = path.join(DATA_DIR, 'scratchpad_data.json');
if (!fs.existsSync(SCRATCHPAD_FILE)) {
  fs.writeFileSync(SCRATCHPAD_FILE, JSON.stringify({ content: '', checklist: [] }, null, 2));
}

const TABS_FILE = path.join(DATA_DIR, 'tabs_data.json');
if (!fs.existsSync(TABS_FILE)) {
  fs.writeFileSync(TABS_FILE, JSON.stringify({ tabs: [], updatedAt: Date.now() }, null, 2));
}

// RSS Security Bulletins [dodane]
const RSS_FEEDS_FILE = path.join(DATA_DIR, 'rss_feeds.json');
const defaultRssFeeds = [
  { id: 'cert_pl',        name: 'CERT Polska',             url: 'https://www.cert.pl/feed/',                              enabled: true  },
  { id: 'cisa',           name: 'CISA Advisories',         url: 'https://www.cisa.gov/news.xml',                          enabled: true  },
  { id: 'thehackernews', name: 'The Hacker News',          url: 'https://feeds.feedburner.com/TheHackersNews',            enabled: true  },
  { id: 'bleepingcomp',   name: 'BleepingComputer',        url: 'https://www.bleepingcomputer.com/feed/',                 enabled: false },
  { id: 'sekurak',        name: 'Sekurak.pl',              url: 'https://sekurak.pl/feed/',                               enabled: false }
];
if (!fs.existsSync(RSS_FEEDS_FILE)) {
  fs.writeFileSync(RSS_FEEDS_FILE, JSON.stringify({ feeds: defaultRssFeeds }, null, 2), 'utf-8');
}

// Procedury i Playbooki wieloetapowe (Multi-Stage Runbooks)
const PLAYBOOKS_FILE = path.join(DATA_DIR, 'playbooks_data.json');
const defaultPlaybooks = [
  {
    id: 'pb_default_linux_deploy',
    title: 'Wdrożenie Nowego Węzła Serwerowego Linux',
    category: 'Infrastruktura',
    description: 'Procedura instalacji, konfiguracji sieciowej i utwardzenia systemu Linux.',
    createdAt: '2026-09-04',
    stages: [
      {
        id: 'st_1',
        title: 'Etap A: Rekonesans i Konfiguracja Bazowa',
        tasks: [
          { id: 'tsk_1_1', title: 'Weryfikacja parametrów sprzętowych (CPU, RAM, RAID)', done: false },
          { id: 'tsk_1_2', title: 'Konfiguracja statycznej adresacji IP, DNS oraz NTP', done: false },
          { id: 'tsk_1_3', title: 'Aktualizacja pakietów systemowych i repozytoriów', done: false }
        ]
      },
      {
        id: 'st_2',
        title: 'Etap B: Hardening i Bezpieczeństwo (SecOps)',
        tasks: [
          { id: 'tsk_2_1', title: 'Konfiguracja SSH (klucze ed25519, wyłączenie logowania root)', done: false },
          { id: 'tsk_2_2', title: 'Uruchomienie i konfiguracja zapory sieciowej (UFW / NFTables)', done: false },
          { id: 'tsk_2_3', title: 'Wdrożenie ochrony Fail2ban oraz audytu logów auditd', done: false }
        ]
      },
      {
        id: 'st_3',
        title: 'Etap C: Monitoring, Kopie Zapasowe i Odbiór',
        tasks: [
          { id: 'tsk_3_1', title: 'Instalacja i podpięcie agenta monitoringu', done: false },
          { id: 'tsk_3_2', title: 'Konfiguracja harmonogramu kopii zapasowych i test odzyskania', done: false },
          { id: 'tsk_3_3', title: 'Utworzenie dokumentacji as-built w KnowOpsWiki', done: false }
        ]
      }
    ]
  }
];
if (!fs.existsSync(PLAYBOOKS_FILE)) {
  fs.writeFileSync(PLAYBOOKS_FILE, JSON.stringify({ playbooks: defaultPlaybooks }, null, 2), 'utf-8');
}

// Biblioteka Kostek (modułów etapów do składania playbooków)
const PLAYBOOK_BLOCKS_FILE = path.join(DATA_DIR, 'playbook_blocks.json');
const defaultPlaybookBlocks = [
  {
    id: 'blk_idrac_bios_raid',
    title: 'Sprzęt: iDRAC, BIOS i RAID',
    category: 'Sprzęt',
    description: 'Konfiguracja OOB (iDRAC), zabezpieczenie kont, aktualizacja firmware, ustawienia BIOS oraz RAID.',
    tasks: [
      'Konfiguracja sieciowa iDRAC (statyczne IP, maska, brama, DNS, NTP)',
      'Utworzenie nowego konta administratora w iDRAC z silnym hasłem',
      'Wyłączenie domyślnego konta root w iDRAC',
      'Aktualizacja całego oprogramowania układowego (iDRAC, BIOS, PERC, karty sieciowe NIC, zasilacze, dyski)',
      'Konfiguracja BIOS (wirtualizacja, profil wydajności, zachowanie po zaniku zasilania)',
      'Ustawienie hasła dostępowego do BIOS',
      'Konfiguracja RAID i dysków (macierze pod hypervisor oraz pamięć masową dla VM)'
    ]
  },
  {
    id: 'blk_proxmox_base',
    title: 'Proxmox VE: Instalacja i konfiguracja wirtualizatora',
    category: 'Wirtualizacja',
    description: 'Instalacja z ISO, usunięcie local-lvm, konfiguracja sieci, repozytoriów, czasu oraz zabezpieczenia SSH/admin.',
    tasks: [
      'Instalacja Proxmox (z obrazu ISO, konfiguracja adresu Management vmbr0, maska, brama, DNS)',
      'Konfiguracja dysków i pamięci lokalnej (usunięcie local-lvm i rozszerzenie local / konfiguracja docelowego storage pod VM)',
      'Konfiguracja repozytoriów, pełna aktualizacja systemu i restart',
      'Weryfikacja synchronizacji czasu (chrony / NTP)',
      'Konfiguracja sieci (LACP/Bond, VLAN aware, interfejsy pod ruch VM i Storage)',
      'Utworzenie dedykowanego konta administratora (@pam lub @pve) i ograniczenie pracy na root',
      'Konfiguracja SSH (logowanie kluczami, wyłączenie logowania hasłem)'
    ]
  },
  {
    id: 'blk_proxmox_8vm',
    title: 'Proxmox VE: Tworzenie 8 maszyn wirtualnych',
    category: 'VM / Proxmox',
    description: 'Standardowy pakiet 8 VMek: DC, DCD, SQL, SRV, DRIVER, WEB (Windows Server) oraz RAB, WAZUH (Ubuntu Server).',
    tasks: [
      'Parametry wspólne: kontroler VirtIO SCSI + Discard + SSD emulation, sieć VirtIO + VLAN Tag (bez firewalla VM), QEMU Guest Agent, Start at boot dla wszystkich VM',
      'VM 101 - DC (Windows Server, OVMF UEFI + TPM, CPU x86, 2-4 vCPU, 4-8 GB RAM, Dysk 0: OS)',
      'VM 102 - DCD (Windows Server, OVMF UEFI + TPM, CPU x86, 2-4 vCPU, 4-8 GB RAM, Dysk 0: OS)',
      'VM 103 - SQL (Windows Server, OVMF UEFI + TPM, CPU x86, 4-8 vCPU, 16-32 GB RAM, Dysk 0: OS, Dysk 1: Dane/Bazy)',
      'VM 104 - SRV (Windows Server, OVMF UEFI + TPM, CPU x86, 4 vCPU, 8-16 GB RAM, Dysk 0: OS, Dysk 1: Dane)',
      'VM 105 - DRIVER (Windows Server, OVMF UEFI + TPM, CPU x86, 2-4 vCPU, 4-8 GB RAM, Dysk 0: OS)',
      'VM 106 - WEB (Windows Server, OVMF UEFI + TPM, CPU x86, 2-4 vCPU, 4-8 GB RAM, Dysk 0: OS)',
      'VM 107 - RAB (Ubuntu Server, SeaBIOS, CPU x86, 2-4 vCPU, 4-8 GB RAM, Dysk 0: OS)',
      'VM 108 - WAZUH (Ubuntu Server, SeaBIOS, CPU x86, 4-8 vCPU, 8-16 GB RAM, Dysk 0: OS, Dysk 1: Logi/Indeksy)'
    ]
  },
  {
    id: 'blk_dc_dcd_ad',
    title: 'Active Directory: Kontrolery domeny DC i DCD (OU EMACS)',
    category: 'System OS',
    description: 'Instalacja kontrolerów DC i DCD, konfiguracja sieci i nazw, instalacja i promocja roli domeny oraz konfiguracja OU EMACS.',
    tasks: [
      'Instalacja systemu operacyjnego dla kontrolera DC i kontrolera DCD',
      'Konfiguracja sieciowa (statyczne IP, maska, brama, DNS) oraz ustawienie nazw hostów (DC, DCD)',
      'Instalacja roli domeny (AD DS oraz DNS) na DC i DCD',
      'Konfiguracja roli domeny - promocja DC jako pierwszego kontrolera w nowej domenie / lesie AD (z hasłem DSRM)',
      'Konfiguracja roli domeny - wskazanie DC jako DNS na DCD, promocja DCD jako dodatkowego kontrolera domeny i weryfikacja replikacji',
      'Konfiguracja OU EMACS - struktura EMACS (utworzenie drzewa jednostek organizacyjnych)',
      'Konfiguracja OU EMACS - użytkownicy (utworzenie kont użytkowników i 12 kont serwisowych z EMACS_tworzenie_kont.md)',
      'Konfiguracja OU EMACS - grupy (utworzenie grup zabezpieczeń i przypisanie członków)',
      'Konfiguracja OU EMACS - dodanie wskazanych kont do grupy administratorów domenowych (Domain Admins)',
      'Konfiguracja OU EMACS - zmiana hasła dla wbudowanego konta Administrator'
    ]
  },
  {
    id: 'blk_ubuntu_hardening',
    title: 'Ubuntu Server: Instalacja i hardening w VM',
    category: 'System OS',
    description: 'Standardowa konfiguracja bazowa i utwardzenie bezpieczeństwa dla serwerów Ubuntu Server.',
    tasks: [
      'Instalacja Ubuntu Server (LVM, statyczne IP, brama, DNS, NTP)',
      'Aktualizacja systemu (apt update && apt full-upgrade) oraz instalacja qemu-guest-agent',
      'Utworzenie dedykowanego konta administratora z uprawnieniami sudo',
      'Konfiguracja SSH (klucze Ed25519, wyłączenie logowania hasłem i logowania root)',
      'Włączenie zapory lokalnej (UFW / nftables) z dostępem ograniczonym do wymaganych portów',
      'Konfiguracja Fail2ban oraz automatycznych aktualizacji bezpieczeństwa (unattended-upgrades)'
    ]
  },
  {
    id: 'blk_windows_server_base',
    title: 'Windows Server: Instalacja i konfiguracja bazowa w VM',
    category: 'System OS',
    description: 'Sterowniki VirtIO, konfiguracja sieci, aktualizacje, domena AD oraz zabezpieczenie RDP/Firewall.',
    tasks: [
      'Instalacja Windows Server z użyciem sterowników VirtIO oraz instalacja QEMU Guest Agent',
      'Nadanie nazwy hosta, statycznego IP, DNS, strefy czasowej oraz inicjalizacja dodatkowych dysków',
      'Pełna aktualizacja systemu przez Windows Update i restart',
      'Konfiguracja ról AD (DC/DCD) lub dołączenie maszyny do domeny Active Directory',
      'Konfiguracja zapory Windows Firewall, zasad dostępu RDP oraz grup administracyjnych'
    ]
  },
  {
    id: 'blk_backup_handover',
    title: 'Odbiór: Kopia zapasowa, monitoring i testy',
    category: 'Kopie Zapasowe',
    description: 'Podpięcie backupu (Veeam / PBS), agentów monitoringu i końcowa weryfikacja po restarcie.',
    tasks: [
      'Odłączenie obrazów ISO z napędów optycznych wszystkich maszyn wirtualnych',
      'Podpięcie agentów monitoringu oraz logowania (np. Zabbix / Wazuh)',
      'Konfiguracja zadania kopii zapasowej (Veeam / Proxmox Backup Server) i wykonanie pełnego backupu',
      'Testowy restart VM oraz weryfikacja automatycznego uruchomienia usług po starcie'
    ]
  }
];
if (!fs.existsSync(PLAYBOOK_BLOCKS_FILE)) {
  atomicWriteFile(PLAYBOOK_BLOCKS_FILE, JSON.stringify({ blocks: defaultPlaybookBlocks }, null, 2), 'utf8');
}

const activeTokens = new Map();
const loginAttempts = new Map();

const mutatingAttempts = new Map();

// Garbage collection / czyszczenie nieaktywnych wpisów w pamięci co 30 minut
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of loginAttempts.entries()) {
    if (now - data.firstAttempt > 3600000) loginAttempts.delete(ip);
  }
  for (const [ip, data] of mutatingAttempts.entries()) {
    if (now - data.firstAttempt > 3600000) mutatingAttempts.delete(ip);
  }
  for (const [token, createdAt] of activeTokens.entries()) {
    if (now - createdAt > 24 * 60 * 60 * 1000) activeTokens.delete(token);
  }
}, 30 * 60 * 1000);
 // ip -> { count, firstAttempt }
function checkMutatingRateLimit(req, res, maxRequests = 30) {
  const clientIp = req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  let attempts = mutatingAttempts.get(clientIp) || { count: 0, firstAttempt: now };
  if (now - attempts.firstAttempt > 60000) {
    attempts = { count: 0, firstAttempt: now };
  }
  attempts.count += 1;
  mutatingAttempts.set(clientIp, attempts);
  if (attempts.count > maxRequests) {
    console.warn(`[SECURITY EVENT] Wykryto przekroczenie limitu operacji modyfikacji z IP ${clientIp}`);
    sendJson(429, { error: 'Przekroczono limit dozwolonych operacji zapisu/modyfikacji. Spróbuj za minutę.' });
    return false;
  }
  return true;
}

function generateToken() {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  activeTokens.set(token, { createdAt: now, lastActive: now });
  return token;
}

function verifyAuth(req) {
  if (!ADMIN_PASSWORD) {
    return true;
  }
  let token = '';
  const authHeader = req.headers && req.headers['authorization'] ? String(req.headers['authorization']) : '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (req.url) {
    try {
      const parsedUrl = new URL(req.url, `http://${req.headers?.host || 'localhost'}`);
      token = parsedUrl.searchParams.get('token') || '';
    } catch {
      token = '';
    }
  }

  if (!token) {
    return false;
  }

  const tokenData = activeTokens.get(token);
  if (!tokenData) {
    return false;
  }

  const createdAt = typeof tokenData === 'object' && tokenData.createdAt ? tokenData.createdAt : tokenData;
  const now = Date.now();
  if (now - createdAt > SESSION_TTL_MS) {
    activeTokens.delete(token);
    return false;
  }

  if (typeof tokenData === 'object') {
    tokenData.lastActive = now;
  }
  return true;
}



function convertHtmlToMarkdown(html) {
  let md = html;

  // Nagłówki
  md = md.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '# $1\n\n');
  md = md.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '## $1\n\n');
  md = md.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '### $1\n\n');
  md = md.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, '#### $1\n\n');
  md = md.replace(/<h5[^>]*>([\s\S]*?)<\/h5>/gi, '##### $1\n\n');
  md = md.replace(/<h6[^>]*>([\s\S]*?)<\/h6>/gi, '###### $1\n\n');

  // Pogrubienia i pochylenia
  md = md.replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**');
  md = md.replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**');
  md = md.replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*');
  md = md.replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '*$1*');

  // Bloki kodu i kod liniowy
  md = md.replace(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, '```\n$1\n```\n\n');
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');

  // Linki
  md = md.replace(/<a\s+(?:[^>]*?\s+)?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)');

  // Listy
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n');
  md = md.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, '\n$1\n');
  md = md.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, '\n$1\n');

  // Akapity i przełamania linii
  md = md.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '$1\n\n');
  md = md.replace(/<br\s*\/?>/gi, '\n');

  // Usuwanie pozostałych tagów HTML
  md = md.replace(/<[^>]+>/g, '');

  // Dekodowanie encji HTML
  md = md.replace(/&lt;/g, '<')
         .replace(/&gt;/g, '>')
         .replace(/&amp;/g, '&')
         .replace(/&quot;/g, '"')
         .replace(/&#39;/g, "'");

  return md.trim();
}

// Funkcja parsująca RSS / Atom (XML) przy użyciu Regex [dodane]
function parseRssFeed(xmlText) {
  const items = [];
  
  // Wyszukiwanie tagów <item> (RSS) lub <entry> (Atom)
  const itemRegex = /<(item|entry)[^>]*>([\s\S]*?)<\/\1>/g;
  let match;
  
  const cleanXmlTags = (str) => {
    if (!str) return '';
    // Wyciąganie zawartości CDATA, jeśli istnieje
    const cdataMatch = str.match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
    if (cdataMatch) return cdataMatch[1].trim();
    return str.replace(/<[^>]+>/g, '').trim();
  };

  const decodeHtmlEntities = (str) => {
    return str
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'");
  };

  while ((match = itemRegex.exec(xmlText)) !== null) {
    const itemContent = match[2];
    
    // Parsowanie pól (szuka tagów z lub bez namespace)
    const titleMatch = itemContent.match(/<(title)[^>]*>([\s\S]*?)<\/\1>/);
    const linkMatch = itemContent.match(/<(link)[^>]*>([\s\S]*?)<\/\1>/) || itemContent.match(/<link\s+[^>]*href=["']([^"']+)["']/);
    const pubDateMatch = itemContent.match(/<(pubDate|published|updated)[^>]*>([\s\S]*?)<\/\1>/);
    const descMatch = itemContent.match(/<(description|summary|content)[^>]*>([\s\S]*?)<\/\1>/);
    
    let link = '';
    if (linkMatch) {
      link = linkMatch[2] ? cleanXmlTags(linkMatch[2]) : (linkMatch[1] || '');
    }

    const title = titleMatch ? decodeHtmlEntities(cleanXmlTags(titleMatch[2])) : 'Brak tytułu';
    const pubDate = pubDateMatch ? cleanXmlTags(pubDateMatch[2]) : '';
    const description = descMatch ? decodeHtmlEntities(cleanXmlTags(descMatch[2])) : '';

    items.push({
      title,
      link,
      pubDate,
      description: description.substring(0, 300) + (description.length > 300 ? '...' : '')
    });
  }

  return items;
}

// Rebuild static HTML pages with lock mechanism & speed optimization
let isRebuilding = false;
let rebuildPending = false;
let isApiSaving = false;

async function rebuildWiki() {
  if (isRebuilding) {
    rebuildPending = true;
    return { success: true, message: 'Kompilacja w kolejce...' };
  }

  isRebuilding = true;
  try {
    const navData = generateNavigation();
    isRebuilding = false;

    if (rebuildPending) {
      rebuildPending = false;
      setImmediate(() => rebuildWiki());
    }
    return { success: true, message: `Sukces: wygenerowano ${navData.categories.length} kategorii.` };
  } catch (err) {
    isRebuilding = false;
    console.error('[Wiki API] Błąd kompilacji nawigacji:', err);
    return { success: false, error: err.message };
  }
}

// Automatic File System Watcher (Safely handled across OS platforms including Linux/Docker)
let watchDebounceTimer = null;
try {
  const watchOptions = (process.platform === 'win32' || process.platform === 'darwin') ? { recursive: true } : {};
  fs.watch(DOCS_DIR, watchOptions, (eventType, filename) => {
    if (isApiSaving) return;
    if (!filename || filename.includes('node_modules') || filename.includes('.git') || filename.includes('dist')) return;
    if (!filename.endsWith('.md') && !filename.includes('public')) return;
    if (filename.includes('kanban_data.json') || filename.includes('quick_notes.json') || filename.includes('scratchpad_data.json') || filename.includes('tabs_data.json')) return;

    if (watchDebounceTimer) clearTimeout(watchDebounceTimer);
    watchDebounceTimer = setTimeout(() => {
      console.log(`[Wiki Watcher] Wykryto zmianę w plikach (${eventType}): ${filename}. Auto-rekompilacja...`);
      rebuildWiki().catch(e => console.error('[Wiki Watcher] Błąd:', e));
    }, 800);
  });
  console.log('[Wiki Watcher] Automatyczny obserwator plikow w katalogu docs aktywny.');
} catch (err) {
  console.warn('[Wiki Watcher] Ostrzeżenie: Obserwator plików nie został uruchomiony:', err.message);
}

// HTTP Server API
let _serverMarkdownIt = null;
function getServerMarkdownIt() {
  if (_serverMarkdownIt) return _serverMarkdownIt;
  const vendorPath = path.resolve('public/vendor/markdown-it.min.js');
  const code = fs.readFileSync(vendorPath, 'utf8');
  const ctx = { window: {}, self: {}, globalThis: {} };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(code, ctx);
  if (typeof ctx.markdownit !== 'function') {
    throw new Error('Nie można zainicjalizować markdown-it po stronie serwera.');
  }
  _serverMarkdownIt = ctx.markdownit({ html: false, linkify: true, breaks: true });
  return _serverMarkdownIt;
}

function escapeHtmlServer(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMarkdownServer(text) {
  if (!text || typeof text !== 'string') return '';
  const normalizedText = text.replace(/^---\s*[\r\n][\s\S]*?[\r\n]---(?:\s*[\r\n]+|$)/, '');
  let html = getServerMarkdownIt().render(normalizedText);

  if (html) {
    html = html.replace(/<script[\s\S]*?<\/script>/gi, '');
    html = html.replace(/<iframe[\s\S]*?<\/iframe>/gi, '');
    html = html.replace(/<object[\s\S]*?<\/object>/gi, '');
    html = html.replace(/<embed[\s\S]*?>/gi, '');
    html = html.replace(/<link[\s\S]*?>/gi, '');
    html = html.replace(/\s+on\w+\s*=\s*["'][^"']*["']/gi, '');
    html = html.replace(/\s+on\w+\s*=\s*[^\s>]*/gi, '');
    html = html.replace(/javascript\s*:/gi, '');
    html = html.replace(/src="[^"]*?media\/(.*?)"/g, 'src="/docs/media/$1"');
    html = html.replace(/<blockquote>([\s\S]*?)<\/blockquote>/gi, (match, content) => {
      const alertMatch = content.match(/\[!(NOTE|WARNING|CAUTION|IMPORTANT|TIP)\](?:[^\S\r\n]+([^\r\n]+?))?(?:\n|<br\s*\/?>|<\/p|$)/i);
      if (alertMatch) {
        const type = alertMatch[1].toUpperCase();
        const customTitle = alertMatch[2] ? alertMatch[2].trim() : '';
        let cleanContent = content.replace(/\[!(NOTE|WARNING|CAUTION|IMPORTANT|TIP)\](?:[^\S\r\n]+[^\r\n]+?)?(?:\n|<br\s*\/?>|<\/p|$)/i, '').trim();
        cleanContent = cleanContent.replace(/^<p>\s*(<br\s*\/?>)?/i, '<p>');
        if (cleanContent.startsWith('<p></p>')) cleanContent = cleanContent.replace('<p></p>', '');

        const alertClass = `markdown-alert markdown-alert-${type.toLowerCase()} callout callout-${type.toLowerCase()}`;
        const defaultTitle = type === 'NOTE' ? 'INFORMACJA' :
                             type === 'WARNING' ? 'OSTRZEŻENIE' :
                             type === 'CAUTION' ? 'UWAGA KRYTYCZNA' :
                             type === 'IMPORTANT' ? 'WAŻNE' :
                             type === 'TIP' ? 'WSKAZÓWKA' : type;

        return `<div class="${alertClass}">
          <div class="markdown-alert-title callout-header">${escapeHtmlServer(customTitle || defaultTitle)}</div>
          <div class="markdown-alert-body callout-body">${cleanContent}</div>
        </div>`;
      }
      return match;
    });
  }
  return html;
}

const server = http.createServer(async (req, res) => {
  // CORS - ograniczenie do wlasnego hosta (bez refleksji Origin)
  const requestHost = req.headers['host'] || 'localhost';
  res.setHeader('Access-Control-Allow-Origin', `http://${requestHost}`);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Vary', 'Origin');


  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = reqUrl.pathname.replace(/\/$/, '');
  while (pathname.startsWith('/api/api')) {
    pathname = pathname.replace('/api/api', '/api');
  }
  if (!pathname.startsWith('/api')) {
    pathname = '/api' + (pathname.startsWith('/') ? pathname : '/' + pathname);
  }
  const normPath = pathname;

  const sendJson = (status, data) => {
    try {
      if (!res.headersSent) {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(data));
      }
    } catch (e) {
      console.error('[Wiki API] Błąd wysyłania odpowiedzi JSON:', e);
    }
  };

  const getBody = () => new Promise((resolve, reject) => {
    let body = '';
    const bodyTimeout = setTimeout(() => {
      req.destroy();
      reject(new Error('BODY_TIMEOUT'));
    }, 30000);
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > 10 * 1024 * 1024) {
        clearTimeout(bodyTimeout);
        req.destroy();
        sendJson(413, { error: 'Zapytanie zbyt duze. Maksymalny rozmiar to 10 MB.' });
        return reject(new Error('REQUEST_TOO_LARGE'));
      }
    });
    req.on('end', () => {
      clearTimeout(bodyTimeout);
      if (!body || !body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (e) {
        console.warn('[Wiki API Warning] Blad parsowania JSON body:', e.message, 'Przekazana tresc:', body.slice(0, 100));
        resolve({});
      }
    });
  });

  try {
    // normPath defined above

    if (normPath === '/api/login' && req.method === 'POST') {
      const clientIp = req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      let attempts = loginAttempts.get(clientIp) || { count: 0, firstAttempt: now };
      if (now - attempts.firstAttempt > 60000) {
        attempts = { count: 0, firstAttempt: now };
      }
      if (attempts.count >= 5) {
        console.warn(`[SECURITY WARNING] Wykryto próbę Brute-Force z IP ${clientIp}`);
        return sendJson(429, { error: 'Zbyt wiele nieudanych prób logowania. Spróbuj za minutę.' });
      }

      const body = await getBody();
      let passwordMatch = false;
      if (ADMIN_PASSWORD && body.password) {
        try {
          const inputBuf = Buffer.from(String(body.password), 'utf8');
          const secretBuf = Buffer.from(ADMIN_PASSWORD, 'utf8');
          passwordMatch = inputBuf.length === secretBuf.length && crypto.timingSafeEqual(inputBuf, secretBuf);
        } catch { passwordMatch = false; }
      }
      if (passwordMatch) {
        loginAttempts.delete(clientIp);
        const token = generateToken();
        return sendJson(200, { success: true, token, sessionHours: SESSION_HOURS });
      } else {
        attempts.count += 1;
        loginAttempts.set(clientIp, attempts);
        console.warn(`[SECURITY EVENT] Nieudane logowanie z IP ${clientIp}`);
        return sendJson(401, { success: false, error: 'Nieprawidłowe hasło administratora' });
      }
    }

    if (normPath === '/api/check-auth' && req.method === 'GET') {
      const authenticated = verifyAuth(req);
      const authRequired = Boolean(ADMIN_PASSWORD);
      return sendJson(200, { authenticated, authRequired, sessionHours: SESSION_HOURS });
    }

    if (normPath === '/api/logout' && req.method === 'POST') {
      let token = '';
      const authHeader = req.headers && req.headers['authorization'] ? String(req.headers['authorization']) : '';
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        token = authHeader.slice(7).trim();
      } else if (req.url) {
        try {
          const parsedUrl = new URL(req.url, `http://${req.headers?.host || 'localhost'}`);
          token = parsedUrl.searchParams.get('token') || '';
        } catch {}
      }
      if (token && activeTokens.has(token)) {
        activeTokens.delete(token);
      }
      return sendJson(200, { success: true });
    }

    // Globalna brama autoryzacyjna (API Gatekeeper)
    if (ADMIN_PASSWORD && !verifyAuth(req)) {
      return sendJson(401, { error: 'Wymagana autoryzacja panelu. Wprowadź hasło dostępu.', authenticated: false });
    }

    if (normPath === '/api/task-templates' && req.method === 'GET') {
      if (fs.existsSync(TEMPLATES_FILE)) {
        const data = JSON.parse(fs.readFileSync(TEMPLATES_FILE, 'utf8'));
        return sendJson(200, data);
      }
      return sendJson(200, { templates: defaultTaskTemplates });
    }

    if (normPath === '/api/task-templates' && req.method === 'POST') {
      const body = await getBody();
      if (!body.templates || !Array.isArray(body.templates)) {
        return sendJson(400, { error: 'Wymagana tablica templates' });
      }
      atomicWriteFile(TEMPLATES_FILE, JSON.stringify({ templates: body.templates }, null, 2), 'utf8');
      return sendJson(200, { success: true, message: 'Szablony zadań zostały zapisane.' });
    }

    if (normPath === '/api/kanban' && req.method === 'GET') {
      if (fs.existsSync(KANBAN_FILE)) {
        const data = JSON.parse(fs.readFileSync(KANBAN_FILE, 'utf8'));
        return sendJson(200, data);
      }
      return sendJson(200, { tasks: [] });
    }

    if (normPath === '/api/quick-notes' && req.method === 'GET') {
      if (fs.existsSync(QUICK_NOTES_FILE)) {
        const data = JSON.parse(fs.readFileSync(QUICK_NOTES_FILE, 'utf8'));
        return sendJson(200, data);
      }
      return sendJson(200, { notes: [] });
    }

    if (normPath === '/api/scratchpad' && req.method === 'GET') {
      if (fs.existsSync(SCRATCHPAD_FILE)) {
        try {
          const data = JSON.parse(fs.readFileSync(SCRATCHPAD_FILE, 'utf8'));
          return sendJson(200, {
            content: typeof data.content === 'string' ? data.content : '',
            checklist: Array.isArray(data.checklist) ? data.checklist : [],
            updatedAt: data.updatedAt || null
          });
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu scratchpad_data.json:', e);
        }
      }
      return sendJson(200, { content: '', checklist: [], updatedAt: null });
    }

    if (normPath === '/api/tabs' && req.method === 'GET') {
      if (fs.existsSync(TABS_FILE)) {
        try {
          const data = JSON.parse(fs.readFileSync(TABS_FILE, 'utf8'));
          return sendJson(200, {
            tabs: Array.isArray(data.tabs) ? data.tabs : [],
            updatedAt: data.updatedAt || null
          });
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu tabs_data.json:', e);
        }
      }
      return sendJson(200, { tabs: [], updatedAt: null });
    }

    if (normPath === '/api/playbooks' && req.method === 'GET') {
      if (fs.existsSync(PLAYBOOKS_FILE)) {
        try {
          const data = JSON.parse(fs.readFileSync(PLAYBOOKS_FILE, 'utf8'));
          return sendJson(200, data);
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu playbooks_data.json:', e);
        }
      }
      return sendJson(200, { playbooks: [] });
    }

    if (normPath === '/api/playbook-blocks' && req.method === 'GET') {
      if (fs.existsSync(PLAYBOOK_BLOCKS_FILE)) {
        try {
          const data = JSON.parse(fs.readFileSync(PLAYBOOK_BLOCKS_FILE, 'utf8'));
          return sendJson(200, data);
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu playbook_blocks.json:', e);
        }
      }
      return sendJson(200, { blocks: [] });
    }


    if (normPath === '/api/server-stats' && req.method === 'GET') {
      try {
        const startCpuTimes = os.cpus().map(cpu => cpu.times);
        await new Promise(resolve => setTimeout(resolve, 100));
        const endCpuTimes = os.cpus().map(cpu => cpu.times);

        let idleDiff = 0;
        let totalDiff = 0;
        for (let i = 0; i < startCpuTimes.length; i++) {
          const s = startCpuTimes[i];
          const e = endCpuTimes[i];
          const sTotal = s.user + s.nice + s.sys + s.idle + s.irq;
          const eTotal = e.user + e.nice + e.sys + e.idle + e.irq;
          totalDiff += (eTotal - sTotal);
          idleDiff += (e.idle - s.idle);
        }
        const cpuUsage = totalDiff > 0 ? (1 - idleDiff / totalDiff) * 100 : 0;

        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const usedMem = totalMem - freeMem;
        const ramUsagePercent = (usedMem / totalMem) * 100;

        let disk = { total: 0, used: 0, free: 0, percent: 0 };
        try {
          const dfOutput = await new Promise((resolve, reject) => {
            execFile('df', ['-B1', '/'], (err, stdout) => {
              if (err) reject(err);
              else resolve(stdout);
            });
          });
          const lines = dfOutput.trim().split('\n');
          if (lines.length >= 2) {
            const parts = lines[1].split(/\s+/).filter(Boolean);
            if (parts.length >= 5) {
              disk.total = parseInt(parts[1], 10);
              disk.used = parseInt(parts[2], 10);
              disk.free = parseInt(parts[3], 10);
              disk.percent = disk.total > 0 ? (disk.used / disk.total) * 100 : 0;
            }
          }
        } catch (e) {
          console.warn('Błąd odczytu dysku df:', e.message);
        }

        const osInfo = {
          platform: os.platform(),
          release: os.release(),
          type: os.type(),
          uptime: os.uptime(),
          hostname: os.hostname(),
          cpuModel: os.cpus().length > 0 ? os.cpus()[0].model : 'Nieznany',
          cpuCores: os.cpus().length
        };

        return sendJson(200, {
          cpu: { usage: cpuUsage },
          ram: { total: totalMem, used: usedMem, free: freeMem, percent: ramUsagePercent },
          disk,
          os: osInfo
        });

      } catch (err) {
        console.error('[Wiki API Server Stats Error]', err);
        return sendJson(500, { error: 'Błąd pobierania statystyk serwera.' });
      }
    }

    if (normPath === '/api/search' && req.method === 'GET') {
      const query = reqUrl.searchParams.get('q') || '';
      if (!query.trim()) {
        return sendJson(200, { results: [] });
      }

      const results = [];
      const searchTokens = query.toLowerCase().split(/\s+/).filter(Boolean);

      searchCache.forEach(item => {
        const titleLower = item.title.toLowerCase();
        const allTokensMatch = searchTokens.every(token => {
          if (token.startsWith('#')) {
            const cleanTag = token.slice(1).toLowerCase();
            return item.tags && item.tags.some(t => t.toLowerCase() === cleanTag);
          }
          return item.contentLower.includes(token) || 
                 titleLower.includes(token) || 
                 (item.tags && item.tags.some(t => t.toLowerCase().includes(token)));
        });

        if (allTokensMatch) {
          let snippet = '';
          const firstToken = searchTokens[0] || '';
          const idx = item.contentLower.indexOf(firstToken);
          if (idx !== -1) {
            const start = Math.max(0, idx - 40);
            const end = Math.min(item.content.length, idx + firstToken.length + 80);
            snippet = item.content.substring(start, end).replace(/\r?\n/g, ' ');
          } else {
            snippet = item.content.substring(0, 120).replace(/\r?\n/g, ' ');
          }

          results.push({
            relPath: item.relPath,
            title: item.title,
            snippet: snippet.trim(),
            tags: item.tags || []
          });
        }
      });

      return sendJson(200, { results });
    }

    if (normPath === '/api/get-page' && req.method === 'GET') {
      const relPath = reqUrl.searchParams.get('relPath');
      if (!relPath) return sendJson(400, { error: 'Brak parametru relPath' });

      const targetPath = path.resolve(DOCS_DIR, relPath);
      if (!isPathInsideDocs(targetPath) || !fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Plik nie istnieje' });
      }

      const stat = fs.statSync(targetPath);
      const content = fs.readFileSync(targetPath, 'utf8');
      const renderedHtml = renderMarkdownServer(content);
      const normRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const statuses = getArticleStatuses();
      const status = statuses[normRel] || extractMarkdownStatus(targetPath);
      return sendJson(200, { relPath, content, renderedHtml, mtime: stat.mtime.toISOString(), status });
    }

    if (normPath === '/api/render-markdown' && req.method === 'POST') {
      const body = await getBody();
      const markdown = typeof body.markdown === 'string' ? body.markdown : '';
      const html = renderMarkdownServer(markdown);
      return sendJson(200, { success: true, html });
    }

    if (normPath === '/api/export-folder-markdown' && (req.method === 'GET' || req.method === 'HEAD')) {
      const folderParam = reqUrl.searchParams.get('folder') || reqUrl.searchParams.get('relPath') || '';
      if (!folderParam || typeof folderParam !== 'string') {
        return sendJson(400, { error: 'Brak parametru folder' });
      }

      const decodedRel = decodeURIComponent(folderParam).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const parts = decodedRel.split('/').map(p => p.trim()).filter(Boolean);

      if (parts.length === 0 || parts.some(p => p === '..' || p === '.' || p.includes('\0'))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka folderu' });
      }

      const targetPath = path.resolve(DOCS_DIR, ...parts);
      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);

      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka poza katalogiem dokumentacji' });
      }

      if (targetPath.startsWith(trashBase + path.sep) || targetPath === trashBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można pobrać zawartości kosza' });
      }

      if (!fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Wskazany folder nie istnieje' });
      }

      const stat = fs.statSync(targetPath);
      if (!stat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka nie jest katalogiem' });
      }

      function collectMarkdownFiles(dir) {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        entries.sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));
        const fileEntries = entries.filter(e => e.isFile() && e.name.endsWith('.md') && !e.name.startsWith('.'));
        const dirEntries = entries.filter(e => e.isDirectory() && !e.name.startsWith('.') && !['.trash', 'media', 'images', 'public'].includes(e.name.toLowerCase()));

        const result = [];
        for (const f of fileEntries) {
          result.push(path.join(dir, f.name));
        }
        for (const d of dirEntries) {
          result.push(...collectMarkdownFiles(path.join(dir, d.name)));
        }
        return result;
      }

      const mdFiles = collectMarkdownFiles(targetPath);
      if (mdFiles.length === 0) {
        return sendJson(404, { error: 'Wskazany folder nie zawiera żadnych artykułów Markdown (.md)' });
      }

      const rawFolderTitle = path.basename(targetPath);
      const customTitle = (reqUrl.searchParams.get('title') || '').trim();
      const folderDisplayName = customTitle || rawFolderTitle.replace(/^\d+[a-zA-Z]?[\s._-]+/, '').replace(/_/g, ' ').trim() || rawFolderTitle;

      const docEntries = [];
      for (const filePath of mdFiles) {
        try {
          const content = fs.readFileSync(filePath, 'utf8');
          let title = '';
          const headingMatch = content.match(/^#\s+(.+)$/m);
          if (headingMatch && headingMatch[1]) {
            title = headingMatch[1].trim();
          }
          if (!title) {
            title = path.basename(filePath, '.md').replace(/^\d+[a-zA-Z]?[\s._-]+/, '').replace(/_/g, ' ').trim() || path.basename(filePath, '.md');
          }

          let body = content;
          if (body.startsWith('---')) {
            const parts = body.split('---');
            if (parts.length >= 3) {
              body = parts.slice(2).join('---');
            }
          }
          body = body.trim();

          if (!/^#\s+/m.test(body)) {
            body = `# ${title}\n\n${body}`;
          }

          docEntries.push({
            title,
            relFromFolder: path.relative(targetPath, filePath).replace(/\\/g, '/'),
            body
          });
        } catch (readErr) {
          console.error('[Wiki API] Błąd odczytu pliku podczas eksportu folderu:', filePath, readErr);
        }
      }

      if (docEntries.length === 0) {
        return sendJson(500, { error: 'Nie udało się odczytać żadnego artykułu z wybranego folderu' });
      }

      let finalMarkdown = `# ${folderDisplayName}\n\n`;
      finalMarkdown += `> Kompletna dokumentacja techniczna folderu: **${folderDisplayName}**  \n`;
      finalMarkdown += `> Liczba dokumentów: **${docEntries.length}**  \n\n`;
      finalMarkdown += `## Spis treści\n\n`;

      docEntries.forEach((entry, idx) => {
        finalMarkdown += `${idx + 1}. ${entry.title} (${entry.relFromFolder})\n`;
      });

      finalMarkdown += `\n---\n\n`;
      finalMarkdown += docEntries.map(e => e.body).join('\n\n---\n\n');

      const safeBaseName = folderDisplayName.replace(/[/\\:*?"<>|]/g, '_').trim() || 'dokumentacja';
      const asciiBaseName = safeBaseName.replace(/[^\x20-\x7E]/g, '_');
      const encodedFilename = encodeURIComponent(`${safeBaseName}.md`);

      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${asciiBaseName}.md"; filename*=UTF-8''${encodedFilename}`,
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0'
      });
      if (req.method === 'HEAD') {
        return res.end();
      }
      return res.end(finalMarkdown, 'utf8');
    }

    if (normPath === '/api/export-folder-zip' && (req.method === 'GET' || req.method === 'HEAD')) {
      const folderParam = reqUrl.searchParams.get('folder') || reqUrl.searchParams.get('relPath') || '';
      if (!folderParam || typeof folderParam !== 'string') {
        return sendJson(400, { error: 'Brak parametru folder' });
      }

      const decodedRel = decodeURIComponent(folderParam).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const parts = decodedRel.split('/').map(p => p.trim()).filter(Boolean);

      if (parts.length === 0 || parts.some(p => p === '..' || p === '.' || p.includes('\0'))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka folderu' });
      }

      const targetPath = path.resolve(DOCS_DIR, ...parts);
      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);

      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka poza katalogiem dokumentacji' });
      }

      if (targetPath.startsWith(trashBase + path.sep) || targetPath === trashBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można pobrać zawartości kosza' });
      }

      if (!fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Wskazany folder nie istnieje' });
      }

      const stat = fs.statSync(targetPath);
      if (!stat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka nie jest katalogiem' });
      }

      const entries = fs.readdirSync(targetPath).filter(f => !f.startsWith('.') && f !== '.trash');
      if (entries.length === 0) {
        return sendJson(404, { error: 'Wskazany folder jest pusty' });
      }

      const tempZipPath = path.join(os.tmpdir(), `folder_${Date.now()}_${Math.random().toString(36).slice(2)}.zip`);

      try {
        if (process.platform === 'win32') {
          execFileSync('powershell', [
            '-NoProfile',
            '-Command',
            `Compress-Archive -Path '${targetPath}\\*' -DestinationPath '${tempZipPath}' -Force`
          ], { stdio: 'pipe' });
        } else {
          execFileSync('zip', [
            '-r',
            '-q',
            tempZipPath,
            '.',
            '-x',
            '*/.trash/*',
            '*.trash*'
          ], {
            cwd: targetPath,
            stdio: 'pipe'
          });
        }

        if (!fs.existsSync(tempZipPath)) {
          return sendJson(500, { error: 'Nie udało się wygenerować archiwum ZIP dla wybranego folderu' });
        }

        const zipStat = fs.statSync(tempZipPath);
        const rawFolderTitle = path.basename(targetPath);
        const customTitle = (reqUrl.searchParams.get('title') || '').trim();
        const folderDisplayName = customTitle || rawFolderTitle.replace(/^\d+[a-zA-Z]?[\s._-]+/, '').replace(/_/g, ' ').trim() || rawFolderTitle;

        const safeBaseName = folderDisplayName.replace(/[/\\:*?"<>|]/g, '_').trim() || 'folder';
        const asciiBaseName = safeBaseName.replace(/[^\x20-\x7E]/g, '_');
        const encodedFilename = encodeURIComponent(`${safeBaseName}.zip`);

        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${asciiBaseName}.zip"; filename*=UTF-8''${encodedFilename}`,
          'Content-Length': zipStat.size,
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0'
        });

        if (req.method === 'HEAD') {
          try { fs.unlinkSync(tempZipPath); } catch (e) {}
          return res.end();
        }

        const stream = fs.createReadStream(tempZipPath);
        stream.pipe(res);
        stream.on('close', () => {
          try { fs.unlinkSync(tempZipPath); } catch (e) {}
        });
        return;
      } catch (zipErr) {
        console.error('[Wiki API] Błąd tworzenia archiwum ZIP folderu:', zipErr);
        try { if (fs.existsSync(tempZipPath)) fs.unlinkSync(tempZipPath); } catch (e) {}
        return sendJson(500, { error: `Błąd podczas kompresji folderu: ${zipErr.message}` });
      }
    }

    if (normPath === '/api/navigation' && req.method === 'GET') {
      const navFile = path.join(DOCS_DIR, 'navigation.json');
      if (fs.existsSync(navFile)) {
        try {
          const navData = JSON.parse(fs.readFileSync(navFile, 'utf8'));
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          return sendJson(200, navData);
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu navigation.json:', e);
        }
      }
      return sendJson(200, { categories: [] });
    }

    if (normPath === '/api/category-groups') {
      const groupsFile = path.join(DATA_DIR, 'category_groups.json');

      if (req.method === 'GET') {
        if (fs.existsSync(groupsFile)) {
          try {
            const groups = JSON.parse(fs.readFileSync(groupsFile, 'utf8'));
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            return sendJson(200, groups);
          } catch (e) {
            console.error('[Wiki API] Błąd odczytu category_groups.json:', e);
          }
        }
        const defaultGroups = [
          {
            id: "group_os",
            title: "OS",
            sections: [
              { match: "microsoft|windows", header: "WINDOWS" },
              { match: "linux", header: "LINUX" }
            ]
          }
        ];
        try {
          if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
          fs.writeFileSync(groupsFile, JSON.stringify(defaultGroups, null, 2), 'utf8');
        } catch (e) {}
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        return sendJson(200, defaultGroups);
      }

      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const rawGroups = Array.isArray(body) ? body : (body && Array.isArray(body.groups) ? body.groups : null);
        if (!rawGroups) {
          return sendJson(400, { error: 'Oczekiwano tablicy grup w formacie JSON.' });
        }

        const sanitizedGroups = [];
        for (const g of rawGroups) {
          const title = String(g.title || '').trim().slice(0, 50);
          if (!title) continue;
          const id = String(g.id || `group_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`).trim().slice(0, 50);
          const sections = [];
          if (Array.isArray(g.sections)) {
            for (const s of g.sections) {
              const header = String(s.header || '').trim().slice(0, 50);
              const match = String(s.match || '').trim().slice(0, 100);
              if (header && match) {
                sections.push({ header, match });
              }
            }
          }
          sanitizedGroups.push({ id, title, sections });
        }

        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        atomicWriteFile(groupsFile, JSON.stringify(sanitizedGroups, null, 2), 'utf8');

        // Automatyczna aktualizacja navigation.json
        const navData = generateNavigation();
        console.log(`[Wiki API] Zaktualizowano konfigurację grup kategorii (${sanitizedGroups.length} grup)`);

        return sendJson(200, {
          success: true,
          groups: sanitizedGroups,
          navigation: navData
        });
      }
    }

    if (normPath === '/api/top-nav-order') {
      const orderFile = path.join(DATA_DIR, 'top_nav_order.json');

      if (req.method === 'GET') {
        if (fs.existsSync(orderFile)) {
          try {
            const order = JSON.parse(fs.readFileSync(orderFile, 'utf8'));
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            return sendJson(200, { order: Array.isArray(order) ? order : [] });
          } catch (e) {
            console.error('[Wiki API] Błąd odczytu top_nav_order.json:', e);
          }
        }
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        return sendJson(200, { order: [] });
      }

      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const rawOrder = Array.isArray(body) ? body : (body && Array.isArray(body.order) ? body.order : null);
        if (!rawOrder) {
          return sendJson(400, { error: 'Oczekiwano tablicy identyfikatorów kafelków w formacie JSON.' });
        }

        const sanitizedOrder = rawOrder
          .map(item => String(item || '').trim().slice(0, 80))
          .filter(Boolean);

        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        atomicWriteFile(orderFile, JSON.stringify(sanitizedOrder, null, 2), 'utf8');

        const navData = generateNavigation();
        console.log(`[Wiki API] Zaktualizowano kolejność kafelków górnego menu (${sanitizedOrder.length} pozycji)`);

        return sendJson(200, {
          success: true,
          order: sanitizedOrder,
          navigation: navData
        });
      }
    }

    if (normPath === '/api/sidebar-order') {
      const orderFile = path.join(DATA_DIR, 'sidebar_order.json');

      const readSidebarOrderMap = () => {
        if (fs.existsSync(orderFile)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(orderFile, 'utf8'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
          } catch (e) {
            console.error('[Wiki API] Błąd odczytu sidebar_order.json:', e);
          }
        }
        return {};
      };

      if (req.method === 'GET') {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        return sendJson(200, { orderMap: readSidebarOrderMap() });
      }

      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const parentRelPath = String(body?.parentRelPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').trim();
        const rawOrder = Array.isArray(body?.order) ? body.order : null;
        if (!parentRelPath || parentRelPath.includes('..') || parentRelPath.length > 300 || !rawOrder) {
          return sendJson(400, { error: 'Nieprawidłowe dane kolejności elementów w menu bocznym.' });
        }

        const sanitizedOrder = [];
        const seen = new Set();
        for (const item of rawOrder) {
          const cleanName = String(item || '').trim();
          if (!cleanName || cleanName.includes('/') || cleanName.includes('\\') || cleanName.includes('..') || cleanName.length > 220) {
            continue;
          }
          if (!seen.has(cleanName)) {
            seen.add(cleanName);
            sanitizedOrder.push(cleanName);
          }
        }

        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        const orderMap = readSidebarOrderMap();
        if (sanitizedOrder.length > 0) {
          orderMap[parentRelPath] = sanitizedOrder;
        } else {
          delete orderMap[parentRelPath];
        }
        atomicWriteFile(orderFile, JSON.stringify(orderMap, null, 2), 'utf8');

        const navData = generateNavigation();
        console.log(`[Wiki API] Zaktualizowano kolejność w folderze "${parentRelPath}" (${sanitizedOrder.length} pozycji)`);

        return sendJson(200, {
          success: true,
          parentRelPath,
          order: sanitizedOrder,
          sidebarOrder: orderMap,
          navigation: navData
        });
      }
    }

    if (normPath === '/api/rescan' && (req.method === 'POST' || req.method === 'GET')) {
      console.log('[Wiki API] Ręczne odświeżenie i skanowanie bazy wiedzy...');
      const rescanResult = await rebuildWiki();
      rebuildSearchCache();
      return sendJson(200, { success: true, result: rescanResult });
    }

    if (normPath === '/api/delete-page' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath } = body;
      if (!relPath) return sendJson(400, { error: 'Brak parametru relPath' });

      const targetPath = path.resolve(DOCS_DIR, relPath);
      if (!isPathInsideDocs(targetPath) || !fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Plik nie istnieje' });
      }

      // Bezpieczny kosz (Obsidian-style trash bin) - zachowaj plik w .trash przed usunięciem
      try {
        const trashFilename = `${Date.now()}_${path.basename(targetPath)}`;
        const trashPath = path.join(TRASH_DIR, trashFilename);
        fs.renameSync(targetPath, trashPath);
        console.log(`[Wiki API] Przeniesiono plik do kosza (.trash): ${trashFilename}`);

        const manifest = getTrashManifest();
        manifest.unshift({
          id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          trashFilename,
          originalRelPath: relPath.replace(/\\/g, '/'),
          name: path.basename(targetPath),
          type: 'file',
          deletedAt: new Date().toISOString()
        });
        saveTrashManifest(manifest);
      } catch (err) {
        fs.unlinkSync(targetPath);
        console.log(`[Wiki API] Usunięto plik (bezpośrednio): ${relPath}`);
      }

      const parentDir = path.dirname(targetPath);
      if (parentDir !== DOCS_DIR && fs.existsSync(parentDir)) {
        const remaining = fs.readdirSync(parentDir);
        if (remaining.length === 0) {
          try { fs.rmdirSync(parentDir); } catch (e) {}
          console.log(`[Wiki API] Usunięto pusty podkatalog: ${parentDir}`);
        }
      }

      try {
        const normRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
        const statuses = getArticleStatuses();
        if (statuses[normRel]) {
          delete statuses[normRel];
          saveArticleStatuses(statuses);
        }
        syncSidebarOrderOnChange({ oldRel: normRel, isDirectory: false, isDelete: true });
      } catch (e) {}

      await rebuildWiki();
      rebuildSearchCache();
      return sendJson(200, { success: true, message: 'Artykuł został usunięty.' });
    }

    if (normPath === '/api/delete-folder' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath } = body;
      if (!relPath || typeof relPath !== 'string') {
        return sendJson(400, { error: 'Brak parametru relPath' });
      }

      const decodedRel = decodeURIComponent(relPath).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const parts = decodedRel.split('/').map(p => p.trim()).filter(Boolean);

      if (parts.length === 0 || parts.some(p => p === '..' || p === '.' || p.includes('\0'))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka katalogu' });
      }

      const targetPath = path.resolve(DOCS_DIR, ...parts);
      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);

      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka poza katalogiem dokumentacji' });
      }

      if (targetPath === docsBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można usunąć katalogu głównego bazy wiedzy' });
      }

      if (targetPath === trashBase || targetPath.startsWith(trashBase + path.sep)) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można usunąć katalogu kosza systemowego' });
      }

      if (!fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Katalog nie istnieje' });
      }

      const stat = fs.statSync(targetPath);
      if (!stat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka nie jest katalogiem' });
      }

      const folderBaseName = path.basename(targetPath);
      const trashFolderName = `${Date.now()}_DIR_${folderBaseName}`;
      const destinationTrashPath = path.join(TRASH_DIR, trashFolderName);

      isApiSaving = true;
      try {
        fs.renameSync(targetPath, destinationTrashPath);
        console.log(`[Wiki API] Przeniesiono cały katalog do kosza (.trash): ${decodedRel} -> ${trashFolderName}`);
        const manifest = getTrashManifest();
        manifest.unshift({
          id: `dir_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          trashFilename: trashFolderName,
          originalRelPath: decodedRel,
          name: folderBaseName,
          type: 'directory',
          deletedAt: new Date().toISOString()
        });
        saveTrashManifest(manifest);
      } catch (renameErr) {
        console.warn(`[Wiki API] renameSync folderu nie powiodło się, próba cpSync i rmSync: ${renameErr.message}`);
        try {
          fs.cpSync(targetPath, destinationTrashPath, { recursive: true });
          fs.rmSync(targetPath, { recursive: true, force: true });
          console.log(`[Wiki API] Skopiowano do kosza i usunięto katalog: ${decodedRel}`);
          const manifest = getTrashManifest();
          manifest.unshift({
            id: `dir_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            trashFilename: trashFolderName,
            originalRelPath: decodedRel,
            name: folderBaseName,
            type: 'directory',
            deletedAt: new Date().toISOString()
          });
          saveTrashManifest(manifest);
        } catch (rmErr) {
          isApiSaving = false;
          console.error('[Wiki API] Błąd podczas usuwania katalogu:', rmErr);
          return sendJson(500, { error: `Błąd uprawnień lub operacji na plikach: ${rmErr.message}` });
        }
      }

      syncSidebarOrderOnChange({ oldRel: decodedRel, isDirectory: true, isDelete: true });
      await rebuildWiki();
      rebuildSearchCache();
      setTimeout(() => { isApiSaving = false; }, 1500);

      return sendJson(200, {
        success: true,
        message: `Katalog ${folderBaseName} został pomyślnie usunięty (zabezpieczony w koszu).`,
        deletedRelPath: decodedRel
      });
    }

    if (normPath === '/api/move-folder' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { sourceRelPath, targetParentRelPath, newFolderName } = body;

      if (!sourceRelPath || typeof sourceRelPath !== 'string') {
        return sendJson(400, { error: 'Wymagany parametr sourceRelPath' });
      }

      const decodedSource = decodeURIComponent(sourceRelPath).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const sourceParts = decodedSource.split('/').map(p => p.trim()).filter(Boolean);

      if (sourceParts.length === 0 || sourceParts.some(p => p === '..' || p === '.' || p.includes('\0') || /[<>:"|?*]/.test(p))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka źródłowa folderu' });
      }

      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);
      const sourcePath = path.resolve(DOCS_DIR, ...sourceParts);

      if (!isPathInsideDocs(sourcePath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka źródłowa poza katalogiem bazy wiedzy' });
      }
      if (sourcePath === docsBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można przenieść katalogu głównego bazy wiedzy' });
      }
      if (sourcePath === trashBase || sourcePath.startsWith(trashBase + path.sep)) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można manipulować koszem systemowym' });
      }
      if (!fs.existsSync(sourcePath)) {
        return sendJson(404, { error: 'Folder źródłowy nie istnieje' });
      }
      const sourceStat = fs.statSync(sourcePath);
      if (!sourceStat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka źródłowa nie jest katalogiem' });
      }

      // Weryfikacja katalogu docelowego nadrzędnego (targetParentRelPath moze byc puste dla korzenia docs/)
      const decodedTargetParent = (targetParentRelPath ? decodeURIComponent(targetParentRelPath) : '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      let targetParentParts = [];
      if (decodedTargetParent.length > 0) {
        targetParentParts = decodedTargetParent.split('/').map(p => p.trim()).filter(Boolean);
        if (targetParentParts.some(p => p === '..' || p === '.' || p.includes('\0') || /[<>:"|?*]/.test(p))) {
          return sendJson(400, { error: 'Nieprawidłowa ścieżka katalogu docelowego' });
        }
      }

      const targetParentPath = path.resolve(DOCS_DIR, ...targetParentParts);
      if (!isPathInsideDocs(targetParentPath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: katalog docelowy poza bazą wiedzy' });
      }
      if (targetParentPath === trashBase || targetParentPath.startsWith(trashBase + path.sep)) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można przenosić do kosza tą metodą' });
      }
      if (!fs.existsSync(targetParentPath) || !fs.statSync(targetParentPath).isDirectory()) {
        return sendJson(404, { error: 'Katalog docelowy nie istnieje' });
      }

      // Nazwa docelowa folderu
      let finalFolderName = (newFolderName && typeof newFolderName === 'string' ? decodeURIComponent(newFolderName) : '').trim();
      finalFolderName = finalFolderName.replace(/[<>:"|?*\x00/\\]/g, '_').trim();
      if (!finalFolderName || finalFolderName === '.' || finalFolderName === '..') {
        finalFolderName = path.basename(sourcePath);
      }

      const targetPath = path.resolve(targetParentPath, finalFolderName);
      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka końcowa folderu' });
      }

      // Blokada cykli / samozagnieżdżenia
      if (targetPath === sourcePath || targetPath.startsWith(sourcePath + path.sep) || targetParentPath === sourcePath || targetParentPath.startsWith(sourcePath + path.sep)) {
        return sendJson(400, { error: 'Niedozwolona operacja: nie można przenieść katalogu do samego siebie ani do jego podkatalogu.' });
      }

      // Blokada braku zmiany
      if (sourcePath === targetPath) {
        return sendJson(400, { error: 'Folder znajduje się już w wybranej lokalizacji z tą samą nazwą.' });
      }

      // Ochrona przed kolizją / nadpisaniem
      if (fs.existsSync(targetPath)) {
        return sendJson(409, { error: 'Katalog o podanej nazwie już istnieje w lokalizacji docelowej.' });
      }

      isApiSaving = true;
      try {
        fs.renameSync(sourcePath, targetPath);
        console.log(`[Wiki API] Przeniesiono folder: ${decodedSource} -> ${path.relative(DOCS_DIR, targetPath)}`);
      } catch (renameErr) {
        console.warn(`[Wiki API] renameSync folderu nie powiodło się, próba cpSync i rmSync: ${renameErr.message}`);
        try {
          fs.cpSync(sourcePath, targetPath, { recursive: true });
          fs.rmSync(sourcePath, { recursive: true, force: true });
          console.log(`[Wiki API] Skopiowano i usunięto źródłowy folder: ${decodedSource}`);
        } catch (copyErr) {
          isApiSaving = false;
          console.error('[Wiki API] Błąd podczas przenoszenia katalogu:', copyErr);
          return sendJson(500, { error: `Błąd operacji na plikach: ${copyErr.message}` });
        }
      }

      const finalRelPath = path.relative(DOCS_DIR, targetPath).replace(/\\/g, '/');
      syncSidebarOrderOnChange({ oldRel: decodedSource, newRel: finalRelPath, isDirectory: true });
      await rebuildWiki();
      rebuildSearchCache();
      setTimeout(() => { isApiSaving = false; }, 1500);

      return sendJson(200, {
        success: true,
        message: `Folder "${finalFolderName}" został pomyślnie przeniesiony.`,
        relPath: finalRelPath
      });
    }

    // Zmiana nazwy folderu / działu [dodane: bezpieczna edycja nazwy katalogu]
    if (normPath === '/api/rename-folder' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { sourceRelPath, newFolderName } = body;

      if (!sourceRelPath || typeof sourceRelPath !== 'string') {
        return sendJson(400, { error: 'Wymagany parametr sourceRelPath' });
      }

      const decodedSource = decodeURIComponent(sourceRelPath).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const sourceParts = decodedSource.split('/').map(p => p.trim()).filter(Boolean);

      if (sourceParts.length === 0 || sourceParts.some(p => p === '..' || p === '.' || p.includes('\0') || /[<>:"|?*]/.test(p))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka źródłowa folderu' });
      }

      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);
      const sourcePath = path.resolve(DOCS_DIR, ...sourceParts);

      if (!isPathInsideDocs(sourcePath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka źródłowa poza katalogiem bazy wiedzy' });
      }
      if (sourcePath === docsBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można zmienić nazwy katalogu głównego bazy wiedzy' });
      }
      if (sourcePath === trashBase || sourcePath.startsWith(trashBase + path.sep)) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można modyfikować kosza systemowego' });
      }
      if (!fs.existsSync(sourcePath)) {
        return sendJson(404, { error: 'Folder źródłowy nie istnieje' });
      }
      const sourceStat = fs.statSync(sourcePath);
      if (!sourceStat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka źródłowa nie jest katalogiem' });
      }

      let cleanNewName = (newFolderName && typeof newFolderName === 'string' ? decodeURIComponent(newFolderName) : '').trim();
      cleanNewName = cleanNewName.replace(/[<>:"|?*\x00/\\]/g, '_').trim().replace(/\s+/g, '_');

      if (!cleanNewName || cleanNewName === '.' || cleanNewName === '..') {
        return sendJson(400, { error: 'Nowa nazwa folderu nie może być pusta ani zawierać znaków specjalnych' });
      }

      const parentDir = path.dirname(sourcePath);
      const targetPath = path.resolve(parentDir, cleanNewName);

      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(403, { error: 'Nieprawidłowa ścieżka docelowa' });
      }

      if (sourcePath === targetPath) {
        return sendJson(400, { error: 'Folder posiada już podaną nazwę' });
      }

      if (fs.existsSync(targetPath)) {
        return sendJson(409, { error: 'Katalog o podanej nazwie już istnieje w tej lokalizacji' });
      }

      isApiSaving = true;
      try {
        fs.renameSync(sourcePath, targetPath);
        console.log(`[Wiki API] Zmieniono nazwę folderu: ${decodedSource} -> ${cleanNewName}`);
      } catch (renameErr) {
        console.warn(`[Wiki API] renameSync folderu nie powiodło się, próba cpSync i rmSync: ${renameErr.message}`);
        try {
          fs.cpSync(sourcePath, targetPath, { recursive: true });
          fs.rmSync(sourcePath, { recursive: true, force: true });
          console.log(`[Wiki API] Skopiowano i usunięto źródłowy folder: ${decodedSource}`);
        } catch (copyErr) {
          isApiSaving = false;
          console.error('[Wiki API] Błąd podczas zmiany nazwy katalogu:', copyErr);
          return sendJson(500, { error: `Błąd operacji na plikach: ${copyErr.message}` });
        }
      }

      const finalRelPath = path.relative(DOCS_DIR, targetPath).replace(/\\/g, '/');
      syncSidebarOrderOnChange({ oldRel: decodedSource, newRel: finalRelPath, isDirectory: true });
      try {
        await rebuildWiki();
        rebuildSearchCache();
      } catch (buildErr) {
        console.error('[Wiki API] Błąd rekompilacji po zmianie nazwy folderu:', buildErr);
      } finally {
        setTimeout(() => { isApiSaving = false; }, 1500);
      }

      return sendJson(200, {
        success: true,
        message: `Nazwa katalogu została pomyślnie zmieniona na "${cleanNewName}".`,
        oldRelPath: decodedSource,
        newRelPath: finalRelPath
      });
    }

    if (normPath === '/api/kanban' && req.method === 'POST') {
      const body = await getBody();
      if (!body.tasks || !Array.isArray(body.tasks)) {
        return sendJson(400, { error: 'Wymagana tablica tasks' });
      }
      atomicWriteFile(KANBAN_FILE, JSON.stringify({ tasks: body.tasks }, null, 2), 'utf8');
      console.log(`[Wiki API] Zaktualizowano tablicę Kanban (${body.tasks.length} zadań)`);
      return sendJson(200, { success: true, message: 'Zadania Kanban zostały zapisane.' });
    }

    if (normPath === '/api/quick-notes' && req.method === 'POST') {
      const body = await getBody();
      if (!body.notes || !Array.isArray(body.notes)) {
        return sendJson(400, { error: 'Wymagana tablica notes' });
      }
      atomicWriteFile(QUICK_NOTES_FILE, JSON.stringify({ notes: body.notes }, null, 2), 'utf8');
      console.log(`[Wiki API] Zaktualizowano Szybkie Notatki (${body.notes.length} notatek)`);
      return sendJson(200, { success: true, message: 'Szybkie Notatki zostały zapisane.' });
    }

    if (normPath === '/api/scratchpad' && req.method === 'POST') {
      const body = await getBody();
      const content = typeof body.content === 'string' ? body.content : '';
      if (content.length > 1024 * 1024) {
        return sendJson(400, { error: 'Treść brudnopisu przekracza maksymalny limit 1MB' });
      }
      const checklist = Array.isArray(body.checklist) ? body.checklist.slice(0, 100).map(item => ({
        id: String(item.id || Date.now() + Math.random().toString(36).slice(2, 6)),
        text: String(item.text || '').replace(/[<>]/g, '').slice(0, 500),
        done: Boolean(item.done)
      })) : [];

      const record = {
        content,
        checklist,
        updatedAt: new Date().toISOString()
      };
      atomicWriteFile(SCRATCHPAD_FILE, JSON.stringify(record, null, 2), 'utf8');
      return sendJson(200, { success: true, message: 'Brudnopis został zsynchronizowany.', record });
    }

    if (normPath === '/api/tabs' && req.method === 'POST') {
      const body = await getBody();
      if (!body.tabs || !Array.isArray(body.tabs)) {
        return sendJson(400, { error: 'Wymagana tablica tabs' });
      }
      const sanitizedTabs = body.tabs.slice(0, 20).map(t => {
        let cleanPath = String(t.path || '').replace(/^#\/?/, '').trim();
        cleanPath = cleanPath.replace(/[\0\r\n]/g, '').slice(0, 300);
        let title = String(t.title || '').replace(/[<>]/g, '').trim().slice(0, 120);
        return { path: cleanPath, title };
      }).filter(t => Boolean(t.path));

      const record = {
        tabs: sanitizedTabs,
        updatedAt: Date.now()
      };
      atomicWriteFile(TABS_FILE, JSON.stringify(record, null, 2), 'utf8');
      return sendJson(200, { success: true, message: 'Zakładki zostały zsynchronizowane.', record });
    }

    if (normPath === '/api/playbooks' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      if (!body.playbooks || !Array.isArray(body.playbooks)) {
        return sendJson(400, { error: 'Wymagana tablica playbooks' });
      }
      atomicWriteFile(PLAYBOOKS_FILE, JSON.stringify({ playbooks: body.playbooks }, null, 2), 'utf8');
      console.log(`[Wiki API] Zaktualizowano procedury Playbook (${body.playbooks.length} procedur)`);
      return sendJson(200, { success: true, message: 'Procedury Playbook zostały zapisane.' });
    }

    if (normPath === '/api/playbook-blocks' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      if (!body.blocks || !Array.isArray(body.blocks)) {
        return sendJson(400, { error: 'Wymagana tablica blocks' });
      }
      atomicWriteFile(PLAYBOOK_BLOCKS_FILE, JSON.stringify({ blocks: body.blocks }, null, 2), 'utf8');
      console.log(`[Wiki API] Zaktualizowano Bibliotekę Kostek (${body.blocks.length} kostek)`);
      return sendJson(200, { success: true, message: 'Biblioteka Kostek została zapisana.' });
    }


    if (normPath === '/api/upload-image' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { filename, base64Data } = body;

      if (!filename || !base64Data) {
        return sendJson(400, { error: 'Wymagane parametry: filename i base64Data' });
      }

      const allowedExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
      const ext = (path.extname(filename) || '.png').toLowerCase();
      if (!allowedExts.includes(ext)) {
        return sendJson(400, { error: 'Niedozwolone rozszerzenie pliku obrazu. Dozwolone: png, jpg, jpeg, gif, webp' });
      }

      const pureBase64 = base64Data.replace(/^data:image\/[^;]+;base64,/, '').replace(/\s/g, '');
      const imageBuffer = Buffer.from(pureBase64, 'base64');

      if (imageBuffer.length > 5 * 1024 * 1024) {
        return sendJson(400, { error: 'Rozmiar pliku przekracza dopuszczalny limit 5MB' });
      }

      // Weryfikacja sygnatury binarnej (Magic Bytes)
      const isPng = imageBuffer.length >= 8 && imageBuffer[0] === 0x89 && imageBuffer[1] === 0x50 && imageBuffer[2] === 0x4e && imageBuffer[3] === 0x47;
      const isJpg = imageBuffer.length >= 3 && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff;
      const isGif = imageBuffer.length >= 6 && imageBuffer[0] === 0x47 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x38;
      const isWebp = imageBuffer.length >= 12 && imageBuffer[0] === 0x52 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x46 && imageBuffer[8] === 0x57 && imageBuffer[9] === 0x45 && imageBuffer[10] === 0x42 && imageBuffer[11] === 0x50;

      const isValidSignature = (ext === '.png' && isPng) || ((ext === '.jpg' || ext === '.jpeg') && isJpg) || (ext === '.gif' && isGif) || (ext === '.webp' && isWebp);
      if (!isValidSignature) {
        return sendJson(400, { error: 'Plik nie jest prawidłowym obrazem (niezgodna sygnatura binarna).' });
      }

      const isGifFile = (ext === '.gif');
      const targetDir = isGifFile ? GIFS_DIR : IMAGES_DIR;
      const targetUrlPrefix = isGifFile ? '/public/gifs' : '/public/images';

      if (!fs.existsSync(targetDir)) {
        try {
          fs.mkdirSync(targetDir, { recursive: true });
        } catch (e) {}
      }

      const cleanName = path.basename(filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      const uniqueFilename = `${Date.now()}_${cleanName}${ext}`;
      const targetDocsPath = path.join(targetDir, uniqueFilename);

      try {
        fs.writeFileSync(targetDocsPath, imageBuffer);
      } catch (err) {
        if (err.code === 'EACCES') {
          console.error(`[Wiki API] EACCES upload: sudo chown -R 1000:1000 ${isGifFile ? 'public/gifs' : 'public/images'} && sudo chmod -R 775 ${isGifFile ? 'public/gifs' : 'public/images'}`);
          return sendJson(500, { error: 'Błąd uprawnień zapisu pliku. Sprawdź uprawnienia katalogu na serwerze.' });
        }
        console.error('[Wiki API] Błąd zapisu obrazu:', err);
        return sendJson(500, { error: 'Błąd zapisu pliku obrazu na serwerze.' });
      }

      console.log(`[Wiki API] Przesłano ${isGifFile ? 'GIF' : 'obrazek'}: ${uniqueFilename}`);

      const publicUrl = `${targetUrlPrefix}/${uniqueFilename}`;
      const markdownSnippet = `![${cleanName}](${publicUrl})`;

      return sendJson(200, {
        success: true,
        filename: uniqueFilename,
        url: publicUrl,
        imageUrl: publicUrl,
        markdown: markdownSnippet,
        isGif: isGifFile
      });
    }

    if (normPath === '/api/fetch-remote-media' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { url, customName } = body;

      if (!url || typeof url !== 'string') {
        return sendJson(400, { error: 'Wymagany parametr: url' });
      }

      const urlCheck = validateExternalHttpUrl(url);
      if (!urlCheck.ok) {
        return sendJson(400, { error: urlCheck.error });
      }
      const parsedUrl = urlCheck.parsed;

      try {
        const fetchRes = await fetch(parsedUrl.href, {
          redirect: 'error',
          headers: {
            'User-Agent': 'KnowOpsWiki-MediaDownloader/1.0 (compatible; internal doc engine)'
          },
          signal: AbortSignal.timeout(20000)
        });

        if (!fetchRes.ok) {
          return sendJson(400, { error: `Zdalny serwer zwrócił błąd HTTP ${fetchRes.status}: ${fetchRes.statusText}` });
        }

        const arrayBuffer = await fetchRes.arrayBuffer();
        const imageBuffer = Buffer.from(arrayBuffer);

        if (imageBuffer.length > 10 * 1024 * 1024) {
          return sendJson(400, { error: 'Pobrany plik przekracza dopuszczalny limit wielkości 10 MB.' });
        }

        const isPng = imageBuffer.length >= 8 && imageBuffer[0] === 0x89 && imageBuffer[1] === 0x50 && imageBuffer[2] === 0x4e && imageBuffer[3] === 0x47;
        const isJpg = imageBuffer.length >= 3 && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff;
        const isGif = imageBuffer.length >= 6 && imageBuffer[0] === 0x47 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x38;
        const isWebp = imageBuffer.length >= 12 && imageBuffer[0] === 0x52 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x46 && imageBuffer[8] === 0x57 && imageBuffer[9] === 0x45 && imageBuffer[10] === 0x42 && imageBuffer[11] === 0x50;

        let detectedExt = '';
        if (isGif) detectedExt = '.gif';
        else if (isPng) detectedExt = '.png';
        else if (isJpg) detectedExt = '.jpg';
        else if (isWebp) detectedExt = '.webp';
        else {
          return sendJson(400, { error: 'Pobrany zasób nie jest prawidłowym plikiem graficznym (niezgodna sygnatura binarna).' });
        }

        const isGifFile = (detectedExt === '.gif');
        const targetDir = isGifFile ? GIFS_DIR : IMAGES_DIR;
        const targetUrlPrefix = isGifFile ? '/public/gifs' : '/public/images';

        if (!fs.existsSync(targetDir)) {
          try {
            fs.mkdirSync(targetDir, { recursive: true });
          } catch (e) {}
        }

        let baseName = (customName && customName.trim()) || path.basename(parsedUrl.pathname, path.extname(parsedUrl.pathname)) || 'media';
        baseName = baseName.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 50);
        if (!baseName) baseName = 'downloaded_media';

        const uniqueFilename = `${Date.now()}_${baseName}${detectedExt}`;
        const targetPath = path.join(targetDir, uniqueFilename);

        fs.writeFileSync(targetPath, imageBuffer);

        const publicUrl = `${targetUrlPrefix}/${uniqueFilename}`;
        const markdownSnippet = `![${baseName}](${publicUrl})`;

        console.log(`[Wiki API] Pobrano i zapisano zdalny plik ${isGifFile ? 'GIF' : 'obraz'}: ${uniqueFilename} z ${parsedUrl.href}`);

        return sendJson(200, {
          success: true,
          filename: uniqueFilename,
          url: publicUrl,
          imageUrl: publicUrl,
          markdown: markdownSnippet,
          isGif: isGifFile,
          size: imageBuffer.length
        });
      } catch (err) {
        console.error('[Wiki API] Błąd pobierania zdalnego pliku:', err);
        return sendJson(500, { error: `Błąd podczas pobierania zdalnego pliku: ${err.message}` });
      }
    }

    const importSingleFileToDocs = (categoryRel, filename, content) => {
      let sanitizedFilename = String(filename || '').trim().replace(/\\/g, '/');
      sanitizedFilename = sanitizedFilename.replace(/[<>:"|?*\x00]/g, '_');
      const parts = sanitizedFilename.split('/').map(p => p.trim() === '..' ? '__' : p.trim()).filter(Boolean);
      const cleanFilename = parts.join('/');
      if (!cleanFilename) {
        throw Object.assign(new Error('Nieprawidłowa nazwa pliku.'), { statusCode: 400 });
      }

      const lower = cleanFilename.toLowerCase();
      const isHtml = lower.endsWith('.html') || lower.endsWith('.htm');
      const isTxt = lower.endsWith('.txt');

      let targetFilename = cleanFilename;
      if (isHtml) {
        targetFilename = cleanFilename.replace(/\.html?$/i, '') + '.md';
      } else if (isTxt) {
        targetFilename = cleanFilename.replace(/\.txt$/i, '') + '.md';
      } else if (!lower.endsWith('.md')) {
        targetFilename += '.md';
      }

      const fullFilePath = path.resolve(DOCS_DIR, String(categoryRel || ''), targetFilename);
      if (!isPathInsideDocs(fullFilePath) || isPathInsideDocs(fullFilePath, TRASH_DIR)) {
        throw Object.assign(new Error('Dostęp zabroniony: Zapis poza katalogiem docs'), { statusCode: 403 });
      }

      const targetDir = path.dirname(fullFilePath);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      const finalContent = isHtml ? convertHtmlToMarkdown(content) : content;
      atomicWriteFile(fullFilePath, finalContent, 'utf8');
      console.log(`[Wiki API] Zaimportowano plik: ${fullFilePath}`);
      return path.relative(DOCS_DIR, fullFilePath).replace(/\\/g, '/');
    };

    if (normPath === '/api/import-file' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { categoryRel, filename, content } = body;

      if (!categoryRel || !filename || content === undefined) {
        return sendJson(400, { error: 'Wymagane parametry: categoryRel, filename i content' });
      }

      try {
        const relPath = importSingleFileToDocs(categoryRel, filename, content);
        await rebuildWiki();
        try { rebuildSearchCache(); } catch (e) { console.error(e); }
        return sendJson(200, {
          success: true,
          message: 'Plik został pomyślnie zaimportowany.',
          relPath
        });
      } catch (err) {
        return sendJson(err.statusCode || 500, { error: err.message || 'Błąd importu pliku' });
      }
    }

    if (normPath === '/api/import-batch' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { categoryRel, files } = body;

      if (!categoryRel || !Array.isArray(files) || files.length === 0) {
        return sendJson(400, { error: 'Wymagane parametry: categoryRel oraz niepusta tablica files' });
      }
      if (files.length > 500) {
        return sendJson(400, { error: 'Jednorazowo można wysłać maksymalnie 500 plików w paczce.' });
      }

      const imported = [];
      const errors = [];
      for (const item of files) {
        if (!item || !item.filename || item.content === undefined) {
          errors.push({ filename: item?.filename || '(brak)', error: 'Brak nazwy pliku lub treści' });
          continue;
        }
        try {
          const relPath = importSingleFileToDocs(categoryRel, item.filename, item.content);
          imported.push(relPath);
        } catch (err) {
          errors.push({ filename: item.filename, error: err.message || 'Błąd zapisu' });
        }
      }

      if (imported.length > 0) {
        await rebuildWiki();
        try { rebuildSearchCache(); } catch (e) { console.error(e); }
      }

      return sendJson(imported.length > 0 ? 200 : 400, {
        success: imported.length > 0,
        importedCount: imported.length,
        imported,
        errors,
        error: imported.length === 0 ? (errors[0]?.error || 'Nie udało się zaimportować żadnego pliku.') : undefined
      });
    }

    if (normPath === '/api/scrape-url' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { url, categoryRel, filename } = body;

      if (!url || !categoryRel || !filename) {
        return sendJson(400, { error: 'Wymagane parametry: url, categoryRel, filename' });
      }

      try {
        const parsedUrl = new URL(url);
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
          return sendJson(400, { error: 'Niedozwolony protokół URL' });
        }
        const host = parsedUrl.hostname.toLowerCase();
        const ssrfBlocked = [
          host === 'localhost', host === '127.0.0.1', host === '0.0.0.0', host === '::1',
          host.startsWith('192.168.'), host.startsWith('10.'), host.startsWith('169.254.'),
          /^172\.(1[6-9]|2\d|3[01])\./.test(host),
          host.endsWith('.local')
        ];
        if (ssrfBlocked.some(Boolean)) {
          return sendJson(403, { error: 'Niedozwolony adres docelowy (ochrona SSRF)' });
        }
      } catch (e) {
        return sendJson(400, { error: 'Nieprawidłowy format adresu URL' });
      }

      let sanitizedFilename = filename.trim().replace(/\\/g, '/').replace(/[^a-zA-Z0-9_\-\.\/]/g, '_');
      if (!sanitizedFilename.endsWith('.md')) sanitizedFilename += '.md';

      const fullFilePath = path.resolve(DOCS_DIR, categoryRel, sanitizedFilename);
      if (!isPathInsideDocs(fullFilePath) || isPathInsideDocs(fullFilePath, TRASH_DIR)) {
        return sendJson(403, { error: 'Dostęp zabroniony' });
      }

      try {
        console.log(`[Wiki API] Rozpoczęto pobieranie URL: ${url}`);
        const response = await fetch(url, {
          redirect: 'error',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
          }
        });

        if (!response.ok) {
          return sendJson(500, { error: `Błąd pobierania strony (Kod HTTP: ${response.status})` });
        }

        const html = await response.text();

        // Podstawowy lekki podział w poszukiwaniu sekcji artykułu
        let mainContentHtml = '';
        const articleMatch = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
        const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
        const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

        if (articleMatch) {
          mainContentHtml = articleMatch[1];
        } else if (mainMatch) {
          mainContentHtml = mainMatch[1];
        } else if (bodyMatch) {
          mainContentHtml = bodyMatch[1];
        } else {
          mainContentHtml = html;
        }

        // Konwertuj HTML do Markdown
        let markdown = convertHtmlToMarkdown(mainContentHtml);

        // Zabezpieczenie przed importowaniem pustej treści
        if (!markdown || markdown.length < 10) {
          return sendJson(500, { error: 'Pobrana strona nie zawiera treści dających się zinterpretować jako tekst.' });
        }

        // Dodaj metadane o pochodzeniu
        const auditTrail = `<!-- WŹRÓDŁO: Zaimportowano z URL: ${url} w dniu ${new Date().toISOString().split('T')[0]} przez AI Scraper -->\n# Zaimportowano: ${filename.replace('.md', '').replace(/_/g, ' ')}\n\n*Źródło: [Link zewnętrzny](${url})*\n\n---\n\n`;
        markdown = auditTrail + markdown;

        const targetDir = path.dirname(fullFilePath);
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }

        isApiSaving = true;
        atomicWriteFile(fullFilePath, markdown, 'utf8');
        console.log(`[Wiki API] Pomyślnie zapisano plik z URL: ${fullFilePath}`);

        rebuildWiki().then(() => {
          rebuildSearchCache();
          isApiSaving = false;
        }).catch(e => {
          console.error(e);
          isApiSaving = false;
        });

        return sendJson(200, {
          success: true,
          message: 'Artykuł zaimportowany pomyślnie z URL!',
          relPath: path.relative(DOCS_DIR, fullFilePath)
        });

      } catch (err) {
        console.error('[Wiki API Scrape Error]', err);
        return sendJson(500, { error: 'Błąd połączenia z serwerem zewnętrznym.' });
      }
    }

    
    if (normPath === '/api/rename-file' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { oldPath, newName } = body;

      if (!oldPath || !newName) {
        return sendJson(400, { error: 'Wymagane parametry: oldPath i newName' });
      }

      let decodedOld = decodeURIComponent(oldPath).replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      let sanitizedOld = decodedOld.replace(/[<>:"|?*\x00]/g, '_');
      const sourcePath = path.resolve(DOCS_DIR, sanitizedOld);

      if (!isPathInsideDocs(sourcePath) || !fs.existsSync(sourcePath)) {
        return sendJson(404, { error: 'Plik źródłowy nie istnieje' });
      }

      const dirName = path.dirname(sanitizedOld);
      let cleanNewName = newName.trim().replace(/[<>:"|?*\x00]/g, '_').replace(/\s+/g, '_');
      if (cleanNewName === '..' || cleanNewName === '.') cleanNewName = 'file.md';
      if (!cleanNewName.endsWith('.md')) cleanNewName += '.md';

      const newRelPath = dirName === '.' ? cleanNewName : `${dirName}/${cleanNewName}`;
      const targetPath = path.resolve(DOCS_DIR, newRelPath);

      if (!isPathInsideDocs(targetPath)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka docelowa' });
      }

      if (sourcePath !== targetPath && fs.existsSync(targetPath)) {
        return sendJson(409, { error: 'Plik o podanej nazwie już istnieje w katalogu docelowym' });
      }

      isApiSaving = true;
      fs.renameSync(sourcePath, targetPath);
      console.log(`[Wiki API] Zmieniono nazwę pliku: ${sanitizedOld} -> ${newRelPath}`);

      // Przeniesienie powiązanej historii wersji (jeśli istnieje)
      try {
        const oldHistoryDir = path.resolve(HISTORY_DIR, sanitizedOld);
        const newHistoryDir = path.resolve(HISTORY_DIR, newRelPath);
        if (fs.existsSync(oldHistoryDir)) {
          const newHistoryParent = path.dirname(newHistoryDir);
          if (!fs.existsSync(newHistoryParent)) fs.mkdirSync(newHistoryParent, { recursive: true });
          fs.renameSync(oldHistoryDir, newHistoryDir);
        }
      } catch (hRenameErr) {
        console.warn('[Wiki History Rename]', hRenameErr.message);
      }

      try {
        const statuses = getArticleStatuses();
        if (statuses[sanitizedOld]) {
          statuses[newRelPath] = statuses[sanitizedOld];
          delete statuses[sanitizedOld];
          saveArticleStatuses(statuses);
        }
      } catch (e) {}
      syncSidebarOrderOnChange({ oldRel: sanitizedOld, newRel: newRelPath, isDirectory: false });

      rebuildWiki().then(() => {
        rebuildSearchCache();
        isApiSaving = false;
      }).catch(e => {
        console.error('[Wiki API Rename Error]', e);
        isApiSaving = false;
      });

      return sendJson(200, {
        success: true,
        message: 'Nazwa pliku została zmieniona.',
        oldPath: sanitizedOld,
        newPath: newRelPath
      });
    }

    if (normPath === '/api/set-article-status' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath, status } = body;

      if (!relPath || !status) {
        return sendJson(400, { error: 'Wymagane parametry: relPath i status' });
      }

      const validStatuses = ['tested', 'partial', 'untested'];
      const normStatus = String(status).trim().toLowerCase();
      if (!validStatuses.includes(normStatus)) {
        return sendJson(400, { error: 'Nieprawidłowy status. Dopuszczalne: tested, partial, untested' });
      }

      let decodedPath = decodeURIComponent(relPath).replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      let sanitizedRelPath = decodedPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const targetPath = path.resolve(DOCS_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(targetPath) || !fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Plik nie istnieje' });
      }

      try {
        const statuses = getArticleStatuses();
        if (normStatus === 'untested') {
          delete statuses[sanitizedRelPath];
        } else {
          statuses[sanitizedRelPath] = normStatus;
        }
        saveArticleStatuses(statuses);

        // Jeśli plik posiada jeszcze stary nagłówek frontmatter ze statusem, oczyść go z pliku
        try {
          const content = fs.readFileSync(targetPath, 'utf8');
          if (content.startsWith('---')) {
            const secondDash = content.indexOf('---', 3);
            if (secondDash !== -1) {
              let fm = content.substring(3, secondDash);
              const rest = content.substring(secondDash + 3);
              if (/status:\s*[a-zA-Z_-]+/i.test(fm)) {
                fm = fm.replace(/status:\s*[a-zA-Z_-]+\r?\n?/gi, '').trim();
                const cleanContent = fm ? `--- \n${fm}\n---${rest}` : rest.replace(/^(\r?\n)+/, '');
                fs.writeFileSync(targetPath, cleanContent, 'utf8');
              }
            }
          }
        } catch (cleanErr) {}

        // Odświeżenie nawigacji
        try {
          generateNavigation();
        } catch (e) {
          console.warn('[Wiki API] Błąd regeneracji nawigacji:', e);
        }

        return sendJson(200, {
          success: true,
          message: 'Status artykułu został pomyślnie zaktualizowany w rejestrze metadanych.',
          relPath: sanitizedRelPath,
          status: normStatus
        });
      } catch (err) {
        return sendJson(500, { error: 'Błąd podczas zapisu statusu: ' + err.message });
      }
    }

    if (normPath === '/api/save-page' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath, content, skipH1Rename } = body;

      if (!relPath || typeof content !== 'string') {
        return sendJson(400, { error: 'Wymagane parametry: relPath i content' });
      }

      let decodedPath = decodeURIComponent(relPath);
      let sanitizedRelPath = decodedPath.replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      sanitizedRelPath = sanitizedRelPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const targetPath = path.resolve(DOCS_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(targetPath)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku' });
      }

      const targetDir = path.dirname(targetPath);
      if (!fs.existsSync(targetDir)) {
        try {
          fs.mkdirSync(targetDir, { recursive: true });
        } catch (err) {
          if (err.code === 'EACCES') {
            console.error('[Wiki API] EACCES: sudo chown -R 1000:1000 docs data public/images && sudo chmod -R 775 docs data public/images');
            return sendJson(500, { error: 'Błąd uprawnień zapisu pliku. Sprawdź uprawnienia katalogów na serwerze.' });
          }
          throw err;
        }
      }

      // Archiwizacja dotychczasowej wersji przed nadpisaniem (lokalne wersjonowanie do 10 wersji)
      if (fs.existsSync(targetPath)) {
        try {
          const oldContent = fs.readFileSync(targetPath, 'utf8');
          if (oldContent !== content) {
            archiveDocumentVersion(sanitizedRelPath, oldContent);
          }
        } catch (histErr) {
          console.error('[Wiki API History]', histErr.message);
        }
      }

      isApiSaving = true;
      try {
        atomicWriteFile(targetPath, content, 'utf8');
      } catch (err) {
        isApiSaving = false;
        if (err.code === 'EACCES') {
          console.error('[Wiki API] EACCES writeFile: sudo chown -R 1000:1000 docs data public/images && sudo chmod -R 775 docs data public/images');
          return sendJson(500, { error: 'Błąd uprawnień zapisu pliku. Sprawdź uprawnienia katalogów na serwerze.' });
        }
        throw err;
      }
      console.log(`[Wiki API] Zapisano plik: ${sanitizedRelPath}`);

      if (!skipH1Rename) {
        try {
          const h1Title = extractFirstH1(content);
          if (h1Title) {
            const currentBase = path.basename(targetPath);
            const targetBase = computeTargetFilename(currentBase, h1Title);
            if (targetBase && targetBase.toLowerCase() !== currentBase.toLowerCase()) {
              const renamedFullPath = path.join(path.dirname(targetPath), targetBase);
              if (isPathInsideDocs(renamedFullPath) && !fs.existsSync(renamedFullPath)) {
                fs.renameSync(targetPath, renamedFullPath);
                const newRelPath = path.relative(DOCS_DIR, renamedFullPath).replace(/\\/g, '/');
                console.log(`[Wiki API] Zsynchronizowano nazwę pliku z H1: ${sanitizedRelPath} -> ${newRelPath}`);
                sanitizedRelPath = newRelPath;
              }
            }
          }
        } catch (renameErr) {
          console.warn('[Wiki API H1 Rename Warning]', renameErr.message);
        }
      }

      try {
        await rebuildWiki();
        rebuildSearchCache();
      } catch (err) {
        console.error('[Wiki API Rebuild Error]', err);
      } finally {
        isApiSaving = false;
      }

      return sendJson(200, {
        success: true,
        message: 'Strona została pomyślnie zapisana.',
        relPath: sanitizedRelPath,
        url: sanitizedRelPath.replace(/\.md$/, '.html')
      });
    }

    if (normPath === '/api/document-history' && req.method === 'GET') {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const rawRelPath = urlObj.searchParams.get('relPath');
      if (!rawRelPath) {
        return sendJson(400, { error: 'Wymagany parametr relPath' });
      }

      let decodedPath = decodeURIComponent(rawRelPath);
      let sanitizedRelPath = decodedPath.replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      sanitizedRelPath = sanitizedRelPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const docHistoryDir = path.resolve(HISTORY_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(docHistoryDir, HISTORY_DIR)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku' });
      }

      if (!fs.existsSync(docHistoryDir)) {
        return sendJson(200, { success: true, relPath: sanitizedRelPath, maxVersions: MAX_DOCUMENT_VERSIONS, versions: [] });
      }

      try {
        const files = fs.readdirSync(docHistoryDir)
          .filter(f => /^version_\d+\.md$/.test(f));

        const versions = [];
        for (const f of files) {
          const filePath = path.join(docHistoryDir, f);
          const stat = fs.statSync(filePath);
          const tsMatch = f.match(/^version_(\d+)\.md$/);
          const timestamp = tsMatch ? parseInt(tsMatch[1], 10) : stat.mtimeMs;
          const dateObj = new Date(timestamp);
          versions.push({
            id: f,
            timestamp,
            date: dateObj.toISOString(),
            formattedDate: dateObj.toLocaleString('pl-PL'),
            size: stat.size
          });
        }

        versions.sort((a, b) => b.timestamp - a.timestamp);

        return sendJson(200, {
          success: true,
          relPath: sanitizedRelPath,
          maxVersions: MAX_DOCUMENT_VERSIONS,
          versions
        });
      } catch (err) {
        return sendJson(500, { error: 'Błąd odczytu historii dokumentu: ' + err.message });
      }
    }

    if (normPath === '/api/document-version' && req.method === 'GET') {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const rawRelPath = urlObj.searchParams.get('relPath');
      const versionId = urlObj.searchParams.get('versionId');

      if (!rawRelPath || !versionId) {
        return sendJson(400, { error: 'Wymagane parametry relPath i versionId' });
      }

      if (!/^version_\d+\.md$/.test(versionId)) {
        return sendJson(400, { error: 'Nieprawidłowy identyfikator wersji' });
      }

      let decodedPath = decodeURIComponent(rawRelPath);
      let sanitizedRelPath = decodedPath.replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      sanitizedRelPath = sanitizedRelPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const docHistoryDir = path.resolve(HISTORY_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(docHistoryDir, HISTORY_DIR)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku' });
      }

      const versionFilePath = path.resolve(docHistoryDir, versionId);
      if (!isPathInsideDocs(versionFilePath, docHistoryDir) || !fs.existsSync(versionFilePath)) {
        return sendJson(404, { error: 'Wskazana wersja archiwalna nie istnieje' });
      }

      try {
        const content = fs.readFileSync(versionFilePath, 'utf8');
        const stat = fs.statSync(versionFilePath);
        const tsMatch = versionId.match(/^version_(\d+)\.md$/);
        const timestamp = tsMatch ? parseInt(tsMatch[1], 10) : stat.mtimeMs;

        return sendJson(200, {
          success: true,
          relPath: sanitizedRelPath,
          versionId,
          timestamp,
          formattedDate: new Date(timestamp).toLocaleString('pl-PL'),
          size: stat.size,
          content
        });
      } catch (err) {
        return sendJson(500, { error: 'Błąd odczytu wersji archiwalnej: ' + err.message });
      }
    }

    if (normPath === '/api/document-restore' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath, versionId } = body;

      if (!relPath || !versionId) {
        return sendJson(400, { error: 'Wymagane parametry: relPath i versionId' });
      }

      if (!/^version_\d+\.md$/.test(versionId)) {
        return sendJson(400, { error: 'Nieprawidłowy identyfikator wersji' });
      }

      let decodedPath = decodeURIComponent(relPath);
      let sanitizedRelPath = decodedPath.replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      sanitizedRelPath = sanitizedRelPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const docHistoryDir = path.resolve(HISTORY_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(docHistoryDir, HISTORY_DIR)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku' });
      }

      const versionFilePath = path.resolve(docHistoryDir, versionId);
      if (!isPathInsideDocs(versionFilePath, docHistoryDir) || !fs.existsSync(versionFilePath)) {
        return sendJson(404, { error: 'Wskazana wersja archiwalna nie istnieje' });
      }

      const targetPath = path.resolve(DOCS_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(targetPath)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku docelowego' });
      }

      try {
        const restoredContent = fs.readFileSync(versionFilePath, 'utf8');

        // Archiwizuj bieżący stan przed przywróceniem
        if (fs.existsSync(targetPath)) {
          const currentContent = fs.readFileSync(targetPath, 'utf8');
          if (currentContent !== restoredContent) {
            archiveDocumentVersion(sanitizedRelPath, currentContent);
          }
        }

        isApiSaving = true;
        atomicWriteFile(targetPath, restoredContent, 'utf8');
        try {
          await rebuildWiki();
          rebuildSearchCache();
        } finally {
          isApiSaving = false;
        }

        return sendJson(200, {
          success: true,
          message: 'Pomyślnie przywrócono wybraną wersję dokumentu.',
          relPath: sanitizedRelPath,
          content: restoredContent
        });
      } catch (err) {
        isApiSaving = false;
        return sendJson(500, { error: 'Błąd przywracania wersji: ' + err.message });
      }
    }

    if (normPath === '/api/move-page' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { sourceRelPath, targetCategoryRel, targetFilename } = body;

      if (!sourceRelPath || !targetCategoryRel || !targetFilename) {
        return sendJson(400, { error: 'Wymagane parametry: sourceRelPath, targetCategoryRel i targetFilename' });
      }

      const decodedSource = decodeURIComponent(sourceRelPath);
      const sourcePath = path.resolve(DOCS_DIR, decodedSource);
      if (!isPathInsideDocs(sourcePath) || !fs.existsSync(sourcePath)) {
        return sendJson(404, { error: 'Plik źródłowy nie istnieje lub ścieżka jest nieprawidłowa' });
      }

      const decodedTargetCat = decodeURIComponent(targetCategoryRel);
      const decodedTargetFile = decodeURIComponent(targetFilename);

      let sanitizedFile = decodedTargetFile.trim().replace(/[<>:"|?*\x00]/g, '_');
      if (sanitizedFile === '..' || sanitizedFile === '.') sanitizedFile = 'file.md';
      if (!sanitizedFile.endsWith('.md')) sanitizedFile += '.md';

      let sanitizedCat = decodedTargetCat.replace(/\\/g, '/');
      sanitizedCat = sanitizedCat.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedCat = sanitizedCat.split('/').map(part => part === '..' ? '__' : part).join('/');

      const targetPath = path.resolve(DOCS_DIR, sanitizedCat, sanitizedFile);
      if (!isPathInsideDocs(targetPath)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka docelowa' });
      }

      if (sourcePath !== targetPath && fs.existsSync(targetPath)) {
        return sendJson(409, { error: 'Plik o podanej nazwie już istnieje w docelowej lokalizacji' });
      }

      const targetDir = path.dirname(targetPath);
      if (!fs.existsSync(targetDir)) {
        try {
          fs.mkdirSync(targetDir, { recursive: true });
        } catch (err) {
          if (err.code === 'EACCES') {
            console.error('[Wiki API] EACCES move-page: sudo chown -R 1000:1000 docs data public/images && sudo chmod -R 775 docs data public/images');
            return sendJson(500, { error: 'Błąd uprawnień zapisu pliku. Sprawdź uprawnienia katalogów na serwerze.' });
          }
          throw err;
        }
      }

      isApiSaving = true;
      fs.renameSync(sourcePath, targetPath);
      console.log(`[Wiki API] Przeniesiono plik z: ${sourceRelPath} do: ${path.relative(DOCS_DIR, targetPath)}`);

      const sourceDir = path.dirname(sourcePath);
      if (sourceDir !== DOCS_DIR && fs.existsSync(sourceDir)) {
        const remaining = fs.readdirSync(sourceDir);
        if (remaining.length === 0) {
          try {
            fs.rmdirSync(sourceDir);
            console.log(`[Wiki API] Usunięto pusty podkatalog źródłowy: ${sourceDir}`);
          } catch (e) {
            console.warn('Nie udało się usunąć pustego katalogu:', e.message);
          }
        }
      }

      const finalRelPath = path.relative(DOCS_DIR, targetPath).replace(/\\/g, '/');
      syncSidebarOrderOnChange({ oldRel: sourceRelPath, newRel: finalRelPath, isDirectory: false });

      const buildResult = await rebuildWiki();
      rebuildSearchCache();
      setTimeout(() => { isApiSaving = false; }, 1500);

      return sendJson(200, {
        success: true,
        message: 'Artykuł został pomyślnie przeniesiony.',
        relPath: finalRelPath
      });
    }

    // Endpointy dla RSS [dodane]
    if (normPath === '/api/rss-feeds') {
      if (req.method === 'GET') {
        const data = fs.readFileSync(RSS_FEEDS_FILE, 'utf8');
        return sendJson(200, JSON.parse(data));
      }
      if (req.method === 'POST') {
        const body = await getBody();
        if (!body.feeds || !Array.isArray(body.feeds)) {
          return sendJson(400, { error: 'Nieprawidłowy format danych. Oczekiwano tablicy feeds.' });
        }
        for (const f of body.feeds) {
          if (f && f.url && !validateExternalHttpUrl(f.url).ok) {
            return sendJson(400, { error: "Niedozwolony adres URL w feedzie RSS (ochrona SSRF)." });
          }
        }
        atomicWriteFile(RSS_FEEDS_FILE, JSON.stringify({ feeds: body.feeds }, null, 2), 'utf8');
        return sendJson(200, { success: true, message: 'Konfiguracja feedów RSS została zapisana.' });
      }
    }

    if (normPath === '/api/rss-articles' && req.method === 'GET') {
      const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
      const feedId = parsedUrl.searchParams.get('feedId');
      
      const feedsData = JSON.parse(fs.readFileSync(RSS_FEEDS_FILE, 'utf8'));
      const feeds = feedsData.feeds || [];

      if (feedId === 'all') {
        // Pobierz artykuły ze wszystkich aktywnych feedów
        const activeFeeds = feeds.filter(f => f.enabled);
        const allArticles = [];
        
        for (const feed of activeFeeds) {
          try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 6000); // 6s timeout
            
            if (!validateExternalHttpUrl(feed.url).ok) { clearTimeout(timeoutId); continue; }
            const response = await fetch(feed.url, { redirect: "error", signal: controller.signal });
            clearTimeout(timeoutId);
            
            if (response.ok) {
              const xmlText = await response.text();
              const articles = parseRssFeed(xmlText);
              // Oznacz artykuły z którego feeda pochodzą
              articles.forEach(art => {
                art.feedName = feed.name;
                art.feedId = feed.id;
              });
              allArticles.push(...articles);
            }
          } catch (e) {
            console.warn(`[RSS Engine] Błąd pobierania feeda ${feed.name}:`, e.message);
          }
        }
        
        // Zwróć zmergowane artykuły
        return sendJson(200, { articles: allArticles });
      } else {
        const feed = feeds.find(f => f.id === feedId);
        if (!feed) {
          return sendJson(404, { error: 'Nie odnaleziono zadanego feeda RSS' });
        }

        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 6000);
          if (!validateExternalHttpUrl(feed.url).ok) { clearTimeout(timeoutId); return sendJson(403, { error: "Niedozwolony URL feeda RSS (ochrona SSRF)." }); }
          const response = await fetch(feed.url, { redirect: "error", signal: controller.signal });
          clearTimeout(timeoutId);

          if (!response.ok) {
            return sendJson(500, { error: 'Błąd serwera źródłowego feeda RSS.' });
          }

          const xmlText = await response.text();
          const articles = parseRssFeed(xmlText);
          articles.forEach(art => {
            art.feedName = feed.name;
            art.feedId = feed.id;
          });
          return sendJson(200, { articles });
        } catch (e) {
          console.error('[RSS Engine] Błąd pobierania feeda:', e);
          return sendJson(500, { error: 'Nie udało się pobrać feeda RSS.' });
        }
      }
    }

    // ================= SILNIK TRANSLACJI NA ŻYWO (LIVE TRANSLATION) ================= //
    if (normPath === '/api/translate-live' && req.method === 'POST') {
      try {
        const body = await getBody();
        const { text, texts, items, targetLang = 'pl', sourceLang = 'en' } = body || {};

        if (typeof text === 'string') {
          if (text.length > 5000) return sendJson(400, { error: 'Tekst przekracza dopuszczalny limit 5000 znaków.' });
          const translation = await translateLiveText(text, targetLang, sourceLang);
          return sendJson(200, { success: true, translation });
        }

        if (Array.isArray(texts)) {
          if (texts.length > 50) return sendJson(400, { error: 'Maksymalnie 50 tekstów na pojedyncze zapytanie wsadowe.' });
          const translations = await Promise.all(texts.map(t => translateLiveText(String(t), targetLang, sourceLang)));
          return sendJson(200, { success: true, translations });
        }

        if (Array.isArray(items)) {
          if (items.length > 50) return sendJson(400, { error: 'Maksymalnie 50 elementów na pojedyncze zapytanie wsadowe.' });
          const translatedItems = await batchTranslateLive(items, targetLang, sourceLang);
          return sendJson(200, { success: true, items: translatedItems });
        }

        return sendJson(400, { error: 'Wymagany parametr text, texts lub items.' });
      } catch (err) {
        console.error('[Translate API Error]', err);
        return sendJson(500, { error: 'Błąd podczas przetwarzania translacji na żywo.' });
      }
    }

    // ================= RADAR PODATNOŚCI CVE ================= //
    if (normPath === '/api/cve-feed' && req.method === 'GET') {
      try {
        const feed = await fetchCveFeed(false);
        const watchlist = getCveWatchlist();
        return sendJson(200, { success: true, ...feed, watchlist });
      } catch (err) {
        console.error('[CVE API Error]', err);
        return sendJson(500, { error: 'Nie udało się załadować bazy podatności CVE.' });
      }
    }

    if (normPath === '/api/cve-refresh' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      try {
        const feed = await fetchCveFeed(true);
        const watchlist = getCveWatchlist();
        return sendJson(200, { success: true, message: 'Baza podatności CISA KEV została pomyślnie zaktualizowana.', ...feed, watchlist });
      } catch (err) {
        console.error('[CVE API Refresh Error]', err);
        return sendJson(500, { error: 'Błąd podczas odświeżania bazy CVE ze źródła CISA.' });
      }
    }

    if (normPath === '/api/cve-lookup' && req.method === 'GET') {
      const urlObj = new URL(req.url, 'http://localhost');
      const query = (urlObj.searchParams.get('cveId') || urlObj.searchParams.get('q') || '').trim();
      if (!query) {
        return sendJson(400, { error: 'Wymagany parametr cveId lub q' });
      }

      try {
        const result = await lookupCveGlobal(query);
        if (!result || !result.success) {
          return sendJson(404, { error: result?.error || `Nie znaleziono podatności ${query} w globalnych rejestrach CVE.` });
        }
        return sendJson(200, result);
      } catch (err) {
        return sendJson(500, { error: `Błąd podczas odpytywania bazy globalnej: ${err.message}` });
      }
    }

    if (normPath === '/api/cve-watchlist') {
      if (req.method === 'GET') {
        const watchlist = getCveWatchlist();
        return sendJson(200, { success: true, watchlist });
      }
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const updated = saveCveWatchlist(body);
        return sendJson(200, { success: true, watchlist: updated });
      }
    }

    if (normPath === '/api/cve-status' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { cveId, status, notes } = body;
      if (!cveId) return sendJson(400, { error: 'Wymagany parametr cveId' });
      try {
        const resData = setCveAuditStatus(cveId, status, notes);
        return sendJson(200, { success: true, status: resData });
      } catch (err) {
        return sendJson(400, { error: err.message });
      }
    }

    if (normPath === '/api/cve-to-kanban' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { cveId, vendor, product, title, description, score, severity, requiredAction, nvdUrl } = body;
      if (!cveId) return sendJson(400, { error: 'Wymagany parametr cveId' });

      try {
        const kanbanFile = path.join(DATA_DIR, 'kanban_data.json');
        let kanbanData = { tasks: [] };
        if (fs.existsSync(kanbanFile)) {
          try {
            kanbanData = JSON.parse(fs.readFileSync(kanbanFile, 'utf8'));
            if (!Array.isArray(kanbanData.tasks)) kanbanData.tasks = [];
          } catch (e) {
            kanbanData = { tasks: [] };
          }
        }

        const taskTitle = `[${cveId}] Mitygacja ${vendor ? vendor + ' ' : ''}${product || ''}`.trim();
        const taskPriority = severity === 'CRITICAL' ? 'critical' : (severity === 'HIGH' ? 'high' : 'medium');
        const taskDesc = `Podatność: ${cveId}\nProdukt: ${vendor || '-'} ${product || ''}\nKrytyczność: ${severity || 'HIGH'} (CVSS: ${score || '-'})\nWymagane działanie: ${requiredAction || 'Aktualizacja oprogramowania'}\nSzczegóły NVD: ${nvdUrl || 'https://nvd.nist.gov/vuln/detail/' + cveId}\n\nOpis techniczny:\n${description || title || ''}`;

        const newTask = {
          id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: taskTitle,
          description: taskDesc,
          priority: taskPriority,
          status: 'todo',
          subtasks: [
            { id: `sub_${Date.now()}_1`, text: 'Weryfikacja występowania podatności w środowisku', done: false },
            { id: `sub_${Date.now()}_2`, text: 'Wykonanie backupu i zastosowanie poprawki / patcha', done: false },
            { id: `sub_${Date.now()}_3`, text: 'Testy weryfikacyjne i wdrożenie produkcyjne', done: false }
          ],
          createdAt: new Date().toISOString()
        };

        kanbanData.tasks.unshift(newTask);
        atomicWriteFile(kanbanFile, JSON.stringify(kanbanData, null, 2), 'utf8');

        // Automatyczne ustawienie statusu audytu w watchlist na in_progress
        setCveAuditStatus(cveId, 'in_progress', `Utworzono zadanie w Kanbanie: ${newTask.title}`);

        return sendJson(200, { success: true, taskId: newTask.id, message: `Utworzono zadanie w Kanbanie dla ${cveId}.` });
      } catch (err) {
        console.error('[CVE to Kanban Error]', err);
        return sendJson(500, { error: `Błąd podczas tworzenia zadania w Kanban: ${err.message}` });
      }
    }

    // ================= EWIDENCJA NADGODZIN ================= //
    if (normPath === '/api/overtime') {
      if (req.method === 'GET') {
        const data = getOvertimeData();
        return sendJson(200, {
          success: true,
          entries: data.entries,
          stats: calculateOvertimeStats(data.entries)
        });
      }

      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { date, startTime, endTime, hours, description } = body;

        const parsedHours = Math.round((parseFloat(hours) || 0) * 100) / 100;
        if (parsedHours <= 0) {
          return sendJson(400, { error: 'Ilość godzin musi być większa od 0.' });
        }

        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        const finalDate = (date && dateRegex.test(date))
          ? date
          : new Date().toISOString().split('T')[0];

        const newEntry = {
          id: `ovt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          date: finalDate,
          startTime: String(startTime || '').trim(),
          endTime: String(endTime || '').trim(),
          hours: parsedHours,
          description: String(description || '').trim().slice(0, 500),
          isTaken: false,
          createdAt: new Date().toISOString()
        };

        const data = getOvertimeData();
        data.entries.unshift(newEntry);
        data.entries.sort((a, b) => new Date(b.date) - new Date(a.date));
        saveOvertimeData(data);

        return sendJson(200, {
          success: true,
          entry: newEntry,
          entries: data.entries,
          stats: calculateOvertimeStats(data.entries)
        });
      }

      if (req.method === 'DELETE') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id } = body;
        if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

        const data = getOvertimeData();
        data.entries = data.entries.filter(e => e.id !== id);
        saveOvertimeData(data);

        return sendJson(200, {
          success: true,
          entries: data.entries,
          stats: calculateOvertimeStats(data.entries)
        });
      }
    }

    if (normPath === '/api/overtime-toggle' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { id, isTaken } = body;
      if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

      const data = getOvertimeData();
      const target = data.entries.find(e => e.id === id);
      if (!target) {
        return sendJson(404, { error: 'Nie znaleziono wpisu o podanym id' });
      }

      target.isTaken = Boolean(isTaken);
      target.updatedAt = new Date().toISOString();
      saveOvertimeData(data);

      return sendJson(200, {
        success: true,
        entry: target,
        entries: data.entries,
        stats: calculateOvertimeStats(data.entries)
      });
    }

    // ================= ROZLICZANIE PROJEKTÓW MPK ================= //
    if (normPath === '/api/mpk') {
      if (req.method === 'GET') {
        const data = getMpkData();
        return sendJson(200, {
          success: true,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }
    }

    if (normPath === '/api/mpk/project') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id, name, code, allocatedHours } = body;

        const pName = String(name || '').trim().slice(0, 150);
        if (!pName) {
          return sendJson(400, { error: 'Nazwa projektu jest wymagana.' });
        }

        const parsedHours = Math.round((parseFloat(allocatedHours) || 0) * 100) / 100;
        if (parsedHours <= 0) {
          return sendJson(400, { error: 'Pula godzin projektu musi być większa od 0.' });
        }

        const data = getMpkData();
        let project = id ? data.projects.find(p => p.id === id) : null;
        if (project) {
          project.name = pName;
          project.code = String(code || '').trim().slice(0, 50);
          project.allocatedHours = parsedHours;
          project.updatedAt = new Date().toISOString();
        } else {
          project = {
            id: `mpk_proj_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            name: pName,
            code: String(code || '').trim().slice(0, 50),
            allocatedHours: parsedHours,
            active: true,
            createdAt: new Date().toISOString()
          };
          data.projects.push(project);
        }

        saveMpkData(data);
        return sendJson(200, {
          success: true,
          project,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }

      if (req.method === 'DELETE') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id } = body;
        if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

        const data = getMpkData();
        data.projects = data.projects.filter(p => p.id !== id);
        data.entries = data.entries.filter(e => e.projectId !== id);
        saveMpkData(data);

        return sendJson(200, {
          success: true,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }
    }

    if (normPath === '/api/mpk/reorder') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { projectIds } = body;
        if (!Array.isArray(projectIds)) {
          return sendJson(400, { error: 'Wymagana tablica identyfikatorów projektów projectIds.' });
        }

        const data = getMpkData();
        const pMap = new Map(data.projects.map(p => [p.id, p]));
        const reordered = [];
        for (const id of projectIds) {
          if (pMap.has(id)) {
            reordered.push(pMap.get(id));
            pMap.delete(id);
          }
        }
        for (const remaining of pMap.values()) {
          reordered.push(remaining);
        }
        data.projects = reordered;
        saveMpkData(data);

        return sendJson(200, {
          success: true,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }
    }

    if (normPath === '/api/mpk/entry') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id, projectId, date, hours, description } = body;

        const data = getMpkData();
        let entry = id ? data.entries.find(e => e.id === id) : null;

        if (!entry && !projectId) {
          return sendJson(400, { error: 'Wymagany identyfikator projektu (projectId).' });
        }

        const parsedHours = Math.round((parseFloat(hours) || 0) * 100) / 100;
        if (parsedHours <= 0) {
          return sendJson(400, { error: 'Ilość godzin musi być większa od 0.' });
        }

        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        const finalDate = (date && dateRegex.test(date))
          ? date
          : new Date().toISOString().split('T')[0];

        if (entry) {
          entry.date = finalDate;
          entry.hours = parsedHours;
          entry.description = String(description || '').trim().slice(0, 500);
          if (projectId) entry.projectId = projectId;
          entry.updatedAt = new Date().toISOString();
        } else {
          entry = {
            id: `mpk_ent_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            projectId,
            date: finalDate,
            hours: parsedHours,
            description: String(description || '').trim().slice(0, 500),
            isReported: false,
            createdAt: new Date().toISOString()
          };
          data.entries.unshift(entry);
        }

        data.entries.sort((a, b) => new Date(b.date) - new Date(a.date));
        saveMpkData(data);

        return sendJson(200, {
          success: true,
          entry,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }

      if (req.method === 'DELETE') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id } = body;
        if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

        const data = getMpkData();
        data.entries = data.entries.filter(e => e.id !== id);
        saveMpkData(data);

        return sendJson(200, {
          success: true,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }
    }

    if (normPath === '/api/mpk/toggle' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { id, isReported } = body;
      if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

      const data = getMpkData();
      const target = data.entries.find(e => e.id === id);
      if (!target) {
        return sendJson(404, { error: 'Nie znaleziono wpisu o podanym id' });
      }

      target.isReported = (typeof isReported === 'boolean') ? isReported : !target.isReported;
      target.updatedAt = new Date().toISOString();
      saveMpkData(data);

      return sendJson(200, {
        success: true,
        entry: target,
        projects: data.projects,
        entries: data.entries,
        stats: calculateMpkStats(data.projects, data.entries)
      });
    }

    // ================= INWENTARYZACJA SPRZĘTU (HOMELAB ASSET MANAGEMENT) ================= //
    if (normPath === '/api/inventory') {
      if (req.method === 'GET') {
        const items = getInventoryData();
        return sendJson(200, {
          success: true,
          items,
          stats: calculateInventoryStats(items)
        });
      }
    }

    if (normPath === '/api/inventory/item') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id, name, category, subcategory, capacity, specs, serialNumber, location, status, assignedHost, images, notes, createdAt } = body;

        const itemName = String(name || '').trim().slice(0, 200);
        if (!itemName) {
          return sendJson(400, { error: 'Nazwa podzespołu / sprzętu jest wymagana.' });
        }

        const validStatuses = ['wolny', 'w_uzyciu', 'do_testow', 'zarezerwowany', 'uszkodzony'];
        const itemStatus = validStatuses.includes(status) ? status : 'wolny';

        const sanitizedImages = Array.isArray(images)
          ? images.filter(img => typeof img === 'string' && img.startsWith('/public/images/')).slice(0, 20)
          : [];

        const items = getInventoryData();
        let item = id ? items.find(i => i.id === id) : null;
        const now = Date.now();
        let itemCreatedAt = now;
        if (createdAt) {
          const parsed = typeof createdAt === 'number' ? createdAt : new Date(createdAt).getTime();
          if (!isNaN(parsed) && parsed > 0) itemCreatedAt = parsed;
        }

        if (item) {
          item.name = itemName;
          item.category = String(category || 'inne').trim().toLowerCase().slice(0, 50);
          item.subcategory = String(subcategory || '').trim().slice(0, 50);
          item.capacity = String(capacity || '').trim().slice(0, 50);
          item.specs = (typeof specs === 'object' && specs !== null) ? specs : { details: String(specs || '').trim().slice(0, 500) };
          item.serialNumber = String(serialNumber || '').trim().slice(0, 100);
          item.location = String(location || 'Nieokreślona').trim().slice(0, 150);
          item.status = itemStatus;
          item.assignedHost = String(assignedHost || '').trim().slice(0, 150);
          item.images = sanitizedImages;
          item.notes = String(notes || '').trim().slice(0, 2000);
          if (createdAt) {
            item.createdAt = itemCreatedAt;
          }
          item.updatedAt = now;
        } else {
          item = {
            id: `inv_${now}_${crypto.randomBytes(3).toString('hex')}`,
            name: itemName,
            category: String(category || 'inne').trim().toLowerCase().slice(0, 50),
            subcategory: String(subcategory || '').trim().slice(0, 50),
            capacity: String(capacity || '').trim().slice(0, 50),
            specs: (typeof specs === 'object' && specs !== null) ? specs : { details: String(specs || '').trim().slice(0, 500) },
            serialNumber: String(serialNumber || '').trim().slice(0, 100),
            location: String(location || 'Nieokreślona').trim().slice(0, 150),
            status: itemStatus,
            assignedHost: String(assignedHost || '').trim().slice(0, 150),
            images: sanitizedImages,
            notes: String(notes || '').trim().slice(0, 2000),
            createdAt: itemCreatedAt,
            updatedAt: now
          };
          items.unshift(item);
        }

        saveInventoryData(items);
        return sendJson(200, {
          success: true,
          item,
          items,
          stats: calculateInventoryStats(items)
        });
      }

      if (req.method === 'DELETE') {
        if (!checkMutatingRateLimit(req, res)) return;
        const urlObj = new URL(req.url, 'http://localhost');
        let id = urlObj.searchParams.get('id');
        if (!id) {
          const body = await getBody();
          id = body?.id;
        }

        if (!id) {
          return sendJson(400, { error: 'Wymagany parametr id pozycji' });
        }

        let items = getInventoryData();
        const initialLen = items.length;
        items = items.filter(i => i.id !== id);

        if (items.length === initialLen) {
          return sendJson(404, { error: 'Nie znaleziono pozycji o podanym id' });
        }

        saveInventoryData(items);
        return sendJson(200, {
          success: true,
          deletedId: id,
          items,
          stats: calculateInventoryStats(items)
        });
      }
    }

    if (normPath === '/api/inventory/bulk') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const rawItems = Array.isArray(body?.items) ? body.items : null;
        if (!rawItems || rawItems.length === 0) {
          return sendJson(400, { error: 'Wymagana tablica items zawierająca co najmniej 1 pozycję' });
        }

        if (rawItems.length > 500) {
          return sendJson(400, { error: 'Maksymalna liczba pozycji w jednym imporcie wynosi 500' });
        }

        const validStatuses = ['wolny', 'w_uzyciu', 'do_testow', 'zarezerwowany', 'uszkodzony'];
        const items = getInventoryData();
        const now = Date.now();
        const added = [];

        for (let i = 0; i < rawItems.length; i++) {
          const raw = rawItems[i];
          if (!raw || typeof raw !== 'object') continue;
          const itemName = String(raw.name || '').trim().slice(0, 200);
          if (!itemName) continue;

          const itemStatus = validStatuses.includes(raw.status) ? raw.status : 'wolny';
          let itemCreatedAt = now;
          if (raw.createdAt) {
            const parsed = typeof raw.createdAt === 'number' ? raw.createdAt : new Date(raw.createdAt).getTime();
            if (!isNaN(parsed) && parsed > 0) itemCreatedAt = parsed;
          }

          const newItem = {
            id: `inv_${now}_${crypto.randomBytes(3).toString('hex')}_${i}`,
            name: itemName,
            category: String(raw.category || 'inne').trim().toLowerCase().slice(0, 50),
            subcategory: String(raw.subcategory || '').trim().slice(0, 50),
            capacity: String(raw.capacity || '').trim().slice(0, 50),
            specs: (typeof raw.specs === 'object' && raw.specs !== null) ? raw.specs : { details: String(raw.specs || '').trim().slice(0, 500) },
            serialNumber: String(raw.serialNumber || '').trim().slice(0, 100),
            location: String(raw.location || 'Magazyn').trim().slice(0, 150),
            status: itemStatus,
            assignedHost: String(raw.assignedHost || '').trim().slice(0, 150),
            images: [],
            notes: String(raw.notes || '').trim().slice(0, 2000),
            createdAt: itemCreatedAt,
            updatedAt: now
          };

          items.unshift(newItem);
          added.push(newItem);
        }

        if (added.length === 0) {
          return sendJson(400, { error: 'Żadna z przesłanych pozycji nie zawierała poprawnej nazwy' });
        }

        saveInventoryData(items);
        return sendJson(200, {
          success: true,
          count: added.length,
          added,
          items,
          stats: calculateInventoryStats(items)
        });
      }
    }

    if (normPath === '/api/inventory/upload-image' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { filename, base64Data } = body;

      if (!filename || !base64Data) {
        return sendJson(400, { error: 'Wymagane parametry: filename i base64Data' });
      }

      const allowedExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
      const ext = (path.extname(filename) || '.jpg').toLowerCase();
      if (!allowedExts.includes(ext)) {
        return sendJson(400, { error: 'Niedozwolone rozszerzenie pliku obrazu. Dozwolone: png, jpg, jpeg, gif, webp' });
      }

      const pureBase64 = base64Data.replace(/^data:image\/[^;]+;base64,/, '').replace(/\s/g, '');
      const imageBuffer = Buffer.from(pureBase64, 'base64');

      if (imageBuffer.length > 10 * 1024 * 1024) {
        return sendJson(400, { error: 'Rozmiar pliku przekracza dopuszczalny limit 10MB' });
      }

      // Weryfikacja sygnatury binarnej (Magic Bytes)
      const isPng = imageBuffer.length >= 8 && imageBuffer[0] === 0x89 && imageBuffer[1] === 0x50 && imageBuffer[2] === 0x4e && imageBuffer[3] === 0x47;
      const isJpg = imageBuffer.length >= 3 && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff;
      const isGif = imageBuffer.length >= 6 && imageBuffer[0] === 0x47 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x38;
      const isWebp = imageBuffer.length >= 12 && imageBuffer[0] === 0x52 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x46 && imageBuffer[8] === 0x57 && imageBuffer[9] === 0x45 && imageBuffer[10] === 0x42 && imageBuffer[11] === 0x50;

      const isValidSignature = (ext === '.png' && isPng) || ((ext === '.jpg' || ext === '.jpeg') && isJpg) || (ext === '.gif' && isGif) || (ext === '.webp' && isWebp);
      if (!isValidSignature) {
        return sendJson(400, { error: 'Plik nie jest prawidłowym obrazem (niezgodna sygnatura binarna).' });
      }

      if (!fs.existsSync(INVENTORY_IMAGES_DIR)) {
        try { fs.mkdirSync(INVENTORY_IMAGES_DIR, { recursive: true }); } catch (e) {}
      }

      const cleanName = path.basename(filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);
      const uniqueFilename = `inv_${Date.now()}_${cleanName}${ext}`;
      const targetPath = path.join(INVENTORY_IMAGES_DIR, uniqueFilename);

      try {
        fs.writeFileSync(targetPath, imageBuffer);
      } catch (err) {
        if (err.code === 'EACCES') {
          console.error('[Wiki API] EACCES inventory upload: sudo chown -R 1000:1000 public/images && sudo chmod -R 775 public/images');
          return sendJson(500, { error: 'Błąd uprawnień zapisu pliku obrazu na serwerze.' });
        }
        console.error('[Wiki API] Błąd zapisu zdjęcia inwentarza:', err);
        return sendJson(500, { error: 'Błąd zapisu pliku obrazu na serwerze.' });
      }

      const publicUrl = `/public/images/inventory/${uniqueFilename}`;
      return sendJson(200, {
        success: true,
        filename: uniqueFilename,
        url: publicUrl,
        imageUrl: publicUrl
      });
    }

    if (normPath === '/api/create-backup' && req.method === 'POST') {
      const backupRes = executeBackupJob(true);
      if (backupRes && backupRes.success) {
        return sendJson(200, { success: true, message: `Utworzono kopię zapasową: ${backupRes.filename}`, backup: backupRes });
      } else {
        const errorMsg = backupRes?.error || 'Nie można utworzyć kopii zapasowej.';
        return sendJson(500, { success: false, error: errorMsg });
      }
    }

    if (normPath === '/api/export-wiki-zip' && req.method === 'GET') {
      try {
        const zipRes = exportWikiZip();
        if (!zipRes || !zipRes.success || !fs.existsSync(zipRes.path)) {
          return sendJson(500, { error: 'Nie udało się wygenerować archiwum kopii zapasowej ZIP.' });
        }
        const stat = fs.statSync(zipRes.path);
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${zipRes.filename}"`,
          'Content-Length': stat.size
        });
        const stream = fs.createReadStream(zipRes.path);
        stream.pipe(res);
        stream.on('close', () => {
          try { fs.unlinkSync(zipRes.path); } catch (e) {}
        });
        return;
      } catch (err) {
        console.error('[Wiki API] Błąd eksportu archiwum ZIP:', err);
        return sendJson(500, { error: `Błąd podczas eksportu archiwum ZIP: ${err.message}` });
      }
    }

    if (normPath === '/api/orphaned-images' && req.method === 'GET') {
      const data = getOrphanedImagesList();
      return sendJson(200, data);
    }

    if (normPath === '/api/delete-orphaned-images' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { filenames } = body;
      if (!Array.isArray(filenames) || filenames.length === 0) {
        return sendJson(400, { error: 'Wymagana tablica nazw/ścieżek plików do usunięcia (filenames)' });
      }

      const imagesTrashDir = path.join(IMAGES_DIR, '.trash');
      if (!fs.existsSync(imagesTrashDir)) {
        fs.mkdirSync(imagesTrashDir, { recursive: true });
      }
      const gifsTrashDir = path.join(GIFS_DIR, '.trash');
      if (!fs.existsSync(gifsTrashDir)) {
        fs.mkdirSync(gifsTrashDir, { recursive: true });
      }

      let deletedCount = 0;
      let freedBytes = 0;

      for (const rawName of filenames) {
        if (typeof rawName !== 'string') continue;
        const normalized = path.normalize(rawName.trim()).replace(/\\/g, '/');
        const sanitizedRel = normalized.replace(/^(\.\.[\/])+/g, '').replace(/^\/+/g, '');
        if (!sanitizedRel || sanitizedRel === '.' || sanitizedRel === '..' || sanitizedRel.includes('\0')) continue;

        let baseDir = IMAGES_DIR;
        let trashDir = imagesTrashDir;
        let fileRel = sanitizedRel;

        if (sanitizedRel.startsWith('gifs/')) {
          baseDir = GIFS_DIR;
          trashDir = gifsTrashDir;
          fileRel = sanitizedRel.replace(/^gifs\//, '');
        } else if (sanitizedRel.startsWith('images/')) {
          baseDir = IMAGES_DIR;
          trashDir = imagesTrashDir;
          fileRel = sanitizedRel.replace(/^images\//, '');
        } else {
          const testImg = path.resolve(IMAGES_DIR, sanitizedRel);
          if (!fs.existsSync(testImg)) {
            const testGif = path.resolve(GIFS_DIR, sanitizedRel);
            if (fs.existsSync(testGif)) {
              baseDir = GIFS_DIR;
              trashDir = gifsTrashDir;
              fileRel = sanitizedRel;
            }
          }
        }

        const filePath = path.resolve(baseDir, fileRel);
        if (!isPathInsideDocs(filePath, baseDir) || !fs.existsSync(filePath)) continue;
        if (isPathInsideDocs(filePath, trashDir)) continue;

        const stat = fs.statSync(filePath);
        freedBytes += stat.size;

        const trashDest = path.join(trashDir, fileRel);
        const trashSubdir = path.dirname(trashDest);
        if (!fs.existsSync(trashSubdir)) {
          fs.mkdirSync(trashSubdir, { recursive: true });
        }

        let finalTrashDest = trashDest;
        if (fs.existsSync(finalTrashDest)) {
          const ext = path.extname(fileRel);
          const baseNoExt = path.basename(fileRel, ext);
          finalTrashDest = path.join(trashSubdir, `${baseNoExt}_${Date.now()}${ext}`);
        }

        try {
          fs.renameSync(filePath, finalTrashDest);
          deletedCount++;
        } catch (err) {
          try {
            fs.cpSync(filePath, finalTrashDest);
            fs.unlinkSync(filePath);
            deletedCount++;
          } catch (e) {
            console.error('[Wiki API] Błąd zabezpieczania osieroconego pliku w koszu:', e);
          }
        }
      }

      return sendJson(200, {
        success: true,
        message: `Przeniesiono do kosza (.trash) ${deletedCount} plików (odzyskane: ${(freedBytes / 1024 / 1024).toFixed(2)} MB).`,
        deletedCount,
        freedBytes
      });
    }

    if (normPath === '/api/sync-filenames-preview' && req.method === 'GET') {
      try {
        const allItems = analyzeDocsFilenames(DOCS_DIR);
        const mismatches = allItems.filter(i => i.status === 'DO_ZMIANY' || i.status === 'KOLIZJA');
        return sendJson(200, {
          success: true,
          totalScanned: allItems.length,
          count: mismatches.length,
          items: mismatches
        });
      } catch (err) {
        console.error('[Wiki API] Błąd podczas audytu nazw plików:', err);
        return sendJson(500, { error: `Błąd audytu: ${err.message}` });
      }
    }

    if (normPath === '/api/sync-filenames-apply' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { items } = body;
      if (!Array.isArray(items) || items.length === 0) {
        return sendJson(400, { error: 'Wymagana tablica elementów do zsynchronizowania (items)' });
      }

      let renamedCount = 0;
      const errors = [];

      for (const item of items) {
        if (!item || typeof item.relPath !== 'string' || typeof item.targetName !== 'string') {
          continue;
        }
        const cleanRel = path.normalize(item.relPath.trim()).replace(/\\/g, '/').replace(/^\/+/, '');
        if (cleanRel.includes('..') || cleanRel.includes('\0')) {
          errors.push({ relPath: item.relPath, error: 'Nieprawidłowa ścieżka' });
          continue;
        }

        const sourcePath = path.resolve(DOCS_DIR, cleanRel);
        if (!isPathInsideDocs(sourcePath, DOCS_DIR) || !fs.existsSync(sourcePath)) {
          errors.push({ relPath: item.relPath, error: 'Plik źródłowy nie istnieje lub poza zakresem docs' });
          continue;
        }

        const rawTarget = typeof item.targetName === 'string' ? item.targetName.trim() : '';
        if (!rawTarget || rawTarget.includes('/') || rawTarget.includes('\\') || rawTarget.includes('..') || rawTarget.includes('\0')) {
          errors.push({ relPath: item.relPath, error: 'Nazwa docelowa nie może zawierać ścieżek ani separatorów katalogów' });
          continue;
        }

        const cleanTargetName = path.basename(rawTarget);
        if (!cleanTargetName.endsWith('.md')) {
          errors.push({ relPath: item.relPath, error: 'Nieprawidłowe rozszerzenie pliku docelowego (wymagane .md)' });
          continue;
        }

        const targetPath = path.join(path.dirname(sourcePath), cleanTargetName);
        if (!isPathInsideDocs(targetPath, DOCS_DIR)) {
          errors.push({ relPath: item.relPath, error: 'Próba wyjścia poza katalog docs' });
          continue;
        }

        if (fs.existsSync(targetPath) && sourcePath.toLowerCase() !== targetPath.toLowerCase()) {
          errors.push({ relPath: item.relPath, error: `Plik docelowy ${cleanTargetName} już istnieje (kolizja)` });
          continue;
        }

        try {
          fs.renameSync(sourcePath, targetPath);
          renamedCount++;
        } catch (renameErr) {
          console.error(`[Wiki API] Błąd zmiany nazwy ${sourcePath} -> ${targetPath}:`, renameErr);
          errors.push({ relPath: item.relPath, error: renameErr.message });
        }
      }

      if (renamedCount > 0) {
        try {
          generateNavigation();
        } catch (navErr) {
          console.error('[Wiki API] Błąd regeneracji nawigacji po synchronizacji nazw:', navErr);
        }
      }

      return sendJson(200, {
        success: true,
        message: `Pomyślnie zmieniono nazwy ${renamedCount} plików.`,
        renamedCount,
        errors
      });
    }

    if (normPath === '/api/sync-filenames-scheduler-status' && req.method === 'GET') {
      const status = getFilenameSyncSchedulerStatus();
      return sendJson(200, { success: true, scheduler: status });
    }

    if (normPath === '/api/sync-filenames-scheduler-run' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const result = executeFilenameSyncJob(DOCS_DIR, () => {
        rebuildWiki().then(() => rebuildSearchCache()).catch(e => console.error(e));
      });
      return sendJson(200, result);
    }

    if (normPath === '/api/trash-documents' && req.method === 'GET') {
      const rawManifest = getTrashManifest();
      const validItems = [];
      for (const item of rawManifest) {
        const itemPath = path.join(TRASH_DIR, item.trashFilename);
        if (fs.existsSync(itemPath)) {
          let size = 0;
          try {
            const stat = fs.statSync(itemPath);
            size = stat.size;
          } catch (e) {}
          validItems.push({
            ...item,
            size
          });
        }
      }
      return sendJson(200, { items: validItems });
    }

    if (normPath === '/api/restore-document' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { id } = body;
      if (!id) return sendJson(400, { error: 'Brak identyfikatora elementu (id)' });

      const manifest = getTrashManifest();
      const item = manifest.find(m => m.id === id);
      if (!item) return sendJson(404, { error: 'Element nie został odnaleziony w koszu' });

      const sourceTrashPath = path.join(TRASH_DIR, item.trashFilename);
      if (!fs.existsSync(sourceTrashPath)) {
        saveTrashManifest(manifest.filter(m => m.id !== id));
        return sendJson(404, { error: 'Fizyczny plik nie istnieje już w koszu' });
      }

      const cleanRel = (item.originalRelPath || item.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
      const targetDocsPath = path.resolve(DOCS_DIR, cleanRel);

      if (!isPathInsideDocs(targetDocsPath, DOCS_DIR) || targetDocsPath === path.resolve(DOCS_DIR) || isPathInsideDocs(targetDocsPath, TRASH_DIR)) {
        return sendJson(400, { error: 'Nieprawidłowa lub zablokowana ścieżka przywracania' });
      }

      if (fs.existsSync(targetDocsPath)) {
        return sendJson(409, { error: `Element o ścieżce "${cleanRel}" już istnieje w bazie wiedzy. Zmień jego nazwę przed przywróceniem.` });
      }

      const targetParent = path.dirname(targetDocsPath);
      if (!fs.existsSync(targetParent)) {
        fs.mkdirSync(targetParent, { recursive: true });
      }

      try {
        fs.renameSync(sourceTrashPath, targetDocsPath);
      } catch (renameErr) {
        if (item.type === 'directory') {
          fs.cpSync(sourceTrashPath, targetDocsPath, { recursive: true });
          fs.rmSync(sourceTrashPath, { recursive: true, force: true });
        } else {
          fs.copyFileSync(sourceTrashPath, targetDocsPath);
          fs.unlinkSync(sourceTrashPath);
        }
      }

      saveTrashManifest(manifest.filter(m => m.id !== id));
      await rebuildWiki();
      rebuildSearchCache();

      return sendJson(200, {
        success: true,
        message: `Pomyślnie przywrócono ${item.type === 'directory' ? 'katalog' : 'dokument'}: ${item.name}`,
        relPath: path.relative(DOCS_DIR, targetDocsPath).replace(/\\/g, '/')
      });
    }

    if (normPath === '/api/purge-trash' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { id, all } = body;

      const manifest = getTrashManifest();

      if (all === true) {
        for (const item of manifest) {
          const itemPath = path.join(TRASH_DIR, item.trashFilename);
          try {
            if (fs.existsSync(itemPath)) {
              fs.rmSync(itemPath, { recursive: true, force: true });
            }
          } catch (e) {
            console.error(`[Trash Engine] Błąd trwałego usuwania ${item.trashFilename}:`, e);
          }
        }
        if (fs.existsSync(TRASH_DIR)) {
          const leftovers = fs.readdirSync(TRASH_DIR).filter(f => f !== 'trash_manifest.json');
          for (const lf of leftovers) {
            try {
              fs.rmSync(path.join(TRASH_DIR, lf), { recursive: true, force: true });
            } catch (e) {}
          }
        }
        saveTrashManifest([]);
        return sendJson(200, { success: true, message: 'Kosz bazy wiedzy został całkowicie opróżniony.' });
      }

      if (!id) return sendJson(400, { error: 'Wymagany parametr id lub flaga all: true' });

      const item = manifest.find(m => m.id === id);
      if (item) {
        const itemPath = path.join(TRASH_DIR, item.trashFilename);
        try {
          if (fs.existsSync(itemPath)) {
            fs.rmSync(itemPath, { recursive: true, force: true });
          }
        } catch (e) {
          console.error(`[Trash Engine] Błąd trwałego usuwania ${item.trashFilename}:`, e);
        }
        saveTrashManifest(manifest.filter(m => m.id !== id));
      }

      return sendJson(200, { success: true, message: 'Element został trwale usunięty z kosza.' });
    }

    if (normPath === '/api/backups-list' && req.method === 'GET') {
      const scheduler = getBackupSchedulerStatus();
      const list = rotateBackups(scheduler.keepCount || 7);
      return sendJson(200, { backups: list, scheduler });
    }

    if (normPath === '/api/backups-download' && req.method === 'GET') {
      const filename = reqUrl.searchParams.get('filename') || '';
      if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..') || filename.includes('\0')) {
        return sendJson(400, { error: 'Nieprawidłowa nazwa pliku kopii zapasowej' });
      }
      if (!filename.endsWith('.zip') && !filename.endsWith('.tar.gz')) {
        return sendJson(400, { error: 'Niedozwolony format archiwum' });
      }
      const targetPath = path.resolve(BACKUPS_DIR, filename);
      if (!isPathInsideDocs(targetPath, BACKUPS_DIR) || !fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Archiwum kopii zapasowej nie zostało odnalezione' });
      }
      const stat = fs.statSync(targetPath);
      const isZip = filename.endsWith('.zip');
      res.writeHead(200, {
        'Content-Type': isZip ? 'application/zip' : 'application/gzip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': stat.size
      });
      const stream = fs.createReadStream(targetPath);
      stream.pipe(res);
      return;
    }

    sendJson(404, { error: 'Endpoint nie istnieje' });

  } catch (err) {
    if (err.message === 'REQUEST_TOO_LARGE') return;
    console.error('[Wiki API Exception]', err);
    sendJson(500, { error: 'Wystąpił błąd serwera. Szczegóły w logach.' });
  }
});

function rebuildSearchCache() {
  console.log('[Wiki API] Odbudowywanie in-memory search cache (asynchronicznie)...');
  const start = Date.now();
  const allFiles = [];

  function collectFiles(dir) {
    if (!fs.existsSync(dir)) return;
    const list = fs.readdirSync(dir);
    list.forEach(file => {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        if (file.startsWith('.')) return;
        collectFiles(fullPath);
      } else if (file.endsWith('.md')) {
        const relPath = path.relative(DOCS_DIR, fullPath).replace(/\\/g, '/');
        if (!relPath.includes('navigation.json')) {
          allFiles.push({ fullPath, relPath, file });
        }
      }
    });
  }

  collectFiles(DOCS_DIR);

  const newCache = [];
  let index = 0;

  function processChunk() {
    const chunkSize = 30;
    const end = Math.min(index + chunkSize, allFiles.length);
    for (let i = index; i < end; i++) {
      const item = allFiles[i];
      try {
        const content = fs.readFileSync(item.fullPath, 'utf8');
        const title = item.file.replace('.md', '').replace(/_/g, ' ');
        const tags = extractMarkdownTags(item.fullPath);
        newCache.push({
          relPath: item.relPath,
          title,
          content,
          contentLower: content.toLowerCase(),
          tags
        });
      } catch (e) {}
    }
    index = end;
    if (index < allFiles.length) {
      setImmediate(processChunk);
    } else {
      searchCache = newCache;
      console.log(`[Wiki API] Odbudowano search cache w ${Date.now() - start}ms. Łączna liczba dokumentów: ${searchCache.length}`);
    }
  }

  processChunk();
}

if (process.argv[1] && (process.argv[1].endsWith('server.mjs') || process.argv[1].endsWith('server'))) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server API KnowOps nasłuchuje na porcie ${PORT} (0.0.0.0)`);
    rebuildWiki()
      .then(() => {
        rebuildSearchCache();
      })
      .catch(e => console.error('[Wiki API Startup Build] Błąd:', e.message));

    // Inicjalizacja cyklicznego harmonogramu kopii zapasowych oraz retencji
    try {
      const perm = checkBackupsDirWritable(BACKUPS_DIR);
      if (!perm.writable) {
        console.warn(`[Wiki API Security Warning] ${perm.error}`);
      }
      initBackupScheduler();
    } catch (err) {
      console.error('[Backup Scheduler Init] Błąd:', err.message);
    }

    // Inicjalizacja cyklicznej synchronizacji nazw plików Markdown z nagłówkami H1 (2x dziennie)
    try {
      initFilenameSyncScheduler({}, DOCS_DIR, () => {
        rebuildWiki().then(() => rebuildSearchCache()).catch(e => console.error('[Wiki API Rebuild Error]', e));
      });
    } catch (err) {
      console.error('[Filename Sync Scheduler Init] Błąd:', err.message);
    }
  });
}
// Graceful Shutdown for SIGTERM / SIGINT
const gracefulShutdown = (signal) => {
  console.log(`[Wiki API] Otrzymano sygnał ${signal}. Bezpieczne zamykanie serwera...`);
  stopFilenameSyncScheduler();
  if (typeof watchDebounceTimer !== 'undefined' && watchDebounceTimer) {
    clearTimeout(watchDebounceTimer);
  }
  process.exit(0);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
