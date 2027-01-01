function renderSidebarTagCloud(tags) {
  const container = document.getElementById('sidebarTagCloud');
  if (!container) return;
  if (!tags || tags.length === 0) {
    container.style.display = 'none';
    container.innerHTML = '';
    return;
  }
  container.style.display = 'flex';
  container.innerHTML = tags.slice(0, 15).map(t => 
    `<span class="sidebar-tag-item" onclick="window.filterByTag('${escapeHtml(t.tag)}')">#${escapeHtml(t.tag)} (${t.count})</span>`
  ).join('');
}

window.filterByTag = function(tag) {
  const searchInput = document.getElementById('globalSearchInput');
  if (searchInput) {
    searchInput.value = `#${tag}`;
    triggerGlobalSearch(`#${tag}`);
  }
};

window.downloadWikiZip = function() {
  showToast('Generowanie i pobieranie pełnej kopii zapasowej ZIP...', 'info');
  const token = getStoredToken();
  const query = token ? `?token=${encodeURIComponent(token)}` : '';
  window.location.href = `/api/export-wiki-zip${query}`;
};

async function triggerRescan() {
  try {
    const res = await fetch('/api/rescan?t=' + Date.now());
    if (res.ok) {
      await loadNavigation();
      await renderSidebar();
      alert('Skanowanie bazy wiedzy zakończone pomyślnie.');
    } else {
      const data = await res.json().catch(() => ({}));
      const msg = data.error || `Kod błędu ${res.status}`;
      alert('Błąd podczas skanowania bazy wiedzy: ' + msg);
    }
  } catch (err) {
    console.error('Błąd triggerRescan:', err);
    alert('Błąd połączenia z serwerem: ' + err.message);
  }
}
window.triggerRescan = triggerRescan;

async function triggerGlobalSearch(query) {
  if (!query) return;
  hideArticleActionBar();
  const btnPulpit = document.getElementById('btnHeaderPulpit');
  if (btnPulpit) btnPulpit.classList.remove('active');
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerText = `Wyszukiwanie > Fraz: "${query}"`;

  contentArea.innerHTML = `<p style="color:#888;">Trwa wyszukiwanie...</p>`;

  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&t=` + Date.now());
    const data = await res.json();
    const results = data.results || [];

    const safeQuery = escapeHtml(query);
    let html = `<h2>Wyniki wyszukiwania dla: "${safeQuery}"</h2>`;
    html += `<p style="font-size:0.8rem; color:#aaa; margin-bottom:16px;">Znaleziono: ${results.length} dopasowań.</p>`;

    if (results.length === 0) {
      html += `<p style="color:#888;">Brak wyników. Spróbuj wpisać inne słowo kluczowe.</p>`;
    } else {
      html += `<div style="display:flex; flex-direction:column; gap:12px;">`;
      const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      for (const r of results) {
        const safeTitle = escapeHtml(r.title);
        const safeRel = escapeHtml(r.relPath);
        let cleanSnippet = escapeHtml(r.snippet);
        try {
          cleanSnippet = cleanSnippet.replace(new RegExp(escapedQuery, 'gi'), match => `<mark style="background:var(--sw-gold); color:#000; padding:1px 3px; border-radius:2px; font-weight:bold;">${match}</mark>`);
        } catch (e) {}

        let tagsHtml = '';
        if (r.tags && Array.isArray(r.tags) && r.tags.length > 0) {
          tagsHtml = `<div style="display:flex; gap:4px; margin-top:6px; flex-wrap:wrap;">` +
            r.tags.map(t => `<span class="tag-pill" onclick="window.filterByTag('${escapeHtml(t)}')">#${escapeHtml(t)}</span>`).join('') +
            `</div>`;
        }

        html += `<div style="background:#18181b; border:1px solid #27272a; padding:12px; border-radius:6px;">
          <a href="#/${safeRel}" style="color:var(--sw-gold); font-weight:bold; font-size:0.9rem; text-decoration:none;">${safeTitle}</a>
          <div style="font-size:0.7rem; color:#666; margin-top:2px;">Ścieżka: ${safeRel}</div>
          <p style="font-size:0.78rem; color:#bbb; margin-top:6px; font-style:italic; line-height:1.4;">...${cleanSnippet}...</p>
          ${tagsHtml}
        </div>`;
      }
      html += `</div>`;
    }

    contentArea.innerHTML = `<div class="markdown-body">${html}</div>`;

  } catch (err) {
    contentArea.innerHTML = `<p style="color:#ef4444;">Błąd wyszukiwania: ${escapeHtml(err.message)}</p>`;
  }
}

function computeCategoryGroupData(categories, categoryGroups) {
  const catToGroupMap = new Map(); // cat.id -> { group, header }
  const catMatchedSubIds = new Map(); // cat.id -> Set of matched sub.id across sections
  const groupDataMap = new Map();  // group.id -> { group, sections: [ { header, categories: [...] } ] }
  const validGroups = Array.isArray(categoryGroups) ? categoryGroups : [];
  const validCats = Array.isArray(categories) ? categories : [];
  const entries = [];

  // Przebieg 1: jawne sekcje (sec.match) dla wszystkich grup mają zawsze pierwszeństwo przed korelacją po prefiksie
  for (const grp of validGroups) {
    const gEntry = { group: grp, sections: [] };
    const titlePrefixMatch = String(grp.title || '').trim().match(/^(\d+)[_\s-]+/) || String(grp.id || '').trim().match(/^(?:group_)?(\d+)/);
    const groupPrefix = titlePrefixMatch ? titlePrefixMatch[1] : null;

    if (grp.sections && Array.isArray(grp.sections)) {
      for (const sec of grp.sections) {
        if (!sec.match) continue;
        const reg = new RegExp(sec.match, 'i');
        const matchedCats = validCats.filter(c => c.id !== 'kanban_board' && (reg.test(c.id) || reg.test(c.title)) && !catToGroupMap.has(c.id));
        for (const mc of matchedCats) {
          catToGroupMap.set(mc.id, { group: grp, header: sec.header });
        }
        if (matchedCats.length > 0) {
          gEntry.sections.push({ header: sec.header || '', categories: matchedCats });
        } else {
          for (const pc of validCats) {
            if (pc.id === 'kanban_board') continue;
            if (groupPrefix && !new RegExp(`^${groupPrefix}[_\\s-]`, 'i').test(pc.id)) continue;
            const matchingSubs = (pc.subcategories || []).filter(sub => reg.test(sub.id) || reg.test(sub.title));
            if (matchingSubs.length > 0) {
              if (!catMatchedSubIds.has(pc.id)) catMatchedSubIds.set(pc.id, new Set());
              const subSet = catMatchedSubIds.get(pc.id);
              for (const sub of matchingSubs) subSet.add(sub.id);
              if (subSet.size >= (pc.subcategories || []).length) {
                catToGroupMap.set(pc.id, { group: grp, header: sec.header });
              }
              gEntry.sections.push({
                header: sec.header || '',
                categories: [{ id: pc.id, title: pc.title, subcategories: matchingSubs }]
              });
            }
          }
        }
      }
    }
    entries.push({ grp, gEntry, groupPrefix });
  }

  // Przebieg 2: automatyczna korelacja po prefiksie numerycznym tylko dla pozostałych nieprzypisanych kategorii
  for (const { grp, gEntry, groupPrefix } of entries) {
    if (groupPrefix) {
      const prefixReg = new RegExp(`^${groupPrefix}[_\\s-]`, 'i');
      const prefixCats = validCats.filter(c => c.id !== 'kanban_board' && prefixReg.test(c.id) && !catToGroupMap.has(c.id));
      for (const pc of prefixCats) {
        const autoHeader = (pc.title || pc.id)
          .replace(/^\d+[_\s-]+/, '')
          .replace(/[_\s-]+/g, ' ')
          .trim()
          .toUpperCase();
        catToGroupMap.set(pc.id, { group: grp, header: autoHeader });
        gEntry.sections.push({ header: autoHeader, categories: [pc] });
      }
    }
    if (gEntry.sections.length > 0) {
      groupDataMap.set(grp.id, gEntry);
    }
  }

  return { catToGroupMap, groupDataMap };
}
window.computeCategoryGroupData = computeCategoryGroupData;

function getTopNavTiles(categories, categoryGroups, catToGroupMap, groupDataMap) {
  const tiles = [];
  const hasHeaderPulpit = typeof document !== 'undefined' && !!document.getElementById('btnHeaderPulpit');
  const kanbanCat = (categories || []).find(c => c.id === 'kanban_board');
  if (kanbanCat && !hasHeaderPulpit) {
    tiles.push({ id: 'kanban_board', type: 'kanban', title: kanbanCat.title || 'Pulpit' });
  }

  for (const grp of (categoryGroups || [])) {
    if (!groupDataMap || groupDataMap.has(grp.id)) {
      tiles.push({ id: grp.id, type: 'group', title: grp.title || grp.id });
    }
  }

  const standaloneCats = (categories || []).filter(c => c.id !== 'kanban_board' && !catToGroupMap.has(c.id));
  for (const cat of standaloneCats) {
    tiles.push({ id: cat.id, type: 'category', title: cat.title || cat.id });
  }

  return tiles;
}

function getTileSortNumber(tile) {
  if (!tile) return null;
  const tId = String(tile.id || '');
  const tTitle = String(tile.title || '').trim().toLowerCase();
  if (tId === 'group_fortinet' || tId === '04_Fortinet' || tTitle === 'fortinet') return 3.5;
  const fromTitle = String(tile.title || '').trim().match(/^(\d+)/);
  if (fromTitle) return parseInt(fromTitle[1], 10);
  const fromId = String(tile.id || '').trim().match(/^(?:group_)?(\d+)/);
  if (fromId) return parseInt(fromId[1], 10);
  return null;
}

function sortTilesByDefaultOrder(tileList) {
  return tileList.sort((a, b) => {
    if (a.id === 'kanban_board') return -1;
    if (b.id === 'kanban_board') return 1;

    const numA = getTileSortNumber(a);
    const numB = getTileSortNumber(b);

    if (numA !== null && numB !== null) {
      if (numA !== numB) return numA - numB;
      return (a.title || a.id).localeCompare(b.title || b.id, 'pl', { numeric: true });
    }
    if (numA !== null && numB === null) {
      return numA >= 90 ? 1 : -1;
    }
    if (numA === null && numB !== null) {
      return numB >= 90 ? -1 : 1;
    }

    return (a.title || a.id).localeCompare(b.title || b.id, 'pl', { numeric: true });
  });
}
window.getTileSortNumber = getTileSortNumber;
window.sortTilesByDefaultOrder = sortTilesByDefaultOrder;

