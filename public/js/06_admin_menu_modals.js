function renderAdminCenter() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Centrum Administracyjne';

  contentArea.innerHTML = `
    <div class="admin-center-box" style="width:100%; line-height:1.6;">
      <div style="background:#111113; border:1px solid #27272a; padding:24px; border-radius:8px; margin-bottom:20px;">
        <h2 style="color:var(--sw-gold); font-size:1.2rem; font-weight:700; margin-bottom:6px; letter-spacing:0.5px;">Centrum administracyjne i konserwacja bazy wiedzy</h2>
        <p style="font-size:0.84rem; color:#a1a1aa; margin-bottom:0;">Zarządzanie bezpieczeństwem danych, kopiami zapasowymi, archiwizacją, koszem usuniętych dokumentów oraz integralnością struktury plików bazy KnowOps.</p>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:18px;">
        <div style="background:#111113; border:1px solid #27272a; border-radius:8px; padding:20px; display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <h3 style="color:#60a5fa; font-size:0.95rem; font-weight:700; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:8px;">Kopie zapasowe i bezpieczeństwo</h3>
            <p style="font-size:0.8rem; color:#d4d4d8; margin-bottom:16px;">Zarządzanie archiwami całej bazy wiedzy. Możliwość natychmiastowego pobrania pełnego archiwum ZIP lub inspekcji 7 rotacyjnych migawek generowanych przez automatyczny harmonogram serwera.</p>
          </div>
          <div style="display:flex; flex-direction:column; gap:8px;">
            <button class="btn-action" style="width:100%; background:#1e3a8a; border:1px solid #3b82f6; color:#ffffff; font-weight:700; font-size:0.75rem; padding:8px 12px; border-radius:4px; cursor:pointer;" onclick="downloadWikiZip()" title="Pobierz całą bazę wiedzy jako archiwum ZIP">Kopia ZIP (baza i media)</button>
            <button class="btn-action" style="width:100%; background:#18181b; border:1px solid #1e3a5f; color:#93c5fd; font-weight:600; font-size:0.75rem; padding:8px 12px; border-radius:4px; cursor:pointer;" onclick="openBackupsModal()" title="Zarządzanie rotacyjnymi kopiami zapasowymi">Kopie automatyczne (retencja 7)</button>
          </div>
        </div>

        <div style="background:#111113; border:1px solid #27272a; border-radius:8px; padding:20px; display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <h3 style="color:#f87171; font-size:0.95rem; font-weight:700; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:8px;">Konserwacja i kosz bazy wiedzy</h3>
            <p style="font-size:0.8rem; color:#d4d4d8; margin-bottom:16px;">Narzędzia retencji i czyszczenia. Przeglądanie kosza usuniętych artykułów i folderów oraz automatyczna detekcja i przenoszenie osieroconych plików graficznych do strefy kwarantanny.</p>
          </div>
          <div style="display:flex; flex-direction:column; gap:8px;">
            <button class="btn-action" style="width:100%; background:#18181b; border:1px solid #451a1a; color:#fca5a5; font-weight:600; font-size:0.75rem; padding:8px 12px; border-radius:4px; cursor:pointer;" onclick="openTrashDocumentsModal()" title="Kosz bazy wiedzy (przywracanie usuniętych stron i folderów)">Kosz bazy wiedzy (dokumenty i foldery)</button>
            <button class="btn-action" style="width:100%; background:#18181b; border:1px solid #3f3f46; color:#e4e4e7; font-weight:600; font-size:0.75rem; padding:8px 12px; border-radius:4px; cursor:pointer;" onclick="openOrphanedImagesModal()" title="Skanuj i usuń nieużywane grafiki">Oczyść osierocone grafiki</button>
          </div>
        </div>

        <div style="background:#111113; border:1px solid #27272a; border-radius:8px; padding:20px; display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <h3 style="color:#34d399; font-size:0.95rem; font-weight:700; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:8px;">Integralność i nazewnictwo</h3>
            <p style="font-size:0.8rem; color:#d4d4d8; margin-bottom:12px;">Automatyczna analiza i weryfikacja spójności fizycznych nazw plików Markdown z nagłówkami H1 pierwszego poziomu. Wykrywanie niezgodności oraz masowa aktualizacja.</p>
            <div id="syncFilenamesSchedulerBox" style="background:#18181b; border:1px solid #27272a; border-radius:4px; padding:10px; margin-bottom:14px; font-size:0.73rem; line-height:1.5;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <span style="font-weight:700; color:#34d399;">Harmonogram w tle:</span>
                <span style="color:#a1a1aa; font-family:monospace; font-size:0.7rem;">2x dziennie (08:00, 20:00)</span>
              </div>
              <div id="syncFilenamesSchedDetails" style="color:#71717a;">Wczytywanie stanu harmonogramu...</div>
            </div>
          </div>
          <div style="display:flex; flex-direction:column; gap:8px;">
            <button class="btn-action" style="width:100%; background:#18181b; border:1px solid #059669; color:#6ee7b7; font-weight:600; font-size:0.75rem; padding:8px 12px; border-radius:4px; cursor:pointer;" onclick="openSyncFilenamesModal()" title="Porównaj i zsynchronizuj nazwy plików Markdown z nagłówkami H1">Uporządkuj nazwy plików z H1</button>
            <button class="btn-action" style="width:100%; background:#111827; border:1px solid #1f2937; color:#9ca3af; font-weight:600; font-size:0.72rem; padding:6px 12px; border-radius:4px; cursor:pointer;" onclick="triggerFilenameSyncNow()" title="Uruchom automatyczną synchronizację nazw plików z H1 natychmiast w tle">Uruchom synchronizację teraz</button>
          </div>
        </div>

        <div style="background:#111113; border:1px solid #27272a; border-radius:8px; padding:20px; display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <h3 style="color:var(--sw-gold); font-size:0.95rem; font-weight:700; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:8px;">Import i zasilanie treścią</h3>
            <p style="font-size:0.8rem; color:#d4d4d8; margin-bottom:16px;">Importowanie plików Markdown oraz HTML z dysku lokalnego lub pobieranie artykułów z zewnętrznych adresów URL z automatyczną konwersją i sanityzacją anty-SSRF.</p>
          </div>
          <div style="display:flex; flex-direction:column; gap:8px;">
            <button class="btn-action" style="width:100%; background:var(--sw-gold); border:1px solid #ca8a04; color:#000000; font-weight:700; font-size:0.75rem; padding:8px 12px; border-radius:4px; cursor:pointer;" onclick="openImportFileModal()" title="Importuj pliki MD/HTML lub pobierz ze strony URL">Importuj plik / pobierz z adresu URL</button>
          </div>
        </div>

        <div style="background:#111113; border:1px solid #27272a; border-radius:8px; padding:20px; display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <h3 style="color:#c084fc; font-size:0.95rem; font-weight:700; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:8px;">Układ menu i grupy kategorii</h3>
            <p style="font-size:0.8rem; color:#d4d4d8; margin-bottom:16px;">Konfiguracja łączenia kategorii bazy wiedzy w zwarte grupy menu górnego (np. grupa OS łącząca systemy Microsoft oraz Linux) oraz definiowanie belek sekcyjnych.</p>
          </div>
          <div style="display:flex; flex-direction:column; gap:8px;">
            <button class="btn-action" style="width:100%; background:#581c87; border:1px solid #9333ea; color:#f3e8ff; font-weight:700; font-size:0.75rem; padding:8px 12px; border-radius:4px; cursor:pointer;" onclick="window.openCategoryGroupsModal()" title="Zarządzaj grupami menu górnego">Zarządzaj grupami menu górnego</button>
          </div>
        </div>
      </div>
    </div>
  `;
  setTimeout(() => {
    loadFilenameSyncSchedulerDetails();
  }, 50);
}
window.renderAdminCenter = renderAdminCenter;

async function loadFilenameSyncSchedulerDetails() {
  const el = document.getElementById('syncFilenamesSchedDetails');
  if (!el) return;
  try {
    const res = await fetch('/api/sync-filenames-scheduler-status?t=' + Date.now());
    const data = await res.json();
    const sched = data && data.scheduler;
    if (sched) {
      const times = (sched.scheduleTimes || ['08:00', '20:00']).join(', ');
      const lastStr = sched.lastSyncTime ? new Date(sched.lastSyncTime).toLocaleString('pl-PL') : 'Brak wcześniejszych uruchomień';
      const nextStr = sched.nextSyncTime ? new Date(sched.nextSyncTime).toLocaleString('pl-PL') : 'Brak';
      const lastRenamed = sched.lastRenamedCount || 0;
      el.innerHTML = `
        <div style="color:#d4d4d8;">Ostatnia synchronizacja: <strong style="color:#ffffff;">${lastStr}</strong> (zmieniono: ${lastRenamed})</div>
        <div style="color:#d4d4d8; margin-top:2px;">Następne uruchomienie: <strong style="color:#34d399;">${nextStr}</strong></div>
      `;
    }
  } catch (err) {
    el.innerHTML = `<span style="color:#ef4444;">Błąd pobierania statusu: ${err.message}</span>`;
  }
}
window.loadFilenameSyncSchedulerDetails = loadFilenameSyncSchedulerDetails;

window.triggerFilenameSyncNow = async function() {
  if (!confirm('Czy na pewno chcesz uruchomić automatyczną synchronizację nazw plików Markdown z nagłówkami H1 w tle?')) return;
  try {
    showToast('Uruchamianie synchronizacji nazw plików w tle...', 'info');
    const res = await fetch('/api/sync-filenames-scheduler-run', { method: 'POST' });
    const data = await res.json();
    if (data.success) {
      showToast(`Pomyślnie zsynchronizowano nazwy plików. Zmieniono: ${data.renamedCount}.`, 'success');
      loadFilenameSyncSchedulerDetails();
    } else {
      showToast(`Błąd synchronizacji: ${data.error || 'Nieznany błąd'}`, 'error');
    }
  } catch (err) {
    showToast(`Błąd wywołania API: ${err.message}`, 'error');
  }
};

// ================= ZARZĄDZANIE GRUPAMI KATEGORII I UKŁADEM MENU GÓRNEGO ================= //
window.moveSectionRow = function(btn, direction) {
  const row = btn.closest('.grp-section-row');
  if (!row) return;
  const parent = row.parentNode;
  if (!parent) return;

  if (direction === -1) {
    const prev = row.previousElementSibling;
    if (prev && prev.classList.contains('grp-section-row')) {
      parent.insertBefore(row, prev);
    }
  } else if (direction === 1) {
    const next = row.nextElementSibling;
    if (next && next.classList.contains('grp-section-row')) {
      parent.insertBefore(row, next.nextSibling);
    }
  }
};

window.moveCategoryGroup = async function(groupId, direction) {
  let groups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? [...navigationData.categoryGroups] : [];
  const idx = groups.findIndex(g => g.id === groupId);
  if (idx === -1) return;

  const targetIdx = idx + direction;
  if (targetIdx < 0 || targetIdx >= groups.length) return;

  const temp = groups[idx];
  groups[idx] = groups[targetIdx];
  groups[targetIdx] = temp;

  try {
    const res = await fetch('/api/category-groups', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ groups })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu kolejności grup');
    }
    if (!navigationData) navigationData = {};
    if (data.navigation) {
      navigationData = data.navigation;
    } else {
      navigationData.categoryGroups = data.groups || groups;
    }
    if (navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    window.renderCategoryGroupsList();
  } catch (err) {
    alert('Nie udało się zapisać nowej kolejności grup: ' + err.message);
  }
};

window.moveTopNavTile = async function(tileId, direction) {
  const categories = (navigationData && Array.isArray(navigationData.categories)) ? navigationData.categories : [];
  const categoryGroups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? navigationData.categoryGroups : [];

  const { catToGroupMap } = computeCategoryGroupData(categories, categoryGroups);

  const allTileIds = [];
  const kanban = categories.find(c => c.id === 'kanban_board');
  if (kanban) allTileIds.push(kanban.id);
  for (const grp of categoryGroups) {
    allTileIds.push(grp.id);
  }
  for (const cat of categories) {
    if (cat.id !== 'kanban_board' && !catToGroupMap.has(cat.id)) {
      allTileIds.push(cat.id);
    }
  }

  let currentOrder = (navigationData && Array.isArray(navigationData.topNavOrder) && navigationData.topNavOrder.length > 0)
    ? [...navigationData.topNavOrder]
    : [...allTileIds];

  // Uzupełnij kafelki, które jeszcze nie znalazły się w zapisanym porządku
  for (const tid of allTileIds) {
    if (!currentOrder.includes(tid)) {
      currentOrder.push(tid);
    }
  }
  // Odfiltruj nieistniejące kafelki
  currentOrder = currentOrder.filter(id => allTileIds.includes(id));

  const idx = currentOrder.indexOf(tileId);
  if (idx === -1) return;
  const targetIdx = idx + direction;
  if (targetIdx < 0 || targetIdx >= currentOrder.length) return;

  const temp = currentOrder[idx];
  currentOrder[idx] = currentOrder[targetIdx];
  currentOrder[targetIdx] = temp;

  try {
    const res = await fetch('/api/top-nav-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ order: currentOrder })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu kolejności kafelków');
    }
    if (!navigationData) navigationData = {};
    if (data.navigation) {
      navigationData = data.navigation;
    } else {
      navigationData.topNavOrder = data.order || currentOrder;
    }
    if (navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    window.renderCategoryGroupsList();
  } catch (err) {
    alert('Nie udało się zapisać kolejności kafelków: ' + err.message);
  }
};

