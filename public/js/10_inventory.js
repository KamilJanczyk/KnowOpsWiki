function ensureInventoryModals() {
  if (document.getElementById('inventoryItemModalOverlay')) return;
  const wrap = document.createElement('div');
  wrap.innerHTML = '  <!-- Modal Dodawania / Edycji Sprzętu (Homelab Inventory) -->\n  <div id="inventoryItemModalOverlay" class="custom-modal-overlay" style="display:none; z-index:3200;">\n    <div class="custom-modal" style="max-width: 840px; width: 95%; max-height: 92vh; display: flex; flex-direction: column;">\n      <div class="modal-header" style="display: flex; justify-content: space-between; align-items: center;">\n        <h3 id="invModalTitle" style="color:var(--sw-gold); margin:0; font-size:1.05rem; text-transform:uppercase;">DODAJ SPRZĘT DO INWENTARZA</h3>\n        <button class="modal-close-btn" onclick="window.closeInventoryItemModal()">X</button>\n      </div>\n      <div class="modal-body" style="overflow-y: auto; padding: 18px; flex: 1;">\n        <input type="hidden" id="invItemId" value="">\n        \n        <div style="margin-bottom:12px;">\n          <label class="modal-label" for="invItemName">NAZWA PODZESPOŁU / SPRZĘTU *</label>\n          <input type="text" id="invItemName" class="modal-input" placeholder="np. Samsung 970 EVO Plus 1TB, Kingston Fury 32GB DDR4, Intel X520-DA2" required>\n        </div>\n\n        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:12px;">\n          <div>\n            <label class="modal-label" for="invItemCategory">KATEGORIA *</label>\n            <select id="invItemCategory" class="modal-select" onchange="window.handleInvCategoryChange()">\n              <option value="dyski">Dyski i Pamięci Masowe (NVMe, SSD, HDD)</option>\n              <option value="ram">Pamięć RAM (DDR4, DDR5, ECC, SODIMM)</option>\n              <option value="pcie">Karty rozszerzeń (PCIe, Sieć, HBA, GPU)</option>\n              <option value="zasilanie">Zasilanie (Zasilacze ATX, SFX, PoE)</option>\n              <option value="siec">Sieć i Łączność (SFP+, DAC, Switche, AP)</option>\n              <option value="sbc">Platformy, SBC i Komputery (Mini PC, RPi)</option>\n              <option value="akcesoria">Akcesoria, Kable i Montaż (Caddy, Wentylatory)</option>\n              <option value="inne">Inne podzespoły</option>\n            </select>\n          </div>\n          <div>\n            <label class="modal-label" for="invItemSubcategory">PODKATEGORIA / FORMAT</label>\n            <input type="text" id="invItemSubcategory" class="modal-input" placeholder="np. M.2 2280 NVMe, DDR4 UDIMM, 10G SFP+, SATA 2.5">\n          </div>\n        </div>\n\n        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:12px;">\n          <div>\n            <label class="modal-label" for="invItemCapacity">POJEMNOŚĆ / ROZMIAR (opcjonalnie)</label>\n            <input type="text" id="invItemCapacity" class="modal-input" placeholder="np. 1TB, 32GB, 512GB, 16GB">\n          </div>\n          <div>\n            <label class="modal-label" for="invItemSpecs">PARAMETRY / INTERFEJS</label>\n            <input type="text" id="invItemSpecs" class="modal-input" placeholder="np. 3200MHz CL16, PCIe 3.0 x4, 10Gbps, 650W Gold">\n          </div>\n        </div>\n\n        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:12px;">\n          <div>\n            <label class="modal-label" for="invItemStatus">STATUS</label>\n            <select id="invItemStatus" class="modal-select">\n              <option value="wolny">Wolny (w zapasie / dostępny)</option>\n              <option value="w_uzyciu">W użyciu (zamontowany w hoscie)</option>\n              <option value="do_testow">Do przetestowania / weryfikacji</option>\n              <option value="zarezerwowany">Zarezerwowany pod projekt</option>\n              <option value="uszkodzony">Uszkodzony / na części</option>\n            </select>\n          </div>\n          <div>\n            <label class="modal-label" for="invItemLocation">LOKALIZACJA FIZYCZNA *</label>\n            <input type="text" id="invItemLocation" list="invLocationSuggestions" class="modal-input" placeholder="np. Pudełko A - Szafa Rack, Szuflada 2 Biurko, Regał">\n            <datalist id="invLocationSuggestions"></datalist>\n          </div>\n        </div>\n\n        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:12px;">\n          <div>\n            <label class="modal-label" for="invItemSerial">NUMER SERYJNY (S/N) LUB PART NUMBER (P/N)</label>\n            <input type="text" id="invItemSerial" class="modal-input" placeholder="np. S4EWNX0M123456, KF432C16BBK2/32">\n          </div>\n          <div>\n            <label class="modal-label" for="invItemCreatedAt">DATA DODANIA / ZAKUPU</label>\n            <input type="date" id="invItemCreatedAt" class="modal-input">\n          </div>\n        </div>\n\n        <div style="margin-bottom:12px;">\n          <label class="modal-label" for="invItemHost">PRZYPISANY HOST / MASZYNA (opcjonalnie)</label>\n          <input type="text" id="invItemHost" class="modal-input" placeholder="np. Proxmox-Node-01, TrueNAS, Domowy PC">\n        </div>\n\n        <div style="margin-bottom:12px;">\n          <label class="modal-label" for="invItemNotes">NOTATKI / WYNIKI TESTÓW / UWAGI</label>\n          <textarea id="invItemNotes" class="modal-textarea" style="height:60px;" placeholder="np. SMART 100%, 0 bad sectorów, przetestowany MemTestem, zdemontowany z Dell R730..."></textarea>\n        </div>\n\n        <!-- Sekcja Załączania Zdjęć -->\n        <div style="margin-top:16px; border-top:1px solid #27272a; padding-top:14px;">\n          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">\n            <label class="modal-label" style="margin:0;">DOKUMENTACJA ZDJĘCIOWA (ZDJĘCIA TABLICZEK, NAKLEJEK, TESTÓW):</label>\n            <span id="invPhotoCounter" style="font-size:0.7rem; color:#a1a1aa;">0 zdjęć</span>\n          </div>\n\n          <!-- Strefa upuszczania i wyboru pliku / zrobienia zdjęcia -->\n          <div id="invPhotoDropzone" class="inv-photo-dropzone" onclick="document.getElementById(\'invFileInput\').click()" ondragover="window.handleInvPhotoDragOver(event)" ondragleave="window.handleInvPhotoDragLeave(event)" ondrop="window.handleInvPhotoDrop(event)">\n            <input type="file" id="invFileInput" accept="image/*" capture="environment" multiple style="display:none;" onchange="window.handleInvFileInputChange(event)">\n            <div style="color:var(--sw-gold); font-size:0.82rem; font-weight:700; margin-bottom:4px;">+ WYBIERZ PLIKI LUB ZRÓB ZDJĘCIE APARATEM</div>\n            <div style="color:#71717a; font-size:0.72rem;">Możesz również przeciągnąć pliki tutaj lub wkleić bezpośrednio ze schowka (Ctrl + V)</div>\n          </div>\n\n          <!-- Pasek postępu uploadu -->\n          <div id="invUploadProgress" style="display:none; margin-top:8px; font-size:0.72rem; color:var(--sw-gold); background:#18181b; padding:6px 10px; border-radius:4px; border:1px solid #333;">\n            Przesyłanie i optymalizacja zdjęcia...\n          </div>\n\n          <!-- Lista załączonych zdjęć z miniaturkami -->\n          <div id="invPhotosContainer" style="display:flex; gap:10px; flex-wrap:wrap; margin-top:10px;"></div>\n        </div>\n      </div>\n      <div class="modal-footer" style="display: flex; justify-content: space-between; align-items: center;">\n        <button type="button" class="btn-secondary" onclick="window.closeInventoryItemModal()">Anuluj</button>\n        <button type="button" class="btn-action" onclick="window.saveInventoryItemSubmit()">Zapisz Pozycję</button>\n      </div>\n    </div>\n  </div>\n\n  <!-- Modal Importu Masowego Sprzętu (Smart Text Importer) -->\n  <div id="inventoryImportModalOverlay" class="custom-modal-overlay" style="display:none; z-index:3250;">\n    <div class="custom-modal" style="max-width: 960px; width: 95%; max-height: 94vh; display: flex; flex-direction: column;">\n      <div class="modal-header" style="display: flex; justify-content: space-between; align-items: center;">\n        <h3 style="color:var(--sw-gold); margin:0; font-size:1.05rem; text-transform:uppercase;">IMPORT MASOWY SPRZĘTU (WARIANT 1: PIPE | )</h3>\n        <button class="modal-close-btn" onclick="window.closeInventoryImportModal()">X</button>\n      </div>\n      <div class="modal-body" style="overflow-y: auto; padding: 18px; flex: 1;">\n        <div style="font-size:0.78rem; color:#aaa; margin-bottom:12px; line-height:1.5;">\n          Wklej linie tekstu z podzespołami lub przeciągnij plik tekstowy (<code style="color:var(--sw-gold);">.txt</code> / <code style="color:var(--sw-gold);">.csv</code>).<br>\n          Format kolumn: <strong style="color:#fff;">Nazwa | Kategoria | Pojemność | Lokalizacja | Status | Numer seryjny | Data dodania | Notatki</strong>\n        </div>\n\n        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">\n          <div style="display:flex; gap:8px;">\n            <button type="button" class="btn-secondary" onclick="window.downloadInventoryTemplate()" style="font-size:0.72rem; padding:4px 10px;">\n              Pobierz czysty szablon (.txt)\n            </button>\n            <button type="button" class="btn-secondary" onclick="window.clearInventoryImportText()" style="font-size:0.72rem; padding:4px 10px;">\n              Wyczyść pole\n            </button>\n          </div>\n          <div style="font-size:0.72rem; color:#71717a;">\n            Dozwolone kategorie: <span style="color:#bbb;">dyski, ram, pcie, zasilanie, siec, sbc, akcesoria, inne</span>\n          </div>\n        </div>\n\n        <!-- Strefa upuszczenia pliku i textarea -->\n        <div id="invImportDropzone" class="inv-photo-dropzone" style="min-height:64px; padding:10px; margin-bottom:12px;" onclick="document.getElementById(\'invImportFileInput\').click()" ondragover="window.handleInvImportDragOver(event)" ondragleave="window.handleInvImportDragLeave(event)" ondrop="window.handleInvImportDrop(event)">\n          <input type="file" id="invImportFileInput" accept=".txt,.csv,.log,.tsv,text/plain" style="display:none;" onchange="window.handleInvImportFileInputChange(event)">\n          <div style="color:var(--sw-gold); font-size:0.8rem; font-weight:700;">+ UPUŚĆ PLIK TEKSTOWY TUTAJ LUB KLIKNIJ, ABY WYBRAĆ</div>\n          <div style="color:#71717a; font-size:0.7rem;">Możesz również wkleić tekst ze schowka (Ctrl + V) w poniższym polu</div>\n        </div>\n\n        <div style="margin-bottom:12px;">\n          <textarea id="invImportTextarea" class="modal-textarea" style="height:140px; font-family:monospace; font-size:0.78rem; line-height:1.4;" placeholder="Samsung 980 PRO NVMe | dyski | 1 TB | Pudelko NVMe | wolny | S5GXNF0R204123 | 2026-11-14 | Sprawny 100%&#10;Crucial Ballistix DDR4 | ram | 16 GB | Szuflada RAM | wolny | BL16G32C16U4B | 2026-10-05 | Kosc 1x16GB&#10;Seagate IronWolf 3.5 | dyski | 4 TB | Szafa Rack | w_uzyciu | ZA1E8974 | 2026-08-20 | Host: pve-node-01" oninput="window.handleInventoryImportTextInput()"></textarea>\n        </div>\n\n        <!-- Tabela Podglądu Rozpoznanych Pozycji (Staging Grid) -->\n        <div id="invImportPreviewSection" style="margin-top:14px; border-top:1px solid #27272a; padding-top:12px; display:none;">\n          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">\n            <div style="font-size:0.82rem; font-weight:700; color:var(--sw-gold);">\n              PODGLĄD ROZPOZNANYCH POZYCJI (<span id="invImportCount">0</span>)\n            </div>\n            <div style="font-size:0.72rem; color:#71717a;">Zweryfikuj poprawność przypisania kolumn przed zatwierdzeniem</div>\n          </div>\n          <div style="max-height:220px; overflow-y:auto; border:1px solid #27272a; border-radius:4px;">\n            <table style="width:100%; border-collapse:collapse; font-size:0.73rem; text-align:left;">\n              <thead style="background:#111; color:#a1a1aa; position:sticky; top:0; z-index:1;">\n                <tr>\n                  <th style="padding:6px 8px; border-bottom:1px solid #27272a;">#</th>\n                  <th style="padding:6px 8px; border-bottom:1px solid #27272a;">Nazwa</th>\n                  <th style="padding:6px 8px; border-bottom:1px solid #27272a;">Kategoria</th>\n                  <th style="padding:6px 8px; border-bottom:1px solid #27272a;">Pojemność</th>\n                  <th style="padding:6px 8px; border-bottom:1px solid #27272a;">Lokalizacja</th>\n                  <th style="padding:6px 8px; border-bottom:1px solid #27272a;">Status</th>\n                  <th style="padding:6px 8px; border-bottom:1px solid #27272a;">S/N</th>\n                  <th style="padding:6px 8px; border-bottom:1px solid #27272a;">Data dodania</th>\n                  <th style="padding:6px 8px; border-bottom:1px solid #27272a; text-align:center;">Akcja</th>\n                </tr>\n              </thead>\n              <tbody id="invImportTableBody"></tbody>\n            </table>\n          </div>\n        </div>\n      </div>\n      <div class="modal-footer" style="display: flex; justify-content: space-between; align-items: center;">\n        <button type="button" class="btn-secondary" onclick="window.closeInventoryImportModal()">Anuluj</button>\n        <button type="button" id="invImportConfirmBtn" class="btn-action" onclick="window.confirmInventoryImport()" disabled style="opacity:0.5;">\n          Zatwierdź i Zaimportuj (0 pozycji)\n        </button>\n      </div>\n    </div>\n  </div>\n\n  <!-- Modal Lightbox (Pełny Podgląd Zdjęcia) -->\n  <div id="inventoryLightboxModalOverlay" class="custom-modal-overlay" style="display:none; z-index:3300; background:rgba(0,0,0,0.92); justify-content:center; align-items:center;" onclick="window.closeInventoryLightbox(event)">\n    <div style="position:relative; max-width:92vw; max-height:92vh; display:flex; flex-direction:column; align-items:center;" onclick="event.stopPropagation()">\n      <div style="position:absolute; top:-38px; right:0; display:flex; gap:10px;">\n        <a id="invLightboxDownloadBtn" href="" download target="_blank" class="btn-secondary" style="font-size:0.72rem; padding:4px 10px; text-decoration:none;">Pobierz plik</a>\n        <button type="button" class="modal-close-btn" onclick="window.closeInventoryLightbox()">X</button>\n      </div>\n      <img id="invLightboxImage" src="" alt="Podgląd podzespołu" style="max-width:90vw; max-height:85vh; border-radius:6px; box-shadow:0 10px 40px rgba(0,0,0,0.9); border:1px solid #333; object-fit:contain;">\n      <div id="invLightboxCaption" style="margin-top:10px; font-size:0.8rem; color:#ccc; text-align:center;"></div>\n    </div>\n  </div>\n';
  while (wrap.firstElementChild) document.body.appendChild(wrap.firstElementChild);
}