function renderTopCategories(categories) {
  const topNav = document.getElementById('topCatNav');
  if (!topNav) return;

  const btnPulpit = document.getElementById('btnHeaderPulpit');
  if (btnPulpit) {
    btnPulpit.classList.toggle('active', currentCategory === 'kanban_board');
  }

  const categoryGroups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? navigationData.categoryGroups : [];

  // 1. Zmapuj grupy i znajdź przypisane kategorie z automatyczną korelacją prefiksów dla zdefiniowanych grup
  const { catToGroupMap, groupDataMap } = computeCategoryGroupData(categories, categoryGroups);

  // 2. Przygotuj mapę samodzielnych kategorii
  const standaloneCats = categories.filter(c => c.id !== 'kanban_board' && !catToGroupMap.has(c.id));
  const standaloneCatsMap = new Map();
  for (const cat of standaloneCats) {
    standaloneCatsMap.set(cat.id, cat);
  }

  // 3. Zbuduj listę wszystkich dostępnych kafelków
  const tiles = getTopNavTiles(categories, categoryGroups, catToGroupMap, groupDataMap);

  // 4. Automatyczna numeracja kafelków po początkowych numerach (00, 01, 02... 99)
  sortTilesByDefaultOrder(tiles);

  // Jeśli zdefiniowano własną kolejność kafelków (topNavOrder), posortuj kafelki zgodnie z nią
  const orderArray = (navigationData && Array.isArray(navigationData.topNavOrder) && navigationData.topNavOrder.length > 0)
    ? navigationData.topNavOrder
    : null;

  if (orderArray) {
    tiles.sort((a, b) => {
      const idxA = orderArray.indexOf(a.id);
      const idxB = orderArray.indexOf(b.id);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return 0;
    });
  }

  const tileElements = [];

  for (const tile of tiles) {
    if (tile.type === 'kanban') {
      if (document.getElementById('btnHeaderPulpit')) continue;
      const kanbanCat = categories.find(c => c.id === 'kanban_board');
      if (kanbanCat) {
        const isKanbanActive = currentCategory === 'kanban_board';
        tileElements.push(`<li class="top-cat-item ${isKanbanActive ? 'active' : ''}"
            draggable="true"
            data-tile-id="${escapeHtml(kanbanCat.id)}"
            ondragstart="window.handleTopBarTileDragStart(event, '${escapeHtml(kanbanCat.id)}')"
            ondragover="window.handleTopBarTileDragOver(event, '${escapeHtml(kanbanCat.id)}')"
            ondragleave="window.handleTopBarTileDragLeave(event)"
            ondrop="window.handleTopBarTileDrop(event, '${escapeHtml(kanbanCat.id)}')"
            ondragend="window.handleTopBarTileDragEnd(event)">
          <a href="#/kanban" class="top-cat-link" onclick="selectCategory('${kanbanCat.id}', '')">
            <span>${escapeHtml(kanbanCat.title)}</span>
          </a>
        </li>`);
      }
    } else if (tile.type === 'group') {
      const gData = groupDataMap.get(tile.id);
      if (!gData) continue;
      const grp = gData.group;

      const allGroupCatIds = [];
      gData.sections.forEach(s => s.categories.forEach(c => allGroupCatIds.push(c.id)));
      const isGroupActive = allGroupCatIds.includes(currentCategory);

      let dropdownSectionsHtml = '';
      for (const sec of gData.sections) {
        if (!sec.categories || sec.categories.length === 0) continue;

        let secItemsHtml = '';
        for (const sCat of sec.categories) {
          const sSubs = sCat.subcategories || [];
          for (const sub of sSubs) {
            const directFile = sub.files && sub.files.find(f => {
              const fileDir = f.relPath.substring(0, f.relPath.lastIndexOf('/'));
              return fileDir === sub.relPath;
            });
            const firstFile = directFile ? directFile.relPath : (sub.files && sub.files.length > 0 ? sub.files[0].relPath : '');
            const subHref = firstFile ? `#/${firstFile}` : `#/${sCat.id}/${sub.id}`;

            secItemsHtml += `
              <a href="${subHref}" class="top-dropdown-item font-semibold" onclick="selectCategory('${sCat.id}', '${sub.id}')" ondragover="window.handleSidebarDragOver(event)" ondragleave="window.handleSidebarDragLeave(event)" ondrop="window.handleSidebarDrop(event, '${sub.relPath}')" style="display: flex; align-items: center; gap: 6px;">
                ${escapeHtml(sub.title)}
              </a>
            `;
          }
        }

        if (secItemsHtml) {
          if (gData.sections.length > 1 && sec.header) {
            dropdownSectionsHtml += `
              <div class="top-dropdown-section-header">${escapeHtml(sec.header)}</div>
              ${secItemsHtml}
            `;
          } else {
            dropdownSectionsHtml += secItemsHtml;
          }
        }
      }

      tileElements.push(`<li class="top-cat-item ${isGroupActive ? 'active' : ''}"
          draggable="true"
          data-tile-id="${escapeHtml(grp.id)}"
          ondragstart="window.handleTopBarTileDragStart(event, '${escapeHtml(grp.id)}')"
          ondragover="window.handleTopBarTileDragOver(event, '${escapeHtml(grp.id)}')"
          ondragleave="window.handleTopBarTileDragLeave(event)"
          ondrop="window.handleTopBarTileDrop(event, '${escapeHtml(grp.id)}')"
          ondragend="window.handleTopBarTileDragEnd(event)">
        <a href="javascript:void(0)" class="top-cat-link" onclick="window.toggleTopCatDropdown(event, this)">
          <span>${escapeHtml(grp.title)}</span>
          <span class="arrow">v</span>
        </a>
        <div class="top-dropdown-menu">
          ${dropdownSectionsHtml}
        </div>
      </li>`);
    } else if (tile.type === 'category') {
      const cat = standaloneCatsMap.get(tile.id);
      if (!cat) continue;
      const subcategories = cat.subcategories || [];
      const isActive = cat.id === currentCategory;

      if (subcategories.length > 0) {
        tileElements.push(`<li class="top-cat-item ${isActive ? 'active' : ''}"
            draggable="true"
            data-tile-id="${escapeHtml(cat.id)}"
            ondragstart="window.handleTopBarTileDragStart(event, '${escapeHtml(cat.id)}')"
            ondragover="window.handleTopBarTileDragOver(event, '${escapeHtml(cat.id)}')"
            ondragleave="window.handleTopBarTileDragLeave(event)"
            ondrop="window.handleTopBarTileDrop(event, '${escapeHtml(cat.id)}')"
            ondragend="window.handleTopBarTileDragEnd(event)">
          <a href="javascript:void(0)" class="top-cat-link" onclick="window.toggleTopCatDropdown(event, this)">
            <span>${escapeHtml(tile.title || cat.title)}</span>
            <span class="arrow">v</span>
          </a>
          <div class="top-dropdown-menu">
            ${subcategories.map(sub => {
              const directFile = sub.files && sub.files.find(f => {
                const fileDir = f.relPath.substring(0, f.relPath.lastIndexOf('/'));
                return fileDir === sub.relPath;
              });
              const firstFile = directFile ? directFile.relPath : (sub.files && sub.files.length > 0 ? sub.files[0].relPath : '');
              const subHref = firstFile ? `#/${firstFile}` : `#/${cat.id}/${sub.id}`;
              
              return `
                <a href="${subHref}" class="top-dropdown-item font-semibold" onclick="selectCategory('${cat.id}', '${sub.id}')" ondragover="window.handleSidebarDragOver(event)" ondragleave="window.handleSidebarDragLeave(event)" ondrop="window.handleSidebarDrop(event, '${sub.relPath}')" style="display: flex; align-items: center; gap: 6px;">
                  ${escapeHtml(sub.title)}
                </a>
              `;
            }).join('')}
          </div>
        </li>`);
      }
    }
  }

  // Dynamiczny podział na dwa paski (jeśli liczba kafelków > 6)
  if (tileElements.length <= 6) {
    topNav.innerHTML = `<ul class="top-cat-nav-row top-cat-nav-row-1">${tileElements.join('')}</ul>`;
  } else {
    const mid = Math.ceil(tileElements.length / 2);
    const row1Html = tileElements.slice(0, mid).join('');
    const row2Html = tileElements.slice(mid).join('');
    topNav.innerHTML = `
      <ul class="top-cat-nav-row top-cat-nav-row-1">${row1Html}</ul>
      <ul class="top-cat-nav-row top-cat-nav-row-2">${row2Html}</ul>
    `;
  }

  if (typeof window.updateUnifiedHeaderHeight === 'function') {
    window.updateUnifiedHeaderHeight();
  }
}

let expandedDirs = {};

function saveExpandedDirs() {
  try {
    localStorage.setItem('knowops_expanded_dirs', JSON.stringify(expandedDirs));
  } catch (e) {}
}

window.accordionMode = true;

window.bottomDockMode = true;
window.activeDockedRelPath = '';

window.closeActiveDock = function() {
  const dockContainer = document.getElementById('sidebarActiveDockContainer');
  const nav = document.getElementById('sidebarNav');
  const relPath = window.activeDockedRelPath;

  if (dockContainer) {
    const dockedDir = dockContainer.querySelector(':scope > .sidebar-dock-body > div[id^="dir-"], :scope > div[id^="dir-"]');
    if (dockedDir) {
      const dRel = dockedDir.getAttribute('data-rel') || relPath;
      if (dRel && nav) {
        const header = nav.querySelector(`li.topic-group-header.depth-0[data-rel="${CSS.escape(dRel)}"]`);
        if (header) {
          header.insertAdjacentElement('afterend', dockedDir);
          dockedDir.style.display = 'none';
        }
      }
    }
    dockContainer.innerHTML = '';
    dockContainer.style.display = 'none';
  }

  if (nav) {
    nav.querySelectorAll(':scope > div[id^="dir-"]').forEach(d => {
      d.style.display = 'none';
      const dRel = d.getAttribute('data-rel');
      if (dRel) expandedDirs[dRel] = false;
    });
    nav.querySelectorAll('.topic-group-header.depth-0').forEach(h => {
      h.classList.remove('active-docked', 'docked-bottom');
      const arrow = h.querySelector('.dir-arrow');
      if (arrow) arrow.innerText = '>';
    });
  }

  if (relPath) {
    expandedDirs[relPath] = false;
    saveExpandedDirs();
  }
  window.activeDockedRelPath = '';
};

window.openActiveDock = function(relPath) {
  const nav = document.getElementById('sidebarNav');
  const dockContainer = document.getElementById('sidebarActiveDockContainer');
  if (!nav || !dockContainer) return;

  if (window.activeDockedRelPath && window.activeDockedRelPath !== relPath) {
    window.closeActiveDock();
  }

  // Zabezpieczenie: ukryj wszystkie pozostale kontenery poziomu depth-0 wewnatrz #sidebarNav
  nav.querySelectorAll(':scope > div[id^="dir-"]').forEach(d => {
    const dRel = d.getAttribute('data-rel');
    if (dRel !== relPath) {
      d.style.display = 'none';
      const h = d.previousElementSibling;
      if (h && h.classList.contains('topic-group-header')) {
        h.classList.remove('active-docked', 'docked-bottom');
        const arr = h.querySelector('.dir-arrow');
        if (arr) arr.innerText = '>';
      }
      if (dRel) expandedDirs[dRel] = false;
    }
  });

  const dirId = 'dir-' + relPath.replace(/[^a-zA-Z0-9]/g, '-');
  const el = document.getElementById(dirId);
  const header = nav.querySelector(`li.topic-group-header.depth-0[data-rel="${CSS.escape(relPath)}"]`);
  if (!header || !el) return;

  // Podswietlenie kafelka na liscie glownej (kolejnosc A-Z pozostaje stabilna)
  header.classList.add('active-docked');
  const topArrow = header.querySelector('.dir-arrow');
  if (topArrow) topArrow.innerText = 'v';

  const titleSpan = header.querySelector('span[title]');
  const rawTitle = titleSpan ? (titleSpan.getAttribute('title') || titleSpan.textContent || relPath) : relPath;
  const countBadge = header.querySelector('.dir-count-badge');
  const countText = countBadge ? countBadge.textContent : '';

  // Rozwin podfoldery wewnatrz otwieranego dzialu
  const childDirs = el.querySelectorAll('div[id^="dir-"]');
  childDirs.forEach(cd => {
    cd.style.display = 'block';
    const ch = cd.previousElementSibling;
    if (ch) {
      const arr = ch.querySelector('.dir-arrow');
      if (arr) arr.innerText = 'v';
    }
    const cRel = cd.getAttribute('data-rel');
    if (cRel) expandedDirs[cRel] = true;
  });

  dockContainer.innerHTML = `
    <div class="sidebar-dock-separator">
      <div class="sidebar-dock-separator-line"></div>
      <span class="sidebar-dock-separator-text">AKTYWNY DZIAŁ</span>
      <div class="sidebar-dock-separator-line"></div>
    </div>
    <div class="sidebar-dock-header">
      <div class="sidebar-dock-header-title">
        <span class="sidebar-dock-badge">OTWARTY</span>
        <span class="sidebar-dock-title-text" title="${escapeHtml(rawTitle)}">${escapeHtml(rawTitle)}</span>
        <span class="dir-count-badge" style="color:var(--sw-gold); font-size:0.65rem;">${escapeHtml(countText)}</span>
      </div>
      <div class="sidebar-dock-header-actions">
        <button type="button" class="btn-download-folder-zip" data-rel="${escapeHtml(relPath)}" data-title="${escapeHtml(rawTitle)}" title="Pobierz cały folder jako archiwum ZIP (wszystkie osobne pliki .md)" onclick="event.stopPropagation(); window.downloadFolderAsZip(this.dataset.rel, this.dataset.title, this)">ZIP</button>
        <button type="button" class="btn-download-folder-md" data-rel="${escapeHtml(relPath)}" data-title="${escapeHtml(rawTitle)}" title="Pobierz całą zawartość scaloną w jeden plik Markdown (.md)" onclick="event.stopPropagation(); window.downloadFolderAsMarkdown(this.dataset.rel, this.dataset.title, this)">MD</button>
        <button type="button" class="btn-rename-folder-tree" data-rel="${escapeHtml(relPath)}" data-title="${escapeHtml(rawTitle)}" title="Zmień nazwę tego folderu" onclick="event.stopPropagation(); window.openRenameFolderModal(this.dataset.rel, this.dataset.title)">R</button>
        <button type="button" class="btn-move-folder-tree" data-rel="${escapeHtml(relPath)}" data-title="${escapeHtml(rawTitle)}" title="Przenieś ten folder" onclick="event.stopPropagation(); window.openMoveFolderModal(this.dataset.rel, this.dataset.title)">P</button>
        <button type="button" class="btn-delete-folder-tree btn-dock-delete" data-rel="${escapeHtml(relPath)}" data-title="${escapeHtml(rawTitle)}" title="Usuń ten folder i jego zawartość" onclick="event.stopPropagation(); window.openDeleteFolderModal(this.dataset.rel, this.dataset.title)">Usuń</button>
        <button type="button" class="btn-dock-close" onclick="window.closeActiveDock()" title="Zamknij widok aktywnego działu">X</button>
      </div>
    </div>
    <div id="sidebarDockBody" class="sidebar-dock-body"></div>
  `;

  const dockBody = document.getElementById('sidebarDockBody');
  el.style.display = 'block';
  dockBody.appendChild(el);

  dockContainer.style.display = 'block';
  window.activeDockedRelPath = relPath;
  expandedDirs[relPath] = true;
  saveExpandedDirs();

  setTimeout(() => {
    dockContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, 60);
};

window.restoreSidebarNavOrder = function() {
  const nav = document.getElementById('sidebarNav');
  if (!nav) return;
  const elements = Array.from(nav.children);
  const topLevel = elements.filter(el => el.hasAttribute('data-order'));
  if (topLevel.length <= 1) return;
  topLevel.sort((a, b) => {
    const ordA = parseInt(a.getAttribute('data-order') || '0', 10);
    const ordB = parseInt(b.getAttribute('data-order') || '0', 10);
    if (ordA !== ordB) return ordA - ordB;
    if (a.tagName === 'LI' && b.tagName === 'DIV') return -1;
    if (a.tagName === 'DIV' && b.tagName === 'LI') return 1;
    return 0;
  });
  topLevel.forEach(el => nav.appendChild(el));
};

window.collapseAllSidebarDirs = function() {
  const dirs = document.querySelectorAll('#sidebarNav div[id^="dir-"], #sidebarActiveDockContainer div[id^="dir-"]');
  dirs.forEach(d => {
    d.style.display = 'none';
    const h = d.previousElementSibling;
    if (h) {
      const arr = h.querySelector('.dir-arrow');
      if (arr) arr.innerText = '>';
      h.classList.remove('docked-bottom');
      h.classList.remove('active-docked');
    }
    const rel = d.getAttribute('data-rel');
    if (rel) expandedDirs[rel] = false;
  });
  if (window.bottomDockMode) {
    window.closeActiveDock();
  }
  saveExpandedDirs();
};

window.expandAllSidebarDirs = function() {
  const selector = window.bottomDockMode
    ? '#sidebarActiveDockContainer div[id^="dir-"]'
    : '#sidebarNav div[id^="dir-"], #sidebarActiveDockContainer div[id^="dir-"]';
  const dirs = document.querySelectorAll(selector);
  dirs.forEach(d => {
    d.style.display = 'block';
    const h = d.previousElementSibling;
    if (h) {
      const arr = h.querySelector('.dir-arrow');
      if (arr) arr.innerText = 'v';
    }
    const rel = d.getAttribute('data-rel');
    if (rel) expandedDirs[rel] = true;
  });
  saveExpandedDirs();
};

window.filterSidebarTree = function(query) {
  const q = (query || '').trim().toLowerCase();
  const clearBtn = document.getElementById('sidebarTreeFilterClear');
  if (clearBtn) {
    clearBtn.style.display = q ? 'block' : 'none';
  }

  const nav = document.getElementById('sidebarNav');
  if (!nav) return;

  const fileItems = document.querySelectorAll('#sidebarNav .topic-item, #sidebarActiveDockContainer .topic-item');
  const groupHeaders = document.querySelectorAll('#sidebarNav .topic-group-header, #sidebarActiveDockContainer .topic-group-header');
  const dirContainers = document.querySelectorAll('#sidebarNav div[id^="dir-"], #sidebarActiveDockContainer div[id^="dir-"]');

  if (!q) {
    fileItems.forEach(el => el.style.display = '');
    groupHeaders.forEach(el => el.style.display = '');
    dirContainers.forEach(el => {
      const isDirectTopInNav = (el.parentElement === nav);
      if (window.bottomDockMode && isDirectTopInNav) {
        el.style.display = 'none';
        const h = el.previousElementSibling;
        if (h) {
          const arr = h.querySelector('.dir-arrow');
          if (arr) arr.innerText = h.classList.contains('active-docked') ? 'v' : '>';
        }
        return;
      }
      const rel = el.getAttribute('data-rel');
      const isExp = (rel && expandedDirs[rel]) || false;
      el.style.display = isExp ? 'block' : 'none';
      const h = el.previousElementSibling;
      if (h) {
        const arr = h.querySelector('.dir-arrow');
        if (arr) arr.innerText = isExp ? 'v' : '>';
      }
    });
    return;
  }

  fileItems.forEach(fi => {
    const text = (fi.textContent || '').toLowerCase();
    const matches = text.includes(q);
    fi.style.display = matches ? 'block' : 'none';
  });

  dirContainers.forEach(dc => {
    const matchingFiles = dc.querySelectorAll('.topic-item');
    let hasMatchingChild = false;
    matchingFiles.forEach(mf => {
      if (mf.style.display !== 'none') hasMatchingChild = true;
    });

    const header = dc.previousElementSibling;
    const headerText = header ? (header.textContent || '').toLowerCase() : '';
    const headerMatches = headerText.includes(q);

    if (hasMatchingChild || headerMatches) {
      if (header) header.style.display = '';
      dc.style.display = 'block';
      if (header) {
        const arr = header.querySelector('.dir-arrow');
        if (arr) arr.innerText = 'v';
      }
      if (headerMatches) {
        matchingFiles.forEach(mf => mf.style.display = 'block');
      }
    } else {
      if (header) header.style.display = 'none';
      dc.style.display = 'none';
    }
  });
};

window.clearSidebarTreeFilter = function() {
  const input = document.getElementById('sidebarTreeFilterInput');
  if (input) {
    input.value = '';
    window.filterSidebarTree('');
    input.focus();
  }
};

window.toggleSidebarDir = function(relPath) {
  const dirId = 'dir-' + relPath.replace(/[^a-zA-Z0-9]/g, '-');
  const el = document.getElementById(dirId);
  const nav = document.getElementById('sidebarNav');
  const header = (el && el.previousElementSibling && el.previousElementSibling.classList.contains('topic-group-header')) 
    ? el.previousElementSibling 
    : (nav ? nav.querySelector(`li.topic-group-header[data-rel="${CSS.escape(relPath)}"]`) : null);
  const isTopLevel = header && header.classList.contains('depth-0');

  // Tryb dokowania na dole dla dzialow glownych (depth-0): zachowuje kolejnosc spisu A-Z i dubluje dzial na dole
  if (isTopLevel && window.bottomDockMode) {
    if (window.activeDockedRelPath === relPath) {
      window.closeActiveDock();
    } else {
      window.openActiveDock(relPath);
    }
    return;
  }

  if (el) {
    const isOpening = (el.style.display === 'none');

    if (isOpening && window.accordionMode) {
      const parentContainer = el.parentElement;
      if (parentContainer) {
        const siblingDirs = parentContainer.querySelectorAll(':scope > div[id^="dir-"]');
        siblingDirs.forEach(sib => {
          if (sib !== el) {
            sib.style.display = 'none';
            const sibHeader = sib.previousElementSibling;
            if (sibHeader) {
              const arr = sibHeader.querySelector('.dir-arrow');
              if (arr) arr.innerText = '>';
              sibHeader.classList.remove('docked-bottom');
              sibHeader.classList.remove('active-docked');
            }
            const sibRel = sib.getAttribute('data-rel');
            if (sibRel) expandedDirs[sibRel] = false;
          }
        });
      }
    }

    el.style.display = isOpening ? 'block' : 'none';
    const arrow = header ? header.querySelector('.dir-arrow') : null;
    if (arrow) {
      arrow.innerText = isOpening ? 'v' : '>';
    }
    expandedDirs[relPath] = isOpening;
    saveExpandedDirs();
  }
};

function selectCategory(catId, subId) {
  if (window.activeDockedRelPath) {
    window.closeActiveDock();
  }
  currentCategory = catId;
  currentSubcategory = subId || '';
  if (navigationData && navigationData.categories) {
    renderTopCategories(navigationData.categories);
  }
  const btnPulpit = document.getElementById('btnHeaderPulpit');
  if (btnPulpit) {
    btnPulpit.classList.toggle('active', currentCategory === 'kanban_board');
  }
  renderSidebar();
}
window.selectCategory = selectCategory;

async function renderSidebar() {
  const sidebarNav = document.getElementById('sidebarNav');
  const sidebarTitle = document.getElementById('sidebarTitle');
  if (!sidebarNav) return;

  if (!navigationData) {
    await loadNavigation();
  }

  const cat = (navigationData.categories || []).find(c => c.id === currentCategory);
  if (!cat) {
    sidebarNav.innerHTML = '';
    if (sidebarTitle) sidebarTitle.innerText = 'NAWIGACJA';
    return;
  }

  if (cat.id === 'kanban_board') {
    if (sidebarTitle) sidebarTitle.innerText = 'PULPIT';
    const deptToolbar = document.getElementById('currentDeptToolbar');
    if (deptToolbar) deptToolbar.style.display = 'none';
    const filterBox = document.getElementById('sidebarTreeFilterBox');
    if (filterBox) filterBox.style.display = 'none';
    const currentHash = decodeURIComponent(window.location.hash.replace('#/', ''));

    const isKanbanActive = (!currentHash || currentHash === 'kanban');
    const isPlaybooksActive = (currentHash === 'playbooks');
    const isNotesActive = (currentHash === 'notes');
    const isPassgenActive = (currentHash === 'tool/passgen');
    const isCidrActive = (currentHash === 'tool/cidr');
    const isRaidActive = (currentHash === 'tool/raid');
    const isMonitorActive = (currentHash === 'tool/monitor');
    const isRssActive = (currentHash === 'tool/rss');
    const isCveActive = (currentHash === 'tool/cve');
    const isOvertimeActive = (currentHash === 'tool/overtime');
    const isMpkActive = (currentHash === 'tool/mpk');
    const isInventoryActive = (currentHash === 'tool/inventory');
    const isInstrukcjaActive = (currentHash === 'tool/instrukcja');
    const isAdminActive = (currentHash === 'tool/admin');

    const isKanbanPinned = openDocTabs.some(t => t.path === 'kanban');
    const isPlaybooksPinned = openDocTabs.some(t => t.path === 'playbooks');
    const isNotesPinned = openDocTabs.some(t => t.path === 'notes');
    const isPassgenPinned = openDocTabs.some(t => t.path === 'tool/passgen');
    const isCidrPinned = openDocTabs.some(t => t.path === 'tool/cidr');
    const isRaidPinned = openDocTabs.some(t => t.path === 'tool/raid');
    const isMonitorPinned = openDocTabs.some(t => t.path === 'tool/monitor');
    const isRssPinned = openDocTabs.some(t => t.path === 'tool/rss');
    const isCvePinned = openDocTabs.some(t => t.path === 'tool/cve');
    const isOvertimePinned = openDocTabs.some(t => t.path === 'tool/overtime');
    const isMpkPinned = openDocTabs.some(t => t.path === 'tool/mpk');
    const isInventoryPinned = openDocTabs.some(t => t.path === 'tool/inventory');
    const isInstrukcjaPinned = openDocTabs.some(t => t.path === 'tool/instrukcja');
    const isAdminPinned = openDocTabs.some(t => t.path === 'tool/admin');

    sidebarNav.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:2px; margin-top:6px;">
        <div class="sidebar-section-header">ZARZĄDZANIE I CZAS PRACY</div>
        <a href="#/kanban" class="sidebar-tile-btn ${isKanbanActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'kanban', 'Tablica Kanban')">
          <span class="label">Tablica Kanban</span>
          <button type="button" class="sidebar-tile-pin-btn ${isKanbanPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('kanban', 'Tablica Kanban')" title="${isKanbanPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isKanbanPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/playbooks" class="sidebar-tile-btn ${isPlaybooksActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'playbooks', 'Procedury i Playbooki')">
          <span class="label">Procedury i Playbooki</span>
          <button type="button" class="sidebar-tile-pin-btn ${isPlaybooksPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('playbooks', 'Procedury i Playbooki')" title="${isPlaybooksPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isPlaybooksPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/notes" class="sidebar-tile-btn ${isNotesActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'notes', 'Szybkie Notatki')">
          <span class="label">Szybkie Notatki</span>
          <button type="button" class="sidebar-tile-pin-btn ${isNotesPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('notes', 'Szybkie Notatki')" title="${isNotesPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isNotesPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/tool/overtime" class="sidebar-tile-btn ${isOvertimeActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/overtime', 'Ewidencja Nadgodzin')">
          <span class="label">Ewidencja Nadgodzin</span>
          <button type="button" class="sidebar-tile-pin-btn ${isOvertimePinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/overtime', 'Ewidencja Nadgodzin')" title="${isOvertimePinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isOvertimePinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/tool/mpk" class="sidebar-tile-btn ${isMpkActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/mpk', 'Projekty MPK')">
          <span class="label">Projekty MPK</span>
          <button type="button" class="sidebar-tile-pin-btn ${isMpkPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/mpk', 'Projekty MPK')" title="${isMpkPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isMpkPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>

        <div class="sidebar-section-header">BEZPIECZEŃSTWO (SECOPS)</div>
        <a href="#/tool/cve" class="sidebar-tile-btn ${isCveActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/cve', 'Radar CVE')">
          <span class="label">Radar Podatności CVE</span>
          <button type="button" class="sidebar-tile-pin-btn ${isCvePinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/cve', 'Radar CVE')" title="${isCvePinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isCvePinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/tool/rss" class="sidebar-tile-btn ${isRssActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/rss', 'Biuletyn RSS')">
          <span class="label">Biuletyn RSS SecOps</span>
          <button type="button" class="sidebar-tile-pin-btn ${isRssPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/rss', 'Biuletyn RSS')" title="${isRssPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isRssPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/tool/passgen" class="sidebar-tile-btn ${isPassgenActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/passgen', 'Hasłomat SecOps')">
          <span class="label">Hasłomat SecOps</span>
          <button type="button" class="sidebar-tile-pin-btn ${isPassgenPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/passgen', 'Hasłomat SecOps')" title="${isPassgenPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isPassgenPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>

        <div class="sidebar-section-header">INFRASTRUKTURA I HOMELAB</div>
        <a href="#/tool/inventory" class="sidebar-tile-btn ${isInventoryActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/inventory', 'Inwentaryzacja Sprzętu')">
          <span class="label">Inwentaryzacja Sprzętu</span>
          <button type="button" class="sidebar-tile-pin-btn ${isInventoryPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/inventory', 'Inwentaryzacja Sprzętu')" title="${isInventoryPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isInventoryPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/tool/monitor" class="sidebar-tile-btn ${isMonitorActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/monitor', 'Monitor Serwera')">
          <span class="label">Monitor Serwera</span>
          <button type="button" class="sidebar-tile-pin-btn ${isMonitorPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/monitor', 'Monitor Serwera')" title="${isMonitorPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isMonitorPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/tool/cidr" class="sidebar-tile-btn ${isCidrActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/cidr', 'Kalkulator CIDR')">
          <span class="label">Kalkulator CIDR</span>
          <button type="button" class="sidebar-tile-pin-btn ${isCidrPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/cidr', 'Kalkulator CIDR')" title="${isCidrPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isCidrPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/tool/raid" class="sidebar-tile-btn ${isRaidActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/raid', 'Kalkulator RAID & ZFS')">
          <span class="label">Kalkulator RAID & ZFS</span>
          <button type="button" class="sidebar-tile-pin-btn ${isRaidPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/raid', 'Kalkulator RAID & ZFS')" title="${isRaidPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isRaidPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>

        <div class="sidebar-section-header">ADMINISTRACJA I WIKI</div>
        <a href="#/tool/instrukcja" class="sidebar-tile-btn ${isInstrukcjaActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/instrukcja', 'Instrukcja Obsługi')">
          <span class="label">Instrukcja Obsługi</span>
          <button type="button" class="sidebar-tile-pin-btn ${isInstrukcjaPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/instrukcja', 'Instrukcja Obsługi')" title="${isInstrukcjaPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isInstrukcjaPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
        <a href="#/tool/admin" class="sidebar-tile-btn ${isAdminActive ? 'active' : ''}" draggable="true" ondragstart="window.handleSidebarToolDragStart(event, 'tool/admin', 'Centrum Administracyjne')">
          <span class="label">Centrum Administracyjne</span>
          <button type="button" class="sidebar-tile-pin-btn ${isAdminPinned ? 'is-pinned' : ''}" onclick="event.preventDefault(); event.stopPropagation(); window.togglePinTool('tool/admin', 'Centrum Administracyjne')" title="${isAdminPinned ? 'Odepnij z paska zakładek' : 'Przypnij do paska zakładek'}">${isAdminPinned ? 'ODEPNIJ' : '+ PRZYPNIJ'}</button>
        </a>
      </div>
    `;
    return;
  }

  const subcategories = cat.subcategories || [];
  let targetSub = subcategories.find(s => s.id === currentSubcategory);

  if (!targetSub && subcategories.length > 0) {
    targetSub = subcategories[0];
    currentSubcategory = targetSub.id;
  }

  const btnDeleteDept = document.getElementById('btnDeleteCurrentDept');
  const btnMoveDept = document.getElementById('btnMoveCurrentDept');
  const btnRenameDept = document.getElementById('btnRenameCurrentDept');
  if (sidebarTitle) {
    sidebarTitle.innerText = (targetSub ? targetSub.title : cat.title).toUpperCase();
    if (targetSub && targetSub.relPath) {
      sidebarTitle.setAttribute('ondragover', 'window.handleSidebarDragOver(event)');
      sidebarTitle.setAttribute('ondragleave', 'window.handleSidebarDragLeave(event)');
      sidebarTitle.setAttribute('ondrop', `window.handleSidebarDrop(event, '${targetSub.relPath}')`);
      sidebarTitle.setAttribute('title', `Katalog główny działu: ${targetSub.title} (możesz upuścić plik lub folder tutaj)`);
    }
  }
  const deptToolbar = document.getElementById('currentDeptToolbar');
  const filterBox = document.getElementById('sidebarTreeFilterBox');
  const canManageDept = Boolean(targetSub && targetSub.relPath && targetSub.id !== 'glowne');
  if (deptToolbar) {
    deptToolbar.style.display = canManageDept ? 'grid' : 'none';
    const btnDeptZip = document.getElementById('btnDownloadCurrentDeptZip');
    const btnDeptMd = document.getElementById('btnDownloadCurrentDeptMd');
    if (btnDeptZip) {
      btnDeptZip.onclick = canManageDept ? () => window.downloadFolderAsZip(targetSub.relPath, targetSub.title, btnDeptZip) : null;
    }
    if (btnDeptMd) {
      btnDeptMd.onclick = canManageDept ? () => window.downloadFolderAsMarkdown(targetSub.relPath, targetSub.title, btnDeptMd) : null;
    }
  }
  if (filterBox) {
    filterBox.style.display = 'block';
    const accBtn = document.getElementById('btnToggleAccordion');
    if (accBtn) {
      accBtn.innerText = window.accordionMode ? 'Akordeon: WŁ' : 'Akordeon: WYŁ';
      accBtn.style.color = window.accordionMode ? 'var(--sw-gold)' : '#71717a';
    }
    const dockBtn = document.getElementById('btnToggleBottomDock');
    if (dockBtn) {
      dockBtn.innerText = window.bottomDockMode ? 'Dok: WŁ' : 'Dok: WYŁ';
      dockBtn.style.color = window.bottomDockMode ? 'var(--sw-gold)' : '#71717a';
    }
  }
  if (btnRenameDept) {
    btnRenameDept.style.display = canManageDept ? 'block' : 'none';
    btnRenameDept.onclick = (e) => {
      e.stopPropagation();
      if (targetSub) window.openRenameFolderModal(targetSub.relPath, targetSub.title);
    };
  }
  if (btnMoveDept) {
    btnMoveDept.style.display = canManageDept ? 'block' : 'none';
    btnMoveDept.onclick = (e) => {
      e.stopPropagation();
      if (targetSub) window.openMoveFolderModal(targetSub.relPath, targetSub.title);
    };
  }
  if (btnDeleteDept) {
    btnDeleteDept.style.display = canManageDept ? 'block' : 'none';
    btnDeleteDept.onclick = (e) => {
      e.stopPropagation();
      if (targetSub) window.openDeleteFolderModal(targetSub.relPath, targetSub.title);
    };
  }

  if (!targetSub) {
    sidebarNav.innerHTML = '';
    return;
  }

  expandedDirs = {};
  const currentHash = decodeURIComponent(window.location.hash.replace('#/', ''));
  if (currentHash && !currentHash.startsWith('kanban') && !currentHash.startsWith('login') && !currentHash.startsWith('tool/')) {
    const hashParts = currentHash.split('/');
    let pathAcc = '';
    for (let i = 0; i < hashParts.length - 1; i++) {
      pathAcc = pathAcc ? `${pathAcc}/${hashParts[i]}` : hashParts[i];
      expandedDirs[pathAcc] = true;
    }
  }

  function sortItemsFilesFirst(list, parentRel = '') {
    if (!list || !Array.isArray(list)) return [];
    const orderMap = (navigationData && navigationData.sidebarOrder && typeof navigationData.sidebarOrder === 'object')
      ? navigationData.sidebarOrder
      : {};
    const customList = (parentRel && Array.isArray(orderMap[parentRel])) ? orderMap[parentRel] : null;
    return [...list].sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'file' ? -1 : 1;
      }
      const nameA = a.relPath ? a.relPath.split('/').pop() : (a.title || '');
      const nameB = b.relPath ? b.relPath.split('/').pop() : (b.title || '');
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

  function countFilesRecursive(it) {
    if (!it) return 0;
    if (it.type === 'file') return 1;
    let count = 0;
    for (const child of (it.items || [])) {
      count += countFilesRecursive(child);
    }
    return count;
  }

  function renderTree(items, depth = 0, parentRel = '') {
    let subHtml = '';
    const sortedItems = sortItemsFilesFirst(items, parentRel);
    for (let i = 0; i < sortedItems.length; i++) {
      const item = sortedItems[i];
      const indent = depth * 12;
      const orderAttr = (depth === 0) ? ` data-order="${i}" data-rel="${escapeHtml(item.relPath)}"` : '';
      if (item.type === 'directory') {
        const isExpanded = (depth === 0 && window.bottomDockMode) ? false : (expandedDirs[item.relPath] || false);
        const dirId = 'dir-' + item.relPath.replace(/[^a-zA-Z0-9]/g, '-');
        const depthColors = ['var(--sw-gold)', '#60a5fa', '#34d399', '#a78bfa', '#cbd5e1'];
        const folderColor = depthColors[depth] || depthColors[depthColors.length - 1];
        const depthClass = `depth-${Math.min(depth, 4)}`;
        const fileCount = countFilesRecursive(item);
        const countBadge = `<span class="dir-count-badge">(${fileCount})</span>`;
        subHtml += `<li class="topic-group-header ${depthClass}" data-depth="${depth}" data-rel="${escapeHtml(item.relPath)}"${depth === 0 ? ` data-order="${i}"` : ''} style="padding-left: ${indent + 8}px; font-weight: bold; font-size: 0.72rem; color: ${folderColor}; margin-top: 3px; margin-bottom: 2px; list-style-type: none; display: flex; align-items: center; justify-content: space-between; cursor: pointer; white-space: nowrap; overflow: hidden;" onclick="toggleSidebarDir('${item.relPath}')" draggable="true" ondragstart="window.handleSidebarDragStart(event, '${item.relPath}', 'directory')" ondragover="window.handleSidebarDirDragOver(event, '${item.relPath}')" ondragleave="window.handleSidebarDragLeave(event)" ondrop="window.handleSidebarDrop(event, '${item.relPath}')" ondragend="window.handleSidebarDragEnd(event)">
          <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}${countBadge}</span>
          <div style="display:flex; align-items:center; gap:3px; flex-shrink:0;">
            ${(depth === 0) ? `<button type="button" class="btn-download-folder-zip" data-rel="${escapeHtml(item.relPath)}" data-title="${escapeHtml(item.title)}" title="Pobierz cały folder jako archiwum ZIP (wszystkie osobne pliki .md)" onclick="event.stopPropagation(); window.downloadFolderAsZip(this.dataset.rel, this.dataset.title, this)">ZIP</button><button type="button" class="btn-download-folder-md" data-rel="${escapeHtml(item.relPath)}" data-title="${escapeHtml(item.title)}" title="Pobierz całą zawartość scaloną w jeden plik Markdown (.md)" onclick="event.stopPropagation(); window.downloadFolderAsMarkdown(this.dataset.rel, this.dataset.title, this)">MD</button>` : ''}
            <button type="button" class="btn-rename-folder-tree" title="Zmień nazwę tego folderu" onclick="event.stopPropagation(); window.openRenameFolderModal('${item.relPath}', '${escapeHtml(item.title)}')">R</button>
            <button type="button" class="btn-move-folder-tree" title="Przenieś ten folder" onclick="event.stopPropagation(); window.openMoveFolderModal('${item.relPath}', '${escapeHtml(item.title)}')">P</button>
            <button type="button" class="btn-delete-folder-tree" title="Usuń ten folder i jego zawartość" onclick="event.stopPropagation(); window.openDeleteFolderModal('${item.relPath}', '${escapeHtml(item.title)}')">X</button>
            <span class="dir-arrow" style="font-size: 0.6rem; color: #888; font-weight: normal; margin-left: 2px;">${isExpanded ? 'v' : '>'}</span>
          </div>
        </li>`;
        subHtml += `<div id="${dirId}" data-rel="${escapeHtml(item.relPath)}"${orderAttr} style="display: ${isExpanded ? 'block' : 'none'};">`;
        subHtml += renderTree(item.items, depth + 1, item.relPath);
        subHtml += `</div>`;
      } else {
        const isFileActive = (currentHash === item.relPath);
        const itemStatus = item.status || 'untested';
        const statusTitle = itemStatus === 'tested' ? 'Przetestowane' : (itemStatus === 'partial' ? 'Testowane częściowo' : 'Nieprzetestowane');
        subHtml += `<li class="topic-item ${isFileActive ? 'active' : ''}" data-rel="${escapeHtml(item.relPath)}" data-depth="${depth}"${orderAttr} style="padding-left: ${indent + 8}px;" draggable="true" ondragstart="window.handleSidebarDragStart(event, '${item.relPath}', 'file')" ondragover="window.handleSidebarItemDragOver(event, '${item.relPath}')" ondragleave="window.handleSidebarDragLeave(event)" ondrop="window.handleSidebarItemDrop(event, '${item.relPath}')" ondragend="window.handleSidebarDragEnd(event)">
          <a href="#/${item.relPath}" title="${escapeHtml(item.title)}"><span class="status-dot status-${itemStatus}" title="Status: ${statusTitle}"></span><span class="topic-link-title">${escapeHtml(item.title)}</span><span class="topic-drag-handle" title="Przeciągnij, aby zmienić kolejność lub przenieść">::</span></a>
        </li>`;
      }
    }
    return subHtml;
  }

  let html = '';
  let itemsToRender = targetSub.items || [];
  const rootParentRel = targetSub.relPath || '';

  if (itemsToRender && itemsToRender.length > 0) {
    html = renderTree(itemsToRender, 0, rootParentRel);
  } else {
    html = renderTree((targetSub.files || []).map(f => ({ type: 'file', title: f.title, relPath: f.relPath, status: f.status })), 0, rootParentRel);
  }
  sidebarNav.innerHTML = html;

  if (window.bottomDockMode) {
    let targetRelToDock = '';
    if (window.activeDockedRelPath) {
      const exists = sidebarNav.querySelector(`li.topic-group-header.depth-0[data-rel="${CSS.escape(window.activeDockedRelPath)}"]`);
      if (exists) targetRelToDock = window.activeDockedRelPath;
    }
    if (!targetRelToDock && currentHash) {
      const topHeaders = Array.from(sidebarNav.querySelectorAll('li.topic-group-header.depth-0'));
      for (const th of topHeaders) {
        const thRel = th.getAttribute('data-rel');
        if (thRel && (currentHash === thRel || currentHash.startsWith(thRel + '/'))) {
          targetRelToDock = thRel;
          break;
        }
      }
    }
    if (!targetRelToDock) {
      const topHeaders = Array.from(sidebarNav.querySelectorAll('li.topic-group-header.depth-0'));
      for (const th of topHeaders) {
        const thRel = th.getAttribute('data-rel');
        if (thRel && expandedDirs[thRel]) {
          targetRelToDock = thRel;
          break;
        }
      }
    }

    // Wyczysc ewentualne nadmiarowe flagi depth-0 z expandedDirs poza docelowym dzialem
    sidebarNav.querySelectorAll('li.topic-group-header.depth-0').forEach(th => {
      const thRel = th.getAttribute('data-rel');
      if (thRel && thRel !== targetRelToDock) {
        expandedDirs[thRel] = false;
      }
    });

    if (targetRelToDock) {
      window.openActiveDock(targetRelToDock);
    } else {
      const dockContainer = document.getElementById('sidebarActiveDockContainer');
      if (dockContainer) {
        dockContainer.innerHTML = '';
        dockContainer.style.display = 'none';
      }
    }
  } else {
    const dockContainer = document.getElementById('sidebarActiveDockContainer');
    if (dockContainer) {
      dockContainer.innerHTML = '';
      dockContainer.style.display = 'none';
    }
  }

  const activeItem = document.querySelector('#sidebarNav .topic-item.active, #sidebarActiveDockContainer .topic-item.active');
  if (activeItem) {
    setTimeout(() => {
      activeItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  }

  const filterInput = document.getElementById('sidebarTreeFilterInput');
  if (filterInput && filterInput.value.trim()) {
    window.filterSidebarTree(filterInput.value);
  }
}


// ================= DRAG & DROP W LEWYM MENU I GÓRNYCH DZIAŁACH ================= //

window.sidebarDraggedPath = '';
window.sidebarDraggedType = 'file';

window.handleSidebarDragStart = function(event, relPath, type = 'file') {
  window.sidebarDraggedPath = relPath;
  window.sidebarDraggedType = type;
  if (event.dataTransfer) {
    event.dataTransfer.setData('text/plain', relPath);
    event.dataTransfer.setData('application/x-knowops-path', relPath);
    event.dataTransfer.setData('application/x-knowops-type', type);
    event.dataTransfer.effectAllowed = 'move';
  }
};

function getSidebarParentRel(relPath) {
  if (!relPath || !relPath.includes('/')) return '';
  return relPath.substring(0, relPath.lastIndexOf('/'));
}

function clearSidebarDropIndicators() {
  document.querySelectorAll('.sidebar-drag-over, .sidebar-drop-above, .sidebar-drop-below').forEach(el => {
    el.classList.remove('sidebar-drag-over', 'sidebar-drop-above', 'sidebar-drop-below');
  });
}

function findItemsContainerByParentRel(parentRelPath) {
  if (!navigationData || !Array.isArray(navigationData.categories)) return null;
  for (const cat of navigationData.categories) {
    for (const sub of (cat.subcategories || [])) {
      if (sub.relPath === parentRelPath) {
        return sub.items || (sub.files || []).map(f => ({ type: 'file', title: f.title, relPath: f.relPath, status: f.status }));
      }
      const stack = [...(sub.items || [])];
      while (stack.length > 0) {
        const node = stack.shift();
        if (node && node.type === 'directory') {
          if (node.relPath === parentRelPath) {
            return node.items || [];
          }
          if (Array.isArray(node.items)) {
            stack.push(...node.items);
          }
        }
      }
    }
  }
  return null;
}

function getSortedSiblingNamesForParent(parentRelPath) {
  const items = findItemsContainerByParentRel(parentRelPath) || [];
  const orderMap = (navigationData && navigationData.sidebarOrder && typeof navigationData.sidebarOrder === 'object')
    ? navigationData.sidebarOrder
    : {};
  const customList = Array.isArray(orderMap[parentRelPath]) ? orderMap[parentRelPath] : null;
  const sorted = [...items].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'file' ? -1 : 1;
    const nameA = a.relPath ? a.relPath.split('/').pop() : '';
    const nameB = b.relPath ? b.relPath.split('/').pop() : '';
    if (customList && customList.length > 0) {
      const idxA = customList.indexOf(nameA);
      const idxB = customList.indexOf(nameB);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
    }
    return nameA.localeCompare(nameB, 'pl', { numeric: true });
  });
  return sorted.map(it => it.relPath.split('/').pop()).filter(Boolean);
}