window.resetTopNavOrder = async function() {
  try {
    const res = await fetch('/api/top-nav-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ order: [] })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd resetowania kolejności');
    }
    if (!navigationData) navigationData = {};
    if (data.navigation) {
      navigationData = data.navigation;
    } else {
      navigationData.topNavOrder = [];
    }
    if (navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    window.renderCategoryGroupsList();
    showToast('Zresetowano kolejność kafelków do domyślnego układu.', 'info');
  } catch (err) {
    showToast('Nie udało się zresetować kolejności: ' + err.message, 'error');
  }
};

/* ===== DRAG AND DROP DLA KAFELKÓW PASKA GÓRNEGO (ZAKŁADKA 1) ===== */
window.reorderTopNavTiles = async function(fromTileId, toTileId, isAfter) {
  if (!fromTileId || !toTileId || fromTileId === toTileId) return;

  const categories = (navigationData && Array.isArray(navigationData.categories)) ? navigationData.categories : [];
  const categoryGroups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? navigationData.categoryGroups : [];

  const { catToGroupMap } = computeCategoryGroupData(categories, categoryGroups);

  const allTileIds = [];
  const kanban = categories.find(c => c.id === 'kanban_board');
  if (kanban) allTileIds.push(kanban.id);
  for (const grp of categoryGroups) {
    allTileIds.push(grp.id);
  }
  for (const cat of categories) {
    if (cat.id !== 'kanban_board' && !catToGroupMap.has(cat.id)) {
      allTileIds.push(cat.id);
    }
  }

  let currentOrder = (navigationData && Array.isArray(navigationData.topNavOrder) && navigationData.topNavOrder.length > 0)
    ? [...navigationData.topNavOrder]
    : [...allTileIds];

  for (const tid of allTileIds) {
    if (!currentOrder.includes(tid)) {
      currentOrder.push(tid);
    }
  }
  currentOrder = currentOrder.filter(id => allTileIds.includes(id));

  const fromIdx = currentOrder.indexOf(fromTileId);
  const toIdx = currentOrder.indexOf(toTileId);
  if (fromIdx === -1 || toIdx === -1) return;

  const [movedItem] = currentOrder.splice(fromIdx, 1);
  let targetIdx = currentOrder.indexOf(toTileId);
  if (targetIdx === -1) {
    currentOrder.push(movedItem);
  } else {
    if (isAfter) targetIdx += 1;
    currentOrder.splice(targetIdx, 0, movedItem);
  }

  try {
    const res = await fetch('/api/top-nav-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ order: currentOrder })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu kolejności kafelków');
    }
    if (!navigationData) navigationData = {};
    if (data.navigation) {
      navigationData = data.navigation;
    } else {
      navigationData.topNavOrder = data.order || currentOrder;
    }
    if (navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    window.renderCategoryGroupsList();
  } catch (err) {
    alert('Nie udało się zapisać kolejności kafelków: ' + err.message);
  }
};

window.handleTopNavOrderDragStart = function(event, tileId) {
  if (event.target && (event.target.tagName === 'BUTTON' || event.target.tagName === 'INPUT')) {
    event.preventDefault();
    return;
  }
  window._draggedTopNavTileId = tileId;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', tileId);
  }
  const el = event.currentTarget || event.target;
  if (el) el.classList.add('dragging');
};

window.handleTopNavOrderDragOver = function(event, targetTileId) {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
  const target = event.currentTarget;
  if (!target || !target.classList.contains('top-nav-order-item')) return;
  if (window._draggedTopNavTileId === targetTileId) return;

  const rect = target.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  const isAfter = event.clientY > midY;

  target.classList.remove('drag-over-top', 'drag-over-bottom');
  if (isAfter) {
    target.classList.add('drag-over-bottom');
  } else {
    target.classList.add('drag-over-top');
  }
};

window.handleTopNavOrderDragLeave = function(event) {
  const target = event.currentTarget;
  if (target) {
    target.classList.remove('drag-over-top', 'drag-over-bottom');
  }
};

window.handleTopNavOrderDrop = function(event, targetTileId) {
  event.preventDefault();
  event.stopPropagation();
  const target = event.currentTarget;
  let isAfter = false;
  if (target) {
    const rect = target.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    isAfter = event.clientY > midY;
    target.classList.remove('drag-over-top', 'drag-over-bottom');
  }
  const fromId = window._draggedTopNavTileId;
  if (fromId && targetTileId && fromId !== targetTileId) {
    window.reorderTopNavTiles(fromId, targetTileId, isAfter);
  }
};

window.handleTopNavOrderDragEnd = function(event) {
  window._draggedTopNavTileId = null;
  const items = document.querySelectorAll('.top-nav-order-item');
  items.forEach(it => it.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom'));
};

/* ===== DRAG AND DROP BEZPOŚREDNIO NA GÓRNYM PASKU NAWIGACYJNYM ===== */
window._draggedTopBarTileId = null;

window.handleTopBarTileDragStart = function(event, tileId) {
  if (event.target && event.target.closest('.top-dropdown-menu')) {
    event.preventDefault();
    return;
  }
  window._draggedTopBarTileId = tileId;
  document.body.classList.add('top-nav-dragging');
  const navRows = document.querySelectorAll('.top-cat-nav-row');
  navRows.forEach(r => r.classList.add('is-dragging'));

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', tileId);
  }
  const item = event.currentTarget;
  if (item) {
    item.classList.add('dragging');
  }
};

window.handleTopBarTileDragOver = function(event, targetTileId) {
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
  const fromId = window._draggedTopBarTileId;
  if (!fromId || fromId === targetTileId) return;

  const item = event.currentTarget;
  if (!item) return;

  const rect = item.getBoundingClientRect();
  const isAfter = event.clientX > (rect.left + rect.width / 2);

  item.classList.toggle('drag-over-left', !isAfter);
  item.classList.toggle('drag-over-right', isAfter);
};

window.handleTopBarTileDragLeave = function(event) {
  const item = event.currentTarget;
  if (item) {
    item.classList.remove('drag-over-left', 'drag-over-right');
  }
};

window.handleTopBarTileDrop = function(event, targetTileId) {
  event.preventDefault();
  event.stopPropagation();

  const item = event.currentTarget;
  let isAfter = false;
  if (item) {
    const rect = item.getBoundingClientRect();
    isAfter = event.clientX > (rect.left + rect.width / 2);
    item.classList.remove('drag-over-left', 'drag-over-right');
  }

  const fromId = window._draggedTopBarTileId;
  window.handleTopBarTileDragEnd();

  if (fromId && targetTileId && fromId !== targetTileId) {
    window.reorderTopNavTiles(fromId, targetTileId, isAfter);
  }
};

window.handleTopBarTileDragEnd = function(event) {
  window._draggedTopBarTileId = null;
  document.body.classList.remove('top-nav-dragging');
  const navRows = document.querySelectorAll('.top-cat-nav-row');
  navRows.forEach(r => r.classList.remove('is-dragging'));

  const items = document.querySelectorAll('.top-cat-item');
  items.forEach(it => it.classList.remove('dragging', 'drag-over-left', 'drag-over-right'));
};

/* ===== DRAG AND DROP DLA KART GRUP W ZAKŁADCE 2 ===== */
window.reorderCategoryGroupsByDrag = async function(fromGroupId, toGroupId, isAfter) {
  if (!fromGroupId || !toGroupId || fromGroupId === toGroupId) return;
  let groups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? [...navigationData.categoryGroups] : [];
  const fromIdx = groups.findIndex(g => g.id === fromGroupId);
  const toIdx = groups.findIndex(g => g.id === toGroupId);
  if (fromIdx === -1 || toIdx === -1) return;

  const [moved] = groups.splice(fromIdx, 1);
  let targetIdx = groups.findIndex(g => g.id === toGroupId);
  if (targetIdx === -1) {
    groups.push(moved);
  } else {
    if (isAfter) targetIdx += 1;
    groups.splice(targetIdx, 0, moved);
  }

  try {
    const res = await fetch('/api/category-groups', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ groups })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu kolejności grup');
    }
    if (!navigationData) navigationData = {};
    if (data.navigation) {
      navigationData = data.navigation;
    } else {
      navigationData.categoryGroups = data.groups || groups;
    }
    if (navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    window.renderCategoryGroupsList();
  } catch (err) {
    alert('Nie udało się zapisać kolejności grup: ' + err.message);
  }
};

window.handleCategoryGroupDragStart = function(event, groupId) {
  if (event.target && (event.target.tagName === 'BUTTON' || event.target.tagName === 'INPUT')) {
    event.preventDefault();
    return;
  }
  window._draggedCategoryGroupId = groupId;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', groupId);
  }
  const el = event.currentTarget || event.target;
  if (el) el.classList.add('dragging');
};

window.handleCategoryGroupDragOver = function(event, targetGroupId) {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
  const target = event.currentTarget;
  if (!target || !target.classList.contains('category-group-card')) return;
  if (window._draggedCategoryGroupId === targetGroupId) return;

  const rect = target.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  const isAfter = event.clientY > midY;

  target.classList.remove('drag-over-top', 'drag-over-bottom');
  if (isAfter) {
    target.classList.add('drag-over-bottom');
  } else {
    target.classList.add('drag-over-top');
  }
};

window.handleCategoryGroupDragLeave = function(event) {
  const target = event.currentTarget;
  if (target) {
    target.classList.remove('drag-over-top', 'drag-over-bottom');
  }
};

window.handleCategoryGroupDrop = function(event, targetGroupId) {
  event.preventDefault();
  event.stopPropagation();
  const target = event.currentTarget;
  let isAfter = false;
  if (target) {
    const rect = target.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    isAfter = event.clientY > midY;
    target.classList.remove('drag-over-top', 'drag-over-bottom');
  }
  const fromId = window._draggedCategoryGroupId;
  if (fromId && targetGroupId && fromId !== targetGroupId) {
    window.reorderCategoryGroupsByDrag(fromId, targetGroupId, isAfter);
  }
};

window.handleCategoryGroupDragEnd = function(event) {
  window._draggedCategoryGroupId = null;
  const cards = document.querySelectorAll('.category-group-card');
  cards.forEach(c => c.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom'));
};

/* ===== DRAG AND DROP DLA WIERSZY SEKCJI W FORMULARZU GRUPY ===== */
window.handleGrpSectionDragStart = function(event) {
  if (event.target && (event.target.tagName === 'INPUT' || event.target.tagName === 'SELECT' || event.target.tagName === 'BUTTON')) {
    event.preventDefault();
    return;
  }
  const row = event.currentTarget || event.target.closest('.grp-section-row');
  if (!row) return;
  window._draggedGrpSectionRow = row;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', 'grp-section-row');
  }
  row.classList.add('dragging');
};

window.handleGrpSectionDragOver = function(event) {
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
  const target = event.currentTarget;
  if (!target || !target.classList.contains('grp-section-row')) return;
  if (window._draggedGrpSectionRow === target) return;

  const rect = target.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  const isAfter = event.clientY > midY;

  target.classList.remove('drag-over-top', 'drag-over-bottom');
  if (isAfter) {
    target.classList.add('drag-over-bottom');
  } else {
    target.classList.add('drag-over-top');
  }
};

window.handleGrpSectionDragLeave = function(event) {
  const target = event.currentTarget;
  if (target) {
    target.classList.remove('drag-over-top', 'drag-over-bottom');
  }
};

window.handleGrpSectionDrop = function(event) {
  event.preventDefault();
  event.stopPropagation();
  const target = event.currentTarget;
  const dragged = window._draggedGrpSectionRow;
  if (!target || !dragged || target === dragged) return;

  const rect = target.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  const isAfter = event.clientY > midY;

  target.classList.remove('drag-over-top', 'drag-over-bottom');

  const parent = target.parentNode;
  if (parent) {
    if (isAfter) {
      parent.insertBefore(dragged, target.nextSibling);
    } else {
      parent.insertBefore(dragged, target);
    }
  }
};

window.handleGrpSectionDragEnd = function(event) {
  window._draggedGrpSectionRow = null;
  const rows = document.querySelectorAll('.grp-section-row');
  rows.forEach(r => r.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom'));
};

/* ===== AUTOMATYCZNE GRUPOWANIE WG TOPOLOGII PREFIKSÓW NUMERYCZNYCH ===== */
window.autoGroupCategoriesByPrefix = async function() {
  const categories = (navigationData && Array.isArray(navigationData.categories)) ? navigationData.categories : [];
  const validCats = categories.filter(c => c.id !== 'kanban_board');
  if (validCats.length === 0) {
    alert('Brak kategorii w bazie wiedzy do pogrupowania.');
    return;
  }

  // Pogrupuj kategorie wg początkowego prefiksu numerycznego (np. 010_, 01_, 10_)
  const prefixMap = new Map();
  for (const cat of validCats) {
    const match = cat.id.match(/^(\d+)[_\s-]+/);
    if (match) {
      const prefix = match[1];
      if (!prefixMap.has(prefix)) {
        prefixMap.set(prefix, []);
      }
      prefixMap.get(prefix).push(cat);
    }
  }

  // Wybierz tylko te prefiksy, które występują więcej niż 1 raz (tak jak w topologii użytkownika)
  const repeatingPrefixes = [];
  for (const [prefix, list] of prefixMap.entries()) {
    if (list.length > 1) {
      repeatingPrefixes.push({ prefix, list });
    }
  }

  if (repeatingPrefixes.length === 0) {
    showToast('Nie znaleziono kategorii o powtarzających się prefiksach numerycznych. Wszystkie foldery mają unikalne numery.', 'info');
    return;
  }

  showToast('Automatyczne łączenie folderów o tych samych prefiksach w grupy...', 'info');

  let existingGroups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? [...navigationData.categoryGroups] : [];

  for (const { prefix, list } of repeatingPrefixes) {
    const groupId = `group_prefix_${prefix}`;
    let groupTitle = `GRUPA ${prefix}`;
    const cleanedNames = list.map(c => (c.title || c.id).replace(/^\d+[_\s-]+/, '').trim());
    if (cleanedNames.length > 0) {
      const firstWord = cleanedNames[0].split(/[_\s-]+/)[0].toUpperCase();
      if (firstWord && firstWord.length >= 2) {
        groupTitle = firstWord;
      }
    }

    const sections = list.map(c => {
      const cleanH = (c.title || c.id).replace(/^\d+[_\s-]+/, '').replace(/[_\s-]+/g, ' ').toUpperCase();
      return {
        header: cleanH,
        match: `^${c.id}$`
      };
    });

    const exIdx = existingGroups.findIndex(g => g.id === groupId);
    if (exIdx !== -1) {
      existingGroups[exIdx].sections = sections;
    } else {
      existingGroups.push({
        id: groupId,
        title: groupTitle,
        sections
      });
    }
  }

  try {
    const res = await fetch('/api/category-groups', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ groups: existingGroups })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu wygenerowanych grup');
    }
    if (!navigationData) navigationData = {};
    if (data.navigation) {
      navigationData = data.navigation;
    } else {
      navigationData.categoryGroups = data.groups || existingGroups;
    }
    if (navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    window.renderCategoryGroupsList();
    alert('Grupy menu zostały pomyślnie utworzone na podstawie topologii prefiksów!');
  } catch (err) {
    alert('Błąd automatycznego grupowania: ' + err.message);
  }
};

