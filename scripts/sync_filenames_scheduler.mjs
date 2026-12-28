import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeDocsFilenames } from './sync_markdown_filenames.mjs';
import { generateNavigation } from '../build_navigation.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DOCS_DIR = path.resolve(__dirname, '../docs');
const DATA_DIR = path.resolve(__dirname, '../data');
const SCHEDULER_FILE = path.join(DATA_DIR, 'filename_sync_scheduler.json');

function isPathInsideDocs(targetPath, docsDir = DOCS_DIR) {
  const rel = path.relative(docsDir, targetPath);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function atomicWriteFile(filePath, data, encoding = 'utf8') {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${Date.now()}.${Math.random().toString(36).substring(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmpPath, data, encoding);
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch (_) {}
    }
    throw err;
  }
}

export function parseScheduleTime(timeStr) {
  if (!timeStr) return null;
  const str = String(timeStr).trim();
  const match = str.match(/^([01]?[0-9]|2[0-3]):([0-5][0-9])$/);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  return {
    hour: h,
    minute: m,
    formatted: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  };
}

export function computeNextSyncTime(scheduleTimes = ['08:00', '20:00']) {
  const now = new Date();
  const candidates = [];

  for (const timeStr of scheduleTimes) {
    const parsed = parseScheduleTime(timeStr);
    if (!parsed) continue;

    // Dzisiaj
    const todayCandidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), parsed.hour, parsed.minute, 0, 0);
    if (todayCandidate.getTime() > now.getTime()) {
      candidates.push(todayCandidate.getTime());
    }

    // Jutro
    const tomorrowCandidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, parsed.hour, parsed.minute, 0, 0);
    candidates.push(tomorrowCandidate.getTime());
  }

  if (candidates.length === 0) {
    return now.getTime() + (12 * 3600 * 1000);
  }

  candidates.sort((a, b) => a - b);
  return candidates[0];
}

let schedulerState = {
  enabled: true,
  scheduleTimes: ['08:00', '20:00'],
  lastSyncTime: null,
  lastRenamedCount: 0,
  lastScannedCount: 0,
  lastStatus: 'idle',
  lastError: null,
  nextSyncTime: null,
  isRunning: false,
  ticker: null
};

function loadSchedulerState() {
  try {
    if (fs.existsSync(SCHEDULER_FILE)) {
      const raw = fs.readFileSync(SCHEDULER_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        schedulerState.enabled = parsed.enabled !== undefined ? Boolean(parsed.enabled) : true;
        if (Array.isArray(parsed.scheduleTimes) && parsed.scheduleTimes.length > 0) {
          schedulerState.scheduleTimes = parsed.scheduleTimes;
        }
        schedulerState.lastSyncTime = parsed.lastSyncTime || null;
        schedulerState.lastRenamedCount = Number(parsed.lastRenamedCount) || 0;
        schedulerState.lastScannedCount = Number(parsed.lastScannedCount) || 0;
        schedulerState.lastStatus = parsed.lastStatus || 'idle';
        schedulerState.lastError = parsed.lastError || null;
      }
    }
  } catch (err) {
    console.warn('[Filename Sync Scheduler] Nie można odczytać stanu z pliku:', err.message);
  }
}

function saveSchedulerState() {
  try {
    const dataToSave = {
      enabled: schedulerState.enabled,
      scheduleTimes: schedulerState.scheduleTimes,
      lastSyncTime: schedulerState.lastSyncTime,
      lastRenamedCount: schedulerState.lastRenamedCount,
      lastScannedCount: schedulerState.lastScannedCount,
      lastStatus: schedulerState.lastStatus,
      lastError: schedulerState.lastError,
      updatedAt: Date.now()
    };
    atomicWriteFile(SCHEDULER_FILE, JSON.stringify(dataToSave, null, 2), 'utf8');
  } catch (err) {
    console.error('[Filename Sync Scheduler] Błąd zapisu stanu:', err.message);
  }
}