/* ========================================================================== */
/* MODUŁ: INWENTARYZACJA SPRZĘTU (HOMELAB & IT ASSET MANAGEMENT)              */
/* ========================================================================== */

const inventoryState = {
  items: [],
  stats: {},
  filterCategory: '',
  filterStatus: '',
  filterLocation: '',
  searchQuery: '',
  currentUploadedImages: []
};
window.inventoryState = inventoryState;

const INV_CATEGORY_LABELS = {
  'dyski': 'Dyski i Pamięci Masowe',
  'ram': 'Pamięć RAM',
  'pcie': 'Karty rozszerzeń (PCIe)',
  'zasilanie': 'Zasilanie',
  'siec': 'Sieć i Łączność',
  'sbc': 'Platformy i SBC',
  'akcesoria': 'Akcesoria i Montaż',
  'inne': 'Inne'
};

const INV_STATUS_LABELS = {
  'wolny': 'Wolny (w zapasie)',
  'w_uzyciu': 'W użyciu',
  'do_testow': 'Do przetestowania',
  'zarezerwowany': 'Zarezerwowany',
  'uszkodzony': 'Uszkodzony'
};

async function loadInventoryData() {
  try {
    const res = await fetch('/api/inventory', {
      headers: {
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      }
    });
    const data = await res.json();
    if (res.ok && data.success) {
      inventoryState.items = Array.isArray(data.items) ? data.items : [];
      inventoryState.stats = data.stats || {};
      updateInventoryLocationSuggestions();
      renderInventoryListAndStats();
    } else {
      console.warn('[Inventory] Błąd pobierania danych:', data.error);
    }
  } catch (err) {
    console.error('[Inventory] Błąd sieciowy podczas pobierania inwentarza:', err);
  }
}
window.loadInventoryData = loadInventoryData;