window.openCategoryGroupsModal = async function() {
  const modal = document.getElementById('categoryGroupsModalOverlay');
  if (!modal) return;
  modal.style.display = 'flex';
  await window.loadCategoryGroupsAndRenderList();
};

window.closeCategoryGroupsModal = function() {
  const modal = document.getElementById('categoryGroupsModalOverlay');
  if (modal) modal.style.display = 'none';
};

window.loadCategoryGroupsAndRenderList = async function() {
  try {
    const [resGroups, resOrder] = await Promise.all([
      fetch('/api/category-groups?t=' + Date.now()),
      fetch('/api/top-nav-order?t=' + Date.now())
    ]);
    if (resGroups.ok) {
      const groups = await resGroups.json();
      if (Array.isArray(groups)) {
        if (!navigationData) navigationData = {};
        navigationData.categoryGroups = groups;
      }
    }
    if (resOrder.ok) {
      const orderData = await resOrder.json();
      if (orderData && Array.isArray(orderData.order)) {
        if (!navigationData) navigationData = {};
        navigationData.topNavOrder = orderData.order;
      }
    }
  } catch (e) {
    console.warn('[CategoryGroups] Błąd pobierania konfiguracji menu:', e);
  }
  window.renderCategoryGroupsList();
};

window.categoryGroupsModalActiveTab = 'order';

window.switchCategoryGroupsModalTab = function(tabName) {
  window.categoryGroupsModalActiveTab = tabName;
  window.renderCategoryGroupsList();
};

window.renderCategoryGroupsList = function() {
  const body = document.getElementById('categoryGroupsModalBody');
  const footer = document.getElementById('categoryGroupsModalFooter');
  if (!body) return;

  const categories = (navigationData && Array.isArray(navigationData.categories)) ? navigationData.categories : [];
  const groups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? navigationData.categoryGroups : [];

  // Zmapuj przypisania kategorii do grup z automatyczną korelacją prefiksów dla zdefiniowanych grup
  const { catToGroupMap, groupDataMap } = computeCategoryGroupData(categories, groups);

  // Przygotuj listę wszystkich kafelków
  const allTiles = [];
  const kanban = categories.find(c => c.id === 'kanban_board');
  if (kanban) {
    allTiles.push({ id: 'kanban_board', type: 'kanban', title: kanban.title || 'Pulpit' });
  }
  for (const grp of groups) {
    const gData = groupDataMap.get(grp.id);
    const dynamicSectionsCount = gData ? gData.sections.length : (grp.sections || []).length;
    allTiles.push({
      id: grp.id,
      type: 'group',
      title: grp.title || grp.id,
      sectionsCount: dynamicSectionsCount
    });
  }
  for (const cat of categories) {
    if (cat.id !== 'kanban_board' && !catToGroupMap.has(cat.id)) {
      allTiles.push({ id: cat.id, type: 'category', title: cat.title || cat.id });
    }
  }

  // Sortuj domyślnie wg początkowych numerów (00, 01, 02... 99)
  sortTilesByDefaultOrder(allTiles);

  // Sortuj kafelki wg zapisanego topNavOrder
  const orderArray = (navigationData && Array.isArray(navigationData.topNavOrder) && navigationData.topNavOrder.length > 0)
    ? navigationData.topNavOrder
    : null;

  if (orderArray) {
    allTiles.sort((a, b) => {
      const idxA = orderArray.indexOf(a.id);
      const idxB = orderArray.indexOf(b.id);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return 0;
    });
  }

  const activeTab = window.categoryGroupsModalActiveTab || 'order';

  let html = `
    <!-- Nawigacja zakładek -->
    <div style="display:flex; gap:8px; border-bottom:1px solid #27272a; margin-bottom:18px;">
      <button type="button" class="btn-secondary" onclick="window.switchCategoryGroupsModalTab('order')" style="background:${activeTab === 'order' ? '#27272a' : 'transparent'}; border:1px solid ${activeTab === 'order' ? 'var(--sw-gold)' : '#27272a'}; border-bottom:none; border-radius:6px 6px 0 0; color:${activeTab === 'order' ? 'var(--sw-gold)' : '#a1a1aa'}; font-size:0.8rem; font-weight:700; padding:9px 20px; cursor:pointer; text-transform:uppercase; letter-spacing:0.5px;">
        1. Kolejność kafelków (${allTiles.length})
      </button>
      <button type="button" class="btn-secondary" onclick="window.switchCategoryGroupsModalTab('groups')" style="background:${activeTab === 'groups' ? '#27272a' : 'transparent'}; border:1px solid ${activeTab === 'groups' ? 'var(--sw-gold)' : '#27272a'}; border-bottom:none; border-radius:6px 6px 0 0; color:${activeTab === 'groups' ? 'var(--sw-gold)' : '#a1a1aa'}; font-size:0.8rem; font-weight:700; padding:9px 20px; cursor:pointer; text-transform:uppercase; letter-spacing:0.5px;">
        2. Grupy menu (${groups.length})
      </button>
    </div>
  `;

  if (activeTab === 'order') {
    // ZAKŁADKA 1: Ręczna segregacja kafelków paska górnego
    html += `
      <div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
          <div>
            <h4 style="margin:0 0 4px 0; font-size:0.88rem; color:var(--sw-gold); text-transform:uppercase;">Kolejność kafelków na pasku górnym (ręczna segregacja)</h4>
            <p style="font-size:0.75rem; color:#a1a1aa; margin:0;">Zmieniaj kolejność kafelków metodą <strong>przeciągnij i upuść (Drag &amp; Drop)</strong> lub przyciskami Góra i Dół. Kolejność na liście odpowiada kolejności od lewej do prawej na górnym pasku.</p>
          </div>
          <button type="button" class="btn-secondary" onclick="window.resetTopNavOrder()" style="font-size:0.72rem; padding:6px 12px;" title="Przywróć domyślny układ menu">
            Przywróć domyślną kolejność
          </button>
        </div>

        <div style="display:flex; flex-direction:column; gap:6px;">
    `;

    for (let idx = 0; idx < allTiles.length; idx++) {
      const tile = allTiles[idx];
      const tid = escapeHtml(tile.id);
      const tTitle = escapeHtml(tile.title);

      let badgeHtml = '';
      if (tile.type === 'kanban') {
        badgeHtml = `<span style="background:#1e3a5f; color:#93c5fd; font-size:0.65rem; padding:2px 6px; border-radius:3px; font-weight:600;">Pulpit / Kanban</span>`;
      } else if (tile.type === 'group') {
        badgeHtml = `<span style="background:#4c1d95; color:#e9d5ff; font-size:0.65rem; padding:2px 6px; border-radius:3px; font-weight:600;">Grupa menu (${tile.sectionsCount} sekcji)</span>`;
      } else {
        badgeHtml = `<span style="background:#14532d; color:#86efac; font-size:0.65rem; padding:2px 6px; border-radius:3px; font-weight:600;">Kategoria bazy wiedzy</span>`;
      }

      html += `
        <div class="top-nav-order-item" draggable="true" data-tile-id="${tid}"
             ondragstart="window.handleTopNavOrderDragStart(event, '${tid}')"
             ondragover="window.handleTopNavOrderDragOver(event, '${tid}')"
             ondragleave="window.handleTopNavOrderDragLeave(event)"
             ondrop="window.handleTopNavOrderDrop(event, '${tid}')"
             ondragend="window.handleTopNavOrderDragEnd(event)"
             style="background:#141416; border:1px solid #27272a; border-radius:6px; padding:8px 14px; display:flex; justify-content:space-between; align-items:center; gap:12px; cursor:grab;">
          <div style="display:flex; align-items:center; gap:12px; min-width:0;">
            <span class="drag-handle" title="Przeciągnij, aby przenieść ten kafelek" style="cursor:grab; font-size:1.15rem; color:#71717a; padding:0 2px; user-select:none;">:::</span>
            <span style="font-size:0.78rem; color:#71717a; font-family:monospace; width:26px;">${idx + 1}.</span>
            <span style="font-size:0.88rem; font-weight:700; color:#ffffff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${tTitle}</span>
            ${badgeHtml}
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <button type="button" class="btn-secondary" onclick="window.moveTopNavTile('${tid}', -1)" style="font-size:0.72rem; padding:4px 10px; ${idx === 0 ? 'opacity:0.35; cursor:not-allowed;' : ''}" ${idx === 0 ? 'disabled' : ''} title="Przesuń kafelek w lewo w menu górnym">Góra</button>
            <button type="button" class="btn-secondary" onclick="window.moveTopNavTile('${tid}', 1)" style="font-size:0.72rem; padding:4px 10px; ${idx === allTiles.length - 1 ? 'opacity:0.35; cursor:not-allowed;' : ''}" ${idx === allTiles.length - 1 ? 'disabled' : ''} title="Przesuń kafelek w prawo w menu górnym">Dół</button>
          </div>
        </div>
      `;
    }

    html += `
        </div>
      </div>
    `;
  } else {
    // ZAKŁADKA 2: Zdefiniowane grupy menu
    html += `
      <div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; flex-wrap:wrap; gap:10px;">
          <div>
            <h4 style="margin:0 0 4px 0; font-size:0.88rem; color:var(--sw-gold); text-transform:uppercase;">Grupy menu górnego (definiowanie kafelków i sekcji)</h4>
            <span style="font-size:0.75rem; color:#a1a1aa;">Zdefiniowane grupy łączące wiele działów w jeden kafelek: <strong style="color:#ffffff;">${groups.length}</strong>. Zmieniaj kolejność przeciągając uchwyt <strong>:::</strong> lub przyciskami.</span>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <button type="button" class="btn-secondary" onclick="window.autoGroupCategoriesByPrefix()" style="font-size:0.72rem; padding:6px 12px;" title="Automatycznie utwórz grupy z folderów posiadających ten sam numer prefiksu">
              Połącz foldery o tym samym numerze
            </button>
            <button type="button" class="btn-action" onclick="window.showEditCategoryGroupForm('')" style="font-size:0.72rem; padding:6px 14px;">
              + Dodaj nową grupę
            </button>
          </div>
        </div>
    `;

    if (groups.length === 0) {
      html += `
        <div style="background:#141416; border:1px dashed #3f3f46; border-radius:6px; padding:24px; text-align:center; color:#888; font-size:0.8rem;">
          Brak skonfigurowanych grup kategorii. Wszystkie kategorie z bazy wiedzy są wyświetlane jako pojedyncze kafelki.
        </div>
      `;
    } else {
      html += `<div style="display:flex; flex-direction:column; gap:10px;">`;
      for (let idx = 0; idx < groups.length; idx++) {
        const grp = groups[idx];
        const gid = escapeHtml(grp.id || '');
        const gTitle = escapeHtml(grp.title || 'Bez nazwy');
        const sections = grp.sections || [];
        const titlePrefixMatch = String(grp.title || '').trim().match(/^(\d+)[_\s-]+/) || String(grp.id || '').trim().match(/^(?:group_)?(\d+)/);
        let prefixBadgeHtml = '';
        if (titlePrefixMatch) {
          prefixBadgeHtml = `<span style="background:#064e3b; color:#6ee7b7; border:1px solid #059669; padding:2px 7px; border-radius:3px; font-size:0.68rem; font-weight:600; margin-left:6px;" title="Foldery o prefiksie ${titlePrefixMatch[1]}_ są automatycznie powiązane z tym kafelkiem">Auto-korelacja: ${titlePrefixMatch[1]}_*</span>`;
        }

        let sectionsSummaryHtml = '';
        if (sections.length === 0) {
          sectionsSummaryHtml = `<span style="color:#71717a; font-style:italic;">Brak zdefiniowanych sekcji (automatyczne sekcje z folderów)</span>`;
        } else {
          sectionsSummaryHtml = sections.map(s => `
            <div style="display:inline-flex; align-items:center; gap:6px; background:#1c1c1f; border:1px solid #27272a; padding:3px 8px; border-radius:4px; font-size:0.7rem;">
              <strong style="color:var(--sw-gold); font-family:monospace;">${escapeHtml(s.header)}</strong>
              <span style="color:#71717a;">-&gt;</span>
              <span style="color:#d4d4d8;">wzorzec: <code style="color:#93c5fd;">${escapeHtml(s.match)}</code></span>
            </div>
          `).join(' ');
        }

        html += `
          <div class="category-group-card" draggable="true" data-group-id="${gid}"
               ondragstart="window.handleCategoryGroupDragStart(event, '${gid}')"
               ondragover="window.handleCategoryGroupDragOver(event, '${gid}')"
               ondragleave="window.handleCategoryGroupDragLeave(event)"
               ondrop="window.handleCategoryGroupDrop(event, '${gid}')"
               ondragend="window.handleCategoryGroupDragEnd(event)"
               style="background:#141416; border:1px solid #27272a; border-radius:6px; padding:12px 16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; cursor:grab;">
            <div style="display:flex; align-items:center; gap:12px; min-width:0; flex:1;">
              <span class="drag-handle" title="Przeciągnij, aby zmienić kolejność grup" style="cursor:grab; font-size:1.15rem; color:#71717a; padding:0 2px; user-select:none;">:::</span>
              <div>
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
                  <span style="font-size:0.78rem; color:#71717a; font-family:monospace; width:22px;">${idx + 1}.</span>
                  <span style="font-size:0.92rem; font-weight:700; color:#ffffff;">Kafelek: <span style="color:var(--sw-gold);">${gTitle}</span></span>
                  ${prefixBadgeHtml}
                  <span style="font-size:0.68rem; color:#71717a; font-family:monospace;">ID: ${gid}</span>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:6px;">
                  ${sectionsSummaryHtml}
                </div>
              </div>
            </div>
            <div style="display:flex; gap:6px; align-items:center;">
              <button type="button" class="btn-secondary" onclick="window.moveCategoryGroup('${gid}', -1)" style="font-size:0.72rem; padding:5px 10px; ${idx === 0 ? 'opacity:0.35; cursor:not-allowed;' : ''}" ${idx === 0 ? 'disabled' : ''} title="Przesuń grupę w górę">Góra</button>
              <button type="button" class="btn-secondary" onclick="window.moveCategoryGroup('${gid}', 1)" style="font-size:0.72rem; padding:5px 10px; ${idx === groups.length - 1 ? 'opacity:0.35; cursor:not-allowed;' : ''}" ${idx === groups.length - 1 ? 'disabled' : ''} title="Przesuń grupę w dół">Dół</button>
              <button type="button" class="btn-secondary" onclick="window.showEditCategoryGroupForm('${gid}')" style="font-size:0.72rem; padding:5px 12px;">Edytuj</button>
              <button type="button" class="btn-danger" onclick="window.deleteCategoryGroup('${gid}')" style="font-size:0.72rem; padding:5px 12px;">Usuń</button>
            </div>
          </div>
        `;
      }
      html += `</div>`;
    }
    html += `</div>`;
  }

  body.innerHTML = html;
  if (footer) {
    footer.innerHTML = `<button type="button" class="btn-secondary" onclick="window.closeCategoryGroupsModal()">Zamknij</button>`;
  }
};