export function executeFilenameSyncJob(docsDir = DOCS_DIR, onAfterSync = null) {
  if (schedulerState.isRunning) {
    return { success: false, error: 'Proces synchronizacji nazw plików jest już w toku.' };
  }

  schedulerState.isRunning = true;
  try {
    console.log('[Filename Sync Scheduler] Uruchamianie zaplanowanej synchronizacji nazw plików Markdown z nagłówkami H1...');
    const allItems = analyzeDocsFilenames(docsDir);
    const toRename = allItems.filter(i => i.status === 'DO_ZMIANY');
    let renamedCount = 0;
    const errors = [];

    for (const item of toRename) {
      if (!item.fullPath || !item.targetName) continue;
      const dir = path.dirname(item.fullPath);
      const targetFullPath = path.join(dir, item.targetName);

      if (!isPathInsideDocs(targetFullPath, docsDir)) {
        errors.push({ relPath: item.relPath, error: 'Próba wyjścia poza katalog docs' });
        continue;
      }

      if (fs.existsSync(targetFullPath) && item.fullPath.toLowerCase() !== targetFullPath.toLowerCase()) {
        errors.push({ relPath: item.relPath, error: `Plik docelowy ${item.targetName} już istnieje (kolizja)` });
        continue;
      }

      try {
        fs.renameSync(item.fullPath, targetFullPath);
        renamedCount++;
        console.log(`[Filename Sync Scheduler] Zmieniono nazwę: ${item.currentName} -> ${item.targetName}`);
      } catch (err) {
        console.error(`[Filename Sync Scheduler] Błąd zmiany nazwy ${item.fullPath}:`, err.message);
        errors.push({ relPath: item.relPath, error: err.message });
      }
    }

    if (renamedCount > 0) {
      try {
        generateNavigation();
        console.log('[Filename Sync Scheduler] Zaktualizowano indeks nawigacji navigation.json.');
      } catch (navErr) {
        console.error('[Filename Sync Scheduler] Błąd regeneracji nawigacji:', navErr.message);
      }

      if (typeof onAfterSync === 'function') {
        try {
          onAfterSync();
        } catch (cbErr) {
          console.error('[Filename Sync Scheduler] Błąd w callbacku onAfterSync:', cbErr.message);
        }
      }
    }

    schedulerState.lastSyncTime = Date.now();
    schedulerState.lastRenamedCount = renamedCount;
    schedulerState.lastScannedCount = allItems.length;
    schedulerState.lastStatus = errors.length > 0 ? 'warning' : 'success';
    schedulerState.lastError = errors.length > 0 ? `${errors.length} błędów podczas zmiany nazw` : null;
    schedulerState.nextSyncTime = computeNextSyncTime(schedulerState.scheduleTimes);
    saveSchedulerState();

    console.log(`[Filename Sync Scheduler] Zakończono: przeskanowano ${allItems.length} plików, zsynchronizowano ${renamedCount}. Następne uruchomienie: ${new Date(schedulerState.nextSyncTime).toLocaleString('pl-PL')}`);

    return {
      success: true,
      totalScanned: allItems.length,
      renamedCount,
      errors,
      nextSyncTime: new Date(schedulerState.nextSyncTime).toISOString()
    };
  } catch (ex) {
    schedulerState.lastStatus = 'error';
    schedulerState.lastError = ex.message;
    schedulerState.nextSyncTime = computeNextSyncTime(schedulerState.scheduleTimes);
    saveSchedulerState();
    console.error('[Filename Sync Scheduler Exception]', ex);
    return { success: false, error: ex.message };
  } finally {
    schedulerState.isRunning = false;
  }
}

export function initFilenameSyncScheduler(customConfig = {}, docsDir = DOCS_DIR, onAfterSync = null) {
  loadSchedulerState();

  const envEnabled = process.env.FILENAME_SYNC_ENABLED !== 'false';
  const envTimes = process.env.FILENAME_SYNC_TIMES ? process.env.FILENAME_SYNC_TIMES.split(',').map(s => s.trim()) : null;

  schedulerState.enabled = customConfig.enabled !== undefined ? Boolean(customConfig.enabled) : envEnabled;
  if (customConfig.scheduleTimes && Array.isArray(customConfig.scheduleTimes)) {
    schedulerState.scheduleTimes = customConfig.scheduleTimes;
  } else if (envTimes && envTimes.length > 0) {
    schedulerState.scheduleTimes = envTimes;
  }

  schedulerState.nextSyncTime = computeNextSyncTime(schedulerState.scheduleTimes);

  if (schedulerState.ticker) {
    clearInterval(schedulerState.ticker);
  }

  schedulerState.ticker = setInterval(() => {
    if (!schedulerState.enabled || schedulerState.isRunning) return;
    if (schedulerState.nextSyncTime && Date.now() >= schedulerState.nextSyncTime) {
      executeFilenameSyncJob(docsDir, onAfterSync);
    }
  }, 60000);

  if (typeof schedulerState.ticker.unref === 'function') {
    schedulerState.ticker.unref();
  }

  console.log(`[Filename Sync Scheduler] Zainicjalizowano harmonogram 2x dziennie (${schedulerState.scheduleTimes.join(', ')}). Następne uruchomienie: ${new Date(schedulerState.nextSyncTime).toLocaleString('pl-PL')}`);

  return schedulerState;
}

export function stopFilenameSyncScheduler() {
  if (schedulerState.ticker) {
    clearInterval(schedulerState.ticker);
    schedulerState.ticker = null;
  }
}

export function getFilenameSyncSchedulerStatus() {
  return {
    enabled: schedulerState.enabled,
    scheduleTimes: schedulerState.scheduleTimes,
    lastSyncTime: schedulerState.lastSyncTime ? new Date(schedulerState.lastSyncTime).toISOString() : null,
    lastRenamedCount: schedulerState.lastRenamedCount,
    lastScannedCount: schedulerState.lastScannedCount,
    lastStatus: schedulerState.lastStatus,
    lastError: schedulerState.lastError,
    nextSyncTime: schedulerState.nextSyncTime ? new Date(schedulerState.nextSyncTime).toISOString() : null,
    isRunning: schedulerState.isRunning
  };
}