function updateInventoryLocationSuggestions() {
  const datalist = document.getElementById('invLocationSuggestions');
  if (!datalist) return;
  const locations = new Set();
  for (const item of inventoryState.items) {
    if (item.location && item.location.trim()) {
      locations.add(item.location.trim());
    }
  }
  datalist.innerHTML = Array.from(locations).sort().map(loc => `<option value="${escapeHtml(loc)}"></option>`).join('');
}

async function renderInventoryModule() {
  ensureInventoryModals();
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Inwentaryzacja Sprzętu';
  if (!contentArea) return;

  contentArea.innerHTML = `
    <div class="inv-wrapper">
      <!-- Pasek tytułowy modułu -->
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:14px; border-bottom:1px solid #27272a; padding-bottom:14px;">
        <div>
          <h2 style="color:var(--sw-gold); margin:0 0 6px 0; text-transform:uppercase; font-size:1.3rem; letter-spacing:0.5px;">INWENTARYZACJA SPRZĘTU (IT ASSET MANAGEMENT)</h2>
          <p style="font-size:0.78rem; color:#aaa; margin:0;">
            Katalog podzespołów, pamięci RAM, dysków, kart rozszerzeń i peryferiów domowych z lokalizacją fizyczną i dokumentacją fotograficzną.
          </p>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <button type="button" class="btn-secondary" onclick="window.openInventoryImportModal()" style="font-size:0.75rem; padding:6px 12px;">
            Import Masowy (Plik / Tekst)
          </button>
          <button type="button" class="btn-action" onclick="window.openNewInventoryItemModal()" style="font-size:0.75rem; padding:6px 14px;">
            + Dodaj Sprzęt
          </button>
          <button type="button" class="btn-secondary" onclick="window.loadInventoryData()" style="font-size:0.75rem; padding:6px 12px;">
            Odśwież
          </button>
        </div>
      </div>

      <!-- Kafelki kluczowych metryk magazynowych -->
      <div id="invStatsRow" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:10px; margin-bottom:16px;">
        <div class="inv-stat-card">
          <span class="label">Łącznie podzespołów</span>
          <span class="value" id="invStatTotal">-</span>
        </div>
        <div class="inv-stat-card">
          <span class="label">Wolne w zapasie</span>
          <span class="value" style="color:#4ade80;" id="invStatFree">-</span>
        </div>
        <div class="inv-stat-card">
          <span class="label">W użyciu (hosty)</span>
          <span class="value" style="color:#60a5fa;" id="invStatInUse">-</span>
        </div>
        <div class="inv-stat-card">
          <span class="label">Wolny RAM w zapasie</span>
          <span class="value" style="color:#c084fc;" id="invStatRam">-</span>
        </div>
        <div class="inv-stat-card">
          <span class="label">Wolne dyski w zapasie</span>
          <span class="value" style="color:#38bdf8;" id="invStatDisk">-</span>
        </div>
        <div class="inv-stat-card">
          <span class="label">Do testów / Uszkodzone</span>
          <span class="value" style="color:#fbbf24;" id="invStatToTest">-</span>
        </div>
      </div>

      <!-- Pasek filtrów i wyszukiwarki -->
      <div style="background:#18181b; border:1px solid #27272a; border-radius:6px; padding:12px; margin-bottom:16px; display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between;">
        <div style="flex:1; min-width:240px;">
          <input type="text" id="invSearchInput" oninput="window.handleInventorySearchInput(event)" placeholder="Wyszukaj po nazwie, S/N, lokalizacji, parametrach..." style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:6px 10px; border-radius:4px; font-size:0.78rem; box-sizing:border-box;">
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:8px;">
          <select id="invFilterCategory" onchange="window.handleInventoryCategoryFilter(event)" class="modal-select" style="font-size:0.75rem; padding:5px 8px; width:auto;">
            <option value="">Wszystkie kategorie</option>
            <option value="dyski">Dyski i Pamięci Masowe</option>
            <option value="ram">Pamięć RAM</option>
            <option value="pcie">Karty rozszerzeń (PCIe)</option>
            <option value="zasilanie">Zasilanie</option>
            <option value="siec">Sieć i Łączność</option>
            <option value="sbc">Platformy i SBC</option>
            <option value="akcesoria">Akcesoria i Montaż</option>
            <option value="inne">Inne</option>
          </select>
          <select id="invFilterStatus" onchange="window.handleInventoryStatusFilter(event)" class="modal-select" style="font-size:0.75rem; padding:5px 8px; width:auto;">
            <option value="">Wszystkie statusy</option>
            <option value="wolny">Tylko wolne (w zapasie)</option>
            <option value="w_uzyciu">W użyciu</option>
            <option value="do_testow">Do przetestowania</option>
            <option value="zarezerwowany">Zarezerwowane</option>
            <option value="uszkodzony">Uszkodzone</option>
          </select>
          <button type="button" class="btn-secondary" onclick="window.resetInventoryFilters()" style="font-size:0.72rem; padding:5px 10px;">
            Wyczyść filtry
          </button>
        </div>
      </div>

      <!-- Kontener listy sprzętu -->
      <div id="invItemsListContainer" style="display:flex; flex-direction:column; gap:10px;">
        <div style="text-align:center; padding:30px; color:#71717a; font-size:0.85rem;">
          Ładowanie inwentarza sprzętu...
        </div>
      </div>
    </div>
  `;

  await loadInventoryData();
}
window.renderInventoryModule = renderInventoryModule;