window.showEditCategoryGroupForm = function(groupId) {
  window.categoryGroupsModalActiveTab = 'groups';
  const body = document.getElementById('categoryGroupsModalBody');
  const footer = document.getElementById('categoryGroupsModalFooter');
  if (!body) return;

  const groups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? navigationData.categoryGroups : [];
  const existing = groupId ? groups.find(g => g.id === groupId) : null;

  const currentTitle = existing ? existing.title : '';
  const currentSections = existing ? (existing.sections || []) : [
    { header: 'WINDOWS', match: 'microsoft|windows' },
    { header: 'LINUX', match: 'linux' }
  ];

  let html = `
    <form id="categoryGroupEditForm" onsubmit="window.saveCategoryGroup(event, '${escapeHtml(groupId || '')}')" style="display:flex; flex-direction:column; gap:16px;">
      <div style="background:#18181b; border:1px solid #27272a; padding:14px; border-radius:6px;">
        <label style="display:block; font-size:0.75rem; font-weight:700; color:var(--sw-gold); margin-bottom:6px; text-transform:uppercase;">
          Nazwa kafelka w górnym pasku:
        </label>
        <input type="text" id="grpTitleInput" value="${escapeHtml(currentTitle)}" placeholder="np. 011_Wirtualizacja, 018_Sieci, 040_Aplikacje" required style="width:100%; max-width:480px; background:#111; border:1px solid #3f3f46; color:#fff; padding:6px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
        <p style="font-size:0.72rem; color:#888; margin:4px 0 0 0;">Taka nazwa pojawi się na kafelku w menu górnym. Wpisanie prefiksu numerycznego na początku (np. <strong>011_Wirtualizacja</strong>) włącza automatyczną korelację wszystkich folderów z tym prefiksem.</p>
      </div>

      <div style="background:#18181b; border:1px solid #27272a; padding:14px; border-radius:6px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <div>
            <label style="font-size:0.75rem; font-weight:700; color:var(--sw-gold); text-transform:uppercase;">
              Sekcje i belki nagłówkowe w menu:
            </label>
            <p style="font-size:0.72rem; color:#888; margin:2px 0 0 0;">Każda sekcja tworzy belkę nagłówkową i przypisuje do niej działy z wybranej kategorii. Możesz zmieniać ich kolejność przyciskami Góra i Dół.</p>
          </div>
          <button type="button" class="btn-secondary" onclick="window.addCategoryGroupSectionRow()" style="font-size:0.72rem; padding:5px 12px;">
            + Dodaj sekcję
          </button>
        </div>

        <div id="groupSectionsContainer" style="display:flex; flex-direction:column; gap:10px;">
          <!-- Wiersze sekcji -->
        </div>
      </div>
    </form>
  `;

  body.innerHTML = html;

  // Wstaw wiersze sekcji
  currentSections.forEach(s => {
    window.addCategoryGroupSectionRow(s.header, s.match);
  });

  if (footer) {
    footer.innerHTML = `
      <button type="submit" form="categoryGroupEditForm" class="btn-action" style="padding:6px 14px; font-size:0.75rem;">Zapisz zmiany</button>
      <button type="button" class="btn-secondary" onclick="window.renderCategoryGroupsList()" style="padding:6px 12px; font-size:0.75rem;">Anuluj</button>
    `;
  }
};

window.addCategoryGroupSectionRow = function(headerVal = '', matchVal = '') {
  const container = document.getElementById('groupSectionsContainer');
  if (!container) return;

  const availableCats = (navigationData && Array.isArray(navigationData.categories))
    ? navigationData.categories.filter(c => c.id !== 'kanban_board')
    : [];

  const row = document.createElement('div');
  row.className = 'grp-section-row';
  row.draggable = true;
  row.ondragstart = window.handleGrpSectionDragStart;
  row.ondragover = window.handleGrpSectionDragOver;
  row.ondragleave = window.handleGrpSectionDragLeave;
  row.ondrop = window.handleGrpSectionDrop;
  row.ondragend = window.handleGrpSectionDragEnd;
  row.style.cssText = 'background:#111; border:1px solid #333; border-radius:4px; padding:10px; display:flex; align-items:flex-end; gap:10px; flex-wrap:wrap; cursor:grab;';

  let catOptionsHtml = `<option value="">-- Wybierz kategorię lub wpisz wzorzec --</option>`;
  for (const c of availableCats) {
    const isSelected = matchVal && (matchVal.toLowerCase() === c.id.toLowerCase() || new RegExp(matchVal, 'i').test(c.id));
    catOptionsHtml += `<option value="${escapeHtml(c.id)}" ${isSelected ? 'selected' : ''}>[Kategoria] ${escapeHtml(c.title)} (${escapeHtml(c.id)})</option>`;
  }

  row.innerHTML = `
    <div style="display:flex; align-items:center; padding-bottom:6px;">
      <span class="drag-handle" title="Przeciągnij sekcję w górę lub w dół" style="cursor:grab; font-size:1.15rem; color:#71717a; padding:0 4px; user-select:none;">:::</span>
    </div>
    <div style="flex:1; min-width:180px;">
      <label style="display:block; font-size:0.68rem; color:#a1a1aa; margin-bottom:3px; font-weight:600;">Tytuł belki (nagłówek):</label>
      <input type="text" class="grp-sec-header" value="${escapeHtml(headerVal)}" placeholder="np. WINDOWS, LINUX, PROXMOX" required style="width:100%; background:#18181b; border:1px solid #3f3f46; color:#fff; padding:6px 10px; border-radius:3px; font-size:0.78rem; box-sizing:border-box;">
    </div>
    <div style="flex:2; min-width:240px;">
      <label style="display:block; font-size:0.68rem; color:#a1a1aa; margin-bottom:3px; font-weight:600;">Wybierz kategorię z bazy wiedzy:</label>
      <select class="grp-sec-cat-select" onchange="window.onGrpSecCatChange(this)" style="width:100%; background:#18181b; border:1px solid #3f3f46; color:#fff; padding:6px 10px; border-radius:3px; font-size:0.78rem; box-sizing:border-box;">
        ${catOptionsHtml}
      </select>
    </div>
    <div style="flex:1.5; min-width:200px;">
      <label style="display:block; font-size:0.68rem; color:#a1a1aa; margin-bottom:3px; font-weight:600;">Wzorzec dopasowania (match):</label>
      <input type="text" class="grp-sec-match" value="${escapeHtml(matchVal)}" placeholder="np. proxmox|vmware" required style="width:100%; background:#18181b; border:1px solid #3f3f46; color:#93c5fd; padding:6px 10px; border-radius:3px; font-size:0.78rem; font-family:monospace; box-sizing:border-box;">
    </div>
    <div style="display:flex; gap:6px; align-items:center;">
      <button type="button" class="btn-secondary" onclick="window.moveSectionRow(this, -1)" style="font-size:0.72rem; padding:6px 10px;" title="Przesuń tę sekcję w górę">Góra</button>
      <button type="button" class="btn-secondary" onclick="window.moveSectionRow(this, 1)" style="font-size:0.72rem; padding:6px 10px;" title="Przesuń tę sekcję w dół">Dół</button>
      <button type="button" class="btn-danger" onclick="this.closest('.grp-section-row').remove()" style="font-size:0.72rem; padding:6px 10px;" title="Usuń tę sekcję">Usuń</button>
    </div>
  `;

  container.appendChild(row);
};

window.onGrpSecCatChange = function(selectEl) {
  const row = selectEl.closest('.grp-section-row');
  if (!row) return;
  const matchInput = row.querySelector('.grp-sec-match');
  const headerInput = row.querySelector('.grp-sec-header');
  const selectedCat = selectEl.value;

  if (selectedCat && matchInput) {
    if (!matchInput.value || matchInput.value === selectEl.dataset.prevCat) {
      matchInput.value = selectedCat;
    }
    if (headerInput && !headerInput.value) {
      headerInput.value = selectedCat.toUpperCase().replace(/^\d+[_\s-]+/, '');
    }
  }
  selectEl.dataset.prevCat = selectedCat;
};

