import fs from 'node:fs';
import path from 'node:path';
import { DOCS_DIR } from './config.mjs';
import { atomicWriteFile } from './security.mjs';
import { generateNavigation, extractMarkdownTags } from '../../build_navigation.mjs';

let searchCache = [];
export function getSearchCache() { return searchCache; }

let isRebuilding = false;
let rebuildPending = false;
let isApiSaving = false;
export function setApiSaving(val) { isApiSaving = Boolean(val); }

export function stopWikiWatcher() {
  if (watchDebounceTimer) {
    clearTimeout(watchDebounceTimer);
    watchDebounceTimer = null;
  }
}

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


export { syncSidebarOrderOnChange, rebuildWiki, rebuildSearchCache };