async function saveSidebarOrderForParent(parentRelPath, orderedNames) {
  if (!navigationData.sidebarOrder || typeof navigationData.sidebarOrder !== 'object') {
    navigationData.sidebarOrder = {};
  }
  navigationData.sidebarOrder[parentRelPath] = orderedNames;
  renderSidebar();

  try {
    const res = await fetch('/api/sidebar-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parentRelPath, order: orderedNames })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nie udało się zapisać kolejności.');
    if (data.navigation) {
      navigationData = data.navigation;
      renderSidebar();
    } else if (data.sidebarOrder) {
      navigationData.sidebarOrder = data.sidebarOrder;
    }
    if (typeof showToast === 'function') {
      showToast('Zapisano kolejność w menu bocznym', 'success');
    }
  } catch (err) {
    console.error('[SidebarOrder] Błąd zapisu kolejności:', err);
    if (typeof showToast === 'function') {
      showToast('Błąd zapisu kolejności: ' + err.message, 'error');
    }
    await loadNavigation();
  }
}

function reorderNamesRelative(names, sourceName, targetName, position) {
  const list = names.filter(n => n !== sourceName);
  const targetIdx = list.indexOf(targetName);
  if (targetIdx === -1) {
    list.push(sourceName);
    return list;
  }
  const insertIdx = position === 'below' ? targetIdx + 1 : targetIdx;
  list.splice(insertIdx, 0, sourceName);
  return list;
}