window.saveCategoryGroup = async function(event, groupId) {
  if (event) event.preventDefault();

  const titleInput = document.getElementById('grpTitleInput');
  const groupTitle = titleInput ? titleInput.value.trim() : '';
  if (!groupTitle) {
    alert('Nazwa kafelka w górnym pasku jest wymagana.');
    return;
  }

  const rows = document.querySelectorAll('.grp-section-row');
  const sections = [];
  rows.forEach(r => {
    const hInput = r.querySelector('.grp-sec-header');
    const mInput = r.querySelector('.grp-sec-match');
    const header = hInput ? hInput.value.trim() : '';
    const match = mInput ? mInput.value.trim() : '';
    if (header && match) {
      sections.push({ header, match });
    }
  });

  const titlePrefixMatch = groupTitle.match(/^(\d+)[_\s-]+/);
  if (sections.length === 0 && !titlePrefixMatch) {
    alert('Zdefiniuj przynajmniej jedną sekcję lub podaj prefiks numeryczny w nazwie (np. 011_Wirtualizacja), aby sekcje tworzyły się automatycznie.');
    return;
  }

  let groups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? [...navigationData.categoryGroups] : [];
  const targetId = groupId || `group_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;

  const updatedEntry = {
    id: targetId,
    title: groupTitle,
    sections
  };

  const existingIdx = groups.findIndex(g => g.id === targetId);
  if (existingIdx !== -1) {
    groups[existingIdx] = updatedEntry;
  } else {
    groups.push(updatedEntry);
  }

  try {
    const res = await fetch('/api/category-groups', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ groups })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu grup kategorii');
    }

    if (!navigationData) navigationData = {};
    if (data.navigation) {
      navigationData = data.navigation;
    } else {
      navigationData.categoryGroups = data.groups || groups;
    }
    if (navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    window.renderCategoryGroupsList();
  } catch (err) {
    alert('Nie udało się zapisać grupy kategorii: ' + err.message);
  }
};

window.deleteCategoryGroup = async function(groupId) {
  let groups = (navigationData && Array.isArray(navigationData.categoryGroups)) ? [...navigationData.categoryGroups] : [];
  groups = groups.filter(g => g.id !== groupId);

  try {
    const res = await fetch('/api/category-groups', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ groups })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu po usunięciu grupy');
    }

    if (!navigationData) navigationData = {};
    if (data.navigation) {
      navigationData = data.navigation;
    } else {
      navigationData.categoryGroups = data.groups || groups;
    }
    if (navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    window.renderCategoryGroupsList();
    showToast('Grupa menu została pomyślnie usunięta.', 'info');
  } catch (err) {
    showToast('Nie udało się usunąć grupy: ' + err.message, 'error');
  }
};


function buildRecursiveFolderOptions(items, prefix = '&nbsp;&nbsp;&nbsp;&nbsp;') {
  let html = '';
  for (const item of (items || [])) {
    if (item.type === 'directory') {
      html += `<option value="${item.relPath}">${prefix}[Folder] ${item.title}</option>`;
      if (item.items && item.items.length > 0) {
        html += buildRecursiveFolderOptions(item.items, prefix + '&nbsp;&nbsp;&nbsp;&nbsp;');
      }
    }
  }
  return html;
}

let movePageAllFolders = [];

function collectMoveFoldersRecursive(items, parentBreadcrumb = '', depth = 1) {
  let list = [];
  for (const item of (items || [])) {
    if (item.type === 'directory') {
      const bCrumb = parentBreadcrumb ? `${parentBreadcrumb} > ${item.title}` : item.title;
      list.push({
        relPath: item.relPath,
        title: item.title,
        breadcrumb: bCrumb,
        type: depth === 1 ? 'Dział' : 'Folder',
        depth: depth
      });
      if (item.items && item.items.length > 0) {
        list = list.concat(collectMoveFoldersRecursive(item.items, bCrumb, depth + 1));
      }
    }
  }
  return list;
}

window.renderMovePageFolderList = function(folders, selectedRelPath = '') {
  const listContainer = document.getElementById('movePageFolderList');
  const countSpan = document.getElementById('movePageFolderCount');
  if (!listContainer) return;

  if (countSpan) {
    countSpan.innerText = `${folders ? folders.length : 0} folderów`;
  }

  if (!folders || folders.length === 0) {
    listContainer.innerHTML = `<div style="padding:14px; text-align:center; color:#71717a; font-size:0.75rem;">Brak pasujących istniejących folderów w wiki. Jeśli ścieżka w polu tekstowym jest nowa, serwer utworzy ten katalog automatycznie.</div>`;
    return;
  }

  let html = '';
  for (const f of folders) {
    const isSelected = (f.relPath === selectedRelPath);
    const badgeColor = f.type === 'Kategoria' ? '#3b82f6' : (f.type === 'Dział' ? 'var(--sw-gold)' : '#a1a1aa');
    const badgeBg = f.type === 'Kategoria' ? 'rgba(59,130,246,0.15)' : (f.type === 'Dział' ? 'rgba(250,204,21,0.15)' : 'rgba(255,255,255,0.06)');
    const selectedClass = isSelected ? 'move-folder-item selected' : 'move-folder-item';

    html += `<div class="${selectedClass}" data-rel="${escapeHtml(f.relPath)}" onclick="window.selectMovePageFolder('${f.relPath}')">
      <div style="display:flex; align-items:center; gap:8px; overflow:hidden; min-width:0;">
        <span style="font-size:0.65rem; font-weight:700; color:${badgeColor}; background:${badgeBg}; padding:2px 6px; border-radius:3px; flex-shrink:0;">[${f.type}]</span>
        <span style="color:#ffffff; font-weight:600; white-space:nowrap; text-overflow:ellipsis; overflow:hidden;">${escapeHtml(f.breadcrumb)}</span>
      </div>
      <span style="font-size:0.65rem; color:#71717a; font-family:monospace; margin-left:8px; flex-shrink:0;">${escapeHtml(f.relPath)}</span>
    </div>`;
  }

  listContainer.innerHTML = html;
};

window.onMovePageFolderInput = function(query) {
  const q = (query || '').trim().toLowerCase();
  const folderInput = document.getElementById('movePageFolderInput') || document.getElementById('movePageTargetFolderInput');
  const currentVal = folderInput ? folderInput.value.trim() : '';

  const targetSelect = document.getElementById('movePageTargetSelect');
  if (targetSelect) targetSelect.value = currentVal;

  if (!q) {
    window.renderMovePageFolderList(movePageAllFolders, currentVal);
    return;
  }
  const filtered = movePageAllFolders.filter(f => 
    (f.title && f.title.toLowerCase().includes(q)) || 
    (f.breadcrumb && f.breadcrumb.toLowerCase().includes(q)) || 
    (f.relPath && f.relPath.toLowerCase().includes(q))
  );
  window.renderMovePageFolderList(filtered, currentVal);
};

window.filterMovePageFolders = window.onMovePageFolderInput;

window.selectMovePageFolder = function(relPath) {
  const folderInput = document.getElementById('movePageFolderInput') || document.getElementById('movePageTargetFolderInput');
  const targetSelect = document.getElementById('movePageTargetSelect');
  if (folderInput) folderInput.value = relPath;
  if (targetSelect) targetSelect.value = relPath;

  const items = document.querySelectorAll('#movePageFolderList .move-folder-item');
  items.forEach(el => {
    if (el.getAttribute('data-rel') === relPath) {
      el.classList.add('selected');
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else {
      el.classList.remove('selected');
    }
  });
};

window.resetMovePageToCurrentFolder = function() {
  const currentPath = decodeURIComponent(window.location.hash.replace('#/', '')).trim();
  const lastSlash = currentPath.lastIndexOf('/');
  const initialTarget = lastSlash !== -1 ? currentPath.substring(0, lastSlash) : '';
  const folderInput = document.getElementById('movePageFolderInput') || document.getElementById('movePageTargetFolderInput');
  if (folderInput) {
    folderInput.value = initialTarget;
  }
  const targetSelect = document.getElementById('movePageTargetSelect');
  if (targetSelect) targetSelect.value = initialTarget;
  window.renderMovePageFolderList(movePageAllFolders, initialTarget);
  setTimeout(() => {
    const selectedEl = document.querySelector('#movePageFolderList .move-folder-item.selected');
    if (selectedEl) selectedEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 50);
};

window.openMovePageModal = function() {
  const modal = document.getElementById('movePageModalOverlay');
  const folderInput = document.getElementById('movePageFolderInput') || document.getElementById('movePageTargetFolderInput');
  const parentSelect = document.getElementById('movePageTargetSelect');
  const nameInput = document.getElementById('movePageNameInput');
  const currentPathInput = document.getElementById('movePageCurrentPath');
  
  if (!modal || !nameInput || !currentPathInput) return;

  const currentPath = decodeURIComponent(window.location.hash.replace('#/', ''));
  currentPathInput.value = currentPath;

  const lastSlash = currentPath.lastIndexOf('/');
  const filename = lastSlash !== -1 ? currentPath.substring(lastSlash + 1) : currentPath;
  nameInput.value = filename;

  movePageAllFolders = [];
  let optionsHtml = '';

  if (navigationData && navigationData.categories) {
    for (const cat of navigationData.categories) {
      if (cat.id === 'kanban_board') continue;
      movePageAllFolders.push({
        relPath: cat.id,
        title: cat.title,
        breadcrumb: cat.title,
        type: 'Kategoria',
        depth: 0
      });
      optionsHtml += `<option value="${cat.id}">[KATEGORIA GŁÓWNA] ${cat.title}</option>`;

      for (const sub of (cat.subcategories || [])) {
        if (sub.id === 'glowne') continue;
        movePageAllFolders.push({
          relPath: sub.relPath,
          title: sub.title,
          breadcrumb: `${cat.title} > ${sub.title}`,
          type: 'Dział',
          depth: 1
        });
        optionsHtml += `<option value="${sub.relPath}">&nbsp;&nbsp;${sub.title}</option>`;

        if (sub.items && sub.items.length > 0) {
          const subRecursive = collectMoveFoldersRecursive(sub.items, `${cat.title} > ${sub.title}`, 2);
          movePageAllFolders = movePageAllFolders.concat(subRecursive);
          optionsHtml += buildRecursiveFolderOptions(sub.items, '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;');
        }
      }
    }
    if (parentSelect) parentSelect.innerHTML = optionsHtml;
  }

  let initialTarget = '';
  if (lastSlash !== -1) {
    initialTarget = currentPath.substring(0, lastSlash);
  } else if (movePageAllFolders.length > 0) {
    initialTarget = movePageAllFolders[0].relPath;
  }

  if (folderInput) folderInput.value = initialTarget;
  if (parentSelect) parentSelect.value = initialTarget;

  window.renderMovePageFolderList(movePageAllFolders, initialTarget);

  modal.style.display = 'flex';
  setTimeout(() => {
    const selectedEl = document.querySelector('#movePageFolderList .move-folder-item.selected');
    if (selectedEl) {
      selectedEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    if (nameInput) {
      nameInput.focus();
      const dotIdx = nameInput.value.lastIndexOf('.');
      if (dotIdx > 0) {
        nameInput.setSelectionRange(0, dotIdx);
      } else {
        nameInput.select();
      }
    }
  }, 50);
};

window.closeMovePageModal = function() {
  const modal = document.getElementById('movePageModalOverlay');
  if (modal) modal.style.display = 'none';
};

window.submitMovePage = async function() {
  const sourceRelPath = document.getElementById('movePageCurrentPath').value.trim();
  const folderInput = document.getElementById('movePageFolderInput') || document.getElementById('movePageTargetFolderInput');
  const parentSelect = document.getElementById('movePageTargetSelect');
  let targetCategoryRel = (folderInput ? folderInput.value : parentSelect?.value || '').trim();
  targetCategoryRel = targetCategoryRel.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const targetFilename = document.getElementById('movePageNameInput').value.trim();

  if (!sourceRelPath || !targetCategoryRel || !targetFilename) {
    alert('Wszystkie pola są wymagane. Proszę wskazać lub wpisać folder docelowy.');
    return;
  }

  try {
    const res = await fetch('/api/move-page', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceRelPath, targetCategoryRel, targetFilename })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nieznany błąd serwera');

    closeMovePageModal();
    
    expandedDirs[targetCategoryRel] = true;
    if (typeof window.renameDocTab === 'function') {
      window.renameDocTab(sourceRelPath, data.relPath);
    }
    await loadNavigation();
    window.location.hash = `#/${data.relPath}`;
  } catch (err) {
    alert(`Błąd podczas przenoszenia pliku: ${err.message}`);
  }
};

// ================= CREATE ITEM MODAL ================= //

