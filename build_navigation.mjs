import fs from 'node:fs';
import path from 'node:path';

const docsDir = path.resolve('docs');
const docsExampleDir = path.resolve('docs.example');

// Jeśli katalog docs/ nie istnieje lub jest pusty, automatycznie skopiuj docs.example/ -> docs/
if (!fs.existsSync(docsDir) || fs.readdirSync(docsDir).length === 0) {
  if (fs.existsSync(docsExampleDir)) {
    console.log('[Wiki Build] Inicjalizacja katalogu docs/ na podstawie docs.example/...');
    fs.cpSync(docsExampleDir, docsDir, { recursive: true });
  }
}

export function fixMojibake(s) {
  if (!s || typeof s !== 'string') return s;
  if (!/[┼─├ÖÜ]/.test(s)) return s;
  return s
    .replace(/┼é/g, 'ł')
    .replace(/┼Ť/g, 'ś')
    .replace(/┼╝/g, 'ż')
    .replace(/┼║/g, 'ź')
    .replace(/─ů/g, 'ą')
    .replace(/─Ö/g, 'ę')
    .replace(/─ç/g, 'ć')
    .replace(/├│/g, 'ó')
    .replace(/┼ä/g, 'ń')
    .replace(/┼╣/g, 'Ź')
    .replace(/┼Ü/g, 'Ś')
    .replace(/─ć/g, 'Ć');
}

function cleanTitle(name) {
  let title = name.replace(/\.md$/i, '');
  title = title.replace(/_/g, ' ');
  title = title.replace(/^\d+[a-zA-Z]?[\s._-]+/, '');
  title = fixMojibake(title);
  return title.trim();
}