window.handleSidebarDragEnd = function() {
  clearSidebarDropIndicators();
  window.sidebarDraggedPath = '';
};

window.handleSidebarDragOver = function(event) {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
  const targetEl = event.currentTarget;
  if (targetEl && !targetEl.classList.contains('sidebar-drag-over')) {
    targetEl.classList.add('sidebar-drag-over');
  }
};

window.handleSidebarDirDragOver = function(event, targetDirRelPath) {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
  const targetEl = event.currentTarget;
  if (!targetEl) return;

  const sourceRelPath = window.sidebarDraggedPath;
  const draggedType = window.sidebarDraggedType || 'file';
  if (draggedType === 'directory' && sourceRelPath && sourceRelPath !== targetDirRelPath && getSidebarParentRel(sourceRelPath) === getSidebarParentRel(targetDirRelPath)) {
    const rect = targetEl.getBoundingClientRect();
    const offsetY = event.clientY - rect.top;
    const ratio = rect.height > 0 ? offsetY / rect.height : 0.5;
    targetEl.classList.remove('sidebar-drag-over', 'sidebar-drop-above', 'sidebar-drop-below');
    if (ratio < 0.28) {
      targetEl.classList.add('sidebar-drop-above');
    } else if (ratio > 0.72) {
      targetEl.classList.add('sidebar-drop-below');
    } else {
      targetEl.classList.add('sidebar-drag-over');
    }
    return;
  }

  targetEl.classList.remove('sidebar-drop-above', 'sidebar-drop-below');
  if (!targetEl.classList.contains('sidebar-drag-over')) {
    targetEl.classList.add('sidebar-drag-over');
  }
};