window.openCreateItemModalForCurrentFolder = function() {
  let parentPath = '';
  if (currentArticlePath) {
    const cleanPath = decodeURIComponent(currentArticlePath).replace(/^#\/?/, '');
    const lastSlash = cleanPath.lastIndexOf('/');
    if (lastSlash !== -1) {
      parentPath = cleanPath.substring(0, lastSlash);
    } else {
      parentPath = cleanPath;
    }
  }
  openCreateItemModal(parentPath);
};

window.openCreateItemModal = async function(presetParentPath = null) {
  const modal = document.getElementById('createItemModal');
  const parentSelect = document.getElementById('createItemParentSelect') || document.getElementById('createItemFolderSelect');
  if (!modal) return;

  if (!navigationData || !navigationData.categories || navigationData.categories.length === 0) {
    await loadNavigation();
  }

  if (navigationData && navigationData.categories && parentSelect) {
    let optionsHtml = '';
    optionsHtml += '<option value="__ROOT__">[NOWA KATEGORIA GŁÓWNA - Górny pasek menu]</option>';
    for (const cat of navigationData.categories) {
      if (cat.id === 'kanban_board') continue;
      optionsHtml += `<option value="${cat.id}">[KATEGORIA GŁÓWNA] ${cat.title}</option>`;
      for (const sub of (cat.subcategories || [])) {
        if (sub.id === 'glowne') continue;
        optionsHtml += `<option value="${sub.relPath}">&nbsp;&nbsp;${sub.title}</option>`;
        if (sub.items && sub.items.length > 0) {
          optionsHtml += buildRecursiveFolderOptions(sub.items, '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;');
        }
      }
    }
    parentSelect.innerHTML = optionsHtml;

    if (presetParentPath) {
      parentSelect.value = presetParentPath;
    } else if (currentCategory && currentCategory !== 'kanban_board') {
      const preferred = currentSubcategory ? `${currentCategory}/${currentSubcategory}` : currentCategory;
      const hasOption = Array.from(parentSelect.options).some(o => o.value === preferred);
      if (hasOption) {
        parentSelect.value = preferred;
      } else {
        const hasCat = Array.from(parentSelect.options).some(o => o.value === currentCategory);
        if (hasCat) {
          parentSelect.value = currentCategory;
        }
      }
    } else {
      const firstReal = Array.from(parentSelect.options).find(o => o.value && o.value !== '__ROOT__');
      if (firstReal) {
        parentSelect.value = firstReal.value;
      }
    }
  }

  const nameInput = document.getElementById('createItemNameInput');
  if (nameInput) nameInput.value = '';
  toggleCreateItemType();
  modal.style.display = 'flex';
};

window.closeCreateItemModal = function() {
  const modal = document.getElementById('createItemModal');
  if (modal) modal.style.display = 'none';
};

window.toggleCreateItemType = function() {
  const typeRadio = document.querySelector('input[name="itemType"]:checked');
  const isDoc = typeRadio ? typeRadio.value === 'doc' : true;
  const nameGroup = document.getElementById('createItemNameGroup');
  const docHint = document.getElementById('createItemDocHint');
  const nameLabel = document.getElementById('createItemNameLabel');
  const parentLabel = document.getElementById('createItemParentLabel');
  const nameInput = document.getElementById('createItemNameInput');
  if (nameGroup) {
    nameGroup.style.display = isDoc ? 'none' : 'block';
  }
  if (docHint) {
    docHint.style.display = isDoc ? 'block' : 'none';
  }
  if (nameLabel) {
    nameLabel.innerText = isDoc ? '3. Nazwa nowego dokumentu (tytuł):' : '3. Nazwa nowego działu (folderu):';
  }
  if (parentLabel) {
    parentLabel.innerText = isDoc ? '2. Wybierz sekcję nadrzędną (Kategorię / Dział):' : '2. Wybierz sekcję nadrzędną (lub nową kategorię główną):';
  }
  if (nameInput) {
    nameInput.placeholder = isDoc ? 'np. Podstawy_OSPF' : 'np. Klastry_HA';
  }
};

function openNewDocInEditor(parentPath) {
  const cleanDir = String(parentPath || '').replace(/^[\/\\]+|[\/\\]+$/g, '');
  currentEditingPath = `__NEW__:${cleanDir}`;

  const modalPathEl = document.getElementById('editorModalPath');
  const filenameInputEl = document.getElementById('editorModalFilenameInput');
  const folderDisplayEl = document.getElementById('editorModalFolderDisplay');
  const modalTextareaEl = document.getElementById('editorTextarea');
  const statusSelectEl = document.getElementById('editorModalStatusSelect');
  const statusIndicator = document.getElementById('editorSaveStatus');

  if (modalPathEl) modalPathEl.innerText = cleanDir ? `${cleanDir}/(nazwa z #)` : '(nazwa z #)';
  if (filenameInputEl) {
    filenameInputEl.value = '';
    filenameInputEl.placeholder = 'auto z pierwszego nagłówka # (opcjonalnie wpisz ręcznie)';
  }
  if (folderDisplayEl) folderDisplayEl.innerText = cleanDir ? `Katalog: ${cleanDir}/` : 'Katalog: docs/';
  if (statusSelectEl) statusSelectEl.value = 'untested';
  window.currentArticleStatus = 'untested';

  if (modalTextareaEl) {
    modalTextareaEl.value = '# ';
    setupImageUploadHandlers(modalTextareaEl);
  }
  if (statusIndicator) {
    statusIndicator.innerText = 'Nowy dokument — wpisz # Tytuł i treść, a następnie zapisz';
    statusIndicator.style.color = 'var(--sw-gold)';
  }

  const modal = document.getElementById('articleEditorModal');
  if (modal) {
    modal.style.display = 'flex';
    ensureEditorToolbarTagsButton();
    if (typeof window.updateEditorScrollSyncButton === 'function') {
      window.updateEditorScrollSyncButton();
    }
    updateEditorPreview();
    if (modalTextareaEl) {
      modalTextareaEl.focus();
      modalTextareaEl.setSelectionRange(2, 2);
    }
  } else {
    alert('Nie znaleziono okna edytora articleEditorModal w strukturze HTML.');
  }
}
window.openNewDocInEditor = openNewDocInEditor;

window.submitCreateItemForm = async function() {
  const typeRadio = document.querySelector('input[name="itemType"]:checked');
  const isDoc = typeRadio ? typeRadio.value === 'doc' : true;
  const parentSelect = document.getElementById('createItemParentSelect') || document.getElementById('createItemFolderSelect');
  const parentPath = parentSelect ? parentSelect.value : '';
  const nameInput = document.getElementById('createItemNameInput');
  const rawName = nameInput ? nameInput.value.trim() : '';

  if (!parentPath) {
    alert('Proszę wybrać sekcję nadrzędną.');
    return;
  }

  if (isDoc && parentPath === '__ROOT__') {
    alert('Dokument musi znajdować się w kategorii lub dziale. Aby utworzyć nową kategorię główną na pasku nawigacji, wybierz opcję "Nowy Dział".');
    return;
  }

  if (isDoc) {
    closeCreateItemModal();
    openNewDocInEditor(parentPath);
    return;
  }

  if (!rawName) {
    alert('Proszę podać nazwę elementu.');
    return;
  }

  let cleanName = rawName.replace(/[<>:"|?*\x00\/\\]/g, '_').trim().replace(/\s+/g, '_');
  let relPath = '';

  if (isDoc) {
    if (!cleanName.endsWith('.md')) cleanName += '.md';
    relPath = (parentPath === '__ROOT__') ? cleanName : `${parentPath}/${cleanName}`;
  } else {
    relPath = (parentPath === '__ROOT__') ? `${cleanName}/01_Instrukcja.md` : `${parentPath}/${cleanName}/01_Instrukcja.md`;
  }

  const titleText = rawName.replace(/_/g, ' ');
  const initialContent = isDoc ? `# ${titleText}\n\n*Dokument utworzony. Kliknij "EDYTUJ TEN DOKUMENT" powyżej, aby wprowadzić treść.*\n` : `# Dział: ${titleText}\n\n*Struktura nowego działu.*\n`;

  try {
    const res = await fetch('/api/save-page', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relPath, content: initialContent })
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Błąd serwera (${res.status}): ${errText.substring(0, 100)}`);
    }

    const data = await res.json();
    if (data.success) {
      closeCreateItemModal();
      await loadNavigation();

      const parts = relPath.split('/');
      const catId = parts[0];
      let subId = 'glowne';
      if (parts.length > 2) {
        subId = parts[1];
      }

      // Auto-rozwiń wszystkie podkatalogi prowadzące do nowego pliku
      let pathAcc = '';
      for (let i = 0; i < parts.length - 1; i++) {
        pathAcc = pathAcc ? `${pathAcc}/${parts[i]}` : parts[i];
        expandedDirs[pathAcc] = true;
      }
      saveExpandedDirs();

      currentCategory = catId;
      currentSubcategory = subId;
      if (navigationData && navigationData.categories) {
        renderTopCategories(navigationData.categories);
      }
      await renderSidebar();

      const newHash = '#/' + relPath;
      if (window.location.hash === newHash) {
        await handleHashNavigation();
      } else {
        window.location.hash = newHash;
      }
    } else {
      alert('Błąd tworzenia elementu: ' + (data.error || 'Nieznany błąd'));
    }
  } catch (err) {
    alert('Błąd połączenia z serwerem: ' + err.message);
  }
};

let currentImportTab = 'file';

function switchImportTab(tab) {
  currentImportTab = tab;
  const fileContent = document.getElementById('importTabFileContent');
  const urlContent = document.getElementById('importTabUrlContent');
  const fileBtn = document.getElementById('importTabFileBtn');
  const urlBtn = document.getElementById('importTabUrlBtn');

  if (tab === 'file') {
    if (fileContent) fileContent.style.display = 'block';
    if (urlContent) urlContent.style.display = 'none';
    if (fileBtn) { fileBtn.style.background = '#222'; fileBtn.style.color = '#fff'; fileBtn.style.fontWeight = '700'; }
    if (urlBtn) { urlBtn.style.background = 'none'; urlBtn.style.color = '#888'; urlBtn.style.fontWeight = 'normal'; }
  } else {
    if (fileContent) fileContent.style.display = 'none';
    if (urlContent) urlContent.style.display = 'block';
    if (fileBtn) { fileBtn.style.background = 'none'; fileBtn.style.color = '#888'; fileBtn.style.fontWeight = 'normal'; }
    if (urlBtn) { urlBtn.style.background = '#222'; urlBtn.style.color = '#fff'; urlBtn.style.fontWeight = '700'; }
  }
}
window.switchImportTab = switchImportTab;

function closeImportFileModal() {
  const modal = document.getElementById('importFileModalOverlay');
  if (modal) modal.style.display = 'none';
}
window.closeImportFileModal = closeImportFileModal;

async function openImportFileModal() {
  const modal = document.getElementById('importFileModalOverlay');
  if (!modal) return;

  if (!navigationData || !navigationData.categories || navigationData.categories.length === 0) {
    await loadNavigation();
  }

  populateImportFolders();

  const select = document.getElementById('importFolderSelect');
  if (select && currentCategory && currentCategory !== 'kanban_board') {
    const preferred = currentSubcategory ? `${currentCategory}/${currentSubcategory}` : currentCategory;
    const hasOption = Array.from(select.options).some(o => o.value === preferred);
    if (hasOption) {
      select.value = preferred;
    } else {
      const hasCat = Array.from(select.options).some(o => o.value === currentCategory);
      if (hasCat) {
        select.value = currentCategory;
      }
    }
  }

  switchImportTab('file');

  if (typeof window.clearImportQueue === 'function') {
    window.clearImportQueue();
  } else {
    const fileInput = document.getElementById('importFileInput');
    if (fileInput) fileInput.value = '';
    const folderInput = document.getElementById('importFolderInput');
    if (folderInput) folderInput.value = '';
    const summaryEl = document.getElementById('importSelectionSummary');
    if (summaryEl) {
      summaryEl.style.display = 'none';
      summaryEl.innerHTML = '';
    }
  }
  const urlInput = document.getElementById('importUrlInput');
  if (urlInput) urlInput.value = '';
  const urlFilename = document.getElementById('importUrlFilename');
  if (urlFilename) urlFilename.value = '';

  modal.style.display = 'flex';
}
window.openImportFileModal = openImportFileModal;

function populateImportFolders() {
  const select = document.getElementById('importFolderSelect');
  if (!select || !navigationData) return;
  
  let html = '<option value="">-- Wybierz katalog docelowy --</option>';
  for (const cat of navigationData.categories) {
    if (cat.id === 'kanban_board') continue;
    html += `<option value="${cat.id}">[Główny] ${cat.title}</option>`;
    if (cat.subcategories) {
      for (const sub of cat.subcategories) {
        if (sub.id === 'glowne') continue;
        html += `<option value="${sub.relPath}">&nbsp;&nbsp;${sub.title}</option>`;
        if (sub.items) {
          function addSubfolders(itemsList, prefix = '&nbsp;&nbsp;&nbsp;&nbsp;') {
            for (const item of itemsList) {
              if (item.type === 'directory') {
                html += `<option value="${item.relPath}">${prefix}[Folder] ${item.title}</option>`;
                if (item.items) {
                  addSubfolders(item.items, prefix + '&nbsp;&nbsp;&nbsp;&nbsp;');
                }
              }
            }
          }
          addSubfolders(sub.items);
        }
      }
    }
  }
  select.innerHTML = html;
}

window.submitImport = function() {
  if (currentImportTab === 'file') {
    submitImportFile();
  } else {
    submitImportUrl();
  }
};

const pendingImportQueue = new Map();
let pendingImportSkipped = 0;

function renderImportQueueSummary() {
  const summaryEl = document.getElementById('importSelectionSummary');
  if (!summaryEl) return;

  const supported = Array.from(pendingImportQueue.values());
  if (supported.length === 0 && pendingImportSkipped === 0) {
    summaryEl.style.display = 'none';
    summaryEl.innerHTML = '';
    return;
  }

  const topFolders = new Set();
  for (const item of supported) {
    const slashIdx = item.relName.indexOf('/');
    if (slashIdx > 0) topFolders.add(item.relName.slice(0, slashIdx));
  }
  const folderInfo = topFolders.size > 0 ? ` (foldery: ${topFolders.size})` : '';
  const previewItems = supported.slice(0, 12).map(item => `<div>${escapeHtml(item.relName)}</div>`).join('');
  const moreHtml = supported.length > 12 ? `<div style="color:#71717a;">... oraz ${supported.length - 12} kolejnych plików</div>` : '';
  const skippedHtml = pendingImportSkipped > 0
    ? `<div style="color:#f59e0b; margin-top:4px;">Pominięto nieobsługiwane pliki (${pendingImportSkipped}): wymagane .md, .html, .htm lub .txt.</div>`
    : '';

  summaryEl.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
      <span style="color:#e4e4e7; font-weight:600;">W kolejce do importu: ${supported.length} plików${escapeHtml(folderInfo)}</span>
      <button type="button" onclick="window.clearImportQueue()" style="background:#27272a; color:#e4e4e7; border:1px solid #3f3f46; border-radius:4px; padding:2px 8px; font-size:0.7rem; cursor:pointer;">Wyczyść listę</button>
    </div>
    <div style="max-height:130px; overflow-y:auto; font-family:monospace; font-size:0.7rem; line-height:1.4;">${previewItems}${moreHtml}</div>
    ${skippedHtml}
  `;
  summaryEl.style.display = 'block';
}

window.clearImportQueue = function() {
  pendingImportQueue.clear();
  pendingImportSkipped = 0;
  const fileInput = document.getElementById('importFileInput');
  if (fileInput) fileInput.value = '';
  const folderInput = document.getElementById('importFolderInput');
  if (folderInput) folderInput.value = '';
  renderImportQueueSummary();
};

window.handleImportPickerChange = function(source) {
  const input = source === 'folder'
    ? document.getElementById('importFolderInput')
    : document.getElementById('importFileInput');
  if (!input || !input.files || input.files.length === 0) return;

  const allowedExt = /\.(md|html|htm|txt)$/i;
  for (const f of Array.from(input.files)) {
    const rel = ((f.webkitRelativePath && f.webkitRelativePath.trim()) ? f.webkitRelativePath.trim() : f.name).replace(/\\/g, '/');
    if (allowedExt.test(f.name)) {
      pendingImportQueue.set(rel, { file: f, relName: rel });
    } else {
      pendingImportSkipped += 1;
    }
  }
  // Resetujemy input, aby można było od razu dodać kolejny folder lub kolejną paczkę plików
  input.value = '';
  renderImportQueueSummary();
};

window.submitImportFile = async function() {
  const folder = document.getElementById('importFolderSelect').value;
  if (!folder) {
    alert('Proszę wybrać katalog docelowy!');
    return;
  }

  const supported = Array.from(pendingImportQueue.values());
  if (supported.length === 0 && pendingImportSkipped === 0) {
    alert('Proszę dodać plik(i) lub folder(y) do importu!');
    return;
  }
  if (supported.length === 0) {
    alert('W wybranym zestawie brak obsługiwanych plików (.md, .html, .htm, .txt).');
    return;
  }

  const btn = document.querySelector('#importFileModalOverlay .btn-action');
  const origBtnText = btn ? btn.textContent : 'Importuj';
  if (btn) {
    btn.disabled = true;
    btn.textContent = `Importowanie (${supported.length})...`;
  }

  try {
    const payloadFiles = [];
    for (const item of supported) {
      const content = await item.file.text();
      payloadFiles.push({ filename: item.relName, content });
    }

    const MAX_CHUNK_BYTES = 4 * 1024 * 1024;
    const MAX_CHUNK_FILES = 100;
    const chunks = [];
    let currentChunk = [];
    let currentBytes = 0;

    for (const pf of payloadFiles) {
      const itemBytes = (pf.filename.length + pf.content.length) * 2;
      if (currentChunk.length > 0 && (currentBytes + itemBytes > MAX_CHUNK_BYTES || currentChunk.length >= MAX_CHUNK_FILES)) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentBytes = 0;
      }
      currentChunk.push(pf);
      currentBytes += itemBytes;
    }
    if (currentChunk.length > 0) chunks.push(currentChunk);

    const allImported = [];
    const allErrors = [];
    for (const chunk of chunks) {
      const res = await fetch('/api/import-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          categoryRel: folder,
          files: chunk
        })
      });
      const data = await res.json();
      if (Array.isArray(data.imported)) allImported.push(...data.imported);
      if (Array.isArray(data.errors)) allErrors.push(...data.errors);
      if (!res.ok && allImported.length === 0) {
        throw new Error(data.error || 'Błąd importu paczki plików');
      }
    }

    if (allImported.length > 0) {
      let msg = `Zaimportowano plików: ${allImported.length}.`;
      if (pendingImportSkipped > 0) msg += `\nPominięto nieobsługiwane: ${pendingImportSkipped}.`;
      if (allErrors.length > 0) msg += `\nBłędy zapisu (${allErrors.length}): ${allErrors.slice(0, 3).map(e => e.filename + ': ' + e.error).join(', ')}`;
      alert(msg);
      window.clearImportQueue();
      closeImportFileModal();
      await loadNavigation();
      window.location.hash = '#/' + (allImported.length === 1 ? allImported[0] : folder);
    } else {
      alert('Błąd importu: nie udało się zapisać żadnego pliku.');
    }
  } catch (err) {
    alert('Błąd importu: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = origBtnText;
    }
  }
};