function renderInventoryListAndStats() {
  const statTotal = document.getElementById('invStatTotal');
  const statFree = document.getElementById('invStatFree');
  const statInUse = document.getElementById('invStatInUse');
  const statRam = document.getElementById('invStatRam');
  const statDisk = document.getElementById('invStatDisk');
  const statToTest = document.getElementById('invStatToTest');

  const stats = inventoryState.stats || {};
  if (statTotal) statTotal.textContent = stats.totalCount || 0;
  if (statFree) statFree.textContent = stats.freeCount || 0;
  if (statInUse) statInUse.textContent = stats.inUseCount || 0;
  if (statRam) statRam.textContent = stats.totalFreeRamFormatted || '0 GB';
  if (statDisk) statDisk.textContent = stats.totalFreeDiskFormatted || '0 GB';
  if (statToTest) statToTest.textContent = (stats.toTestCount || 0) + (stats.damagedCount || 0);

  const container = document.getElementById('invItemsListContainer');
  if (!container) return;

  const q = (inventoryState.searchQuery || '').toLowerCase().trim();
  const fCat = inventoryState.filterCategory;
  const fStat = inventoryState.filterStatus;

  const filtered = inventoryState.items.filter(item => {
    if (fCat && item.category !== fCat) return false;
    if (fStat && item.status !== fStat) return false;
    if (q) {
      const matchName = String(item.name || '').toLowerCase().includes(q);
      const matchSub = String(item.subcategory || '').toLowerCase().includes(q);
      const matchCap = String(item.capacity || '').toLowerCase().includes(q);
      const matchSerial = String(item.serialNumber || '').toLowerCase().includes(q);
      const matchLoc = String(item.location || '').toLowerCase().includes(q);
      const matchHost = String(item.assignedHost || '').toLowerCase().includes(q);
      const matchNotes = String(item.notes || '').toLowerCase().includes(q);
      const matchSpecs = typeof item.specs === 'object' ? JSON.stringify(item.specs).toLowerCase().includes(q) : String(item.specs || '').toLowerCase().includes(q);
      if (!matchName && !matchSub && !matchCap && !matchSerial && !matchLoc && !matchHost && !matchNotes && !matchSpecs) {
        return false;
      }
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="background:#18181b; border:1px solid #27272a; border-radius:6px; padding:36px; text-align:center;">
        <div style="color:var(--sw-gold); font-size:0.95rem; font-weight:700; margin-bottom:6px; text-transform:uppercase;">Brak elementów spełniających kryteria</div>
        <p style="font-size:0.78rem; color:#71717a; margin:0 0 14px 0;">
          ${inventoryState.items.length === 0 ? 'W Twoim inwentarzu nie ma jeszcze żadnych zarejestrowanych podzespołów.' : 'Żaden podzespół nie pasuje do wpisanej frazy wyszukiwania lub wybranych filtrów.'}
        </p>
        <button type="button" class="btn-action" onclick="window.openNewInventoryItemModal()" style="font-size:0.75rem; padding:6px 14px;">
          + Dodaj Pierwszy Podzespół
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(item => {
    const catLabel = INV_CATEGORY_LABELS[item.category] || item.category || 'Inne';
    const statusLabel = INV_STATUS_LABELS[item.status] || item.status || 'wolny';
    const images = Array.isArray(item.images) ? item.images : [];
    const hasImages = images.length > 0;
    const firstImage = hasImages ? images[0] : '';

    let specsHtml = '';
    if (item.capacity) {
      specsHtml += `<span style="background:#27272a; border:1px solid #3f3f46; color:#e4e4e7; padding:2px 6px; border-radius:3px; font-size:0.72rem; font-weight:700;">${escapeHtml(item.capacity)}</span>`;
    }
    if (item.subcategory) {
      specsHtml += `<span style="background:#27272a; border:1px solid #3f3f46; color:#a1a1aa; padding:2px 6px; border-radius:3px; font-size:0.72rem;">${escapeHtml(item.subcategory)}</span>`;
    }
    const specsText = typeof item.specs === 'object' && item.specs !== null ? (item.specs.details || Object.values(item.specs).join(' | ')) : String(item.specs || '');
    if (specsText && specsText.trim()) {
      specsHtml += `<span style="color:#d4d4d8; font-size:0.74rem;">${escapeHtml(specsText)}</span>`;
    }

    const dateFormatted = item.createdAt ? new Date(item.createdAt).toLocaleDateString('pl-PL', { year: 'numeric', month: '2-digit', day: '2-digit' }) : '';

    return `
      <div class="inv-item-card" id="invCard_${item.id}">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">
          <!-- Sekcja lewa: miniaturka i opis -->
          <div style="display:flex; gap:12px; align-items:flex-start; flex:1; min-width:280px;">
            <!-- Miniaturka zdjęcia -->
            <div style="position:relative; flex-shrink:0;">
              ${hasImages ? `
                <img src="${escapeHtml(firstImage)}" alt="${escapeHtml(item.name)}" class="inv-thumb-img" onclick="window.openInventoryLightbox('${escapeHtml(firstImage)}', '${escapeHtml(item.name)}')">
                ${images.length > 1 ? `<span style="position:absolute; bottom:-4px; right:-4px; background:#000; border:1px solid var(--sw-gold); color:var(--sw-gold); font-size:0.62rem; font-weight:700; padding:1px 4px; border-radius:3px;">+${images.length - 1}</span>` : ''}
              ` : `
                <div style="width:54px; height:54px; border-radius:4px; background:#111; border:1px dashed #333; display:flex; align-items:center; justify-content:center; color:#52525b; font-size:0.62rem; text-align:center; padding:2px; box-sizing:border-box;">
                  Brak zdjęć
                </div>
              `}
            </div>

            <!-- Dane sprzętu -->
            <div style="display:flex; flex-direction:column; gap:4px; flex:1; min-width:0;">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span style="color:#ffffff; font-weight:700; font-size:0.92rem;">${escapeHtml(item.name)}</span>
                <span class="inv-badge-category">${escapeHtml(catLabel)}</span>
                <span class="inv-badge-status status-${escapeHtml(item.status)}">${escapeHtml(statusLabel)}</span>
              </div>

              <!-- Parametry / Specyfikacja -->
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:2px;">
                ${specsHtml}
              </div>

              <!-- Lokalizacja, S/N i Data dodania -->
              <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap; font-size:0.73rem; color:#a1a1aa; margin-top:4px;">
                <span>Lokalizacja: <strong style="color:#e4e4e7;">${escapeHtml(item.location || 'Nieokreślona')}</strong></span>
                ${item.assignedHost ? `<span>Host: <strong style="color:#60a5fa;">${escapeHtml(item.assignedHost)}</strong></span>` : ''}
                ${item.serialNumber ? `<span>S/N: <code style="color:#d4d4d8; font-family:monospace; background:#111; padding:1px 5px; border-radius:3px; border:1px solid #333;">${escapeHtml(item.serialNumber)}</code></span>` : ''}
                ${dateFormatted ? `<span>Dodano: <strong style="color:#d4d4d8;">${escapeHtml(dateFormatted)}</strong></span>` : ''}
              </div>

              <!-- Notatki -->
              ${item.notes ? `
                <div style="font-size:0.73rem; color:#71717a; margin-top:4px; background:#111113; border-left:2px solid #3f3f46; padding:4px 8px; border-radius:0 3px 3px 0;">
                  ${escapeHtml(item.notes)}
                </div>
              ` : ''}
            </div>
          </div>

          <!-- Sekcja prawa: Szybkie akcje -->
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; flex-shrink:0;">
            <select onchange="window.quickChangeInventoryStatus('${item.id}', this.value)" class="modal-select" style="font-size:0.72rem; padding:4px 6px; width:auto; height:28px;" title="Szybka zmiana statusu">
              <option value="wolny" ${item.status === 'wolny' ? 'selected' : ''}>Status: Wolny</option>
              <option value="w_uzyciu" ${item.status === 'w_uzyciu' ? 'selected' : ''}>Status: W użyciu</option>
              <option value="do_testow" ${item.status === 'do_testow' ? 'selected' : ''}>Status: Do testów</option>
              <option value="zarezerwowany" ${item.status === 'zarezerwowany' ? 'selected' : ''}>Status: Zarezerwowany</option>
              <option value="uszkodzony" ${item.status === 'uszkodzony' ? 'selected' : ''}>Status: Uszkodzony</option>
            </select>
            <button type="button" class="btn-secondary" onclick="window.openEditInventoryItemModal('${item.id}')" style="font-size:0.72rem; padding:4px 8px; height:28px;" title="Edytuj szczegóły i zdjęcia">
              Edytuj
            </button>
            <button type="button" class="btn-secondary" onclick="window.duplicateInventoryItem('${item.id}')" style="font-size:0.72rem; padding:4px 8px; height:28px;" title="Zduplikuj ten podzespół">
              Klonuj
            </button>
            <button type="button" class="btn-secondary" onclick="window.deleteInventoryItem('${item.id}')" style="font-size:0.72rem; padding:4px 8px; height:28px; color:#ef4444;" title="Usuń z inwentarza">
              Usuń
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}
window.renderInventoryListAndStats = renderInventoryListAndStats;

window.handleInventorySearchInput = function(event) {
  inventoryState.searchQuery = event.target.value;
  renderInventoryListAndStats();
};

window.handleInventoryCategoryFilter = function(event) {
  inventoryState.filterCategory = event.target.value;
  renderInventoryListAndStats();
};

window.handleInventoryStatusFilter = function(event) {
  inventoryState.filterStatus = event.target.value;
  renderInventoryListAndStats();
};

window.resetInventoryFilters = function() {
  inventoryState.searchQuery = '';
  inventoryState.filterCategory = '';
  inventoryState.filterStatus = '';
  const sInput = document.getElementById('invSearchInput');
  const cSelect = document.getElementById('invFilterCategory');
  const stSelect = document.getElementById('invFilterStatus');
  if (sInput) sInput.value = '';
  if (cSelect) cSelect.value = '';
  if (stSelect) stSelect.value = '';
  renderInventoryListAndStats();
};

window.quickChangeInventoryStatus = async function(id, newStatus) {
  const item = inventoryState.items.find(i => i.id === id);
  if (!item) return;
  try {
    const updatedPayload = { ...item, status: newStatus };
    const res = await fetch('/api/inventory/item', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify(updatedPayload)
    });
    const data = await res.json();
    if (res.ok && data.success) {
      item.status = newStatus;
      inventoryState.stats = data.stats || inventoryState.stats;
      renderInventoryListAndStats();
      if (typeof showToast === 'function') {
        showToast(`Zaktualizowano status pozycji "${item.name}" na ${INV_STATUS_LABELS[newStatus] || newStatus}`, 'info');
      }
    } else {
      alert('Nie udało się zaktualizować statusu: ' + (data.error || 'Błąd API'));
    }
  } catch (err) {
    alert('Błąd sieciowy: ' + err.message);
  }
};

window.openNewInventoryItemModal = function() {
  const modal = document.getElementById('inventoryItemModalOverlay');
  if (!modal) return;

  document.getElementById('invModalTitle').textContent = 'DODAJ SPRZĘT DO INWENTARZA';
  document.getElementById('invItemId').value = '';
  document.getElementById('invItemName').value = '';
  document.getElementById('invItemCategory').value = 'dyski';
  document.getElementById('invItemSubcategory').value = '';
  document.getElementById('invItemCapacity').value = '';
  document.getElementById('invItemSpecs').value = '';
  document.getElementById('invItemStatus').value = 'wolny';
  document.getElementById('invItemLocation').value = '';
  document.getElementById('invItemSerial').value = '';
  document.getElementById('invItemHost').value = '';
  document.getElementById('invItemNotes').value = '';

  const dateInput = document.getElementById('invItemCreatedAt');
  if (dateInput) {
    dateInput.value = new Date().toISOString().split('T')[0];
  }

  inventoryState.currentUploadedImages = [];
  renderInvModalPhotos();

  modal.style.display = 'flex';
  window.setupInvModalClipboardPaste(true);
  setTimeout(() => document.getElementById('invItemName')?.focus(), 50);
};

window.openEditInventoryItemModal = function(id) {
  const item = inventoryState.items.find(i => i.id === id);
  if (!item) return;

  const modal = document.getElementById('inventoryItemModalOverlay');
  if (!modal) return;

  document.getElementById('invModalTitle').textContent = 'EDYTUJ POZYCJĘ INWENTARZA';
  document.getElementById('invItemId').value = item.id;
  document.getElementById('invItemName').value = item.name || '';
  document.getElementById('invItemCategory').value = item.category || 'inne';
  document.getElementById('invItemSubcategory').value = item.subcategory || '';
  document.getElementById('invItemCapacity').value = item.capacity || '';
  document.getElementById('invItemSpecs').value = typeof item.specs === 'object' && item.specs !== null ? (item.specs.details || Object.values(item.specs).join(' | ')) : String(item.specs || '');
  document.getElementById('invItemStatus').value = item.status || 'wolny';
  document.getElementById('invItemLocation').value = item.location || '';
  document.getElementById('invItemSerial').value = item.serialNumber || '';
  document.getElementById('invItemHost').value = item.assignedHost || '';
  document.getElementById('invItemNotes').value = item.notes || '';

  const editDateInput = document.getElementById('invItemCreatedAt');
  if (editDateInput) {
    if (item.createdAt) {
      try {
        editDateInput.value = new Date(item.createdAt).toISOString().split('T')[0];
      } catch (e) {
        editDateInput.value = '';
      }
    } else {
      editDateInput.value = '';
    }
  }

  inventoryState.currentUploadedImages = Array.isArray(item.images) ? [...item.images] : [];
  renderInvModalPhotos();

  modal.style.display = 'flex';
  window.setupInvModalClipboardPaste(true);
};

window.closeInventoryItemModal = function() {
  const modal = document.getElementById('inventoryItemModalOverlay');
  if (modal) modal.style.display = 'none';
  window.setupInvModalClipboardPaste(false);
};

window.handleInvCategoryChange = function() {
  const cat = document.getElementById('invItemCategory')?.value;
  const subInput = document.getElementById('invItemSubcategory');
  if (!subInput || subInput.value.trim()) return;

  const placeholders = {
    'dyski': 'M.2 NVMe PCIe',
    'ram': 'DDR4 UDIMM',
    'pcie': 'Karta sieciowa 10G',
    'zasilanie': 'Zasilacz ATX',
    'siec': 'Wkładka SFP+',
    'sbc': 'Mini PC',
    'akcesoria': 'Sanki HDD'
  };
  if (placeholders[cat]) {
    subInput.placeholder = placeholders[cat];
  }
};

window.duplicateInventoryItem = async function(id) {
  const item = inventoryState.items.find(i => i.id === id);
  if (!item) return;

  const duplicated = {
    ...item,
    id: undefined,
    name: `${item.name} (kopia)`,
    serialNumber: '',
    createdAt: undefined,
    updatedAt: undefined
  };

  try {
    const res = await fetch('/api/inventory/item', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify(duplicated)
    });
    const data = await res.json();
    if (res.ok && data.success) {
      await loadInventoryData();
      if (typeof showToast === 'function') {
        showToast(`Zduplikowano pozycję "${item.name}".`, 'success');
      }
    } else {
      alert('Nie udało się zduplikować pozycji: ' + (data.error || 'Błąd API'));
    }
  } catch (err) {
    alert('Błąd sieciowy: ' + err.message);
  }
};

window.deleteInventoryItem = async function(id) {
  const item = inventoryState.items.find(i => i.id === id);
  const name = item ? item.name : 'podzespół';

  try {
    const res = await fetch(`/api/inventory/item?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: {
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      }
    });
    const data = await res.json();
    if (res.ok && data.success) {
      inventoryState.items = inventoryState.items.filter(i => i.id !== id);
      inventoryState.stats = data.stats || inventoryState.stats;
      renderInventoryListAndStats();
      if (typeof showToast === 'function') {
        showToast(`Usunięto pozycję "${name}" z inwentarza.`, 'info');
      }
    } else {
      alert('Błąd usuwania pozycji: ' + (data.error || 'Nieznany błąd'));
    }
  } catch (err) {
    alert('Błąd sieciowy: ' + err.message);
  }
};

window.saveInventoryItemSubmit = async function() {
  const id = document.getElementById('invItemId')?.value.trim();
  const name = document.getElementById('invItemName')?.value.trim();
  const category = document.getElementById('invItemCategory')?.value;
  const subcategory = document.getElementById('invItemSubcategory')?.value.trim();
  const capacity = document.getElementById('invItemCapacity')?.value.trim();
  const specs = document.getElementById('invItemSpecs')?.value.trim();
  const status = document.getElementById('invItemStatus')?.value;
  const location = document.getElementById('invItemLocation')?.value.trim();
  const serialNumber = document.getElementById('invItemSerial')?.value.trim();
  const assignedHost = document.getElementById('invItemHost')?.value.trim();
  const notes = document.getElementById('invItemNotes')?.value.trim();
  const createdAtVal = document.getElementById('invItemCreatedAt')?.value;

  if (!name) {
    alert('Podaj nazwę podzespołu / sprzętu.');
    document.getElementById('invItemName')?.focus();
    return;
  }

  const payload = {
    id: id || undefined,
    name,
    category,
    subcategory,
    capacity,
    specs,
    status,
    location: location || 'Nieokreślona',
    serialNumber,
    assignedHost,
    notes,
    createdAt: createdAtVal ? new Date(createdAtVal).getTime() : undefined,
    images: [...inventoryState.currentUploadedImages]
  };

  try {
    const res = await fetch('/api/inventory/item', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok && data.success) {
      window.closeInventoryItemModal();
      await loadInventoryData();
      if (typeof showToast === 'function') {
        showToast(id ? `Zapisano zmiany w "${name}".` : `Dodano "${name}" do inwentarza.`, 'success');
      }
    } else {
      alert('Nie udało się zapisać pozycji: ' + (data.error || 'Błąd serwera'));
    }
  } catch (err) {
    alert('Błąd sieciowy podczas zapisu: ' + err.message);
  }
};

/* ===== OBSŁUGA ZDJĘĆ, KOMPRESJA I DRAG & DROP ===== */

function renderInvModalPhotos() {
  const container = document.getElementById('invPhotosContainer');
  const counter = document.getElementById('invPhotoCounter');
  if (!container) return;

  const images = inventoryState.currentUploadedImages || [];
  if (counter) counter.textContent = `${images.length} zdjęć`;

  container.innerHTML = images.map((url, idx) => `
    <div class="inv-modal-photo-item">
      <img src="${escapeHtml(url)}" alt="Zdjęcie ${idx + 1}" onclick="window.openInventoryLightbox('${escapeHtml(url)}', 'Zdjęcie dokumentacyjne ${idx + 1}')">
      <button type="button" class="inv-modal-photo-remove" onclick="window.removeInvModalPhoto(${idx})" title="Usuń to zdjęcie">X</button>
    </div>
  `).join('');
}

window.removeInvModalPhoto = function(index) {
  if (index >= 0 && index < inventoryState.currentUploadedImages.length) {
    inventoryState.currentUploadedImages.splice(index, 1);
    renderInvModalPhotos();
  }
};

function compressImageFile(file, maxWidth = 1920, maxHeight = 1920, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve({
          dataUrl,
          filename: (file.name || 'photo.jpg').replace(/\.[^.]+$/, '.jpg')
        });
      };
      img.onerror = () => reject(new Error('Błąd odczytu struktury pliku graficznego'));
      img.src = e.target.result;
    };
    reader.onerror = (e) => reject(e);
    reader.readAsDataURL(file);
  });
}