window.handleSidebarItemDragOver = function(event, targetFileRelPath) {
  const sourceRelPath = window.sidebarDraggedPath;
  const draggedType = window.sidebarDraggedType || 'file';
  if (draggedType !== 'file' || !sourceRelPath || sourceRelPath === targetFileRelPath) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
  const targetEl = event.currentTarget;
  if (!targetEl) return;

  const rect = targetEl.getBoundingClientRect();
  const isBelow = (event.clientY - rect.top) > (rect.height / 2);
  targetEl.classList.remove('sidebar-drop-above', 'sidebar-drop-below', 'sidebar-drag-over');
  targetEl.classList.add(isBelow ? 'sidebar-drop-below' : 'sidebar-drop-above');
};

window.handleSidebarItemDrop = async function(event, targetFileRelPath) {
  event.preventDefault();
  event.stopPropagation();
  const targetEl = event.currentTarget;
  const position = (targetEl && targetEl.classList.contains('sidebar-drop-below')) ? 'below' : 'above';
  clearSidebarDropIndicators();

  const sourceRelPath = (event.dataTransfer && event.dataTransfer.getData('text/plain')) || window.sidebarDraggedPath;
  const draggedType = (event.dataTransfer && event.dataTransfer.getData('application/x-knowops-type')) || window.sidebarDraggedType || 'file';
  if (draggedType !== 'file' || !sourceRelPath || !targetFileRelPath || sourceRelPath === targetFileRelPath) return;

  const sourceParent = getSidebarParentRel(sourceRelPath);
  const targetParent = getSidebarParentRel(targetFileRelPath);
  const sourceName = sourceRelPath.split('/').pop();
  const targetName = targetFileRelPath.split('/').pop();

  if (sourceParent === targetParent) {
    const siblingNames = getSortedSiblingNamesForParent(targetParent);
    const updatedOrder = reorderNamesRelative(siblingNames, sourceName, targetName, position);
    await saveSidebarOrderForParent(targetParent, updatedOrder);
    return;
  }

  // Jeśli plik pochodzi z innego folderu: najpierw przenieś go do folderu docelowego
  if (targetParent) {
    await window.handleSidebarDrop(event, targetParent);
  }
};

window.handleSidebarDragLeave = function(event) {
  event.stopPropagation();
  const targetEl = event.currentTarget;
  if (targetEl && (!event.relatedTarget || !targetEl.contains(event.relatedTarget))) {
    targetEl.classList.remove('sidebar-drag-over', 'sidebar-drop-above', 'sidebar-drop-below');
  }
};

window.handleSidebarDrop = async function(event, targetDirRelPath) {
  event.preventDefault();
  event.stopPropagation();
  const targetEl = event.currentTarget;
  const dropReorderPos = targetEl
    ? (targetEl.classList.contains('sidebar-drop-above') ? 'above' : (targetEl.classList.contains('sidebar-drop-below') ? 'below' : ''))
    : '';
  clearSidebarDropIndicators();

  const sourceRelPath = (event.dataTransfer && event.dataTransfer.getData('text/plain')) || window.sidebarDraggedPath;
  const draggedType = (event.dataTransfer && event.dataTransfer.getData('application/x-knowops-type')) || window.sidebarDraggedType || 'file';
  if (!sourceRelPath || !targetDirRelPath) return;

  if (draggedType === 'directory') {
    const sourceParent = getSidebarParentRel(sourceRelPath);
    const targetParent = getSidebarParentRel(targetDirRelPath);
    if (dropReorderPos && sourceRelPath !== targetDirRelPath && sourceParent === targetParent) {
      const siblingNames = getSortedSiblingNamesForParent(targetParent);
      const updatedOrder = reorderNamesRelative(siblingNames, sourceRelPath.split('/').pop(), targetDirRelPath.split('/').pop(), dropReorderPos);
      await saveSidebarOrderForParent(targetParent, updatedOrder);
      return;
    }
    if (targetDirRelPath === sourceRelPath || targetDirRelPath.startsWith(sourceRelPath + '/')) {
      alert('Niedozwolona operacja: nie można przenieść folderu do samego siebie ani do jego podfolderu.');
      return;
    }
    const currentFolder = sourceRelPath.includes('/') ? sourceRelPath.substring(0, sourceRelPath.lastIndexOf('/')) : '';
    if (currentFolder === targetDirRelPath) {
      return;
    }
    const folderName = sourceRelPath.split('/').pop();

    try {
      const res = await fetch('/api/move-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceRelPath: sourceRelPath,
          targetParentRelPath: targetDirRelPath,
          newFolderName: folderName
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Nieznany błąd serwera');

      // Aktualizacja adresu URL, jeśli aktywny dokument był wewnątrz przeniesionego folderu
      const currentHash = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
      if (currentHash.startsWith(sourceRelPath + '/')) {
        const newDocRel = currentHash.replace(sourceRelPath, data.relPath);
        window.location.hash = `#/${newDocRel}`;
      }

      expandedDirs[data.relPath] = true;
      await loadNavigation();
    } catch (err) {
      alert(`Błąd podczas przenoszenia folderu: ${err.message}`);
    }
    return;
  }

  const currentFolder = sourceRelPath.includes('/') ? sourceRelPath.substring(0, sourceRelPath.lastIndexOf('/')) : '';
  if (currentFolder === targetDirRelPath) {
    return;
  }

  const filename = sourceRelPath.split('/').pop();

  try {
    const res = await fetch('/api/move-page', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceRelPath: sourceRelPath,
        targetCategoryRel: targetDirRelPath,
        targetFilename: filename
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nieznany błąd serwera');

    expandedDirs[targetDirRelPath] = true;
    if (typeof window.renameDocTab === 'function') {
      window.renameDocTab(sourceRelPath, data.relPath);
    }
    await loadNavigation();
    window.location.hash = `#/${data.relPath}`;
  } catch (err) {
    alert(`Błąd podczas przenoszenia pliku: ${err.message}`);
  }
};

// ================= WIELOZAKŁADKOWOŚĆ DOKUMENTÓW I NARZĘDZI (DOC TABS) ================= //

const MAX_APP_TABS = 5;
const MAX_DOC_TABS = 15;
const DOC_TABS_STORAGE_KEY = 'knowops_doc_tabs';
const DOC_BROWSING_TAB_STORAGE_KEY = 'knowops_browsing_tab';
let openDocTabs = [];
let browsingTab = null;

function isToolPath(path) {
  const clean = String(path || '').replace(/^#\/?/, '').trim();
  return clean === 'kanban' || clean === 'playbooks' || clean === 'notes' || clean.startsWith('tool/');
}
window.isToolPath = isToolPath;

function loadBrowsingTabFromStorage() {
  try {
    const raw = sessionStorage.getItem(DOC_BROWSING_TAB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.path === 'string' && parsed.path.trim()) {
        return {
          path: parsed.path.trim(),
          title: String(parsed.title || '').trim() || getDocTabTitleForPath(parsed.path)
        };
      }
    }
  } catch (e) {
    console.warn('[DocTabs] Błąd odczytu karty roboczej z sessionStorage:', e);
  }
  return null;
}

function saveBrowsingTabToStorage() {
  try {
    if (browsingTab && browsingTab.path) {
      sessionStorage.setItem(DOC_BROWSING_TAB_STORAGE_KEY, JSON.stringify(browsingTab));
    } else {
      sessionStorage.removeItem(DOC_BROWSING_TAB_STORAGE_KEY);
    }
  } catch (e) {
    console.warn('[DocTabs] Błąd zapisu karty roboczej do sessionStorage:', e);
  }
}

function getDocTabTitleForPath(path, customTitle = null) {
  if (customTitle && typeof customTitle === 'string' && customTitle.trim()) {
    return customTitle.trim();
  }
  const clean = String(path || '').replace(/^#\/?/, '').trim();
  if (!clean || clean === 'kanban') return 'Tablica Kanban';
  if (clean === 'playbooks') return 'Procedury i Playbooki';
  if (clean === 'notes') return 'Szybkie Notatki';
  if (clean === 'tool/passgen') return 'Hasłomat SecOps';
  if (clean === 'tool/cidr') return 'Kalkulator CIDR';
  if (clean === 'tool/raid') return 'Kalkulator RAID';
  if (clean === 'tool/monitor') return 'Monitor Serwera';
  if (clean === 'tool/cve') return 'Radar CVE';
  if (clean === 'tool/rss') return 'Biuletyn RSS';
  if (clean === 'tool/overtime') return 'Ewidencja Nadgodzin';
  if (clean === 'tool/mpk') return 'Projekty MPK';
  if (clean === 'tool/inventory') return 'Inwentaryzacja Sprzętu';
  if (clean === 'tool/instrukcja') return 'Instrukcja Obsługi';
  if (clean === 'tool/admin') return 'Centrum Administracyjne';

  const lastPart = clean.split('/').pop() || clean;
  return lastPart.replace(/\.md$/i, '').replace(/_/g, ' ');
}

function loadDocTabsFromStorage() {
  try {
    const raw = localStorage.getItem(DOC_TABS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const appTabs = parsed.filter(t => isToolPath(t.path)).slice(0, MAX_APP_TABS);
        const docTabs = parsed.filter(t => !isToolPath(t.path)).slice(0, MAX_DOC_TABS);
        return [...appTabs, ...docTabs].map(t => ({
          path: String(t.path || '').replace(/^#\/?/, '').trim(),
          title: String(t.title || '').trim() || getDocTabTitleForPath(t.path)
        })).filter(t => Boolean(t.path));
      }
    }
  } catch (e) {
    console.warn('[DocTabs] Błąd odczytu zakładek z localStorage:', e);
  }
  return [];
}

let docTabsSyncTimer = null;
let lastDocTabsServerUpdatedAt = 0;
let isSyncingDocTabs = false;

async function saveDocTabsToServer() {
  try {
    const res = await fetch('/api/tabs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ tabs: openDocTabs })
    });
    if (res.ok) {
      const data = await res.json();
      if (data.record && data.record.updatedAt) {
        lastDocTabsServerUpdatedAt = data.record.updatedAt;
      }
    }
  } catch (err) {
    console.warn('[DocTabs] Błąd synchronizacji zakładek z serwerem:', err);
  }
}

function scheduleSaveDocTabsToServer() {
  if (docTabsSyncTimer) clearTimeout(docTabsSyncTimer);
  docTabsSyncTimer = setTimeout(() => {
    saveDocTabsToServer();
  }, 400);
}

function saveDocTabsToStorage() {
  try {
    localStorage.setItem(DOC_TABS_STORAGE_KEY, JSON.stringify(openDocTabs));
  } catch (e) {
    console.warn('[DocTabs] Błąd zapisu zakładek do localStorage:', e);
  }
  scheduleSaveDocTabsToServer();
}

async function syncDocTabsFromServer() {
  if (isSyncingDocTabs) return;
  isSyncingDocTabs = true;
  try {
    const res = await fetch('/api/tabs?t=' + Date.now());
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.tabs)) {
        const serverAppTabs = data.tabs.filter(t => isToolPath(t.path)).slice(0, MAX_APP_TABS);
        const serverDocTabs = data.tabs.filter(t => !isToolPath(t.path)).slice(0, MAX_DOC_TABS);
        const serverTabs = [...serverAppTabs, ...serverDocTabs];
        const currentJson = JSON.stringify(openDocTabs);
        const serverJson = JSON.stringify(serverTabs);
        if (serverTabs.length > 0 && currentJson !== serverJson) {
          openDocTabs = serverTabs;
          try {
            localStorage.setItem(DOC_TABS_STORAGE_KEY, JSON.stringify(openDocTabs));
          } catch (e) {}
          renderDocTabs();
        } else if (serverTabs.length === 0 && openDocTabs.length > 0) {
          saveDocTabsToServer();
        }
        if (data.updatedAt) {
          lastDocTabsServerUpdatedAt = data.updatedAt;
        }
      }
    }
  } catch (err) {
    console.warn('[DocTabs] Błąd pobierania zakładek z serwera:', err);
  } finally {
    isSyncingDocTabs = false;
  }
}