window.submitImportUrl = async function() {
  const folder = document.getElementById('importFolderSelect').value;
  const url = document.getElementById('importUrlInput').value.trim();
  const filename = document.getElementById('importUrlFilename').value.trim();

  if (!folder) {
    alert('Proszę wybrać katalog docelowy!');
    return;
  }
  if (!url) {
    alert('Proszę wprowadzić adres URL!');
    return;
  }
  if (!filename) {
    alert('Proszę wprowadzić nazwę pliku docelowego!');
    return;
  }

  try {
    const btn = document.querySelector('#importFileModalOverlay .btn-action');
    const oldText = btn.textContent;
    btn.textContent = 'Pobieranie i import...';
    btn.disabled = true;

    const res = await fetch('/api/scrape-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        categoryRel: folder,
        filename
      })
    });

    const data = await res.json();
    btn.textContent = oldText;
    btn.disabled = false;

    if (data.success) {
      alert('Artykuł zaimportowany pomyślnie z podanego URL!');
      closeImportFileModal();
      await loadNavigation();
      window.location.hash = '#/' + data.relPath;
    } else {
      alert('Błąd importu z URL: ' + data.error);
    }
  } catch (err) {
    alert('Błąd sieci: ' + err.message);
    const btn = document.querySelector('#importFileModalOverlay .btn-action');
    if (btn) {
      btn.textContent = 'Importuj';
      btn.disabled = false;
    }
  }
};

let rightSidebarActiveTab = localStorage.getItem('knowops_right_sidebar_tab') === 'playbook' ? 'playbook' : 'kanban';
let rightSidebarSelectedPlaybookId = localStorage.getItem('knowops_right_sidebar_playbook_id') || '';
let rightSidebarPlaybookHideDone = localStorage.getItem('knowops_right_sidebar_pb_hide_done') !== 'false';

window.initRightSidebarTabState = async function() {
  await window.switchRightSidebarTab(rightSidebarActiveTab, { skipPersist: true });
};

window.switchRightSidebarTab = async function(tabName, opts = {}) {
  rightSidebarActiveTab = tabName === 'playbook' ? 'playbook' : 'kanban';
  if (!opts.skipPersist) {
    localStorage.setItem('knowops_right_sidebar_tab', rightSidebarActiveTab);
  }

  const btnKanban = document.getElementById('btnRightTabKanban');
  const btnPlaybook = document.getElementById('btnRightTabPlaybook');
  const paneKanban = document.getElementById('rightSidebarKanbanPane');
  const panePlaybook = document.getElementById('rightSidebarPlaybookPane');

  if (btnKanban) btnKanban.classList.toggle('active', rightSidebarActiveTab === 'kanban');
  if (btnPlaybook) btnPlaybook.classList.toggle('active', rightSidebarActiveTab === 'playbook');
  if (paneKanban) paneKanban.style.display = rightSidebarActiveTab === 'kanban' ? 'flex' : 'none';
  if (panePlaybook) panePlaybook.style.display = rightSidebarActiveTab === 'playbook' ? 'flex' : 'none';

  if (rightSidebarActiveTab === 'playbook') {
    await window.renderRightSidebarPlaybook({ ensureFetched: true });
  }
};

window.selectRightSidebarPlaybook = function(pbId) {
  rightSidebarSelectedPlaybookId = pbId || '';
  localStorage.setItem('knowops_right_sidebar_playbook_id', rightSidebarSelectedPlaybookId);
  window.renderRightSidebarPlaybook();
};

window.toggleRightSidebarPlaybookHideDone = function() {
  rightSidebarPlaybookHideDone = !rightSidebarPlaybookHideDone;
  localStorage.setItem('knowops_right_sidebar_pb_hide_done', rightSidebarPlaybookHideDone ? 'true' : 'false');
  window.renderRightSidebarPlaybook();
};

window.pinPlaybookToRightSidebar = async function(pbId, opts = {}) {
  if (!pbId) return;
  rightSidebarSelectedPlaybookId = pbId;
  localStorage.setItem('knowops_right_sidebar_playbook_id', pbId);
  const rightSidebar = document.getElementById('rightKanbanSidebar');
  if (opts.openSidebar !== false && rightSidebar && rightSidebar.classList.contains('collapsed') && typeof window.toggleRightSidebar === 'function') {
    window.toggleRightSidebar();
  }
  await window.switchRightSidebarTab('playbook');
  if (typeof showToast === 'function') {
    showToast('Przypięto playbook do prawego paska', 'success');
  }
};

window.openRightSidebarActivePlaybookModal = async function() {
  if (!playbooksData || playbooksData.length === 0) {
    await window.renderRightSidebarPlaybook({ ensureFetched: true });
  }
  const targetId = rightSidebarSelectedPlaybookId || (playbooksData[0] && playbooksData[0].id);
  if (targetId && typeof openPlaybookDetailModal === 'function') {
    openPlaybookDetailModal(targetId);
  }
};

window.toggleRightSidebarPlaybookTask = async function(pbId, stageId, taskId) {
  const pb = playbooksData.find(p => p.id === pbId);
  if (!pb) return;
  const st = (pb.stages || []).find(s => s.id === stageId);
  if (!st) return;
  const tsk = (st.tasks || []).find(t => t.id === taskId);
  if (!tsk) return;

  tsk.done = !tsk.done;
  await savePlaybooksImmediately();
  if (currentActivePlaybookId === pbId) {
    renderPlaybookDetailModalContent();
  }
  if (document.getElementById('kanbanPlaybooksGrid')) {
    renderKanbanPlaybookCards();
  }
  await window.renderRightSidebarPlaybook();
};

window.renderRightSidebarPlaybook = async function(opts = {}) {
  const bodyEl = document.getElementById('rightSidebarPlaybookBody');
  const selectEl = document.getElementById('rightSidebarPlaybookSelect');
  const hideBtn = document.getElementById('btnRightPbHideDone');
  if (!bodyEl || !selectEl) return;

  if (hideBtn) {
    if (rightSidebarPlaybookHideDone) {
      hideBtn.textContent = 'Ukryj 100%';
      hideBtn.classList.add('active');
    } else {
      hideBtn.textContent = 'Pokaż 100%';
      hideBtn.classList.remove('active');
    }
  }

  if (opts.ensureFetched && (!playbooksData || playbooksData.length === 0)) {
    try {
      const res = await fetch('/api/playbooks?t=' + Date.now());
      if (res.ok) {
        const data = await res.json();
        playbooksData = data.playbooks || [];
      }
    } catch (e) {}
  }

  if (!playbooksData || playbooksData.length === 0) {
    selectEl.innerHTML = `<option value="">Brak zapisanych playbooków</option>`;
    bodyEl.innerHTML = `<div style="font-size:0.68rem; color:#71717a; text-align:center; padding:12px;">Brak procedur w module Playbooki.</div>`;
    return;
  }

  if (!rightSidebarSelectedPlaybookId || !playbooksData.some(p => p.id === rightSidebarSelectedPlaybookId)) {
    rightSidebarSelectedPlaybookId = playbooksData[0].id;
    localStorage.setItem('knowops_right_sidebar_playbook_id', rightSidebarSelectedPlaybookId);
  }

  selectEl.innerHTML = playbooksData.map(p => {
    const selected = p.id === rightSidebarSelectedPlaybookId ? 'selected' : '';
    return `<option value="${escapeHtml(p.id)}" ${selected}>${escapeHtml(p.title)}</option>`;
  }).join('');

  const pb = playbooksData.find(p => p.id === rightSidebarSelectedPlaybookId);
  if (!pb) return;

  const stages = pb.stages || [];
  const totalTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.length : 0), 0);
  const doneTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.filter(t => t.done).length : 0), 0);
  const percent = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);

  let html = `
    <div style="background:#141416; border:1px solid #222224; border-radius:4px; padding:7px 8px;">
      <div class="right-kanban-item-progress" style="margin-bottom:4px;">
        <span>Postęp (${doneTasks}/${totalTasks})</span>
        <span>${percent}%</span>
      </div>
      <div class="right-kanban-progress-bar" style="margin-bottom:0;">
        <div class="right-kanban-progress-fill" style="width:${percent}%; ${percent === 100 && totalTasks > 0 ? 'background:#10b981;' : ''}"></div>
      </div>
    </div>
  `;

  if (stages.length === 0) {
    html += `<div style="font-size:0.68rem; color:#71717a; text-align:center; padding:10px;">Brak etapów w tym playbooku.</div>`;
  } else {
    let renderedCount = 0;
    for (const st of stages) {
      const tasks = st.tasks || [];
      const stTotal = tasks.length;
      const stDone = tasks.filter(t => t.done).length;
      const isStageDone = stTotal > 0 && stDone === stTotal;
      if (rightSidebarPlaybookHideDone && isStageDone) {
        continue;
      }
      renderedCount++;
      const visibleTasks = rightSidebarPlaybookHideDone ? tasks.filter(t => !t.done) : tasks;

      html += `
        <details class="right-pb-stage-card ${isStageDone ? 'all-done' : ''}" ${!isStageDone ? 'open' : ''}>
          <summary>
            <span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(st.title)}">${escapeHtml(st.title)}</span>
            <span style="font-size:0.62rem; color:${isStageDone ? '#34d399' : 'var(--sw-gold)'}; flex-shrink:0;">${stDone}/${stTotal}</span>
          </summary>
          <div style="margin-top:6px; padding-top:6px; border-top:1px solid #222224; display:flex; flex-direction:column; gap:5px;">
            ${visibleTasks.length === 0
              ? `<div style="font-size:0.64rem; color:#71717a; font-style:italic;">Brak oczekujących zadań</div>`
              : visibleTasks.map(tsk => `
                <label class="right-kanban-subtask-item" style="${tsk.done ? 'opacity:0.7;' : ''}">
                  <input type="checkbox" ${tsk.done ? 'checked' : ''} onchange="window.toggleRightSidebarPlaybookTask('${escapeHtml(pb.id)}', '${escapeHtml(st.id)}', '${escapeHtml(tsk.id)}')">
                  <span class="${tsk.done ? 'right-kanban-subtask-done' : ''}">${escapeHtml(tsk.title)}</span>
                </label>
              `).join('')}
          </div>
        </details>
      `;
    }

    if (renderedCount === 0 && totalTasks > 0) {
      html += `
        <div style="font-size:0.68rem; color:#10b981; text-align:center; padding:10px;">
          Wszystkie etapy ukończone (100%).
        </div>
        <div class="right-kanban-hidden-notice">
          <span>Ukryto ukończone etapy</span>
          <button type="button" class="btn-kanban-hidden-toggle" onclick="window.toggleRightSidebarPlaybookHideDone()">Pokaż</button>
        </div>
      `;
    }
  }

  bodyEl.innerHTML = html;
};

let sidebarHideCompletedTasks = localStorage.getItem('knowops_sidebar_hide_completed_tasks') !== 'false';
window.sidebarHideCompletedTasks = sidebarHideCompletedTasks;

window.toggleHideCompletedSidebarTasks = async function() {
  sidebarHideCompletedTasks = !sidebarHideCompletedTasks;
  window.sidebarHideCompletedTasks = sidebarHideCompletedTasks;
  localStorage.setItem('knowops_sidebar_hide_completed_tasks', sidebarHideCompletedTasks ? 'true' : 'false');
  await loadRightSidebarKanban();
};