function extractMarkdownTitle(filePath, fallbackName) {
  try {
    if (fs.existsSync(filePath)) {
      let content = fs.readFileSync(filePath, 'utf8');
      if (content.charCodeAt(0) === 0xFEFF) content = content.slice(1);
      if (content.startsWith('---')) {
        const secondDash = content.indexOf('\n---', 3);
        if (secondDash !== -1) {
          content = content.slice(secondDash + 4);
        }
      }
      const match = content.match(/^\s*#\s+(.+?)\s*$/m);
      if (match && match[1]) {
        const cleaned = fixMojibake(
          match[1]
            .replace(/`([^`]+)`/g, '$1')
            .replace(/\*\*([^*]+)\*\*/g, '$1')
            .replace(/__([^_]+)__/g, '$1')
            .trim()
        );
        if (cleaned && cleaned.length <= 140) {
          return cleaned;
        }
      }
    }
  } catch (e) {}
  return cleanTitle(fallbackName);
}

function loadSidebarOrderMap() {
  const dataDir = path.resolve('data');
  const orderFile = path.join(dataDir, 'sidebar_order.json');
  if (!fs.existsSync(orderFile)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(orderFile, 'utf8'));
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    console.warn('[Wiki Build] Błąd odczytu sidebar_order.json:', e.message);
    return {};
  }
}

function sortNamedEntriesWithOrder(entries, parentRel, sidebarOrderMap) {
  const customList = Array.isArray(sidebarOrderMap?.[parentRel]) ? sidebarOrderMap[parentRel] : null;
  entries.sort((a, b) => {
    const nameA = typeof a === 'string' ? a : (a.name || '');
    const nameB = typeof b === 'string' ? b : (b.name || '');
    if (customList && customList.length > 0) {
      const idxA = customList.indexOf(nameA);
      const idxB = customList.indexOf(nameB);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
    }
    return nameA.localeCompare(nameB, 'pl', { numeric: true });
  });
}

export function extractMarkdownTags(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const content = fs.readFileSync(filePath, 'utf8');
    const tags = new Set();

    if (content.startsWith('---')) {
      const parts = content.split('---');
      if (parts.length >= 3) {
        const frontmatter = parts[1];
        // Format tablicowy inline: tags: [cybersec, linux, nginx]
        const inlineMatch = frontmatter.match(/tags:\s*\[(.*?)\]/i);
        if (inlineMatch && inlineMatch[1]) {
          inlineMatch[1].split(',')
            .map(t => t.trim().replace(/^['"]|['"]$/g, ''))
            .filter(Boolean)
            .forEach(t => tags.add(t.toLowerCase()));
        }
        // Format listy pionowej:
        // tags:
        //   - cybersec
        //   - linux
        const listMatch = frontmatter.match(/tags:\s*\n((?:\s*-\s*.+\n?)+)/i);
        if (listMatch && listMatch[1]) {
          const lines = listMatch[1].split('\n');
          for (const l of lines) {
            const m = l.match(/^\s*-\s*['"]?([^'"#\n]+)['"]?/);
            if (m && m[1]) tags.add(m[1].trim().toLowerCase());
          }
        }
        // Format po przecinku: tags: cybersec, linux
        const commaMatch = frontmatter.match(/tags:\s*([^\n\[]+)/i);
        if (commaMatch && commaMatch[1] && !commaMatch[1].trim().startsWith('-')) {
          commaMatch[1].split(',')
            .map(t => t.trim().replace(/^['"]|['"]$/g, ''))
            .filter(Boolean)
            .forEach(t => tags.add(t.toLowerCase()));
        }
      }
    }
    return Array.from(tags).sort();
  } catch (e) {
    return [];
  }
}

export function extractMarkdownStatus(filePath) {
  try {
    if (!fs.existsSync(filePath)) return 'untested';
    const content = fs.readFileSync(filePath, 'utf8');
    if (content.startsWith('---')) {
      const secondDash = content.indexOf('---', 3);
      if (secondDash !== -1) {
        const frontmatter = content.substring(3, secondDash);
        const match = frontmatter.match(/status:\s*['"]?([a-zA-Z_-]+)['"]?/i);
        if (match && match[1]) {
          const val = match[1].trim().toLowerCase();
          if (val === 'tested' || val === 'przetestowane') return 'tested';
          if (val === 'partial' || val === 'czesciowo' || val === 'częściowo') return 'partial';
          if (val === 'untested' || val === 'nieprzetestowane') return 'untested';
        }
      }
    }
    return 'untested';
  } catch (e) {
    return 'untested';
  }
}

const dataDir = path.resolve('data');
const statusesFile = path.join(dataDir, 'article_statuses.json');

export function getArticleStatuses() {
  try {
    if (fs.existsSync(statusesFile)) {
      return JSON.parse(fs.readFileSync(statusesFile, 'utf8'));
    }
  } catch (e) {
    // ignoruj błąd odczytu
  }
  return {};
}

export function extractArticleStatus(filePath, relPath = '', statuses = null) {
  if (relPath) {
    const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const map = statuses || getArticleStatuses();
    if (map && typeof map[norm] === 'string') {
      return map[norm];
    }
  }
  return extractMarkdownStatus(filePath);
}

function scanSubcategoryFiles(subPath, baseRel, statuses = null, sidebarOrderMap = {}) {
  const files = [];
  function recurse(currentPath, currentRel) {
    if (!fs.existsSync(currentPath)) return;
    const entries = fs.readdirSync(currentPath, { withFileTypes: true });
    sortNamedEntriesWithOrder(entries, currentRel, sidebarOrderMap);

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(currentPath, entry.name);
      const rel = path.posix.join(currentRel, entry.name);

      if (entry.isDirectory()) {
        const lower = entry.name.toLowerCase();
        if (!['media', 'public', 'images', 'img'].includes(lower)) {
          recurse(full, rel);
        }
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        files.push({
          title: extractMarkdownTitle(full, entry.name),
          relPath: rel,
          tags: extractMarkdownTags(full),
          status: extractArticleStatus(full, rel, statuses)
        });
      }
    }
  }
  recurse(subPath, baseRel);
  return files;
}

function scanDirectoryRecursive(dirPath, baseRel, statuses = null, sidebarOrderMap = {}) {
  if (!fs.existsSync(dirPath)) return [];
  const fileItems = [];
  const dirItems = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  sortNamedEntriesWithOrder(entries, baseRel, sidebarOrderMap);

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const lower = entry.name.toLowerCase();
    if (['media', 'public', 'images', 'img'].includes(lower)) continue;

    const full = path.join(dirPath, entry.name);
    const rel = path.posix.join(baseRel, entry.name);

    if (entry.isDirectory()) {
      const subItems = scanDirectoryRecursive(full, rel, statuses, sidebarOrderMap);
      dirItems.push({
        type: 'directory',
        title: cleanTitle(entry.name),
        relPath: rel,
        items: subItems
      });
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      fileItems.push({
        type: 'file',
        title: extractMarkdownTitle(full, entry.name),
        relPath: rel,
        tags: extractMarkdownTags(full),
        status: extractArticleStatus(full, rel, statuses)
      });
    }
  }
  // Pliki Markdown (.md) zawsze na początku, a podkatalogi na końcu
  return [...fileItems, ...dirItems];
}

export function generateNavigation() {
  const statuses = getArticleStatuses();
  const sidebarOrder = loadSidebarOrderMap();
  const availableCategories = [
    { id: 'kanban_board', title: 'Pulpit', subcategories: [] }
  ];

  if (fs.existsSync(docsDir)) {
    const dirEntries = fs.readdirSync(docsDir, { withFileTypes: true })
      .filter(e => e.isDirectory() && !e.name.startsWith('.') && !['media', 'public', 'images', '.trash'].includes(e.name.toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));

    for (const catDir of dirEntries) {
      const catPath = path.join(docsDir, catDir.name);
      const subDirs = fs.readdirSync(catPath, { withFileTypes: true })
        .filter(s => s.isDirectory() && !s.name.startsWith('.') && !['media', 'public', 'images', '.trash'].includes(s.name.toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));

      const subcategories = [];
      for (const subDir of subDirs) {
        const subPath = path.join(catPath, subDir.name);
        const subRel = path.posix.join(catDir.name, subDir.name);
        const files = scanSubcategoryFiles(subPath, subRel, statuses, sidebarOrder);
        const items = scanDirectoryRecursive(subPath, subRel, statuses, sidebarOrder);
        subcategories.push({
          id: subDir.name,
          title: cleanTitle(subDir.name),
          relPath: subRel,
          files,
          items
        });
      }

      // Dodanie również pojedynczych plików Markdown znajdujących się bezpośrednio w kategorii głównej
      const directFileEntries = fs.readdirSync(catPath, { withFileTypes: true })
        .filter(f => f.isFile() && f.name.endsWith('.md') && !f.name.startsWith('.'));
      sortNamedEntriesWithOrder(directFileEntries, catDir.name, sidebarOrder);
      const directFiles = directFileEntries.map(f => {
          const fullPath = path.join(catPath, f.name);
          const fRel = path.posix.join(catDir.name, f.name);
          return {
            title: extractMarkdownTitle(fullPath, f.name),
            relPath: fRel,
            tags: extractMarkdownTags(fullPath),
            status: extractArticleStatus(fullPath, fRel, statuses)
          };
        });

      if (directFiles.length > 0) {
        subcategories.unshift({
          id: 'glowne',
          title: 'Ogólne',
          relPath: catDir.name,
          files: directFiles,
          items: directFiles.map(f => ({ type: 'file', title: f.title, relPath: f.relPath, tags: f.tags, status: f.status }))
        });
      }

      availableCategories.push({
        id: catDir.name,
        title: cleanTitle(catDir.name),
        subcategories
      });
    }
  }

  // Agregacja globalnej listy tagów z liczbą wystąpień
  const tagCountMap = {};
  function collectItemTags(items) {
    if (!items || !Array.isArray(items)) return;
    for (const it of items) {
      if (it.type === 'file' && Array.isArray(it.tags)) {
        for (const t of it.tags) {
          tagCountMap[t] = (tagCountMap[t] || 0) + 1;
        }
      } else if (it.type === 'directory' && it.items) {
        collectItemTags(it.items);
      }
    }
  }

  for (const cat of availableCategories) {
    for (const sub of (cat.subcategories || [])) {
      if (sub.items) collectItemTags(sub.items);
      else if (sub.files) {
        for (const f of sub.files) {
          if (Array.isArray(f.tags)) {
            for (const t of f.tags) {
              tagCountMap[t] = (tagCountMap[t] || 0) + 1;
            }
          }
        }
      }
    }
  }

  const allTags = Object.keys(tagCountMap).sort().map(t => ({
    tag: t,
    count: tagCountMap[t]
  }));

  const categoryGroupsFile = path.join(dataDir, 'category_groups.json');
  let categoryGroups = [];
  if (fs.existsSync(categoryGroupsFile)) {
    try {
      categoryGroups = JSON.parse(fs.readFileSync(categoryGroupsFile, 'utf8'));
    } catch (e) {
      console.warn('[Wiki Build] Błąd odczytu category_groups.json:', e.message);
    }
  } else {
    categoryGroups = [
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
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(categoryGroupsFile, JSON.stringify(categoryGroups, null, 2), 'utf8');
    } catch (e) {}
  }

  const topNavOrderFile = path.join(dataDir, 'top_nav_order.json');
  let topNavOrder = [];
  if (fs.existsSync(topNavOrderFile)) {
    try {
      const parsedOrder = JSON.parse(fs.readFileSync(topNavOrderFile, 'utf8'));
      if (Array.isArray(parsedOrder)) topNavOrder = parsedOrder;
    } catch (e) {
      console.warn('[Wiki Build] Błąd odczytu top_nav_order.json:', e.message);
    }
  }

  const navigationData = { categories: availableCategories, allTags, categoryGroups, topNavOrder, sidebarOrder };
  const navJsonPath = path.join(docsDir, 'navigation.json');
  const tmpPath = `${navJsonPath}.tmp.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(navigationData, null, 2), 'utf-8');
  fs.renameSync(tmpPath, navJsonPath);

  return navigationData;
}

// Jeśli plik jest uruchamiany bezpośrednio z terminala (CLI)
if (process.argv[1] && process.argv[1].endsWith('build_navigation.mjs')) {
  const result = generateNavigation();
  console.log(`DETERMINISTIC NAVIGATION JSON GENERATED! (Categories: ${result.categories.length})`);
}