function registerDocTab(path, customTitle = null) {
  const cleanPath = String(path || '').replace(/^#\/?/, '').trim() || 'kanban';
  const resolvedTitle = getDocTabTitleForPath(cleanPath, customTitle);
  const isApp = isToolPath(cleanPath);

  const existingIdx = openDocTabs.findIndex(t => t.path === cleanPath);
  if (existingIdx !== -1) {
    if (customTitle && openDocTabs[existingIdx].title !== customTitle) {
      openDocTabs[existingIdx].title = customTitle;
    }
  } else {
    if (isApp) {
      const appTabs = openDocTabs.filter(t => isToolPath(t.path));
      if (appTabs.length >= MAX_APP_TABS) {
        const currentActivePath = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).trim() || 'kanban';
        let evictTab = appTabs.find(t => t.path !== currentActivePath) || appTabs[0];
        if (evictTab) {
          const evictIdx = openDocTabs.findIndex(t => t.path === evictTab.path);
          if (evictIdx !== -1) openDocTabs.splice(evictIdx, 1);
        }
      }
    } else {
      const docTabs = openDocTabs.filter(t => !isToolPath(t.path));
      if (docTabs.length >= MAX_DOC_TABS) {
        const currentActivePath = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).trim() || 'kanban';
        let evictTab = docTabs.find(t => t.path !== currentActivePath) || docTabs[0];
        if (evictTab) {
          const evictIdx = openDocTabs.findIndex(t => t.path === evictTab.path);
          if (evictIdx !== -1) openDocTabs.splice(evictIdx, 1);
        }
      }
    }
    openDocTabs.push({
      path: cleanPath,
      title: resolvedTitle
    });
  }

  if (browsingTab && browsingTab.path === cleanPath) {
    browsingTab = null;
    saveBrowsingTabToStorage();
  }

  saveDocTabsToStorage();
  renderDocTabs();
}

function hideArticleActionBar() {
  currentArticlePath = '';
  window.currentArticleStatus = null;
  window.currentMtime = '';
  const bar = document.getElementById('articleActionBar');
  if (bar) {
    bar.style.display = 'none';
    bar.innerHTML = '';
  }
  const tabsBar = document.getElementById('docTabsBar');
  if (tabsBar) {
    tabsBar.classList.add('no-action-bar');
  }
}
window.hideArticleActionBar = hideArticleActionBar;

function getArticleWidthMode() {
  return localStorage.getItem('knowops_article_width_mode') === 'full' ? 'full' : 'readable';
}

function isArticleTocVisible() {
  return localStorage.getItem('knowops_article_toc_visible') !== 'false';
}

window.toggleArticleToc = function() {
  const next = !isArticleTocVisible();
  localStorage.setItem('knowops_article_toc_visible', next ? 'true' : 'false');
  renderDocTabs();
};

function applyArticleWidthMode(isArticleView) {
  const contentArea = document.getElementById('articleContentArea');
  if (!contentArea) return;
  const isArticle = Boolean(isArticleView);
  contentArea.classList.toggle('is-markdown-article', isArticle);
  contentArea.classList.toggle('article-readable-prose', isArticle && getArticleWidthMode() !== 'full');
  contentArea.classList.toggle('article-toc-hidden', !isArticleTocVisible());
}

window.toggleArticleWidthMode = function() {
  const next = getArticleWidthMode() === 'full' ? 'readable' : 'full';
  localStorage.setItem('knowops_article_width_mode', next);
  renderDocTabs();
};

