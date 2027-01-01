import fs from 'node:fs';
import path from 'node:path';

function readDirRecursive(dir, ext) {
  if (!fs.existsSync(dir)) return '';
  let out = '';
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out += readDirRecursive(full, ext);
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      out += '\n' + fs.readFileSync(full, 'utf8');
    }
  }
  return out;
}

export function readAllBackendCode() {
  return fs.readFileSync(path.resolve('server.mjs'), 'utf8') +
    readDirRecursive(path.resolve('backend'), '.mjs');
}

export function readAllCveCode() {
  return fs.readFileSync(path.resolve('cve_engine.mjs'), 'utf8') +
    readDirRecursive(path.resolve('backend/cve'), '.mjs');
}

export function readAllFrontendCode() {
  let base = '';
  if (fs.existsSync(path.resolve('public/app.js'))) {
    base = fs.readFileSync(path.resolve('public/app.js'), 'utf8');
  }
  return base + readDirRecursive(path.resolve('public/js'), '.js');
}

export function readAllCssCode() {
  return fs.readFileSync(path.resolve('public/style.css'), 'utf8') +
    readDirRecursive(path.resolve('public/css'), '.css');
}