async function uploadInventoryImageFile(file) {
  const progress = document.getElementById('invUploadProgress');
  if (progress) progress.style.display = 'block';

  try {
    const { dataUrl, filename } = await compressImageFile(file);
    const res = await fetch('/api/inventory/upload-image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({
        filename,
        base64Data: dataUrl
      })
    });
    const data = await res.json();
    if (res.ok && data.success && data.url) {
      inventoryState.currentUploadedImages.push(data.url);
      renderInvModalPhotos();
      if (typeof showToast === 'function') {
        showToast('Pomyślnie załączono zdjęcie podzespołu.', 'success');
      }
    } else {
      alert('Błąd przesyłania zdjęcia: ' + (data.error || 'Niezgodny format'));
    }
  } catch (err) {
    alert('Błąd optymalizacji lub uploadu: ' + err.message);
  } finally {
    if (progress) progress.style.display = 'none';
  }
}

window.handleInvFileInputChange = async function(event) {
  const files = event.target.files;
  if (!files || files.length === 0) return;
  for (let i = 0; i < files.length; i++) {
    await uploadInventoryImageFile(files[i]);
  }
  event.target.value = '';
};

window.handleInvPhotoDragOver = function(event) {
  event.preventDefault();
  const dz = document.getElementById('invPhotoDropzone');
  if (dz) dz.classList.add('drag-active');
};