function renderDocTabs() {
  const container = document.getElementById('docTabsBar');
  if (!container) return;

  const headerWrapper = document.getElementById('unifiedDocHeader');
  if (headerWrapper) {
    headerWrapper.style.position = 'sticky';
    headerWrapper.style.top = '0px';
    headerWrapper.style.zIndex = '150';
  }

  const actionBar = document.getElementById('articleActionBar');
  if (actionBar) {
    actionBar.style.display = 'none';
  }
  container.classList.add('no-action-bar');

  const currentPath = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).trim() || 'kanban';
  const splitBtnText = window.isSplitViewActive ? 'Zamknij Split' : 'Podziel Ekran';
  const splitActiveCls = window.isSplitViewActive ? 'active' : '';

  const isCurrentPinned = openDocTabs.some(t => t.path === currentPath);

  // Jeśli użytkownik jest na dokumencie nieprzypiętym (roboczym), aktualizujemy kartę roboczą
  if (!isCurrentPinned) {
    let docTitle = null;
    const h1El = document.querySelector('#articleContentArea h1');
    if (h1El && h1El.innerText.trim()) {
      docTitle = h1El.innerText.trim();
    }
    browsingTab = {
      path: currentPath,
      title: getDocTabTitleForPath(currentPath, docTitle)
    };
    saveBrowsingTabToStorage();
  } else {
    if (!browsingTab) {
      browsingTab = loadBrowsingTabFromStorage();
    }
  }

  const appTabs = openDocTabs.filter(t => isToolPath(t.path)).slice(0, MAX_APP_TABS);
  const docTabs = openDocTabs.filter(t => !isToolPath(t.path)).slice(0, MAX_DOC_TABS);

  // 1. POZIOM WYŻSZY: Pasek Przypiętych Aplikacji (Oddzielny pasek powyżej zakładek dokumentów)
  let appTabsHtml = '';
  if (appTabs.length > 0) {
    for (let i = 0; i < appTabs.length; i++) {
      const tab = appTabs[i];
      const isSavedActive = (tab.path === currentPath);
      const globalIdx = openDocTabs.findIndex(t => t.path === tab.path);
      appTabsHtml += `<div class="doc-tab doc-tab-app ${isSavedActive ? 'active' : ''}" ` +
        `draggable="true" ` +
        `data-path="${escapeHtml(tab.path)}" ` +
        `data-index="${i}" ` +
        `title="${escapeHtml(tab.title)} (aplikacja - przeciągnij myszką, aby zmienić kolejność)" ` +
        `onclick="window.switchDocTab('${escapeHtml(tab.path)}')" ` +
        `ondragstart="window.handleDocTabDragStart(event, ${globalIdx})" ` +
        `ondragover="window.handleDocTabDragOver(event, ${globalIdx})" ` +
        `ondragleave="window.handleDocTabDragLeave(event)" ` +
        `ondrop="window.handleDocTabDrop(event, ${globalIdx})" ` +
        `ondragend="window.handleDocTabDragEnd(event)" ` +
        `onauxclick="if (event.button === 1) { event.preventDefault(); event.stopPropagation(); window.closeDocTab('${escapeHtml(tab.path)}', event); }">` +
        `<span class="doc-tab-title">${escapeHtml(tab.title)}</span>` +
        `<button type="button" class="doc-tab-close" title="Usuń aplikację z paska" onclick="event.stopPropagation(); window.closeDocTab('${escapeHtml(tab.path)}', event)">X</button>` +
      `</div>`;
    }
  }

  let pinnedAppsBarEl = document.getElementById('pinnedAppsBar');
  if (!pinnedAppsBarEl) {
    pinnedAppsBarEl = document.createElement('div');
    pinnedAppsBarEl.id = 'pinnedAppsBar';
    pinnedAppsBarEl.className = 'pinned-apps-bar';
    pinnedAppsBarEl.setAttribute('ondragover', 'window.handlePinnedAppsBarDragOver(event)');
    pinnedAppsBarEl.setAttribute('ondrop', 'window.handlePinnedAppsBarDrop(event)');
    if (headerWrapper && headerWrapper.parentNode) {
      headerWrapper.parentNode.insertBefore(pinnedAppsBarEl, headerWrapper);
    }
  }
  if (pinnedAppsBarEl) {
    if (appTabs.length > 0) {
      pinnedAppsBarEl.innerHTML = appTabsHtml;
      pinnedAppsBarEl.style.display = 'flex';
    } else {
      pinnedAppsBarEl.innerHTML = '';
      pinnedAppsBarEl.style.display = 'none';
    }
  }

  // 2. POZIOM NIŻSZY: Pasek Zakładek Dokumentów (wewnątrz unifiedDocHeader)
  const DOC_TAB_COLOR_PALETTE = [
    { border: "#d97706", bg: "rgba(217, 119, 6, 0.11)", hover: "rgba(217, 119, 6, 0.20)" },
    { border: "#0284c7", bg: "rgba(2, 132, 199, 0.11)", hover: "rgba(2, 132, 199, 0.20)" },
    { border: "#059669", bg: "rgba(5, 150, 105, 0.11)", hover: "rgba(5, 150, 105, 0.20)" },
    { border: "#7c3aed", bg: "rgba(124, 58, 237, 0.11)", hover: "rgba(124, 58, 237, 0.20)" },
    { border: "#e11d48", bg: "rgba(225, 29, 72, 0.11)", hover: "rgba(225, 29, 72, 0.20)" },
    { border: "#0d9488", bg: "rgba(13, 148, 136, 0.11)", hover: "rgba(13, 148, 136, 0.20)" },
    { border: "#4f46e5", bg: "rgba(79, 70, 229, 0.11)", hover: "rgba(79, 70, 229, 0.20)" },
    { border: "#65a30d", bg: "rgba(101, 163, 13, 0.11)", hover: "rgba(101, 163, 13, 0.20)" },
    { border: "#c2410c", bg: "rgba(194, 65, 12, 0.11)", hover: "rgba(194, 65, 12, 0.20)" },
    { border: "#a21caf", bg: "rgba(162, 28, 175, 0.11)", hover: "rgba(162, 28, 175, 0.20)" },
    { border: "#2563eb", bg: "rgba(37, 99, 235, 0.11)", hover: "rgba(37, 99, 235, 0.20)" },
    { border: "#16a34a", bg: "rgba(22, 163, 74, 0.11)", hover: "rgba(22, 163, 74, 0.20)" },
    { border: "#ca8a04", bg: "rgba(202, 138, 4, 0.11)", hover: "rgba(202, 138, 4, 0.20)" },
    { border: "#db2777", bg: "rgba(219, 39, 119, 0.11)", hover: "rgba(219, 39, 119, 0.20)" },
    { border: "#0891b2", bg: "rgba(8, 145, 178, 0.11)", hover: "rgba(8, 145, 178, 0.20)" }
  ];
  let tabColorMap = {};
  try {
    tabColorMap = JSON.parse(localStorage.getItem("knowops_doc_tab_colors_v1") || "{}") || {};
  } catch (e) { tabColorMap = {}; }
  const usedColorIdx = new Set();
  const nextTabColorMap = {};
  for (const tab of docTabs) {
    const existing = tabColorMap[tab.path];
    if (typeof existing === "number" && existing >= 0 && existing < DOC_TAB_COLOR_PALETTE.length && !usedColorIdx.has(existing)) {
      usedColorIdx.add(existing);
      nextTabColorMap[tab.path] = existing;
    }
  }
  for (const tab of docTabs) {
    if (typeof nextTabColorMap[tab.path] === "number") continue;
    let h = 0;
    for (let k = 0; k < tab.path.length; k++) h = (h * 31 + tab.path.charCodeAt(k)) >>> 0;
    let idx = h % DOC_TAB_COLOR_PALETTE.length;
    let guard = 0;
    while (usedColorIdx.has(idx) && guard < DOC_TAB_COLOR_PALETTE.length) {
      idx = (idx + 1) % DOC_TAB_COLOR_PALETTE.length;
      guard++;
    }
    usedColorIdx.add(idx);
    nextTabColorMap[tab.path] = idx;
  }
  try {
    localStorage.setItem("knowops_doc_tab_colors_v1", JSON.stringify(nextTabColorMap));
  } catch (e) {}

  let docTabsHtml = '';
  if (docTabs.length > 0) {
    for (let i = 0; i < docTabs.length; i++) {
      const tab = docTabs[i];
      const isSavedActive = (tab.path === currentPath);
      const globalIdx = openDocTabs.findIndex(t => t.path === tab.path);
      const cPal = DOC_TAB_COLOR_PALETTE[nextTabColorMap[tab.path] || 0];
      docTabsHtml += `<div class="doc-tab doc-tab-saved ${isSavedActive ? 'active' : ''}" ` +
        `style="--tab-accent:${cPal.border}; --tab-bg:${cPal.bg}; --tab-bg-hover:${cPal.hover};" ` +
        `draggable="true" ` +
        `data-path="${escapeHtml(tab.path)}" ` +
        `data-index="${i}" ` +
        `title="${escapeHtml(tab.title)} (dokument - przeciągnij myszką, aby zmienić kolejność)" ` +
        `onclick="window.switchDocTab('${escapeHtml(tab.path)}')" ` +
        `ondragstart="window.handleDocTabDragStart(event, ${globalIdx})" ` +
        `ondragover="window.handleDocTabDragOver(event, ${globalIdx})" ` +
        `ondragleave="window.handleDocTabDragLeave(event)" ` +
        `ondrop="window.handleDocTabDrop(event, ${globalIdx})" ` +
        `ondragend="window.handleDocTabDragEnd(event)" ` +
        `onauxclick="if (event.button === 1) { event.preventDefault(); event.stopPropagation(); window.closeDocTab('${escapeHtml(tab.path)}', event); }">` +
        `<span class="doc-tab-title">${escapeHtml(tab.title)}</span>` +
        `<button type="button" class="doc-tab-close" title="Usuń z przypiętych zakładek" onclick="event.stopPropagation(); window.closeDocTab('${escapeHtml(tab.path)}', event)">X</button>` +
      `</div>`;
    }
  }

  // 2. POZIOM NIŻEJ: Scalony wiersz operacyjny (Wariant A: akcja + karta robocza + status + narzędzia)
  let actionLeftHtml = '';

  // A. Przycisk funkcyjny PRZYPNIJ / ODEPNIJ na pozycji #1
  if (!isCurrentPinned) {
    actionLeftHtml += `<button type="button" class="btn-add-current-tab" onclick="window.togglePinCurrentPage()" title="Przypnij ten dokument do paska zakładek (Alt+T)">+ PRZYPNIJ</button>`;
  } else {
    actionLeftHtml += `<button type="button" class="btn-add-current-tab is-pinned" onclick="window.togglePinCurrentPage()" title="Odepnij ten dokument z paska zakładek (Alt+T)">ODEPNIJ</button>`;
  }

  // B. Stała Karta Robocza (Browsing Tab - niebieski akcent)
  if (browsingTab && browsingTab.path) {
    const isBrowsingActive = (browsingTab.path === currentPath && !isCurrentPinned);
    actionLeftHtml += `<div class="doc-tab doc-tab-browsing ${isBrowsingActive ? 'active' : ''}" data-path="${escapeHtml(browsingTab.path)}" title="${escapeHtml(browsingTab.title)} (karta robocza)" onclick="window.switchDocTab('${escapeHtml(browsingTab.path)}')" onauxclick="if (event.button === 1) { event.preventDefault(); event.stopPropagation(); window.closeBrowsingTab(event); }">` +
      `<span class="doc-tab-title">${escapeHtml(browsingTab.title)}</span>` +
      `<button type="button" class="doc-tab-close" title="Zamknij kartę roboczą" onclick="event.stopPropagation(); window.closeBrowsingTab(event)">X</button>` +
    `</div>`;
  }

  // C. Weryfikacja widoku artykułu i wstrzyknięcie badge statusu oraz modyfikacji do lewej sekcji
  const isArticleView = Boolean(currentArticlePath && (currentArticlePath === currentPath || currentPath.endsWith('.md')));
  applyArticleWidthMode(isArticleView);

  if (isArticleView) {
    const docStatus = window.currentArticleStatus || 'untested';
    const statusBadgeLabels = {
      'tested': 'STATUS: PRZETESTOWANE',
      'partial': 'STATUS: CZĘŚCIOWO',
      'untested': 'STATUS: NIEPRZETESTOWANE'
    };
    const currentStatusText = statusBadgeLabels[docStatus] || 'STATUS: NIEPRZETESTOWANE';

    actionLeftHtml += `
      <div class="article-status-container">
        <button type="button" id="btnArticleStatusBadge" class="btn-status-badge status-${docStatus}" onclick="window.toggleStatusDropdown(event)" title="Kliknij, aby zmienić stopień przetestowania procedury">
          <span class="status-indicator-dot"></span>
          <span id="articleStatusLabel">${currentStatusText}</span>
          <span style="font-size:0.55rem; margin-left:3px; opacity:0.7;">▼</span>
        </button>
        <div id="articleStatusDropdown" class="article-status-dropdown" style="display:none;">
          <div class="status-dropdown-item ${docStatus === 'tested' ? 'selected' : ''}" onclick="window.setArticleVerificationStatus('tested')">
            <span class="status-dot status-tested"></span>
            <span>Przetestowane (100% zweryfikowana)</span>
          </div>
          <div class="status-dropdown-item ${docStatus === 'partial' ? 'selected' : ''}" onclick="window.setArticleVerificationStatus('partial')">
            <span class="status-dot status-partial"></span>
            <span>Testowane częściowo (wymaga uwagi)</span>
          </div>
          <div class="status-dropdown-item ${docStatus === 'untested' ? 'selected' : ''}" onclick="window.setArticleVerificationStatus('untested')">
            <span class="status-dot status-untested"></span>
            <span>Nieprzetestowane (teoria / AI)</span>
          </div>
        </div>
      </div>`;

    if (window.currentMtime) {
      actionLeftHtml += `<span class="doc-tabs-mtime" title="Ostatnia modyfikacja: ${escapeHtml(window.currentMtime)}">mod: <span style="color:#ffffff; font-weight:600;">${escapeHtml(window.currentMtime)}</span></span>`;
    }
  }

  // D. Prawa strona: Przyciski operacyjne artykułu oraz Split View
  let actionRightHtml = '';
  if (isArticleView) {
    actionRightHtml += `
      <button class="btn-action" style="background:#27272a; border:1px solid #3f3f46; color:#ffffff; font-weight:600; font-size:0.68rem; padding:3px 7px; border-radius:4px; cursor:pointer;" onclick="copyCurrentArticleMarkdown(this)" title="Skopiuj zawartość artykułu (Markdown) do schowka">KOPIUJ</button>
      <button class="btn-action" style="background:#0f766e; border:1px solid #14b8a6; color:#ffffff; font-weight:600; font-size:0.68rem; padding:3px 7px; border-radius:4px; cursor:pointer;" onclick="exportArticleOfflineHtml()" title="Pobierz ten artykuł jako samodzielny plik HTML ze zdjęciami Base64">EKSPORTUJ</button>
      <button class="btn-action" style="background:#27272a; border:1px solid #3f3f46; color:#ffffff; font-weight:600; font-size:0.68rem; padding:3px 7px; border-radius:4px; cursor:pointer;" onclick="window.print()" title="Drukuj lub zapisz jako PDF (Ctrl+P)">DRUKUJ</button>
      <button class="btn-action" style="background:#166534; border:1px solid #22c55e; color:#ffffff; font-weight:600; font-size:0.68rem; padding:3px 7px; border-radius:4px; cursor:pointer;" onclick="openCreateItemModalForCurrentFolder()" title="Dodaj stronę lub dział w bieżącym folderze">+ DODAJ STRONĘ / DZIAŁ</button>
      <button class="btn-action" style="background:#0f172a; border:1px solid #0284c7; color:#38bdf8; font-weight:600; font-size:0.68rem; padding:3px 7px; border-radius:4px; cursor:pointer;" onclick="openDocumentHistoryModal()" title="Historia wersji tego artykułu (do 10 wersji)">HISTORIA</button>
      <button class="btn-action" style="background:var(--sw-gold); color:#000000; font-weight:600; font-size:0.68rem; padding:3px 7px; border-radius:4px; cursor:pointer;" onclick="openEditorModal()" title="Edytuj ten dokument (Markdown)">EDYTUJ</button>
    `;
    const isFullWidthMode = getArticleWidthMode() === 'full';
    actionRightHtml += `<button type="button" id="btnToggleArticleWidth" class="btn-article-width-toggle ${isFullWidthMode ? 'active' : ''}" onclick="window.toggleArticleWidthMode()" title="Przełącz szerokość akapitów w artykule: Czytelna (optymalna długość linii, tabele/kod 100%) / Pełna (100%)">${isFullWidthMode ? 'Tekst: Pełny' : 'Tekst: Czytelny'}</button>`;
    const tocOn = isArticleTocVisible();
    actionRightHtml += `<button type="button" id="btnToggleArticleToc" class="btn-article-width-toggle ${tocOn ? 'active' : ''}" onclick="window.toggleArticleToc()" title="Pokaż lub ukryj spis treści artykułu po prawej">${tocOn ? 'Spis: WŁ' : 'Spis: WYŁ'}</button>`;
  }

  // E. Przycisk Split View
  actionRightHtml += `<button type="button" class="btn-split-toggle ${splitActiveCls}" onclick="window.toggleSplitView()" title="Podziel ekran na dwie kolumny (Alt+D)">${splitBtnText}</button>`;

  const actionRowHtml = `<div class="doc-tabs-action-left">${actionLeftHtml}</div><div class="doc-tabs-action-right">${actionRightHtml}</div>`;

  let html = '';
  if (docTabs.length > 0) {
    html += `<div class="doc-tabs-pinned-row doc-tabs-docs-row" id="docTabsPinnedRow" ondragover="window.handleDocTabsPinnedRowDragOver(event)" ondrop="window.handleDocTabsPinnedRowDrop(event)">${docTabsHtml}</div>`;
  }
  html += `<div class="doc-tabs-action-row" id="docTabsActionRow">${actionRowHtml}</div>`;

  container.innerHTML = html;

  const activeTabEl = document.querySelector('.doc-tab.active');
  if (activeTabEl) {
    const tabRow = activeTabEl.closest('.pinned-apps-bar') || activeTabEl.closest('.doc-tabs-pinned-row') || activeTabEl.closest('.doc-tabs-action-row');
    if (tabRow && tabRow.scrollWidth > tabRow.clientWidth) {
      const tabLeft = activeTabEl.offsetLeft;
      const tabRight = tabLeft + activeTabEl.offsetWidth;
      if (tabLeft < tabRow.scrollLeft) {
        tabRow.scrollLeft = tabLeft - 8;
      } else if (tabRight > tabRow.scrollLeft + tabRow.clientWidth) {
        tabRow.scrollLeft = tabRight - tabRow.clientWidth + 8;
      }
    }
  }

  if (typeof window.updateUnifiedHeaderHeight === 'function') {
    window.updateUnifiedHeaderHeight();
  }
}

window.switchDocTab = function(path) {
  if (window._isDraggingDocTab) return;
  const clean = String(path || '').replace(/^#\/?/, '').trim() || 'kanban';
  const current = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).trim() || 'kanban';
  if (current === clean) {
    renderDocTabs();
    return;
  }
  window.location.hash = '#/' + clean;
};