async function loadRightSidebarKanban() {
  const container = document.getElementById('rightKanbanList');
  if (!container) return;

  const toggleBtn = document.getElementById('btnToggleSidebarHideCompleted');
  if (toggleBtn) {
    if (sidebarHideCompletedTasks) {
      toggleBtn.textContent = 'Ukryj 100%';
      toggleBtn.classList.add('active');
      toggleBtn.title = 'Zadania w 100% ukończone są ukrywane (kliknij, aby pokazać wszystkie)';
    } else {
      toggleBtn.textContent = 'Pokaż 100%';
      toggleBtn.classList.remove('active');
      toggleBtn.title = 'Wszystkie zadania są widoczne (kliknij, aby ukryć zadania 100%)';
    }
  }

  try {
    let tasks = [];
    if (window.kanbanTasks && window.kanbanTasks.length > 0) {
      tasks = window.kanbanTasks;
    } else {
      const res = await fetch('/api/kanban?t=' + Date.now());
      const data = await res.json();
      tasks = data.tasks || [];
      kanbanTasks = tasks;
      window.kanbanTasks = tasks;
    }

    const activeTasks = tasks.filter(t => t.status === 'in_progress' && !t.archived);
    const prioWeights = { high: 3, medium: 2, low: 1 };
    const isTask100PercentDone = (t) => {
      const sub = t.subtasks || [];
      return sub.length > 0 && sub.filter(s => s.done).length === sub.length;
    };

    activeTasks.sort((a, b) => {
      const aFinished = isTask100PercentDone(a);
      const bFinished = isTask100PercentDone(b);
      if (aFinished !== bFinished) return aFinished ? 1 : -1;

      const hasOrderA = typeof a.sidebarOrder === 'number';
      const hasOrderB = typeof b.sidebarOrder === 'number';
      if (hasOrderA && hasOrderB) return a.sidebarOrder - b.sidebarOrder;
      if (hasOrderA) return -1;
      if (hasOrderB) return 1;

      return (prioWeights[b.priority || 'medium'] || 2) - (prioWeights[a.priority || 'medium'] || 2);
    });

    const totalActiveCount = activeTasks.length;
    const completedCount = activeTasks.filter(isTask100PercentDone).length;
    let tasksToRender = activeTasks;
    let hiddenCount = 0;

    if (sidebarHideCompletedTasks) {
      tasksToRender = activeTasks.filter(t => {
        if (isTask100PercentDone(t)) {
          hiddenCount++;
          return false;
        }
        return true;
      });
    }

    if (totalActiveCount === 0) {
      container.innerHTML = `<div style="font-size:0.68rem; color:#555; text-align:center; padding:10px;">Brak aktywnych zadań</div>`;
      return;
    }

    if (tasksToRender.length === 0 && hiddenCount > 0) {
      container.innerHTML = `
        <div style="font-size:0.68rem; color:#71717a; text-align:center; padding:10px;">
          Wszystkie aktywne zadania zostały ukończone (${hiddenCount}).
        </div>
        <div class="right-kanban-hidden-notice">
          <span>Ukryto ukończone zadania (${hiddenCount})</span>
          <button type="button" class="btn-kanban-hidden-toggle" onclick="window.toggleHideCompletedSidebarTasks()">Pokaż</button>
        </div>
      `;
      return;
    }

    let html = '';
    for (let i = 0; i < tasksToRender.length; i++) {
      const t = tasksToRender[i];
      const isFirst = (i === 0);
      const isLast = (i === tasksToRender.length - 1);
      const prioClass = `prio-${t.priority || 'medium'}`;
      const subtasks = t.subtasks || [];
      const total = subtasks.length;
      const done = subtasks.filter(s => s.done).length;
      const progress = total > 0 ? Math.round((done / total) * 100) : 0;
      const safeTaskId = escapeHtml(t.id);
      
      let subtasksListHtml = '';
      if (total > 0) {
        const pendingSubtasks = subtasks.filter(s => !s.done);
        const completedSubtasks = subtasks.filter(s => s.done);

        let checklistItemsHtml = '';
        if (pendingSubtasks.length > 0) {
          checklistItemsHtml = pendingSubtasks.map(s => {
            const safeSubId = escapeHtml(s.id);
            const safeSubTitle = escapeHtml(s.title);
            return `
              <label class="right-kanban-subtask-item">
                <input type="checkbox" onchange="window.toggleSidebarSubtask('${safeTaskId}', '${safeSubId}')">
                <span>${safeSubTitle}</span>
              </label>
            `;
          }).join('');
        } else {
          checklistItemsHtml = `<div style="font-size:0.65rem; color:#10b981; font-style:italic; padding:2px 0;">Wszystkie podzadania ukończone</div>`;
        }

        let completedCollapseHtml = '';
        if (completedSubtasks.length > 0) {
          completedCollapseHtml = `
            <details style="margin-top:4px;">
              <summary style="font-size:0.62rem; color:#71717a; cursor:pointer; user-select:none;">Ukończone (${completedSubtasks.length})</summary>
              <div style="margin-top:3px; display:flex; flex-direction:column; gap:3px;">
                ${completedSubtasks.map(s => {
                  const safeSubId = escapeHtml(s.id);
                  const safeSubTitle = escapeHtml(s.title);
                  const timeHtml = s.completedAt 
                    ? `<span class="right-kanban-subtask-time" title="Ukończono: ${escapeHtml(s.completedAt)}">(${escapeHtml(s.completedAt)})</span>` 
                    : '';
                  return `
                    <label class="right-kanban-subtask-item" style="opacity:0.75;">
                      <input type="checkbox" checked onchange="window.toggleSidebarSubtask('${safeTaskId}', '${safeSubId}')">
                      <span class="right-kanban-subtask-done" title="${s.completedAt ? 'Ukończono: ' + escapeHtml(s.completedAt) : ''}">${safeSubTitle}</span>${timeHtml}
                    </label>
                  `;
                }).join('')}
              </div>
            </details>
          `;
        }

        subtasksListHtml = `
          <div class="right-kanban-subtasks">
            <div class="right-kanban-item-progress">
              <span>Podzadania (${done}/${total})</span>
              <span>${progress}%</span>
            </div>
            <div class="right-kanban-progress-bar">
              <div class="right-kanban-progress-fill" style="width: ${progress}%;"></div>
            </div>
            <div class="right-kanban-checklist">
              ${checklistItemsHtml}
              ${completedCollapseHtml}
            </div>
          </div>
        `;
      }

      const isInputActive = (window._lastActiveSidebarSubtaskInputTaskId === t.id);
      const quickAddHtml = `
        <div id="sidebarQuickSubtaskBox_${safeTaskId}" class="sidebar-quick-subtask-box" style="display: ${isInputActive ? 'flex' : 'none'};">
          <input type="text" id="sidebarQuickSubtaskInput_${safeTaskId}" placeholder="+ Wpisz podzadanie..." class="quick-subtask-input sidebar-subtask-input" onkeydown="if(event.key==='Enter'){ event.preventDefault(); window.addSidebarQuickSubtask('${safeTaskId}'); } else if(event.key==='Escape'){ window.toggleSidebarSubtaskInput('${safeTaskId}'); }">
          <button type="button" class="btn-quick-subtask sidebar-btn-quick-subtask" onclick="window.addSidebarQuickSubtask('${safeTaskId}')" title="Dodaj podzadanie">+</button>
        </div>
      `;

      html += `
        <div class="right-kanban-item ${prioClass}">
          <div class="right-kanban-item-header">
            <div class="right-kanban-item-title">${escapeHtml(t.title)}</div>
            <div class="right-kanban-move-controls">
              <button type="button" class="btn-kanban-move btn-kanban-add-subtask" onclick="window.toggleSidebarSubtaskInput('${safeTaskId}')" title="Dodaj podzadanie do tego zadania">+</button>
              <button type="button" class="btn-kanban-move" onclick="window.moveSidebarTask('${safeTaskId}', -1)" title="Przesuń zadanie w górę" ${isFirst ? 'disabled' : ''}>^</button>
              <button type="button" class="btn-kanban-move" onclick="window.moveSidebarTask('${safeTaskId}', 1)" title="Przesuń zadanie w dół" ${isLast ? 'disabled' : ''}>v</button>
            </div>
          </div>
          ${t.description ? `<div class="right-kanban-item-desc">${escapeHtml(t.description)}</div>` : ''}
          ${subtasksListHtml}
          ${quickAddHtml}
        </div>
      `;
    }

    if (sidebarHideCompletedTasks && hiddenCount > 0) {
      html += `
        <div class="right-kanban-hidden-notice">
          <span>Ukryto ukończone zadania (${hiddenCount})</span>
          <button type="button" class="btn-kanban-hidden-toggle" onclick="window.toggleHideCompletedSidebarTasks()">Pokaż</button>
        </div>
      `;
    } else if (!sidebarHideCompletedTasks && completedCount > 0) {
      html += `
        <div class="right-kanban-hidden-notice">
          <span>Ukończone zadania (${completedCount}) są widoczne</span>
          <button type="button" class="btn-kanban-hidden-toggle" onclick="window.toggleHideCompletedSidebarTasks()">Ukryj</button>
        </div>
      `;
    }

    container.innerHTML = html;
    if (window._lastActiveSidebarSubtaskInputTaskId) {
      const activeTaskId = window._lastActiveSidebarSubtaskInputTaskId;
      window._lastActiveSidebarSubtaskInputTaskId = null;
      const activeInput = document.getElementById(`sidebarQuickSubtaskInput_${activeTaskId}`);
      if (activeInput) {
        setTimeout(() => activeInput.focus(), 50);
      }
    }
  } catch (err) {
    console.warn('Błąd ładowania zadań do prawego paska:', err);
    container.innerHTML = `<div style="font-size:0.65rem; color:#ef4444; text-align:center;">Błąd ładowania</div>`;
  }
}

window.toggleSidebarSubtaskInput = function(taskId) {
  const box = document.getElementById(`sidebarQuickSubtaskBox_${taskId}`);
  const input = document.getElementById(`sidebarQuickSubtaskInput_${taskId}`);
  if (!box) return;
  const isHidden = (box.style.display === 'none' || !box.style.display);
  box.style.display = isHidden ? 'flex' : 'none';
  if (isHidden && input) {
    input.focus();
    input.select();
  }
};

window.addSidebarQuickSubtask = async function(taskId) {
  const input = document.getElementById(`sidebarQuickSubtaskInput_${taskId}`);
  if (!input) return;
  const title = input.value.trim();
  if (!title) {
    window.toggleSidebarSubtaskInput(taskId);
    return;
  }

  let tasks = window.kanbanTasks || kanbanTasks;
  if (!tasks || tasks.length === 0) {
    try {
      const res = await fetch('/api/kanban?t=' + Date.now());
      const data = await res.json();
      tasks = data.tasks || [];
      kanbanTasks = tasks;
      window.kanbanTasks = tasks;
    } catch (e) {
      console.warn('Nie udało się pobrać zadań:', e);
    }
  }

  const task = tasks.find(t => t.id === taskId);
  if (!task) return;

  if (!task.subtasks) task.subtasks = [];
  task.subtasks.push({
    id: 'sub-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    title: title,
    done: false
  });

  await saveKanbanTasks();
  const cardsInProgress = document.getElementById('cards-in_progress');
  if (cardsInProgress && typeof renderKanbanCards === 'function') {
    renderKanbanCards();
  }

  window._lastActiveSidebarSubtaskInputTaskId = taskId;
  await loadRightSidebarKanban();
};

window.moveSidebarTask = async function(taskId, direction) {
  let tasks = window.kanbanTasks || kanbanTasks;
  if (!tasks || tasks.length === 0) {
    try {
      const res = await fetch('/api/kanban?t=' + Date.now());
      const data = await res.json();
      tasks = data.tasks || [];
      kanbanTasks = tasks;
      window.kanbanTasks = tasks;
    } catch (e) {
      return;
    }
  }

  const activeTasks = tasks.filter(t => t.status === 'in_progress' && !t.archived);
  const prioWeights = { high: 3, medium: 2, low: 1 };
  const isTask100PercentDone = (t) => {
    const sub = t.subtasks || [];
    return sub.length > 0 && sub.filter(s => s.done).length === sub.length;
  };

  activeTasks.sort((a, b) => {
    const aFinished = isTask100PercentDone(a);
    const bFinished = isTask100PercentDone(b);
    if (aFinished !== bFinished) return aFinished ? 1 : -1;

    const hasOrderA = typeof a.sidebarOrder === 'number';
    const hasOrderB = typeof b.sidebarOrder === 'number';
    if (hasOrderA && hasOrderB) return a.sidebarOrder - b.sidebarOrder;
    if (hasOrderA) return -1;
    if (hasOrderB) return 1;

    return (prioWeights[b.priority || 'medium'] || 2) - (prioWeights[a.priority || 'medium'] || 2);
  });

  const visibleTasks = sidebarHideCompletedTasks ? activeTasks.filter(t => !isTask100PercentDone(t)) : activeTasks;
  const currentIndex = visibleTasks.findIndex(t => t.id === taskId);
  if (currentIndex === -1) return;

  const targetIndex = currentIndex + direction;
  if (targetIndex < 0 || targetIndex >= visibleTasks.length) return;

  const temp = visibleTasks[currentIndex];
  visibleTasks[currentIndex] = visibleTasks[targetIndex];
  visibleTasks[targetIndex] = temp;

  visibleTasks.forEach((t, idx) => {
    t.sidebarOrder = (idx + 1) * 10;
  });

  await saveKanbanTasks();
  await loadRightSidebarKanban();
  const cardsInProgress = document.getElementById('cards-in_progress');
  if (cardsInProgress && typeof renderKanbanCards === 'function') {
    renderKanbanCards();
  }
};

window.toggleSidebarSubtask = async function(taskId, subtaskId) {
  let tasks = window.kanbanTasks || kanbanTasks;
  if (!tasks || tasks.length === 0) {
    try {
      const res = await fetch('/api/kanban?t=' + Date.now());
      const data = await res.json();
      tasks = data.tasks || [];
      kanbanTasks = tasks;
      window.kanbanTasks = tasks;
    } catch (e) {}
  }
  const task = tasks.find(t => t.id === taskId);
  if (task && task.subtasks) {
    const sub = task.subtasks.find(s => s.id === subtaskId);
    if (sub) {
      sub.done = !sub.done;
      if (sub.done) {
        sub.completedAt = new Date().toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      } else {
        delete sub.completedAt;
      }
      await saveKanbanTasks();
      const cardsInProgress = document.getElementById('cards-in_progress');
      if (cardsInProgress && typeof renderKanbanCards === 'function') {
        renderKanbanCards();
      }
      await loadRightSidebarKanban();
    }
  }
};

// --- ZMIANY: Prawdziwy znak tabulacji (\t) oraz cofanie wcięć (Shift + Tab) ---