window.handleInvPhotoDragLeave = function(event) {
  const dz = document.getElementById('invPhotoDropzone');
  if (dz) dz.classList.remove('drag-active');
};

window.handleInvPhotoDrop = async function(event) {
  event.preventDefault();
  const dz = document.getElementById('invPhotoDropzone');
  if (dz) dz.classList.remove('drag-active');

  const files = event.dataTransfer?.files;
  if (!files || files.length === 0) return;
  for (let i = 0; i < files.length; i++) {
    if (files[i].type.startsWith('image/')) {
      await uploadInventoryImageFile(files[i]);
    }
  }
};

let invClipboardPasteHandler = null;
window.setupInvModalClipboardPaste = function(enable) {
  if (enable) {
    if (invClipboardPasteHandler) return;
    invClipboardPasteHandler = async (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const blob = items[i].getAsFile();
          if (blob) {
            e.preventDefault();
            await uploadInventoryImageFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', invClipboardPasteHandler);
  } else {
    if (invClipboardPasteHandler) {
      window.removeEventListener('paste', invClipboardPasteHandler);
      invClipboardPasteHandler = null;
    }
  }
};

/* ===== LIGHTBOX (PEŁNOEKRANOWY PODGLĄD ZDJĘCIA) ===== */

window.openInventoryLightbox = function(imageUrl, caption = '') {
  const modal = document.getElementById('inventoryLightboxModalOverlay');
  const img = document.getElementById('invLightboxImage');
  const cap = document.getElementById('invLightboxCaption');
  const dlBtn = document.getElementById('invLightboxDownloadBtn');
  if (!modal || !img) return;

  img.src = imageUrl;
  if (cap) cap.textContent = caption;
  if (dlBtn) dlBtn.href = imageUrl;
  modal.style.display = 'flex';
};

window.closeInventoryLightbox = function(event) {
  if (event && event.target && event.target.id === 'invLightboxImage') return;
  const modal = document.getElementById('inventoryLightboxModalOverlay');
  if (modal) modal.style.display = 'none';
};

/* ===== SMART TEXT IMPORTER (WARIANT 1: PIPE | ) ===== */

const inventoryImportState = {
  parsedItems: []
};
window.inventoryImportState = inventoryImportState;

window.openInventoryImportModal = function() {
  const modal = document.getElementById('inventoryImportModalOverlay');
  if (!modal) return;
  inventoryImportState.parsedItems = [];
  const ta = document.getElementById('invImportTextarea');
  if (ta) ta.value = '';
  const prevSec = document.getElementById('invImportPreviewSection');
  if (prevSec) prevSec.style.display = 'none';
  const btn = document.getElementById('invImportConfirmBtn');
  if (btn) {
    btn.disabled = true;
    btn.style.opacity = '0.5';
    btn.textContent = 'Zatwierdź i Zaimportuj (0 pozycji)';
  }
  modal.style.display = 'flex';
  setTimeout(() => ta?.focus(), 50);
};

window.closeInventoryImportModal = function() {
  const modal = document.getElementById('inventoryImportModalOverlay');
  if (modal) modal.style.display = 'none';
};

window.clearInventoryImportText = function() {
  const ta = document.getElementById('invImportTextarea');
  if (ta) ta.value = '';
  inventoryImportState.parsedItems = [];
  window.renderInventoryImportPreview([]);
};

window.downloadInventoryTemplate = function() {
  const templateContent = [
    '# Szablon importu sprzetu KnowOps',
    '# Kolumny: Nazwa | Kategoria | Pojemnosc | Lokalizacja | Status | Numer seryjny | Data dodania | Notatki',
    '# Dostepne kategorie: dyski, ram, pcie, zasilanie, siec, sbc, akcesoria, inne',
    '# Dostepne statusy: wolny, w_uzyciu, do_testow, zarezerwowany, uszkodzony',
    '# Format daty: RRRR-MM-DD (pozostaw puste || aby uzyc dzisiejszej daty)',
    '',
    'Samsung 980 PRO NVMe | dyski | 1 TB | Pudelko NVMe | wolny | S5GXNF0R204123 | 2026-11-14 | Sprawny 100%, TBW: 14TB',
    'Crucial Ballistix DDR4 3200 | ram | 16 GB | Szuflada RAM | wolny | BL16G32C16U4B | 2026-10-05 | Kosc 1x16GB UDIMM',
    'Seagate IronWolf 3.5 SATA | dyski | 4 TB | Szafa Rack | w_uzyciu | ZA1E8974 | 2026-08-20 | Host: pve-node-01',
    'Intel X520-DA2 Dual SFP+ | siec | 10 GbE | Polka B2 | wolny | 001B2189ABCD | 2026-09-12 | Sledz niski profil',
    'Seasonic Focus GX-750 | zasilanie | 750 W | Karton Zasilacze | wolny | 2104AA894001 | 2026-11-01 | Zestaw kabli modularnych',
    'WD Blue 2.5 SATA SSD | dyski | 500 GB | Biurko | do_testow | WDBNCE5000PNC | | Sprawdzic badblocki',
    'Raspberry Pi 4B 4GB | sbc | 4 GB | Pudelko Projekty | wolny | 10000000abcdef | 2026-07-15 | Rewizja 1.4'
  ].join('\r\n');

  const blob = new Blob([templateContent], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'szablon_inwentaryzacji.txt';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

window.handleInvImportDragOver = function(event) {
  event.preventDefault();
  const dz = document.getElementById('invImportDropzone');
  if (dz) dz.classList.add('drag-active');
};

window.handleInvImportDragLeave = function(event) {
  const dz = document.getElementById('invImportDropzone');
  if (dz) dz.classList.remove('drag-active');
};

window.handleInvImportDrop = function(event) {
  event.preventDefault();
  const dz = document.getElementById('invImportDropzone');
  if (dz) dz.classList.remove('drag-active');

  const files = event.dataTransfer?.files;
  if (!files || files.length === 0) return;
  const file = files[0];
  const reader = new FileReader();
  reader.onload = (e) => {
    const text = e.target.result;
    const ta = document.getElementById('invImportTextarea');
    if (ta) ta.value = text;
    window.handleInventoryImportTextInput();
  };
  reader.readAsText(file);
};

window.handleInvImportFileInputChange = function(event) {
  const files = event.target.files;
  if (!files || files.length === 0) return;
  const file = files[0];
  const reader = new FileReader();
  reader.onload = (e) => {
    const text = e.target.result;
    const ta = document.getElementById('invImportTextarea');
    if (ta) ta.value = text;
    window.handleInventoryImportTextInput();
  };
  reader.readAsText(file);
  event.target.value = '';
};

window.parseInventoryImportText = function(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const lines = rawText.split(/\r?\n/);
  const items = [];
  const now = Date.now();

  const categoryMap = {
    'dysk': 'dyski', 'dyski': 'dyski', 'ssd': 'dyski', 'hdd': 'dyski', 'nvme': 'dyski', 'm.2': 'dyski',
    'ram': 'ram', 'pamiec': 'ram', 'pamięć': 'ram', 'ddr': 'ram', 'ddr4': 'ram', 'ddr5': 'ram', 'ecc': 'ram',
    'pcie': 'pcie', 'gpu': 'pcie', 'karta': 'pcie', 'rtx': 'pcie', 'gtx': 'pcie', 'hba': 'pcie', 'sas': 'pcie',
    'zasilanie': 'zasilanie', 'zasilacz': 'zasilanie', 'psu': 'zasilanie', 'ups': 'zasilanie',
    'siec': 'siec', 'sieć': 'siec', 'switch': 'siec', 'router': 'siec', 'nic': 'siec', 'sfp': 'siec', 'sfp+': 'siec', 'lan': 'siec',
    'sbc': 'sbc', 'rpi': 'sbc', 'raspberry': 'sbc', 'thinclient': 'sbc', 'futro': 'sbc', 'wyse': 'sbc',
    'akcesoria': 'akcesoria', 'kabel': 'akcesoria', 'adapter': 'akcesoria', 'sanki': 'akcesoria', 'montaz': 'akcesoria'
  };

  const statusMap = {
    'wolny': 'wolny', 'wolne': 'wolny', 'sprawny': 'wolny', 'sprawne': 'wolny', 'zapas': 'wolny', 'wolna': 'wolny',
    'w_uzyciu': 'w_uzyciu', 'w uzyciu': 'w_uzyciu', 'uzywany': 'w_uzyciu', 'serwer': 'w_uzyciu', 'host': 'w_uzyciu',
    'do_testow': 'do_testow', 'do testow': 'do_testow', 'do testów': 'do_testow', 'test': 'do_testow',
    'zarezerwowany': 'zarezerwowany', 'rezerwacja': 'zarezerwowany',
    'uszkodzony': 'uszkodzony', 'zepsuty': 'uszkodzony', 'error': 'uszkodzony', 'bad': 'uszkodzony'
  };

  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;

    const parts = line.split('|').map(p => p.trim());
    if (parts.length === 0) continue;

    const name = parts[0] || '';
    if (!name) continue;

    // Kategoria
    const rawCat = (parts[1] || '').toLowerCase();
    const cat = categoryMap[rawCat] || (INV_CATEGORY_LABELS[rawCat] ? rawCat : 'inne');

    // Pojemność
    const capacity = parts[2] || '';

    // Lokalizacja
    const location = parts[3] || 'Magazyn';

    // Status
    const rawStat = (parts[4] || '').toLowerCase();
    const status = statusMap[rawStat] || 'wolny';

    // Numer seryjny
    const serialNumber = parts[5] || '';

    // Data dodania
    const rawDate = parts[6] || '';
    let createdAt = now;
    if (rawDate) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        const parsed = new Date(rawDate).getTime();
        if (!isNaN(parsed) && parsed > 0) createdAt = parsed;
      } else if (/^\d{2}\.\d{2}\.\d{4}$/.test(rawDate)) {
        const [d, m, y] = rawDate.split('.');
        const parsed = new Date(`${y}-${m}-${d}`).getTime();
        if (!isNaN(parsed) && parsed > 0) createdAt = parsed;
      }
    }

    // Notatki
    const notes = parts[7] || '';

    items.push({
      name,
      category: cat,
      capacity,
      location,
      status,
      serialNumber,
      createdAt,
      notes
    });
  }

  return items;
};

window.handleInventoryImportTextInput = function() {
  const ta = document.getElementById('invImportTextarea');
  const text = ta ? ta.value : '';
  const items = window.parseInventoryImportText(text);
  inventoryImportState.parsedItems = items;
  window.renderInventoryImportPreview(items);
};

window.renderInventoryImportPreview = function(items) {
  const sec = document.getElementById('invImportPreviewSection');
  const tbody = document.getElementById('invImportTableBody');
  const countEl = document.getElementById('invImportCount');
  const btn = document.getElementById('invImportConfirmBtn');
  if (!sec || !tbody) return;

  if (items.length === 0) {
    sec.style.display = 'none';
    if (btn) {
      btn.disabled = true;
      btn.style.opacity = '0.5';
      btn.textContent = 'Zatwierdź i Zaimportuj (0 pozycji)';
    }
    return;
  }

  sec.style.display = 'block';
  if (countEl) countEl.textContent = items.length;
  if (btn) {
    btn.disabled = false;
    btn.style.opacity = '1';
    btn.textContent = `Zatwierdź i Zaimportuj (${items.length} pozycji)`;
  }

  tbody.innerHTML = items.map((item, idx) => {
    const catLabel = INV_CATEGORY_LABELS[item.category] || item.category;
    const statusLabel = INV_STATUS_LABELS[item.status] || item.status;
    const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleDateString('pl-PL') : '-';

    return `
      <tr style="border-bottom:1px solid #27272a; background:${idx % 2 === 0 ? '#18181b' : '#141416'};">
        <td style="padding:6px 8px; color:#71717a;">${idx + 1}</td>
        <td style="padding:6px 8px; color:#fff; font-weight:600;">${escapeHtml(item.name)}</td>
        <td style="padding:6px 8px;"><span class="inv-badge-category" style="font-size:0.65rem; height:20px; padding:0 6px;">${escapeHtml(catLabel)}</span></td>
        <td style="padding:6px 8px; color:#e4e4e7; font-family:monospace;">${escapeHtml(item.capacity || '-')}</td>
        <td style="padding:6px 8px; color:#d4d4d8;">${escapeHtml(item.location || '-')}</td>
        <td style="padding:6px 8px;"><span class="inv-badge-status status-${escapeHtml(item.status)}" style="font-size:0.65rem; height:20px; padding:0 6px;">${escapeHtml(statusLabel)}</span></td>
        <td style="padding:6px 8px; color:#a1a1aa; font-family:monospace;">${escapeHtml(item.serialNumber || '-')}</td>
        <td style="padding:6px 8px; color:#a1a1aa;">${escapeHtml(dateStr)}</td>
        <td style="padding:6px 8px; text-align:center;">
          <button type="button" onclick="window.removeInventoryImportRow(${idx})" class="btn-secondary" style="font-size:0.68rem; padding:2px 6px; color:#ef4444;" title="Usuń z importu">X</button>
        </td>
      </tr>
    `;
  }).join('');
};

window.removeInventoryImportRow = function(index) {
  if (index >= 0 && index < inventoryImportState.parsedItems.length) {
    inventoryImportState.parsedItems.splice(index, 1);
    window.renderInventoryImportPreview(inventoryImportState.parsedItems);
  }
};

window.confirmInventoryImport = async function() {
  const items = inventoryImportState.parsedItems || [];
  if (items.length === 0) return;

  const btn = document.getElementById('invImportConfirmBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Importowanie danych...';
  }

  try {
    const res = await fetch('/api/inventory/bulk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ items })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      window.closeInventoryImportModal();
      await loadInventoryData();
      if (typeof showToast === 'function') {
        showToast(`Pomyślnie zaimportowano ${data.count || items.length} pozycji do inwentarza.`, 'success');
      }
    } else {
      alert('Błąd importu masowego: ' + (data.error || 'Błąd serwera'));
    }
  } catch (err) {
    alert('Błąd sieciowy podczas importu masowego: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = `Zatwierdź i Zaimportuj (${items.length} pozycji)`;
    }
  }
};


window.attachArticleFloatingToc = function(contentArea) {
  if (!contentArea) return;
  const mdBody = contentArea.querySelector(".markdown-body");
  if (!mdBody) return;
  const headings = Array.from(mdBody.querySelectorAll("h2, h3"));
  if (headings.length < 2) return;

  const layout = document.createElement("div");
  layout.className = "article-with-toc-layout";
  mdBody.parentNode.insertBefore(layout, mdBody);
  layout.appendChild(mdBody);

  const aside = document.createElement("aside");
  aside.className = "article-toc-aside";
  aside.id = "articleTocAside";

  const titleDiv = document.createElement("div");
  titleDiv.className = "article-toc-title";
  const titleSpan = document.createElement("span");
  titleSpan.textContent = "Spis treści";
  const hideBtn = document.createElement("button");
  hideBtn.type = "button";
  hideBtn.className = "btn-toc-hide";
  hideBtn.textContent = "Ukryj";
  hideBtn.title = "Ukryj spis treści";
  hideBtn.addEventListener("click", () => window.toggleArticleToc());
  titleDiv.appendChild(titleSpan);
  titleDiv.appendChild(hideBtn);
  aside.appendChild(titleDiv);

  headings.forEach((hd, idx) => {
    if (!hd.id) hd.id = "sec_toc_" + idx;
    const link = document.createElement("a");
    link.className = "article-toc-link " + (hd.tagName.toLowerCase() === "h3" ? "toc-h3" : "toc-h2");
    link.textContent = hd.textContent.trim();
    link.href = "#" + hd.id;
    link.addEventListener("click", (ev) => {
      ev.preventDefault();
      const mainContent = document.querySelector(".main-content");
      if (mainContent) {
        const headerH = document.getElementById("unifiedDocHeader")?.offsetHeight || 72;
        const topPos = hd.getBoundingClientRect().top - mainContent.getBoundingClientRect().top + mainContent.scrollTop - headerH - 12;
        mainContent.scrollTo({ top: Math.max(0, topPos), behavior: "smooth" });
      } else {
        hd.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
    aside.appendChild(link);
  });

  layout.appendChild(aside);
};

window.closeAllTopCatDropdowns = function() {
  document.querySelectorAll(".top-cat-item.dropdown-open").forEach(el => el.classList.remove("dropdown-open"));
};

window.toggleTopCatDropdown = function(event, linkEl) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }
  const itemEl = linkEl ? linkEl.closest(".top-cat-item") : null;
  if (!itemEl) return;
  const wasOpen = itemEl.classList.contains("dropdown-open");
  window.closeAllTopCatDropdowns();
  if (!wasOpen) {
    itemEl.classList.add("dropdown-open");
  }
};

document.addEventListener("click", (ev) => {
  if (ev.target && ev.target.closest(".top-dropdown-item")) {
    window.closeAllTopCatDropdowns();
    return;
  }
  if (!ev.target || !ev.target.closest(".top-cat-item")) {
    window.closeAllTopCatDropdowns();
  }
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") window.closeAllTopCatDropdowns();
});