window.closeBrowsingTab = function(event) {
  if (event) {
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    if (typeof event.preventDefault === 'function') event.preventDefault();
  }
  const currentPath = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).trim() || 'kanban';
  const wasActive = browsingTab && (browsingTab.path === currentPath);
  browsingTab = null;
  saveBrowsingTabToStorage();

  if (wasActive) {
    if (openDocTabs.length > 0) {
      window.location.hash = '#/' + openDocTabs[0].path;
    } else {
      window.location.hash = '#/kanban';
    }
  } else {
    renderDocTabs();
  }
};

window.addCurrentPageToTabs = function() {
  const currentPath = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).trim() || 'kanban';
  let title = null;
  const h1El = document.querySelector('#articleContentArea h1');
  if (h1El && h1El.innerText.trim()) {
    title = h1El.innerText.trim();
  }
  registerDocTab(currentPath, title);
};

window.unpinDocTab = function(path) {
  const cleanPath = String(path || '').replace(/^#\/?/, '').trim() || 'kanban';
  const idx = openDocTabs.findIndex(t => t.path === cleanPath);
  if (idx !== -1) {
    const tabObj = openDocTabs[idx];
    openDocTabs.splice(idx, 1);
    saveDocTabsToStorage();
    browsingTab = { path: tabObj.path, title: tabObj.title };
    saveBrowsingTabToStorage();
    renderDocTabs();
  }
};

window.closeDocTab = function(path, event) {
  if (event) {
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    if (typeof event.preventDefault === 'function') event.preventDefault();
  }
  const cleanPath = String(path || '').replace(/^#\/?/, '').trim() || 'kanban';
  const currentPath = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).trim() || 'kanban';
  const isClosingActive = (cleanPath === currentPath);

  const idx = openDocTabs.findIndex(t => t.path === cleanPath);
  if (idx === -1) return;

  openDocTabs.splice(idx, 1);
  saveDocTabsToStorage();

  if (isClosingActive) {
    if (browsingTab && browsingTab.path && !openDocTabs.some(t => t.path === browsingTab.path)) {
      window.location.hash = '#/' + browsingTab.path;
    } else if (openDocTabs.length > 0) {
      const nextIdx = Math.min(idx, openDocTabs.length - 1);
      const nextTab = openDocTabs[nextIdx];
      window.location.hash = '#/' + nextTab.path;
    } else {
      window.location.hash = '#/kanban';
    }
  } else {
    renderDocTabs();
  }
};

window.openDocTabAndSwitch = function(path, customTitle = null) {
  const clean = String(path || '').replace(/^#\/?/, '').trim() || 'kanban';
  registerDocTab(clean, customTitle);
  if (window.location.hash === '#/' + clean) {
    renderDocTabs();
  } else {
    window.location.hash = '#/' + clean;
  }
};

window.togglePinTool = function(path, customTitle = null) {
  const clean = String(path || '').replace(/^#\/?/, '').trim() || 'kanban';
  const existingIdx = openDocTabs.findIndex(t => t.path === clean);
  if (existingIdx !== -1) {
    window.unpinDocTab(clean);
  } else {
    registerDocTab(clean, customTitle);
  }
  if (currentCategory === 'kanban_board') {
    renderSidebar();
  }
};

window.handleSidebarToolDragStart = function(event, path, title) {
  window._draggedToolPath = path;
  window._draggedToolTitle = title;
  window._isDraggingDocTab = true;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'copyMove';
    event.dataTransfer.setData('text/plain', '#/' + path);
  }
};

window.handleDocTabsPinnedRowDragOver = function(event) {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy';
  }
};

window.togglePinCurrentPage = function() {
  const currentPath = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).trim() || 'kanban';
  if (openDocTabs.some(t => t.path === currentPath)) {
    window.unpinDocTab(currentPath);
  } else {
    window.addCurrentPageToTabs();
  }
};

window.renameDocTab = function(oldPath, newPath, newTitle = null) {
  const cleanOld = String(oldPath || '').replace(/^#\/?/, '').trim();
  const cleanNew = String(newPath || '').replace(/^#\/?/, '').trim();
  const tab = openDocTabs.find(t => t.path === cleanOld);
  if (tab) {
    tab.path = cleanNew;
    if (newTitle) tab.title = newTitle;
    else tab.title = getDocTabTitleForPath(cleanNew);
    saveDocTabsToStorage();
  }
  if (browsingTab && browsingTab.path === cleanOld) {
    browsingTab.path = cleanNew;
    if (newTitle) browsingTab.title = newTitle;
    else browsingTab.title = getDocTabTitleForPath(cleanNew);
    saveBrowsingTabToStorage();
  }
  renderDocTabs();
};

window.handleDocTabDragStart = function(event, index) {
  window._draggedDocTabIndex = parseInt(index, 10);
  window._isDraggingDocTab = true;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
  }
  const el = event.currentTarget || event.target;
  if (el) el.classList.add('dragging');
};

window.handleDocTabDragOver = function(event, index) {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
  const target = event.currentTarget;
  if (!target || !target.classList.contains('doc-tab-saved')) return;
  const rect = target.getBoundingClientRect();
  const midX = rect.left + rect.width / 2;
  const isAfter = event.clientX > midX;

  target.classList.remove('drag-over-left', 'drag-over-right');
  if (isAfter) {
    target.classList.add('drag-over-right');
  } else {
    target.classList.add('drag-over-left');
  }
};

window.handleDocTabDragLeave = function(event) {
  const target = event.currentTarget;
  if (target) {
    target.classList.remove('drag-over-left', 'drag-over-right');
  }
};

window.handleDocTabDrop = function(event, targetIndex) {
  event.preventDefault();
  event.stopPropagation();

  const target = event.currentTarget;
  let isAfter = false;
  if (target) {
    const rect = target.getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    isAfter = event.clientX > midX;
    target.classList.remove('drag-over-left', 'drag-over-right');
  }

  if (window._draggedToolPath) {
    const toIndex = parseInt(targetIndex, 10);
    const p = window._draggedToolPath;
    const t = window._draggedToolTitle;
    window._draggedToolPath = null;
    window._draggedToolTitle = null;
    window._isDraggingDocTab = false;
    registerDocTab(p, t);
    if (!isNaN(toIndex) && openDocTabs.length > 1) {
      window.reorderDocTabs(openDocTabs.length - 1, toIndex, isAfter);
    }
    if (currentCategory === 'kanban_board') renderSidebar();
    return;
  }

  if (window.sidebarDraggedPath && window.sidebarDraggedType === 'file') {
    const toIndex = parseInt(targetIndex, 10);
    const p = window.sidebarDraggedPath;
    window.sidebarDraggedPath = null;
    window.sidebarDraggedType = null;
    window._isDraggingDocTab = false;
    registerDocTab(p);
    if (!isNaN(toIndex) && openDocTabs.length > 1) {
      window.reorderDocTabs(openDocTabs.length - 1, toIndex, isAfter);
    }
    return;
  }

  const fromIndex = window._draggedDocTabIndex;
  const toIndex = parseInt(targetIndex, 10);
  window._draggedDocTabIndex = null;

  if (typeof fromIndex === 'number' && !isNaN(fromIndex) && !isNaN(toIndex)) {
    window.reorderDocTabs(fromIndex, toIndex, isAfter);
  }
};

window.handleDocTabsPinnedRowDrop = function(event) {
  if (event.target && event.target.closest('.doc-tab-saved')) return;
  event.preventDefault();
  event.stopPropagation();

  if (window._draggedToolPath) {
    const p = window._draggedToolPath;
    const t = window._draggedToolTitle;
    window._draggedToolPath = null;
    window._draggedToolTitle = null;
    window._isDraggingDocTab = false;
    registerDocTab(p, t);
    if (currentCategory === 'kanban_board') renderSidebar();
    return;
  }

  if (window.sidebarDraggedPath && window.sidebarDraggedType === 'file') {
    const p = window.sidebarDraggedPath;
    window.sidebarDraggedPath = null;
    window.sidebarDraggedType = null;
    window._isDraggingDocTab = false;
    registerDocTab(p);
    return;
  }

  const fromIndex = window._draggedDocTabIndex;
  window._draggedDocTabIndex = null;
  if (typeof fromIndex === 'number' && !isNaN(fromIndex) && openDocTabs.length > 0) {
    window.reorderDocTabs(fromIndex, openDocTabs.length - 1, true);
  }
};

window.handlePinnedAppsBarDragOver = function(event) {
  if (window._isDraggingDocTab || window._draggedToolPath || (window.sidebarDraggedPath && window.sidebarDraggedType === 'file')) {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  }
};

window.handlePinnedAppsBarDrop = function(event) {
  if (event.target && event.target.closest('.doc-tab-app')) return;
  event.preventDefault();
  event.stopPropagation();

  if (window._draggedToolPath) {
    const p = window._draggedToolPath;
    const t = window._draggedToolTitle;
    window._draggedToolPath = null;
    window._draggedToolTitle = null;
    window._isDraggingDocTab = false;
    registerDocTab(p, t);
    if (currentCategory === 'kanban_board') renderSidebar();
    return;
  }

  if (window.sidebarDraggedPath && window.sidebarDraggedType === 'file') {
    const p = window.sidebarDraggedPath;
    window.sidebarDraggedPath = null;
    window.sidebarDraggedType = null;
    window._isDraggingDocTab = false;
    registerDocTab(p);
    return;
  }

  const fromIndex = window._draggedDocTabIndex;
  window._draggedDocTabIndex = null;
  if (typeof fromIndex === 'number' && !isNaN(fromIndex) && openDocTabs.length > 0) {
    window.reorderDocTabs(fromIndex, openDocTabs.length - 1, true);
  }
};

window.handleDocTabDragEnd = function(event) {
  window._draggedDocTabIndex = null;
  window._draggedToolPath = null;
  window._draggedToolTitle = null;
  setTimeout(() => {
    window._isDraggingDocTab = false;
  }, 100);
  const container = document.getElementById('docTabsPinnedRow');
  if (container) {
    const tabs = container.querySelectorAll('.doc-tab');
    tabs.forEach(t => t.classList.remove('dragging', 'drag-over-left', 'drag-over-right'));
  }
  const appsBar = document.getElementById('pinnedAppsBar');
  if (appsBar) {
    const tabs = appsBar.querySelectorAll('.doc-tab');
    tabs.forEach(t => t.classList.remove('dragging', 'drag-over-left', 'drag-over-right'));
  }
};

window.reorderDocTabs = function(fromIndex, toIndex, dropAfter = false) {
  if (typeof fromIndex !== 'number' || typeof toIndex !== 'number') return;
  if (fromIndex === toIndex && !dropAfter) return;
  if (fromIndex < 0 || fromIndex >= openDocTabs.length) return;
  if (toIndex < 0 || toIndex >= openDocTabs.length) return;

  const item = openDocTabs.splice(fromIndex, 1)[0];
  if (!item) return;

  let targetIdx = toIndex;
  if (fromIndex < toIndex) {
    targetIdx = dropAfter ? toIndex : toIndex - 1;
  } else {
    targetIdx = dropAfter ? toIndex + 1 : toIndex;
  }
  targetIdx = Math.max(0, Math.min(openDocTabs.length, targetIdx));
  openDocTabs.splice(targetIdx, 0, item);

  saveDocTabsToStorage();
  renderDocTabs();
  if (typeof window.saveDocTabsToServer === 'function') {
    window.saveDocTabsToServer();
  }
};

window.initDocTabs = function() {
  try {
    sessionStorage.removeItem('knowops_dynamic_tab');
    sessionStorage.removeItem('knowops_last_unpinned_doc');
  } catch (e) {}
  openDocTabs = loadDocTabsFromStorage();
  browsingTab = loadBrowsingTabFromStorage();
  renderDocTabs();
  syncDocTabsFromServer();
};

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    syncDocTabsFromServer();
  }
});
window.addEventListener('focus', () => {
  syncDocTabsFromServer();
});

window.MAX_APP_TABS = MAX_APP_TABS;
window.MAX_DOC_TABS = MAX_DOC_TABS;
window.handlePinnedAppsBarDragOver = window.handlePinnedAppsBarDragOver;
window.handlePinnedAppsBarDrop = window.handlePinnedAppsBarDrop;
window.registerDocTab = registerDocTab;
window.renderDocTabs = renderDocTabs;
window.openDocTabAndSwitch = window.openDocTabAndSwitch;
window.addCurrentPageToTabs = window.addCurrentPageToTabs;
window.unpinDocTab = window.unpinDocTab;
window.togglePinCurrentPage = window.togglePinCurrentPage;
window.closeBrowsingTab = window.closeBrowsingTab;
window.getBrowsingTab = () => browsingTab;
window.getOpenDocTabs = () => openDocTabs;
window.setOpenDocTabs = (tabs) => { openDocTabs = tabs; saveDocTabsToStorage(); renderDocTabs(); };
window.syncDocTabsFromServer = syncDocTabsFromServer;
window.saveDocTabsToServer = saveDocTabsToServer;
window.reorderDocTabs = window.reorderDocTabs;
window.handleDocTabDragStart = window.handleDocTabDragStart;
window.handleDocTabDragOver = window.handleDocTabDragOver;
window.handleDocTabDragLeave = window.handleDocTabDragLeave;
window.handleDocTabDrop = window.handleDocTabDrop;
window.handleDocTabDragEnd = window.handleDocTabDragEnd;
window.handleDocTabsPinnedRowDrop = window.handleDocTabsPinnedRowDrop;
window.handleDocTabsPinnedRowDragOver = window.handleDocTabsPinnedRowDragOver;
window.togglePinTool = window.togglePinTool;
window.handleSidebarToolDragStart = window.handleSidebarToolDragStart;
window.setOpenDocTabs = (tabs) => { openDocTabs = tabs; saveDocTabsToStorage(); renderDocTabs(); };
window.syncDocTabsFromServer = syncDocTabsFromServer;
window.saveDocTabsToServer = saveDocTabsToServer;

