import fs from 'node:fs';
import path from 'node:path';
import {
  DOCS_DIR, TRASH_DIR, DOCS_TRASH_MANIFEST_FILE, DATA_DIR,
  OVERTIME_FILE, STATUSES_FILE, HISTORY_DIR, MAX_DOCUMENT_VERSIONS,
  MPK_FILE, INVENTORY_FILE, INVENTORY_IMAGES_DIR, IMAGES_DIR, GIFS_DIR,
  TEMPLATES_FILE, KANBAN_FILE, QUICK_NOTES_FILE, SCRATCHPAD_FILE,
  TABS_FILE, RSS_FEEDS_FILE, PLAYBOOKS_FILE, PLAYBOOK_BLOCKS_FILE
} from '../core/config.mjs';
import { isPathInsideDocs, atomicWriteFile } from '../core/security.mjs';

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
if (!fs.existsSync(IMAGES_DIR)) {
  try { fs.mkdirSync(IMAGES_DIR, { recursive: true }); } catch (e) {}
}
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

if (!fs.existsSync(SCRATCHPAD_FILE)) {
  fs.writeFileSync(SCRATCHPAD_FILE, JSON.stringify({ content: '', checklist: [] }, null, 2));
}

if (!fs.existsSync(TABS_FILE)) {
  fs.writeFileSync(TABS_FILE, JSON.stringify({ tabs: [], updatedAt: Date.now() }, null, 2));
}

// RSS Security Bulletins [dodane]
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

export { defaultTaskTemplates, defaultRssFeeds, defaultPlaybooks, defaultPlaybookBlocks };
