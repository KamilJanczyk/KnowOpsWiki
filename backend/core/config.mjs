import fs from 'node:fs';
import path from 'node:path';

export const PORT = process.env.API_PORT || 9000;
const rawAdminPassword = (process.env.ADMIN_PASSWORD || '').trim();
export const ADMIN_PASSWORD = rawAdminPassword.length > 0 ? rawAdminPassword : null;
export const SESSION_HOURS = parseInt(process.env.SESSION_HOURS || '6', 10) || 6;
export const SESSION_TTL_MS = SESSION_HOURS * 60 * 60 * 1000;
if (!ADMIN_PASSWORD) {
  console.warn('[Wiki API Security Notice] Brak ADMIN_PASSWORD w .env - API działa w trybie otwartym.');
}

export const DOCS_DIR = path.resolve('docs');
export const DOCS_EXAMPLE_DIR = path.resolve('docs.example');
if (!fs.existsSync(DOCS_DIR)) {
  fs.mkdirSync(DOCS_DIR, { recursive: true });
}
if (fs.existsSync(DOCS_EXAMPLE_DIR) && fs.readdirSync(DOCS_DIR).length === 0) {
  try {
    fs.cpSync(DOCS_EXAMPLE_DIR, DOCS_DIR, { recursive: true });
  } catch (e) {}
}

export const TRASH_DIR = path.join(DOCS_DIR, '.trash');
export const DOCS_TRASH_MANIFEST_FILE = path.join(TRASH_DIR, 'trash_manifest.json');
export const DATA_DIR = path.resolve('data');
if (!fs.existsSync(DATA_DIR)) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
}

export const OVERTIME_FILE = path.join(DATA_DIR, 'overtime.json');
export const STATUSES_FILE = path.join(DATA_DIR, 'article_statuses.json');
export const HISTORY_DIR = path.join(DATA_DIR, 'history');
if (!fs.existsSync(HISTORY_DIR)) {
  try { fs.mkdirSync(HISTORY_DIR, { recursive: true }); } catch (e) {}
}
export const MAX_DOCUMENT_VERSIONS = 10;

export const MPK_FILE = path.join(DATA_DIR, 'mpk_projects.json');
export const INVENTORY_FILE = path.join(DATA_DIR, 'inventory.json');
export const INVENTORY_IMAGES_DIR = path.join(path.resolve('public'), 'images', 'inventory');
export const DIST_DIR = path.resolve('dist');
export const IMAGES_DIR = path.join(path.resolve('public'), 'images');
export const GIFS_DIR = path.join(path.resolve('public'), 'gifs');
if (!fs.existsSync(IMAGES_DIR)) {
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
}
if (!fs.existsSync(GIFS_DIR)) {
  try { fs.mkdirSync(GIFS_DIR, { recursive: true }); } catch (e) {}
}

export const TEMPLATES_FILE = path.join(DATA_DIR, 'task_templates.json');
export const KANBAN_FILE = path.join(DATA_DIR, 'kanban_data.json');
export const QUICK_NOTES_FILE = path.join(DATA_DIR, 'quick_notes.json');
export const SCRATCHPAD_FILE = path.join(DATA_DIR, 'scratchpad_data.json');
export const TABS_FILE = path.join(DATA_DIR, 'tabs_data.json');
export const RSS_FEEDS_FILE = path.join(DATA_DIR, 'rss_feeds.json');
export const PLAYBOOKS_FILE = path.join(DATA_DIR, 'playbooks_data.json');
export const PLAYBOOK_BLOCKS_FILE = path.join(DATA_DIR, 'playbook_blocks.json');
