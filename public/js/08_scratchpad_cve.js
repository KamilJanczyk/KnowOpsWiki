
function ensureCveWatchlistModal() {
  if (document.getElementById('cveWatchlistModalOverlay')) return;
  const wrap = document.createElement('div');
  wrap.innerHTML = '  <!-- Modal Konfiguracji Obserwowanego Stosu Technologicznego (CVE Watchlist) -->\n  <div id="cveWatchlistModalOverlay" class="custom-modal-overlay" style="display:none;">\n    <div class="custom-modal" style="max-width: 700px; width: 95%;">\n      <div class="modal-header">\n        <h3 style="color:var(--sw-gold);">MÓJ STOS TECHNOLOGICZNY (WATCHLIST CVE)</h3>\n        <button class="modal-close-btn" onclick="closeCveWatchlistModal()">X</button>\n      </div>\n      <div class="modal-body">\n        <p style="font-size:0.8rem; color:#ccc; margin-bottom:14px; line-height:1.4;">\n          Skonfiguruj komponenty infrastruktury oraz producentów oprogramowania używanych w środowisku. Radar CVE pozwoli natychmiast wyodrębnić aktywne luki bezpieczeństwa (CISA KEV) dotyczące wyłącznie Twojej infrastruktury.\n        </p>\n        \n        <div style="margin-bottom:14px;">\n          <label class="modal-label" style="margin-bottom:6px;">KATEGORIE INFRASTRUKTURY:</label>\n          <div id="cveWatchlistCategoriesContainer" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:8px; background:#111; border:1px solid #27272a; padding:10px; border-radius:4px;">\n            <!-- Generowane dynamicznie -->\n          </div>\n        </div>\n\n        <div style="margin-bottom:14px;">\n          <label class="modal-label" for="cveWatchlistVendorsInput">OBSERWOWANI DOSTAWCY I PRODUKTY (rozdzielone przecinkami):</label>\n          <textarea id="cveWatchlistVendorsInput" class="modal-textarea" style="height:80px; font-family:monospace; font-size:0.75rem;" placeholder="np. VMware, Docker, Linux, Nginx, Apache, Microsoft, Fortinet, Palo Alto, Cisco, OpenSSH, PostgreSQL"></textarea>\n          <span style="font-size:0.68rem; color:#71717a;">Wpisz nazwy oprogramowania lub producentów używanych w sieci (dopasowanie częściowe, wielkość liter bez znaczenia).</span>\n        </div>\n\n        <div class="modal-row" style="margin-bottom:6px;">\n          <div>\n            <label class="modal-label" for="cveWatchlistMinScoreSelect">MINIMALNA KRYTYCZNOŚĆ BAZOWA (CVSS):</label>\n            <select id="cveWatchlistMinScoreSelect" class="modal-select">\n              <option value="0">Wszystkie poziomy (od 0.0)</option>\n              <option value="7">Wysokie i Krytyczne (&ge; 7.0)</option>\n              <option value="9">Tylko Krytyczne (&ge; 9.0)</option>\n            </select>\n          </div>\n          <div style="display:flex; flex-direction:column; justify-content:flex-end; padding-bottom:8px;">\n            <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-size:0.78rem; color:#e4e4e7;">\n              <input type="checkbox" id="cveWatchlistDefaultFilterCheck" style="cursor:pointer; width:15px; height:15px;">\n              <span>Domyślnie aktywuj filtr Mojego Stosu</span>\n            </label>\n          </div>\n        </div>\n      </div>\n      <div class="modal-footer">\n        <button class="btn-secondary" onclick="closeCveWatchlistModal()">Anuluj</button>\n        <button class="btn-action" onclick="saveCveWatchlistModal()">Zapisz Konfigurację</button>\n      </div>\n    </div>\n  </div>\n';
  while (wrap.firstElementChild) document.body.appendChild(wrap.firstElementChild);
}

// ================= PODRĘCZNY NOTATNIK ROBOCZY (SCRATCHPAD) ================= //

let scratchpadChecklist = [];
let scratchpadSaveTimer = null;
let currentScratchpadTab = 'doc';

function ensureScratchpadInDOM() {
  let drawer = document.getElementById('scratchpadDrawer');
  let backdrop = document.getElementById('scratchpadBackdrop');
  let triggerBtn = document.getElementById('scratchpadTriggerBtn');

  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'scratchpadBackdrop';
    backdrop.className = 'scratchpad-backdrop';
    backdrop.onclick = window.closeScratchpad;
    document.body.appendChild(backdrop);
  }

  if (!drawer) {
    drawer = document.createElement('aside');
    drawer.id = 'scratchpadDrawer';
    drawer.className = 'scratchpad-drawer';
    drawer.setAttribute('aria-label', 'Podręczny Brudnopis');
    drawer.innerHTML = `
      <div class="scratchpad-header">
        <h3>
          <span>PODRĘCZNY BRUDNOPIS</span>
          <span class="scratchpad-badge">Alt + N</span>
        </h3>
        <button class="modal-close-btn" onclick="window.closeScratchpad()" title="Zamknij (Esc)">X</button>
      </div>
      <div class="scratchpad-tabs-bar">
        <button id="scratchpadTabDoc" class="scratchpad-tab-btn active" onclick="window.switchScratchpadTab('doc')">Brudnopis (Tekst / Kod)</button>
        <button id="scratchpadTabCheck" class="scratchpad-tab-btn" onclick="window.switchScratchpadTab('check')">Szybka Checklista (<span id="scratchpadCheckCount">0</span>)</button>
      </div>
      <div class="scratchpad-body">
        <div id="scratchpadDocPane" style="display:flex; flex-direction:column; flex:1; height:100%;">
          <textarea id="scratchpadTextarea" class="scratchpad-textarea" placeholder="Wklej tutaj tymczasowe polecenia, zrzuty konfiguracji, notatki ze spotkań, numery portów, adresy IP... Zapisuje się automatycznie." oninput="window.onScratchpadInput()"></textarea>
        </div>
        <div id="scratchpadCheckPane" class="scratchpad-checklist-container" style="display:none;">
          <div class="scratchpad-add-item-row">
            <input type="text" id="scratchpadNewCheckInput" class="modal-input" placeholder="Wpisz nowe zadanie i wciśnij Enter..." onkeydown="if(event.key==='Enter'){event.preventDefault(); window.addScratchpadCheckItem();}" style="font-size:0.75rem; padding:6px 10px;">
            <button class="btn-action" onclick="window.addScratchpadCheckItem()" style="font-size:0.72rem; padding:5px 10px;">Dodaj</button>
          </div>
          <div id="scratchpadItemsList" class="scratchpad-items-list"></div>
        </div>
      </div>
      <div class="scratchpad-footer">
        <div class="scratchpad-status-row">
          <span id="scratchpadCountsDisplay">Znaki: 0 | Linie: 0</span>
          <span id="scratchpadSyncStatus" style="color:#10b981;">Zapisano</span>
        </div>
        <div class="scratchpad-actions-row">
          <div style="display:flex; gap:6px;">
            <button class="btn-secondary" id="btnScratchpadCopy" onclick="window.copyScratchpadToClipboard()" style="font-size:0.68rem; padding:4px 8px;" title="Kopiuj całą treść do schowka">Kopiuj całość</button>
            <button class="btn-secondary" onclick="window.clearScratchpad()" style="font-size:0.68rem; padding:4px 8px; color:#ef4444;" title="Wyczyść brudnopis">Wyczyść</button>
          </div>
          <button class="btn-action" onclick="window.promoteScratchpadToWikiPage()" style="font-size:0.68rem; padding:5px 10px; background:var(--sw-gold); color:#000; font-weight:700;" title="Otwórz formularz nowej strony z tą treścią">Przekształć w stronę Wiki</button>
        </div>
      </div>
    `;
    document.body.appendChild(drawer);
  }

  if (!triggerBtn) {
    triggerBtn = document.createElement('button');
    triggerBtn.id = 'scratchpadTriggerBtn';
    triggerBtn.className = 'scratchpad-trigger-tab';
    triggerBtn.onclick = window.toggleScratchpad;
    triggerBtn.title = 'Podręczny Notatnik (Skrót: Alt + N)';
    triggerBtn.textContent = 'NOTATNIK [Alt+N]';
    document.body.appendChild(triggerBtn);
  }

  return { drawer, backdrop, triggerBtn };
}

window.initScratchpad = async function() {
  ensureScratchpadInDOM();
  const savedLocalContent = localStorage.getItem('knowops_scratchpad_content');
  const savedLocalChecklist = localStorage.getItem('knowops_scratchpad_checklist');

  const textarea = document.getElementById('scratchpadTextarea');
  if (textarea && savedLocalContent !== null) {
    textarea.value = savedLocalContent;
    window.updateScratchpadCounts();
  }

  if (savedLocalChecklist) {
    try {
      scratchpadChecklist = JSON.parse(savedLocalChecklist) || [];
      window.renderScratchpadChecklist();
    } catch (e) {}
  }

  try {
    const res = await fetch('/api/scratchpad?t=' + Date.now());
    if (res.ok) {
      const data = await res.json();
      if (data.content && (!savedLocalContent || data.content.length > savedLocalContent.length)) {
        if (textarea) {
          textarea.value = data.content;
          localStorage.setItem('knowops_scratchpad_content', data.content);
          window.updateScratchpadCounts();
        }
      }
      if (Array.isArray(data.checklist) && data.checklist.length > 0 && scratchpadChecklist.length === 0) {
        scratchpadChecklist = data.checklist;
        localStorage.setItem('knowops_scratchpad_checklist', JSON.stringify(scratchpadChecklist));
        window.renderScratchpadChecklist();
      }
    }
  } catch (e) {
    console.warn('[Scratchpad] Błąd synchronizacji z serwerem:', e);
  }
};

window.toggleScratchpad = function() {
  const drawer = document.getElementById('scratchpadDrawer');
  if (!drawer) {
    ensureScratchpadInDOM();
  }
  const isCurrentlyOpen = document.getElementById('scratchpadDrawer').classList.contains('open');
  if (isCurrentlyOpen) {
    window.closeScratchpad();
  } else {
    window.openScratchpad();
  }
};

window.openScratchpad = function() {
  ensureScratchpadInDOM();
  const drawer = document.getElementById('scratchpadDrawer');
  const backdrop = document.getElementById('scratchpadBackdrop');
  if (drawer) drawer.classList.add('open');
  if (backdrop) backdrop.classList.add('open');

  window.updateScratchpadCounts();
  if (currentScratchpadTab === 'doc') {
    const ta = document.getElementById('scratchpadTextarea');
    if (ta) setTimeout(() => ta.focus(), 80);
  } else {
    const inp = document.getElementById('scratchpadNewCheckInput');
    if (inp) setTimeout(() => inp.focus(), 80);
  }
};

window.closeScratchpad = function() {
  const drawer = document.getElementById('scratchpadDrawer');
  const backdrop = document.getElementById('scratchpadBackdrop');
  if (drawer) drawer.classList.remove('open');
  if (backdrop) backdrop.classList.remove('open');
};

window.switchScratchpadTab = function(tab) {
  currentScratchpadTab = tab;
  const docTabBtn = document.getElementById('scratchpadTabDoc');
  const checkTabBtn = document.getElementById('scratchpadTabCheck');
  const docPane = document.getElementById('scratchpadDocPane');
  const checkPane = document.getElementById('scratchpadCheckPane');

  if (tab === 'doc') {
    if (docTabBtn) docTabBtn.classList.add('active');
    if (checkTabBtn) checkTabBtn.classList.remove('active');
    if (docPane) docPane.style.display = 'flex';
    if (checkPane) checkPane.style.display = 'none';
    const ta = document.getElementById('scratchpadTextarea');
    if (ta) setTimeout(() => ta.focus(), 50);
  } else {
    if (docTabBtn) docTabBtn.classList.remove('active');
    if (checkTabBtn) checkTabBtn.classList.add('active');
    if (docPane) docPane.style.display = 'none';
    if (checkPane) checkPane.style.display = 'flex';
    const inp = document.getElementById('scratchpadNewCheckInput');
    if (inp) setTimeout(() => inp.focus(), 50);
  }
};

window.updateScratchpadCounts = function() {
  const ta = document.getElementById('scratchpadTextarea');
  const countsEl = document.getElementById('scratchpadCountsDisplay');
  const checkCountEl = document.getElementById('scratchpadCheckCount');
  if (!ta) return;
  const text = ta.value;
  const chars = text.length;
  const lines = text ? text.split('\n').length : 0;
  if (countsEl) countsEl.textContent = `Znaki: ${chars} | Linie: ${lines}`;
  if (checkCountEl) {
    const pending = scratchpadChecklist.filter(item => !item.done).length;
    checkCountEl.textContent = pending;
  }
};

window.onScratchpadInput = function() {
  const ta = document.getElementById('scratchpadTextarea');
  if (!ta) return;
  const content = ta.value;
  localStorage.setItem('knowops_scratchpad_content', content);
  window.updateScratchpadCounts();

  const statusEl = document.getElementById('scratchpadSyncStatus');
  if (statusEl) {
    statusEl.textContent = 'Zapisywanie...';
    statusEl.style.color = '#facc15';
  }

  if (scratchpadSaveTimer) clearTimeout(scratchpadSaveTimer);
  scratchpadSaveTimer = setTimeout(() => {
    window.saveScratchpadToServer();
  }, 600);
};

window.saveScratchpadToServer = async function() {
  const ta = document.getElementById('scratchpadTextarea');
  const content = ta ? ta.value : '';
  const statusEl = document.getElementById('scratchpadSyncStatus');

  try {
    const res = await fetch('/api/scratchpad', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content,
        checklist: scratchpadChecklist
      })
    });
    if (res.ok) {
      if (statusEl) {
        statusEl.textContent = 'Zapisano';
        statusEl.style.color = '#10b981';
      }
    }
  } catch (e) {
    if (statusEl) {
      statusEl.textContent = 'Lokalnie';
      statusEl.style.color = '#a1a1aa';
    }
  }
};

window.copyScratchpadToClipboard = async function() {
  const ta = document.getElementById('scratchpadTextarea');
  if (!ta || !ta.value.trim()) {
    alert('Brudnopis jest pusty.');
    return;
  }
  try {
    await navigator.clipboard.writeText(ta.value);
    const copyBtn = document.getElementById('btnScratchpadCopy');
    if (copyBtn) {
      const orig = copyBtn.textContent;
      copyBtn.textContent = 'Skopiowano!';
      copyBtn.style.color = '#10b981';
      setTimeout(() => {
        copyBtn.textContent = orig;
        copyBtn.style.color = '';
      }, 1500);
    }
  } catch (e) {
    ta.select();
    document.execCommand('copy');
    alert('Skopiowano treść do schowka.');
  }
};

window.clearScratchpad = function() {
  const ta = document.getElementById('scratchpadTextarea');
  if (!ta || !ta.value.trim()) return;
  ta.value = '';
  localStorage.removeItem('knowops_scratchpad_content');
  window.updateScratchpadCounts();
  window.saveScratchpadToServer();
  showToast('Zawartość brudnopisu została wyczyszczona.', 'info');
};

window.promoteScratchpadToWikiPage = function() {
  const ta = document.getElementById('scratchpadTextarea');
  const content = ta ? ta.value.trim() : '';
  if (!content) {
    alert('Brudnopis jest pusty. Wpisz najpierw treść, którą chcesz przekształcić w stronę Wiki.');
    return;
  }

  window.closeScratchpad();
  if (typeof openCreateItemModal === 'function') {
    openCreateItemModal();
    setTimeout(() => {
      const typeSelect = document.getElementById('createItemTypeSelect');
      if (typeSelect) typeSelect.value = 'page';
      const pageFields = document.getElementById('createPageFields');
      if (pageFields) pageFields.style.display = 'block';
      const folderFields = document.getElementById('createFolderFields');
      if (folderFields) folderFields.style.display = 'none';

      const contentArea = document.getElementById('createItemContentTextarea');
      if (contentArea) {
        contentArea.value = content;
      }
      const titleInput = document.getElementById('createItemTitleInput');
      if (titleInput) {
        titleInput.focus();
      }
    }, 120);
  }
};

window.renderScratchpadChecklist = function() {
  const listEl = document.getElementById('scratchpadItemsList');
  if (!listEl) return;

  if (scratchpadChecklist.length === 0) {
    listEl.innerHTML = '<div style="text-align:center; padding:18px; color:#666; font-size:0.75rem;">Brak zadań w checkliście. Wpisz zadanie powyżej i wciśnij Enter.</div>';
    window.updateScratchpadCounts();
    return;
  }

  let html = '';
  scratchpadChecklist.forEach((item) => {
    const safeText = escapeHtml(item.text);
    const safeId = escapeHtml(item.id);
    const isDone = Boolean(item.done);

    html += `
      <div class="scratchpad-check-item ${isDone ? 'done' : ''}">
        <input type="checkbox" ${isDone ? 'checked' : ''} onchange="window.toggleScratchpadCheckItem('${safeId}')" style="cursor:pointer; width:15px; height:15px;">
        <span style="flex:1; word-break:break-word;">${safeText}</span>
        <button type="button" onclick="window.deleteScratchpadCheckItem('${safeId}')" style="background:none; border:none; color:#ef4444; font-size:0.75rem; cursor:pointer; padding:2px 4px;" title="Usuń zadanie">X</button>
      </div>
    `;
  });
  listEl.innerHTML = html;
  window.updateScratchpadCounts();
};

window.addScratchpadCheckItem = function() {
  const inp = document.getElementById('scratchpadNewCheckInput');
  if (!inp) return;
  const text = inp.value.trim();
  if (!text) return;

  scratchpadChecklist.push({
    id: 'chk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    text: text,
    done: false
  });
  inp.value = '';
  localStorage.setItem('knowops_scratchpad_checklist', JSON.stringify(scratchpadChecklist));
  window.renderScratchpadChecklist();
  window.saveScratchpadToServer();
  inp.focus();
};

window.toggleScratchpadCheckItem = function(id) {
  const item = scratchpadChecklist.find(i => i.id === id);
  if (item) {
    item.done = !item.done;
    localStorage.setItem('knowops_scratchpad_checklist', JSON.stringify(scratchpadChecklist));
    window.renderScratchpadChecklist();
    window.saveScratchpadToServer();
  }
};

window.deleteScratchpadCheckItem = function(id) {
  scratchpadChecklist = scratchpadChecklist.filter(i => i.id !== id);
  localStorage.setItem('knowops_scratchpad_checklist', JSON.stringify(scratchpadChecklist));
  window.renderScratchpadChecklist();
  window.saveScratchpadToServer();
};

// ================= CLIENT-SIDE CVE TRANSLATOR (SECOPS GLOSSARY) ================= //

const CLIENT_CVE_GLOSSARY = [
  { en: /\bpre-authentication remote code execution\b/gi, pl: 'zdalne wykonanie kodu przed uwierzytelnieniem (Pre-Auth RCE)' },
  { en: /\bremote code execution\b/gi, pl: 'zdalne wykonanie kodu (RCE)' },
  { en: /\bexecute unauthorized code or commands\b/gi, pl: 'wykonanie nieautoryzowanego kodu lub poleceń' },
  { en: /\bexecute arbitrary os commands\b/gi, pl: 'wykonanie dowolnych poleceń systemu operacyjnego' },
  { en: /\bexecute arbitrary code\b/gi, pl: 'wykonanie dowolnego kodu' },
  { en: /\bexecute script files\b/gi, pl: 'uruchomienie plików skryptowych' },
  { en: /\bread arbitrary files\b/gi, pl: 'odczyt dowolnych plików' },
  { en: /\bwrite arbitrary files\b/gi, pl: 'zapis dowolnych plików' },
  { en: /\bwrite data outside the intended\b/gi, pl: 'zapis danych poza zamierzonym' },
  { en: /\bachieve code execution\b/gi, pl: 'wykonanie kodu' },
  { en: /\bachieve container breakout\b/gi, pl: 'ucieczkę z kontenera (Container Breakout)' },
  { en: /\bfile transfer and execution\b/gi, pl: 'przesłanie i uruchomienie plików' },
  { en: /\bcode execution\b/gi, pl: 'wykonanie dowolnego kodu' },
  { en: /\bcommand injection\b/gi, pl: 'wstrzyknięcie poleceń (Command Injection)' },
  { en: /\bstatic code injection\b/gi, pl: 'statyczne wstrzyknięcie kodu (Code Injection)' },
  { en: /\bSQL injection\b/gi, pl: 'wstrzyknięcie kodu SQL (SQL Injection)' },
  { en: /\bprivilege escalation attack\b/gi, pl: 'atak eskalacji uprawnień' },
  { en: /\bescalate privileges locally up to SYSTEM\b/gi, pl: 'lokalne podniesienie uprawnień do poziomu SYSTEM' },
  { en: /\belevate privileges locally\b/gi, pl: 'lokalne podniesienie uprawnień' },
  { en: /\bprivilege escalation\b/gi, pl: 'eskalację uprawnień (Privilege Escalation)' },
  { en: /\belevation of privilege\b/gi, pl: 'podniesienie uprawnień (Elevation of Privilege)' },
  { en: /\bpath traversal\b/gi, pl: 'przejście przez ścieżkę (Path Traversal)' },
  { en: /\bdirectory traversal\b/gi, pl: 'przejście przez ścieżkę katalogów (Directory Traversal)' },
  { en: /\bdenial of service \(dos\) condition\b/gi, pl: 'stan odmowy usługi (DoS)' },
  { en: /\bdenial of service\b/gi, pl: 'odmowę usługi (Denial of Service - DoS)' },
  { en: /\bdistributed denial of service\b/gi, pl: 'rozproszoną odmowę usługi (DDoS)' },
  { en: /\bauthentication bypass using an alternate path or channel\b/gi, pl: 'ominięcie uwierzytelnienia przez alternatywny kanał (Auth Bypass)' },
  { en: /\bauthentication bypass\b/gi, pl: 'ominięcie uwierzytelnienia (Authentication Bypass)' },
  { en: /\bauthentication-bypass\b/gi, pl: 'ominięcie uwierzytelnienia (Authentication Bypass)' },
  { en: /\bimproper authentication\b/gi, pl: 'nieprawidłowe uwierzytelnienie (Improper Authentication)' },
  { en: /\bmissing authentication enforcement\b/gi, pl: 'brak egzekwowania uwierzytelnienia' },
  { en: /\bmissing authentication for critical function\b/gi, pl: 'brak uwierzytelnienia dla funkcji krytycznej' },
  { en: /\bmissing authentication\b/gi, pl: 'brak uwierzytelnienia' },
  { en: /\bincorrect authorization\b/gi, pl: 'nieprawidłową autoryzację (Incorrect Authorization)' },
  { en: /\bmissing authorization\b/gi, pl: 'brak weryfikacji uprawnień (Missing Authorization)' },
  { en: /\bimproper authorization\b/gi, pl: 'nieprawidłową autoryzację (Improper Authorization)' },
  { en: /\bimproper privilege management\b/gi, pl: 'nieprawidłowe zarządzanie uprawnieniami' },
  { en: /\bout-of-bounds read and write\b/gi, pl: 'odczyt i zapis poza granicami bufora' },
  { en: /\bout-of-bounds write\b/gi, pl: 'zapis poza granicami bufora (Out-of-bounds Write)' },
  { en: /\bout of bounds write\b/gi, pl: 'zapis poza granicami bufora (Out-of-bounds Write)' },
  { en: /\bout-of-bounds read\b/gi, pl: 'odczyt poza granicami bufora (Out-of-bounds Read)' },
  { en: /\bout of bounds read\b/gi, pl: 'odczyt poza granicami bufora (Out-of-bounds Read)' },
  { en: /\bheap-based buffer overflow\b/gi, pl: 'przepełnienie bufora na stercie (Heap Buffer Overflow)' },
  { en: /\bheap-based\b/gi, pl: 'oparte na stercie' },
  { en: /\bbuffer overflow\b/gi, pl: 'przepełnienie bufora (Buffer Overflow)' },
  { en: /\bheap overflow\b/gi, pl: 'przepełnienie sterty (Heap Overflow)' },
  { en: /\bstack overflow\b/gi, pl: 'przepełnienie stosu (Stack Overflow)' },
  { en: /\brace condition\b/gi, pl: 'wyścig (Race Condition)' },
  { en: /\buse-after-free\b/gi, pl: 'użycie pamięci po zwolnieniu (Use-After-Free)' },
  { en: /\btype confusion\b/gi, pl: 'błąd konwersji typów (Type Confusion)' },
  { en: /\bcross-site scripting\b/gi, pl: 'Cross-Site Scripting (XSS)' },
  { en: /\bserver-side request forgery \(ssrf\)\b/gi, pl: 'Server-Side Request Forgery (SSRF)' },
  { en: /\bserver-side request forgery\b/gi, pl: 'Server-Side Request Forgery (SSRF)' },
  { en: /\bsecurity feature bypass\b/gi, pl: 'obejście mechanizmów bezpieczeństwa' },
  { en: /\bsecurity bypass\b/gi, pl: 'ominięcie zabezpieczeń' },
  { en: /\bmemory corruption\b/gi, pl: 'uszkodzenie pamięci (Memory Corruption)' },
  { en: /\binformation disclosure\b/gi, pl: 'nieuprawnione ujawnienie informacji' },
  { en: /\bkernel memory disclosure\b/gi, pl: 'ujawnienie pamięci jądra' },
  { en: /\bunspecified vulnerability\b/gi, pl: 'bliżej nieokreśloną podatność' },
  { en: /\bunspecified\b/gi, pl: 'bliżej nieokreśloną' },
  { en: /\barbitrary file\b/gi, pl: 'dowolny plik' },
  { en: /\barbitrary files\b/gi, pl: 'dowolne pliki' },
  { en: /\bcontainer breakout\b/gi, pl: 'ucieczkę z kontenera (Container Breakout)' },
  { en: /\bcontainer escape\b/gi, pl: 'ucieczkę z kontenera (Container Escape)' },
  { en: /\bleaky file descriptor\b/gi, pl: 'wyciek deskryptora pliku (Leaky File Descriptor)' },
  { en: /\bunauthenticated remote threat actor\b/gi, pl: 'nieuwierzytelnionemu zdalnemu podmiotowi zagrażającemu' },
  { en: /\bunauthenticated threat actor\b/gi, pl: 'nieuwierzytelnionemu podmiotowi zagrażającemu' },
  { en: /\bunauthenticated remote attacker\b/gi, pl: 'nieuwierzytelnionemu atakującemu zdalnemu' },
  { en: /\bunauthenticated, remote attacker\b/gi, pl: 'nieuwierzytelnionemu atakującemu zdalnemu' },
  { en: /\bremote unauthenticated attacker\b/gi, pl: 'nieuwierzytelnionemu atakującemu zdalnemu' },
  { en: /\bunauthenticated attacker\b/gi, pl: 'nieuwierzytelnionemu atakującemu' },
  { en: /\bunauthenticated caller\b/gi, pl: 'nieuwierzytelnionemu wywołującemu' },
  { en: /\bunauthenticated user\b/gi, pl: 'nieuwierzytelnionemu użytkownikowi' },
  { en: /\bunauthenticated\b/gi, pl: 'nieuwierzytelniony' },
  { en: /\bremote authenticated attacker\b/gi, pl: 'uwierzytelnionemu atakującemu zdalnemu' },
  { en: /\bauthenticated user\b/gi, pl: 'uwierzytelnionemu użytkownikowi' },
  { en: /\bauthenticated attacker\b/gi, pl: 'uwierzytelnionemu atakującemu' },
  { en: /\bauthenticated\b/gi, pl: 'uwierzytelniony' },
  { en: /\bremote attacker\b/gi, pl: 'zdalnemu atakującemu' },
  { en: /\blocal attacker\b/gi, pl: 'lokalnemu atakującemu' },
  { en: /\ban attacker\b/gi, pl: 'atakującemu' },
  { en: /\ban attacked\b/gi, pl: 'atakującemu' },
  { en: /\bwith root privileges\b/gi, pl: 'z uprawnieniami roota (administratora)' },
  { en: /\bwith administrative privileges\b/gi, pl: 'z uprawnieniami administratora' },
  { en: /\bwith elevated privileges\b/gi, pl: 'z podwyższonymi uprawnieniami' },
  { en: /\bwith root access\b/gi, pl: 'z dostępem roota (uprawnieniami administratora)' },
  { en: /\broot privileges\b/gi, pl: 'uprawnieniami roota (administratora)' },
  { en: /\badministrative privileges\b/gi, pl: 'uprawnieniami administratora' },
  { en: /\belevated privileges\b/gi, pl: 'podwyższonymi uprawnieniami' },
  { en: /\broot access\b/gi, pl: 'dostęp roota (uprawnienia administratora)' },
  { en: /\bsensitive resources\b/gi, pl: 'poufnych zasobów' },
  { en: /\bsensitive data\b/gi, pl: 'poufnych danych' },
  { en: /\bsensitive information\b/gi, pl: 'poufnych informacji' },
  { en: /\bzero-day vulnerability\b/gi, pl: 'podatność zero-day (luka dnia zerowego)' }
];

const CLIENT_CVE_PHRASES = [
  { en: /\bvia IPv6 networking subsystem\b/gi, pl: 'za pośrednictwem podsystemu sieciowego IPv6' },
  { en: /\bvia an? alternate path or channel\b/gi, pl: 'za pośrednictwem alternatywnej ścieżki lub kanału' },
  { en: /\binvolving an alternate path or channel\b/gi, pl: 'wykorzystującą alternatywną ścieżkę lub kanał' },
  { en: /\bvia a crafted HTML page\b/gi, pl: 'za pośrednictwem spreparowanej strony HTML' },
  { en: /\bvia crafted HTML page\b/gi, pl: 'za pośrednictwem spreparowanej strony HTML' },
  { en: /\bvia specially crafted packets\b/gi, pl: 'poprzez specjalnie spreparowane pakiety' },
  { en: /\bvia crafted packets\b/gi, pl: 'poprzez spreparowane pakiety' },
  { en: /\binside the sandbox\b/gi, pl: 'wewnątrz piaskownicy (sandbox)' },
  { en: /\binside a sandbox\b/gi, pl: 'wewnątrz piaskownicy (sandbox)' },
  { en: /\bon an affected device\b/gi, pl: 'na podatnym urządzeniu' },
  { en: /\bon an affected system\b/gi, pl: 'na podatnym systemie' },
  { en: /\bto an affected system\b/gi, pl: 'do podatnego systemu' },
  { en: /\bto an affected device\b/gi, pl: 'do podatnego urządzenia' },
  { en: /\bto the underlying operating system\b/gi, pl: 'do bazowego systemu operacyjnego' },
  { en: /\bthrough an active remote sessions?\b/gi, pl: 'poprzez aktywną sesję zdalną' },
  { en: /\bwithout authorization or host confirmation\b/gi, pl: 'bez autoryzacji ani potwierdzenia przez hosta' },
  { en: /\bwithout authorization\b/gi, pl: 'bez autoryzacji' },
  { en: /\band other products using Linux\b/gi, pl: 'oraz innych rozwiązań wykorzystujących jądro Linux' },
  { en: /\band other products using\b/gi, pl: 'oraz innych rozwiązań wykorzystujących' },
  { en: /\bincluding, but not limited to,\b/gi, pl: 'w tym między innymi' },
  { en: /\bincluding but not limited to,\b/gi, pl: 'w tym między innymi' },
  { en: /\bincluding but not limited to\b/gi, pl: 'w tym między między innymi' },
  { en: /\bmultiple web browsers that utilize\b/gi, pl: 'wiele przeglądarek internetowych wykorzystujących' },
  { en: /\bnetworking subsystem\b/gi, pl: 'podsystem sieciowy' }
];

const CLIENT_CVE_TITLE_PATTERNS = [
  { en: /\bUnspecified Vulnerability$/i, pl: 'bliżej nieokreślona' },
  { en: /\bRemote Code Execution Vulnerability$/i, pl: 'zdalne wykonanie kodu (RCE)' },
  { en: /\bCommand Injection Vulnerability$/i, pl: 'wstrzyknięcie poleceń (Command Injection)' },
  { en: /\bStatic Code Injection Vulnerability$/i, pl: 'statyczne wstrzyknięcie kodu (Code Injection)' },
  { en: /\bHeap-Based Buffer Overflow Vulnerability$/i, pl: 'przepełnienie bufora na stercie (Heap Buffer Overflow)' },
  { en: /\bHeap-based Buffer Overflow Vulnerability$/i, pl: 'przepełnienie bufora na stercie (Heap Buffer Overflow)' },
  { en: /\bOut of Bounds Write Vulnerability$/i, pl: 'zapis poza granicami bufora (Out-of-Bounds Write)' },
  { en: /\bOut-of-bounds Write Vulnerability$/i, pl: 'zapis poza granicami bufora (Out-of-Bounds Write)' },
  { en: /\bOut-of-bounds Read and Write Vulnerability$/i, pl: 'odczyt i zapis poza granicami bufora' },
  { en: /\bOut-of-bounds Read Vulnerability$/i, pl: 'odczyt poza granicami bufora (Out-of-Bounds Read)' },
  { en: /\bPath Traversal Vulnerability$/i, pl: 'przejście przez ścieżkę (Path Traversal)' },
  { en: /\bDirectory Traversal Vulnerability$/i, pl: 'przejście przez ścieżkę katalogów (Directory Traversal)' },
  { en: /\bAuthentication Bypass Using an Alternate Path or Channel Vulnerability$/i, pl: 'ominięcie uwierzytelnienia przez alternatywny kanał' },
  { en: /\bAuthentication Bypass Vulnerability$/i, pl: 'ominięcie uwierzytelnienia (Authentication Bypass)' },
  { en: /\bImproper Privilege Management and Missing Authorization Vulnerability$/i, pl: 'nieprawidłowe zarządzanie uprawnieniami i brak autoryzacji' },
  { en: /\bIncorrect Authorization Vulnerability$/i, pl: 'nieprawidłowa autoryzacja' },
  { en: /\bImproper Authentication Vulnerability$/i, pl: 'nieprawidłowe uwierzytelnienie' },
  { en: /\bMissing Authentication for Critical Function Vulnerability$/i, pl: 'brak uwierzytelnienia dla funkcji krytycznej' },
  { en: /\bImproper Neutralization of Special Elements Used in a Template Engine Vulnerability$/i, pl: 'wstrzyknięcie elementów w silniku szablonów (SSTI)' },
  { en: /\bImproper Neutralization of Argument Delimiters in a Command Vulnerability$/i, pl: 'neutralizacja separatorów argumentów poleceń' },
  { en: /\bLink Following Vulnerability$/i, pl: 'podążanie za dowiązaniami (Link Following)' },
  { en: /\bType Confusion Vulnerability$/i, pl: 'błąd konwersji typów (Type Confusion)' },
  { en: /\bPrivilege Escalation Vulnerability$/i, pl: 'eskalacja uprawnień (Privilege Escalation)' },
  { en: /\bElevation of Privilege Vulnerability$/i, pl: 'podniesienie uprawnień (Elevation of Privilege)' }
];

function translateSecOpsSentenceClient(sentence) {
  let text = (sentence || '').trim();
  if (!text) return '';

  const bpProd = text.match(/^This vulnerability (?:could affect|can impact|could impact|may affect|can affect)\s+(?:multiple\s+)?(?:products|web browsers)?(?:,?\s*including(?:,?\s*but not limited to,?)?|,\s*such as)?\s*(.+?)\.?$/i);
  if (bpProd) {
    let prods = bpProd[1];
    for (const ph of CLIENT_CVE_PHRASES) prods = prods.replace(ph.en, ph.pl);
    for (const g of CLIENT_CVE_GLOSSARY) prods = prods.replace(g.en, g.pl);
    return `Podatność ta może dotyczyć wielu produktów, w tym między innymi ${prods}.`;
  }

  const bpImpact = text.match(/^This vulnerability (?:could affect|can impact|could impact|may affect|can affect)\s+(.+?)\.?$/i);
  if (bpImpact) {
    let target = bpImpact[1];
    for (const ph of CLIENT_CVE_PHRASES) target = target.replace(ph.en, ph.pl);
    for (const g of CLIENT_CVE_GLOSSARY) target = target.replace(g.en, g.pl);
    return `Podatność ta może wpłynąć na ${target}.`;
  }

  const bpAttacker = text.match(/^An attacker who successfully exploit(?:ed|s) this vulnerability could\s+(.+?)\.?$/i);
  if (bpAttacker) {
    let consequence = bpAttacker[1];
    for (const ph of CLIENT_CVE_PHRASES) consequence = consequence.replace(ph.en, ph.pl);
    for (const g of CLIENT_CVE_GLOSSARY) consequence = consequence.replace(g.en, g.pl);
    return `Atakujący, który pomyślnie wykorzysta tę podatność, może ${consequence}.`;
  }

  const bpExploit = text.match(/^Successful exploitation (?:allows|could allow|can allow)(?: for)?\s+(.+?)\.?$/i);
  if (bpExploit) {
    let consequence = bpExploit[1];
    for (const ph of CLIENT_CVE_PHRASES) consequence = consequence.replace(ph.en, ph.pl);
    for (const g of CLIENT_CVE_GLOSSARY) consequence = consequence.replace(g.en, g.pl);
    return `Pomyślna eksploatacja podatności może umożliwić ${consequence}.`;
  }

  const bpChained = text.match(/^This vulnerability (?:can be|was|could be) chained with\s+(.+?)\.?$/i);
  if (bpChained) {
    let target = bpChained[1];
    for (const ph of CLIENT_CVE_PHRASES) target = target.replace(ph.en, ph.pl);
    for (const g of CLIENT_CVE_GLOSSARY) target = target.replace(g.en, g.pl);
    return `Podatność ta może zostać połączona w łańcuchu ataków z ${target}.`;
  }

  const mainPattern = text.match(/^(.+?)\s+(?:contain|contains|has|is vulnerable to)\s+(?:both an? )?(.+?)\s+vulnerability(?: in (.+?))?\s+(?:that|which)\s+(?:may allow|allows|could allow|can allow for|can allow|could enable|enables)\s+(.+?)\.?$/i);
  if (mainPattern) {
    const [, vendorProduct, vulnType, component, consequence] = mainPattern;
    let compPl = component ? ` w module ${component}` : '';
    let vulnPl = vulnType;
    for (const ph of CLIENT_CVE_PHRASES) vulnPl = vulnPl.replace(ph.en, ph.pl);
    for (const g of CLIENT_CVE_GLOSSARY) vulnPl = vulnPl.replace(g.en, g.pl);

    let vulnPhrase = vulnPl.toLowerCase().includes('bliżej nieokreślon')
      ? 'bliżej nieokreśloną podatność'
      : `podatność (${vulnPl.replace(/^an?\s+/i, '')})`;

    let toMatch = consequence.match(/^(.+?)\s+to\s+(.+)$/i);
    if (toMatch) {
      let attacker = toMatch[1].replace(/^(?:an?|the)\s+/i, '');
      let action = toMatch[2];
      for (const ph of CLIENT_CVE_PHRASES) {
        attacker = attacker.replace(ph.en, ph.pl);
        action = action.replace(ph.en, ph.pl);
      }
      for (const g of CLIENT_CVE_GLOSSARY) {
        attacker = attacker.replace(g.en, g.pl);
        action = action.replace(g.en, g.pl);
      }
      return `Oprogramowanie ${vendorProduct} zawiera ${vulnPhrase}${compPl}, która może umożliwić ${attacker} na ${action}.`;
    } else {
      let action = consequence;
      for (const ph of CLIENT_CVE_PHRASES) action = action.replace(ph.en, ph.pl);
      for (const g of CLIENT_CVE_GLOSSARY) action = action.replace(g.en, g.pl);
      return `Oprogramowanie ${vendorProduct} zawiera ${vulnPhrase}${compPl}, która może umożliwić ${action}.`;
    }
  }

  let out = text;
  for (const ph of CLIENT_CVE_PHRASES) out = out.replace(ph.en, ph.pl);
  for (const g of CLIENT_CVE_GLOSSARY) out = out.replace(g.en, g.pl);
  out = out.replace(/\bcontains an?\b/gi, 'zawiera')
           .replace(/\bcontains\b/gi, 'zawiera')
           .replace(/\bcontain an?\b/gi, 'zawierają')
           .replace(/\bcontain\b/gi, 'zawierają')
           .replace(/\bdue to an?\b/gi, 'wynikającą z')
           .replace(/\bdue to\b/gi, 'z powodu')
           .replace(/\ballowing an?\b/gi, 'umożliwiającą')
           .replace(/\ballowing\b/gi, 'umożliwiając')
           .replace(/\bthat allows\b/gi, 'która umożliwia')
           .replace(/\bthat may allow\b/gi, 'która może umożliwić')
           .replace(/\bthat could allow\b/gi, 'która mogłaby umożliwić')
           .replace(/\bpotentially exposing\b/gi, 'potencjalnie narażając')
           .replace(/\bmay lead to\b/gi, 'może prowadzić do')
           .replace(/\bleads to\b/gi, 'prowadzi do')
           .replace(/\bcould lead to\b/gi, 'może doprowadzić do');
  return out;
}

function translateSecOpsClient(text, isRemediation = false) {
  if (!text || typeof text !== 'string') return '';
  let result = text.trim();

  if (isRemediation) {
    if (/Apply mitigations in accordance with vendor instructions/i.test(result)) {
      let extra = '';
      if (/discontinue use of the product if mitigations are unavailable/i.test(result)) {
        extra = ' Jeśli środki zaradcze są niedostępne, należy wycofać produkt z użytku.';
      }
      return `Zastosować środki mitygujące zgodnie z oficjalnymi instrukcjami producenta oprogramowania.${extra}`;
    }
    if (/Apply updates per vendor instructions/i.test(result)) {
      let extra = '';
      if (/discontinue use of the product if mitigations are unavailable/i.test(result)) {
        extra = ' W przypadku braku poprawek zaleca się zaprzestanie korzystania z oprogramowania.';
      }
      return `Zastosować oficjalne aktualizacje zgodnie z zaleceniami producenta.${extra}`;
    }
    if (/Apply patches or workarounds/i.test(result)) {
      return result.replace(/Apply patches or workarounds issued by (.+?)\.?/i, 'Zastosować oficjalne poprawki lub obejścia opublikowane przez $1.');
    }
  }

  for (const t of CLIENT_CVE_TITLE_PATTERNS) {
    if (t.en.test(result)) {
      const product = result.replace(t.en, '').trim();
      return `Podatność ${product}: ${t.pl}`;
    }
  }

  if (/Vulnerability$/i.test(result)) {
    result = result.replace(/(.+?)\s+Vulnerability$/i, 'Podatność $1');
    for (const g of CLIENT_CVE_GLOSSARY) result = result.replace(g.en, g.pl);
    return result;
  }

  const sentences = result.split(/(?<=[.?!])\s+/);
  return sentences.map(translateSecOpsSentenceClient).join(' ');
}

function getOrTranslateCveItem(item) {
  if (!item || !item.id) return { title: '', description: '', requiredAction: '' };

  const liveKey = 'knowops_cve_live_v1_' + item.id;
  try {
    const cachedLive = localStorage.getItem(liveKey);
    if (cachedLive) {
      return JSON.parse(cachedLive);
    }
  } catch (e) {}

  const cacheKey = 'knowops_cve_trans_v2_' + item.id;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (e) {}

  return {
    title: translateSecOpsClient(item.title || item.id),
    description: translateSecOpsClient(item.description || ''),
    requiredAction: translateSecOpsClient(item.requiredAction || '', true),
    isFallback: true
  };
}

let activeLiveTransAbort = null;
async function fetchLiveCveTranslations(items) {
  if (!items || items.length === 0) return;
  const payload = items.map(it => ({
    id: it.id,
    title: it.title || it.id,
    description: it.description || '',
    requiredAction: it.requiredAction || ''
  }));

  try {
    const res = await fetch('/api/translate-live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: payload, targetLang: 'pl', sourceLang: 'en' })
    });

    if (!res.ok) return;
    const data = await res.json();
    if (data && data.success && Array.isArray(data.items)) {
      for (const tItem of data.items) {
        if (!tItem || !tItem.id) continue;
        const liveObj = {
          title: tItem.translatedTitle || tItem.title,
          description: tItem.translatedDescription || tItem.description,
          requiredAction: tItem.translatedRequiredAction || tItem.requiredAction,
          isLive: true
        };
        try {
          localStorage.setItem('knowops_cve_live_v1_' + tItem.id, JSON.stringify(liveObj));
        } catch (e) {}

        const titleEl = document.getElementById('cveCardTitle_' + tItem.id);
        const descEl = document.getElementById('cveCardDesc_' + tItem.id);
        const actionEl = document.getElementById('cveCardAction_' + tItem.id);
        const badgeEl = document.getElementById('cveCardLangBadge_' + tItem.id);

        if (titleEl && liveObj.title) titleEl.textContent = liveObj.title;
        if (descEl && liveObj.description) descEl.textContent = liveObj.description;
        if (actionEl && liveObj.requiredAction) actionEl.textContent = liveObj.requiredAction;
        if (badgeEl) {
          badgeEl.innerHTML = '<span style="font-size:0.65rem; color:#86efac; background:#052e16; border:1px solid #166534; padding:2px 6px; border-radius:3px; font-weight:600;" title="Tłumaczenie na żywo (Live Engine)">TŁUMACZENIE PL</span>';
        }
      }
    }
  } catch (err) {
    console.warn('[Live Translator] Błąd pobierania tłumaczeń na żywo:', err.message);
  }
}

// ================= RADAR PODATNOŚCI CVE (CISA KEV) ================= //

let cveFeedData = {
  items: [],
  categories: {},
  watchlist: null,
  lastUpdated: null,
  isOfflineFallback: false,
  fallbackError: ''
};

function detectPatchStatus(requiredAction = '') {
  const act = String(requiredAction || '').toLowerCase();
  if (act.includes('end-of-life') || act.includes('end-of-service') || act.includes('eol') || act.includes('eos') || act.includes('legacy') || act.includes('disconnected if still in use')) {
    return {
      status: 'eol',
      label: 'BRAK ŁATKI (PRODUKT EOL - WYCOFAJ)',
      badgeLabel: 'ŁATKA: BRAK (PRODUKT EOL)'
    };
  }
  if (act.includes('apply update') || act.includes('apply patch') || act.includes('upgrade to') || act.includes('zaktualizować') || act.includes('zastosować aktualizacj')) {
    return {
      status: 'available',
      label: 'ŁATKA DOSTĘPNA (AKTUALIZACJA PRODUCENTA)',
      badgeLabel: 'ŁATKA: DOSTĘPNA'
    };
  }
  return {
    status: 'workaround',
    label: 'TYLKO OBEJŚCIE / MITYGACJA (BRAK ŁATKI)',
    badgeLabel: 'ŁATKA: TYLKO OBEJŚCIE'
  };
}

function getPatchStatus(item) {
  if (item && item.patchStatus && item.patchStatus.status) {
    return item.patchStatus;
  }
  return detectPatchStatus(item ? item.requiredAction : '');
}

let cveFilters = {
  search: '',
  category: 'all',
  minSeverity: 'all',
  patchStatus: 'all',
  onlyWatchlist: false,
  onlyRansomware: false,
  auditStatus: 'all',
  translateToPl: localStorage.getItem('knowops_cve_auto_translate') === 'true',
  currentPage: 1,
  pageSize: 20
};

let cveCardLanguageOverrides = {};
let cveSearchDebounceTimeout = null;

async function renderCveRadar() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Radar Podatności CVE (CISA KEV / NVD)';

  contentArea.innerHTML = `
    <div class="cve-radar-wrapper" style="width:100%; line-height:1.5;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:12px; border-bottom:1px solid #27272a; padding-bottom:14px;">
        <div>
          <h2 style="color:var(--sw-gold); margin:0 0 6px 0; text-transform:uppercase; font-size:1.3rem; letter-spacing:0.5px;">RADAR PODATNOŚCI CVE (CISA KEV)</h2>
          <p style="font-size:0.78rem; color:#aaa; margin:0;">
            Katalog aktywnie eksploitowanych luk bezpieczeństwa (Known Exploited Vulnerabilities) zintegrowany z rejestrem audytu oraz procedurami Kanban.
          </p>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <button class="btn-action" id="cveRefreshBtn" onclick="window.refreshCveFeedOnline()" style="font-size:0.75rem; padding:6px 14px;">
            Odśwież bazę CISA
          </button>
          <button class="btn-secondary" onclick="window.openCveWatchlistModal()" style="font-size:0.75rem; padding:6px 14px; border-color:#3b82f6; color:#93c5fd;">
            Mój Stos Technologiczny
          </button>
        </div>
      </div>

      <div id="cveOfflineNotice" style="display:none; background:#451a03; border:1px solid #d97706; border-radius:4px; padding:8px 12px; margin-bottom:12px; font-size:0.75rem; color:#fef3c7;">
        Tryb autonomiczny: Baza podatności CVE działa w oparciu o wbudowany katalog awaryjny lub bufor dyskowy.
      </div>

      <!-- Pasek metryk KPI SecOps -->
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:10px; margin-bottom:16px;">
        <div style="background:#111; border:1px solid #27272a; border-radius:6px; padding:10px 14px;">
          <div style="font-size:0.68rem; color:#888; text-transform:uppercase; font-weight:600;">Aktywne KEV (CISA)</div>
          <div id="cveMetricTotal" style="font-size:1.3rem; font-weight:700; color:#fff; margin-top:2px;">-</div>
        </div>
        <div style="background:#111; border:1px solid #450a0a; border-radius:6px; padding:10px 14px;">
          <div style="font-size:0.68rem; color:#f87171; text-transform:uppercase; font-weight:600;">Krytyczne (&ge; 9.0)</div>
          <div id="cveMetricCritical" style="font-size:1.3rem; font-weight:700; color:#ef4444; margin-top:2px;">-</div>
        </div>
        <div style="background:#111; border:1px solid #581c87; border-radius:6px; padding:10px 14px;">
          <div style="font-size:0.68rem; color:#c084fc; text-transform:uppercase; font-weight:600;">Kampanie Ransomware</div>
          <div id="cveMetricRansomware" style="font-size:1.3rem; font-weight:700; color:#a855f7; margin-top:2px;">-</div>
        </div>
        <div style="background:#111; border:1px solid #1e3a8a; border-radius:6px; padding:10px 14px;">
          <div style="font-size:0.68rem; color:#93c5fd; text-transform:uppercase; font-weight:600;">Mój Stos (Dopasowane)</div>
          <div id="cveMetricWatchlist" style="font-size:1.3rem; font-weight:700; color:#38bdf8; margin-top:2px;">-</div>
        </div>
        <div style="background:#111; border:1px solid #064e3b; border-radius:6px; padding:10px 14px;">
          <div style="font-size:0.68rem; color:#6ee7b7; text-transform:uppercase; font-weight:600;">Załatane / W toku</div>
          <div id="cveMetricAudited" style="font-size:1.3rem; font-weight:700; color:#10b981; margin-top:2px;">-</div>
        </div>
      </div>

      <!-- Panel Filtrów -->
      <div style="background:#111; border:1px solid #27272a; border-radius:6px; padding:12px 14px; margin-bottom:16px;">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:10px; margin-bottom:10px;">
          <div>
            <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">WYSZUKAJ PODATNOŚĆ:</label>
            <input type="text" id="cveSearchInput" placeholder="Szukaj po CVE, producencie, oprogramowaniu..." oninput="window.handleCveSearchInput(this.value)" onkeydown="if(event.key==='Enter'&&window.checkAndTriggerGlobalCveLookup)window.checkAndTriggerGlobalCveLookup(this.value)" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px 10px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
          </div>
          <div>
            <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">KATEGORIA TECHNOLOGICZNA:</label>
            <select id="cveCategorySelect" onchange="window.handleCveCategoryChange(this.value)" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px 10px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              <option value="all">Wszystkie kategorie</option>
            </select>
          </div>
          <div>
            <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">MINIMALNY POZIOM ZAGROŻENIA:</label>
            <select id="cveSeveritySelect" onchange="window.handleCveSeverityChange(this.value)" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px 10px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              <option value="all">Wszystkie poziomy krytyczności</option>
              <option value="high">Wysokie i Krytyczne (&ge; 7.0)</option>
              <option value="critical">Tylko Krytyczne (&ge; 9.0)</option>
            </select>
          </div>
          <div>
            <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">STATUS AUDYTU OPERACYJNEGO:</label>
            <select id="cveAuditStatusSelect" onchange="window.handleCveAuditStatusChange(this.value)" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px 10px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              <option value="all">Wszystkie statusy audytu</option>
              <option value="unreviewed">Do zbadania</option>
              <option value="in_progress">W trakcie mitygacji (Kanban)</option>
              <option value="mitigated">Załatane / Zaaplikowano łatę</option>
              <option value="not_applicable">Nie dotyczy środowiska</option>
            </select>
          </div>
          <div>
            <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">DOSTĘPNOŚĆ ŁATKI:</label>
            <select id="cvePatchStatusSelect" onchange="window.handleCvePatchStatusChange(this.value)" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px 10px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              <option value="all">Wszystkie statusy łatki</option>
              <option value="available">Łatka dostępna (Aktualizacja)</option>
              <option value="workaround">Tylko obejście / mitygacja</option>
              <option value="eol">Brak łaty (Produkt EOL)</option>
            </select>
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-top:1px solid #222; padding-top:10px; margin-top:6px;">
          <div style="display:flex; gap:16px; align-items:center; flex-wrap:wrap;">
            <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:0.75rem; color:#e4e4e7;">
              <input type="checkbox" id="cveWatchlistToggle" onchange="window.handleCveWatchlistToggle(this.checked)" style="cursor:pointer; width:14px; height:14px;">
              <span style="font-weight:600; color:#38bdf8;">Tylko Mój Stos Technologiczny</span>
            </label>
            <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:0.75rem; color:#e4e4e7;">
              <input type="checkbox" id="cveRansomwareToggle" onchange="window.handleCveRansomwareToggle(this.checked)" style="cursor:pointer; width:14px; height:14px;">
              <span style="font-weight:600; color:#c084fc;">Tylko Kampanie Ransomware</span>
            </label>
            <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:0.75rem; color:#e4e4e7;">
              <input type="checkbox" id="cveTranslateToggle" ${cveFilters.translateToPl ? 'checked' : ''} onchange="window.handleCveTranslateToggle(this.checked)" style="cursor:pointer; width:14px; height:14px;">
              <span style="font-weight:600; color:#4ade80;">Tłumacz opisy na język polski (PL)</span>
            </label>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <button class="btn-secondary" onclick="window.clearCveTranslationCache()" style="font-size:0.7rem; padding:4px 10px; border-color:#3f3f46; color:#94a3b8;" title="Czyści pamięć podręczną przetłumaczonych opisów w przeglądarce">
              Wyczyść bufor PL
            </button>
            <button class="btn-secondary" onclick="window.resetCveFilters()" style="font-size:0.7rem; padding:4px 10px;">
              Resetuj filtry
            </button>
          </div>
        </div>
      </div>

      <!-- Licznik wyników i paginacja -->
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; padding:0 2px;">
        <div id="cveResultsCountDisplay" style="font-size:0.75rem; color:#888;">
          Ładowanie bazy CVE...
        </div>
        <div id="cvePaginationTop" style="display:flex; gap:6px; align-items:center;"></div>
      </div>

      <!-- Kontener listy CVE -->
      <div id="cveItemsListContainer" style="display:flex; flex-direction:column; gap:12px; margin-bottom:20px;">
        <div style="background:#111; border:1px solid #27272a; padding:24px; text-align:center; color:#888; border-radius:6px; font-size:0.8rem;">
          Pobieranie i synchronizacja podatności z katalogu CISA KEV...
        </div>
      </div>

      <!-- Dolna paginacja -->
      <div id="cvePaginationBottom" style="display:flex; justify-content:center; gap:8px; margin-bottom:30px;"></div>
    </div>
  `;

  await loadCveFeedData();
}

async function loadCveFeedData() {
  try {
    const res = await fetch('/api/cve-feed?t=' + Date.now());
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Nie udało się załadować bazy podatności CVE.');
    }

    cveFeedData.items = data.items || [];
    cveFeedData.categories = data.categories || {};
    cveFeedData.watchlist = data.watchlist || null;
    cveFeedData.lastUpdated = data.lastUpdated;
    cveFeedData.isOfflineFallback = Boolean(data.isOfflineFallback);
    cveFeedData.fallbackError = data.fallbackError || '';

    // Automatyczne unieważnienie przestarzałego bufora tłumaczeń v1
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith('knowops_cve_trans_CVE-')) {
          localStorage.removeItem(k);
        }
      }
    } catch (e) {}

    const noticeEl = document.getElementById('cveOfflineNotice');
    if (noticeEl) {
      if (cveFeedData.isOfflineFallback) {
        noticeEl.style.display = 'block';
        if (cveFeedData.fallbackError) {
          noticeEl.textContent = `Tryb autonomiczny: Baza podatności CVE działa w oparciu o pamięć podręczną lub wbudowany seed katalogu (${cveFeedData.fallbackError}).`;
        }
      } else {
        noticeEl.style.display = 'none';
      }
    }

    if (cveFeedData.watchlist && typeof cveFeedData.watchlist.onlyKev === 'boolean') {
      const toggleEl = document.getElementById('cveWatchlistToggle');
      if (toggleEl && cveFeedData.watchlist.onlyKev) {
        toggleEl.checked = true;
        cveFilters.onlyWatchlist = true;
      }
    }

    populateCveCategorySelect();
    applyCveFiltersAndRender();
  } catch (err) {
    const container = document.getElementById('cveItemsListContainer');
    if (container) {
      container.innerHTML = `
        <div style="background:#271010; border:1px solid #7f1d1d; color:#fca5a5; padding:20px; border-radius:6px; font-size:0.8rem;">
          Błąd podczas pobierania danych CVE: ${escapeHtml(err.message)}
        </div>
      `;
    }
  }
}

function populateCveCategorySelect() {
  const select = document.getElementById('cveCategorySelect');
  if (!select) return;

  let optionsHtml = '<option value="all">Wszystkie kategorie</option>';
  for (const [key, cat] of Object.entries(cveFeedData.categories)) {
    optionsHtml += `<option value="${escapeHtml(key)}">${escapeHtml(cat.name)}</option>`;
  }
  select.innerHTML = optionsHtml;
  select.value = cveFilters.category;
}

function isItemMatchingWatchlist(item, watchlist) {
  if (!watchlist || typeof watchlist !== 'object') return true;

  // 1. Weryfikacja minimalnego progu punktowego CVSS
  const minScore = typeof watchlist.minScore === 'number' ? watchlist.minScore : 0;
  if (minScore > 0) {
    const itemScore = typeof item.score === 'number' ? item.score : 0;
    if (itemScore < minScore) {
      return false;
    }
  }

  const categories = Array.isArray(watchlist.selectedCategories) ? watchlist.selectedCategories : [];
  const vendors = Array.isArray(watchlist.selectedVendors) ? watchlist.selectedVendors.map(v => String(v || '').toLowerCase().trim()).filter(Boolean) : [];

  // 2. Jeśli zdefiniowano kategorie, podatność musi należeć do jednej z zaznaczonych kategorii
  if (categories.length > 0 && !categories.includes(item.category)) {
    return false;
  }

  // 3. Jeśli zdefiniowano listę obserwowanych dostawców i produktów, podatność musi pasować do jednego z nich
  if (vendors.length > 0) {
    const itemVendor = String(item.vendor || '').toLowerCase();
    const itemProduct = String(item.product || '').toLowerCase();
    const itemTitle = String(item.title || '').toLowerCase();

    const vendorMatch = vendors.some(vNorm =>
      itemVendor.includes(vNorm) || itemProduct.includes(vNorm) || itemTitle.includes(vNorm)
    );

    if (!vendorMatch) {
      return false;
    }
  }

  // Jeśli użytkownik odznaczył wszystkie kategorie i wyczyścił listę dostawców, brak dopasowania
  if (categories.length === 0 && vendors.length === 0) {
    return false;
  }

  return true;
}

function applyCveFiltersAndRender() {
  const items = cveFeedData.items || [];
  const watchlist = cveFeedData.watchlist || { audited: {} };
  const audited = watchlist.audited || {};

  // Obliczenie wskaźników globalnych dla bieżącej bazy
  let totalCount = items.length;
  let criticalCount = 0;
  let ransomwareCount = 0;
  let watchlistCount = 0;
  let auditedCount = 0;

  for (const item of items) {
    if (item.score >= 9.0 || item.severity === 'CRITICAL') criticalCount++;
    if (item.ransomware) ransomwareCount++;
    if (isItemMatchingWatchlist(item, watchlist)) watchlistCount++;
    const audit = audited[item.id];
    if (audit && (audit.status === 'mitigated' || audit.status === 'in_progress')) auditedCount++;
  }

  const metricTotal = document.getElementById('cveMetricTotal');
  const metricCritical = document.getElementById('cveMetricCritical');
  const metricRansomware = document.getElementById('cveMetricRansomware');
  const metricWatchlist = document.getElementById('cveMetricWatchlist');
  const metricAudited = document.getElementById('cveMetricAudited');

  if (metricTotal) metricTotal.textContent = totalCount.toLocaleString('pl-PL');
  if (metricCritical) metricCritical.textContent = criticalCount.toLocaleString('pl-PL');
  if (metricRansomware) metricRansomware.textContent = ransomwareCount.toLocaleString('pl-PL');
  if (metricWatchlist) metricWatchlist.textContent = watchlistCount.toLocaleString('pl-PL');
  if (metricAudited) metricAudited.textContent = auditedCount.toLocaleString('pl-PL');

  // Filtrowanie wpisów
  const searchQ = (cveFilters.search || '').toLowerCase().trim();

  const filtered = items.filter(item => {
    if (cveFilters.category !== 'all' && item.category !== cveFilters.category) {
      return false;
    }

    if (cveFilters.minSeverity === 'critical' && item.score < 9.0) {
      return false;
    }
    if (cveFilters.minSeverity === 'high' && item.score < 7.0) {
      return false;
    }

    if (cveFilters.onlyRansomware && !item.ransomware) {
      return false;
    }

    if (cveFilters.onlyWatchlist && !isItemMatchingWatchlist(item, watchlist)) {
      return false;
    }

    if (cveFilters.patchStatus && cveFilters.patchStatus !== 'all') {
      const pInfo = getPatchStatus(item);
      if (pInfo.status !== cveFilters.patchStatus) {
        return false;
      }
    }

    const currentAuditStatus = audited[item.id] ? audited[item.id].status : 'unreviewed';
    if (cveFilters.auditStatus !== 'all' && currentAuditStatus !== cveFilters.auditStatus) {
      return false;
    }

    if (searchQ) {
      const target = `${item.id} ${item.vendor} ${item.product} ${item.title} ${item.description}`.toLowerCase();
      if (!target.includes(searchQ)) {
        return false;
      }
    }

    return true;
  });

  // Paginacja
  const totalItems = filtered.length;
  const totalPages = Math.ceil(totalItems / cveFilters.pageSize) || 1;
  if (cveFilters.currentPage > totalPages) cveFilters.currentPage = totalPages;
  if (cveFilters.currentPage < 1) cveFilters.currentPage = 1;

  const startIndex = (cveFilters.currentPage - 1) * cveFilters.pageSize;
  const pageItems = filtered.slice(startIndex, startIndex + cveFilters.pageSize);

  // Aktualizacja nagłówka wyników
  const resultsDisplay = document.getElementById('cveResultsCountDisplay');
  if (resultsDisplay) {
    if (totalItems === 0) {
      resultsDisplay.textContent = 'Brak podatności spełniających wybrane kryteria.';
    } else {
      resultsDisplay.innerHTML = `Wyświetlanie <strong>${startIndex + 1} - ${Math.min(startIndex + cveFilters.pageSize, totalItems)}</strong> z <strong>${totalItems}</strong> dopasowanych podatności (Strona ${cveFilters.currentPage} z ${totalPages})`;
    }
  }

  renderCvePagination(totalPages);
  renderCveCards(pageItems, audited);
}

function renderCvePagination(totalPages) {
  const topContainer = document.getElementById('cvePaginationTop');
  const bottomContainer = document.getElementById('cvePaginationBottom');
  if (!topContainer && !bottomContainer) return;

  if (totalPages <= 1) {
    if (topContainer) topContainer.innerHTML = '';
    if (bottomContainer) bottomContainer.innerHTML = '';
    return;
  }

  const prevDisabled = cveFilters.currentPage <= 1 ? 'disabled style="opacity:0.4; cursor:not-allowed;"' : '';
  const nextDisabled = cveFilters.currentPage >= totalPages ? 'disabled style="opacity:0.4; cursor:not-allowed;"' : '';

  const html = `
    <button class="btn-secondary" ${prevDisabled} onclick="window.changeCvePage(${cveFilters.currentPage - 1})" style="font-size:0.7rem; padding:3px 8px;">Poprzednia</button>
    <span style="font-size:0.72rem; color:#a1a1aa; padding:0 4px;">${cveFilters.currentPage} / ${totalPages}</span>
    <button class="btn-secondary" ${nextDisabled} onclick="window.changeCvePage(${cveFilters.currentPage + 1})" style="font-size:0.7rem; padding:3px 8px;">Następna</button>
  `;

  if (topContainer) topContainer.innerHTML = html;
  if (bottomContainer) bottomContainer.innerHTML = html;
}

function renderCveCards(items, audited) {
  const container = document.getElementById('cveItemsListContainer');
  if (!container) return;

  if (items.length === 0) {
    const isCvePattern = /^CVE-\d{4}-\d+$/i.test((cveFilters.search || '').trim());
    container.innerHTML = `
      <div style="background:#111; border:1px solid #27272a; padding:32px 20px; text-align:center; color:#888; border-radius:6px;">
        <div style="font-size:0.95rem; color:#fff; font-weight:700; margin-bottom:8px;">
          Brak wyników w katalogu CISA KEV dla: "${escapeHtml(cveFilters.search || 'wybranych filtrów')}"
        </div>
        <p style="font-size:0.75rem; color:#a1a1aa; margin:0 auto 16px auto; max-width:620px; line-height:1.5;">
          Katalog CISA KEV zawiera wyłącznie podatności, w przypadku których potwierdzono aktywne ataki w sieci. Nowo ujawnione podatności w Twoim stosie (np. serwerze Apache) lub luki pre-KEV znajdują się w globalnej bazie CVE.org / MITRE.
        </p>
        ${isCvePattern ? `
          <button type="button" class="btn-action" onclick="window.fetchGlobalCveLookup('${escapeHtml(cveFilters.search.trim())}')" style="font-size:0.75rem; padding:8px 16px;">
            Wyszukaj ${escapeHtml(cveFilters.search.trim())} w globalnej bazie CVE.org / NVD
          </button>
        ` : (cveFilters.search ? `
          <div style="font-size:0.73rem; color:#71717a;">
            Wskazówka: Wpisz dokładny identyfikator (np. <code style="color:var(--sw-gold); cursor:pointer;" onclick="document.getElementById('cveSearchInput').value='CVE-2026-119618'; window.handleCveSearchInput('CVE-2026-119618'); window.checkAndTriggerGlobalCveLookup('CVE-2026-119618');">CVE-2026-119618</code>), aby odpytać globalny rejestr w czasie rzeczywistym.
          </div>
        ` : '')}
      </div>
    `;
    return;
  }

  let html = '';
  for (const item of items) {
    const cveId = escapeHtml(item.id);
    const vendor = escapeHtml(item.vendor || '-');
    const product = escapeHtml(item.product || '-');
    const title = escapeHtml(item.title || item.id);
    const desc = escapeHtml(item.description || '');
    const action = escapeHtml(item.requiredAction || 'Zastosować aktualizacje producenta.');
    const dateAdded = escapeHtml(item.dateAdded || '-');
    const dueDate = escapeHtml(item.dueDate || '-');
    const categoryName = escapeHtml(item.categoryName || 'Inne');
    const score = typeof item.score === 'number' ? item.score.toFixed(1) : '-';

    const auditInfo = audited[item.id] || { status: 'unreviewed' };
    const currentStatus = auditInfo.status || 'unreviewed';

    const cardOverride = cveCardLanguageOverrides[item.id];
    const isCardPl = cardOverride ? (cardOverride === 'pl') : Boolean(cveFilters.translateToPl);

    let displayTitle = title;
    let displayDesc = desc;
    let displayAction = action;

    if (isCardPl) {
      const trans = getOrTranslateCveItem(item);
      displayTitle = escapeHtml(trans.title || item.title || item.id);
      displayDesc = escapeHtml(trans.description || item.description || '');
      displayAction = escapeHtml(trans.requiredAction || item.requiredAction || '');
    }

    const langBadgeHtml = isCardPl
      ? '<span style="font-size:0.65rem; color:#86efac; background:#052e16; border:1px solid #166534; padding:2px 6px; border-radius:3px; font-weight:600;" title="Tłumaczenie maszynowe po stronie przeglądarki">TŁUMACZENIE PL</span>'
      : '<span style="font-size:0.65rem; color:#a1a1aa; background:#18181b; border:1px solid #3f3f46; padding:2px 6px; border-radius:3px;" title="Oryginalny tekst w języku angielskim">ORYGINAŁ EN</span>';

    let severityBadgeStyle = 'background:#422006; color:#fde047; border:1px solid #eab308;';
    let severityLabel = `ŚREDNI (${score})`;
    if (item.score >= 9.0 || item.severity === 'CRITICAL') {
      severityBadgeStyle = 'background:#450a0a; color:#fca5a5; border:1px solid #ef4444;';
      severityLabel = `KRYTYCZNY (${score})`;
    } else if (item.score >= 7.0 || item.severity === 'HIGH') {
      severityBadgeStyle = 'background:#431407; color:#fdba74; border:1px solid #f97316;';
      severityLabel = `WYSOKI (${score})`;
    }

    const isGlobal = Boolean(item.isExternal || item.source === 'global_cve');
    const sourceBadgeHtml = isGlobal
      ? '<span style="font-size:0.62rem; font-weight:700; background:#083344; color:#67e8f9; border:1px solid #06b6d4; padding:2px 6px; border-radius:3px; letter-spacing:0.3px;" title="Podatność zarejestrowana w globalnym rejestrze CVE.org / MITRE (Pre-KEV)">ŹRÓDŁO: GLOBALNA BAZA (PRE-KEV)</span>'
      : '<span style="font-size:0.62rem; font-weight:700; background:#1e1b4b; color:#c7d2fe; border:1px solid #4338ca; padding:2px 6px; border-radius:3px; letter-spacing:0.3px;" title="Podatność z katalogu CISA KEV (Potwierdzona aktywna broń w atakach)">ŹRÓDŁO: CISA KEV</span>';

    const ransomwareBadge = item.ransomware
      ? `<span style="font-size:0.62rem; font-weight:700; background:#3b0764; color:#d8b4fe; border:1px solid #a855f7; padding:2px 6px; border-radius:3px; letter-spacing:0.4px;">KAMPANIA RANSOMWARE</span>`
      : '';

    const patchInfo = getPatchStatus(item);
    let patchBadgeHtml = '';
    if (patchInfo.status === 'available') {
      patchBadgeHtml = '<span style="font-size:0.62rem; font-weight:700; background:#052e16; color:#86efac; border:1px solid #166534; padding:2px 6px; border-radius:3px; letter-spacing:0.3px;" title="Oficjalna aktualizacja lub łatka producenta jest dostępna">ŁATKA: DOSTĘPNA</span>';
    } else if (patchInfo.status === 'eol') {
      patchBadgeHtml = '<span style="font-size:0.62rem; font-weight:700; background:#450a0a; color:#fca5a5; border:1px solid #dc2626; padding:2px 6px; border-radius:3px; letter-spacing:0.3px;" title="Produkt wycofany ze wsparcia (EOL) - brak łatki">ŁATKA: BRAK (PRODUKT EOL)</span>';
    } else {
      patchBadgeHtml = '<span style="font-size:0.62rem; font-weight:700; background:#422006; color:#fde047; border:1px solid #ca8a04; padding:2px 6px; border-radius:3px; letter-spacing:0.3px;" title="Brak bezpośredniej łatki - wymagane obejście konfiguracji lub reguły sieciowe">ŁATKA: TYLKO OBEJŚCIE</span>';
    }

    let dueDateHtml = `<strong style="color:#fca5a5;">${dueDate}</strong>`;
    if (item.dueDate) {
      const dueTime = new Date(item.dueDate).getTime();
      const now = Date.now();
      if (!isNaN(dueTime)) {
        if (now > dueTime) {
          dueDateHtml = `<strong style="color:#ef4444;" title="Termin mitygacji według CISA minął">${dueDate} (MINĄŁ)</strong>`;
        } else {
          const daysLeft = Math.ceil((dueTime - now) / (1000 * 60 * 60 * 24));
          dueDateHtml = `<strong style="color:#fde047;" title="Pozostało ${daysLeft} dni">${dueDate} (${daysLeft} dni)</strong>`;
        }
      }
    }

    let statusBorderColor = '#27272a';
    let statusBadgeHtml = '<span style="font-size:0.65rem; color:#888; background:#18181b; padding:2px 6px; border-radius:3px; border:1px solid #333;">STATUS: Do zbadania</span>';
    if (currentStatus === 'in_progress') {
      statusBorderColor = '#1e3a8a';
      statusBadgeHtml = '<span style="font-size:0.65rem; color:#93c5fd; background:#172554; padding:2px 6px; border-radius:3px; border:1px solid #3b82f6; font-weight:600;">STATUS: W trakcie mitygacji (Kanban)</span>';
    } else if (currentStatus === 'mitigated') {
      statusBorderColor = '#064e3b';
      statusBadgeHtml = '<span style="font-size:0.65rem; color:#6ee7b7; background:#022c22; padding:2px 6px; border-radius:3px; border:1px solid #10b981; font-weight:600;">STATUS: Załatane</span>';
    } else if (currentStatus === 'not_applicable') {
      statusBorderColor = '#27272a';
      statusBadgeHtml = '<span style="font-size:0.65rem; color:#a1a1aa; background:#18181b; padding:2px 6px; border-radius:3px; border:1px solid #3f3f46;">STATUS: Nie dotyczy</span>';
    }

    let kanbanBtnHtml = '';
    if (currentStatus === 'in_progress') {
      kanbanBtnHtml = `<button class="btn-secondary" onclick="window.location.hash='#/kanban'" style="font-size:0.72rem; padding:4px 10px; border-color:#3b82f6; color:#93c5fd;">Zadanie w toku (Otwórz Kanban)</button>`;
    } else if (currentStatus === 'mitigated') {
      kanbanBtnHtml = `<button class="btn-secondary" disabled style="font-size:0.72rem; padding:4px 10px; opacity:0.6; cursor:default;">Zabezpieczone</button>`;
    } else {
      kanbanBtnHtml = `<button class="btn-action" onclick="window.sendCveToKanban('${cveId}')" style="font-size:0.72rem; padding:4px 10px;">Przekaż do Kanban</button>`;
    }

    html += `
      <div style="background:#111; border:1px solid ${statusBorderColor}; border-radius:6px; padding:14px 16px; display:flex; flex-direction:column; gap:10px; transition:border-color 0.2s ease;">
        <!-- Górny wiersz: ID, Badges, Daty -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span style="font-family:monospace; font-weight:700; color:var(--sw-gold); font-size:0.95rem; letter-spacing:0.5px;">${cveId}</span>
            <span style="font-size:0.65rem; font-weight:700; padding:2px 6px; border-radius:3px; ${severityBadgeStyle}">${severityLabel}</span>
            <span style="font-size:0.65rem; font-weight:600; background:#1e293b; color:#cbd5e1; border:1px solid #475569; padding:2px 6px; border-radius:3px;">${categoryName}</span>
            ${sourceBadgeHtml}
            ${patchBadgeHtml}
            ${ransomwareBadge}
          </div>
          <div style="display:flex; align-items:center; gap:8px; font-size:0.68rem; color:#71717a;">
            <span>Dodano: <strong style="color:#d4d4d8;">${dateAdded}</strong></span>
            <span>|</span>
            <span>Termin mitygacji: ${dueDateHtml}</span>
          </div>
        </div>

        <!-- Środkowy wiersz: Produkt, Tytuł i Przełącznik Języka -->
        <div>
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:4px;">
            <div style="font-size:0.78rem; font-weight:600; color:#e4e4e7; flex:1;">
              <span style="color:#93c5fd;">${vendor}</span> - <span style="color:#ffffff;">${product}</span>: <span id="cveCardTitle_${cveId}">${displayTitle}</span>
            </div>
            <button onclick="window.toggleCveItemLanguage('${cveId}')" class="btn-secondary" style="font-size:0.65rem; padding:2px 8px; border-color:${isCardPl ? '#166534' : '#3f3f46'}; color:${isCardPl ? '#86efac' : '#a1a1aa'}; cursor:pointer; background:${isCardPl ? '#052e16' : '#18181b'}; border-radius:3px; white-space:nowrap;" title="Przełącz język tej karty (PL / EN)">
              ${isCardPl ? 'Język: PL' : 'Język: EN'}
            </button>
          </div>
          <div id="cveCardDesc_${cveId}" style="font-size:0.74rem; color:#a1a1aa; line-height:1.45;">
            ${displayDesc}
          </div>
        </div>

        <!-- Dolny pasek akcji i audytu -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-top:1px solid #1c1c1f; padding-top:8px;">
          <div style="display:flex; align-items:center; gap:10px; font-size:0.72rem; flex-wrap:wrap;">
            <a href="https://nvd.nist.gov/vuln/detail/${cveId}" target="_blank" rel="noopener noreferrer" style="color:#38bdf8; text-decoration:none; font-weight:600;">Baza NIST NVD [zewn.]</a>
            <a href="https://www.cve.org/CVERecord?id=${cveId}" target="_blank" rel="noopener noreferrer" style="color:#94a3b8; text-decoration:none;">Katalog CVE.org [zewn.]</a>
            ${statusBadgeHtml}
            <span id="cveCardLangBadge_${cveId}">${langBadgeHtml}</span>
          </div>

          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <label style="font-size:0.7rem; color:#71717a;">Zmień status:</label>
            <select onchange="window.updateCveAuditStatus('${cveId}', this.value)" style="background:#18181b; border:1px solid #333; color:#fff; padding:4px 6px; border-radius:4px; font-size:0.7rem; outline:none;">
              <option value="unreviewed" ${currentStatus === 'unreviewed' ? 'selected' : ''}>Do zbadania</option>
              <option value="in_progress" ${currentStatus === 'in_progress' ? 'selected' : ''}>W trakcie (Kanban)</option>
              <option value="mitigated" ${currentStatus === 'mitigated' ? 'selected' : ''}>Załatane</option>
              <option value="not_applicable" ${currentStatus === 'not_applicable' ? 'selected' : ''}>Nie dotyczy</option>
            </select>
            ${kanbanBtnHtml}
          </div>
        </div>
      </div>
    `;
  }

  container.innerHTML = html;

  // Asynchroniczne dociągnięcie tłumaczenia na żywo dla widocznych kart
  const itemsNeedingLiveTrans = [];
  for (const item of items) {
    const cardOverride = cveCardLanguageOverrides[item.id];
    const isCardPl = cardOverride ? (cardOverride === 'pl') : Boolean(cveFilters.translateToPl);
    if (isCardPl) {
      const liveKey = 'knowops_cve_live_v1_' + item.id;
      let hasLive = false;
      try { hasLive = Boolean(localStorage.getItem(liveKey)); } catch (e) {}
      if (!hasLive) {
        itemsNeedingLiveTrans.push(item);
      }
    }
  }

  if (itemsNeedingLiveTrans.length > 0) {
    fetchLiveCveTranslations(itemsNeedingLiveTrans);
  }
}

window.handleCveSearchInput = function(val) {
  clearTimeout(cveSearchDebounceTimeout);
  cveSearchDebounceTimeout = setTimeout(() => {
    cveFilters.search = val.trim();
    cveFilters.currentPage = 1;
    applyCveFiltersAndRender();
  }, 250);
};

window.checkAndTriggerGlobalCveLookup = function(val) {
  if (!val) return;
  const clean = val.trim().toUpperCase();
  if (!/^CVE-\d{4}-\d+$/i.test(clean)) return;

  const items = (window.cveState && window.cveState.cache && Array.isArray(window.cveState.cache.items)) ? window.cveState.cache.items : [];
  const exists = items.some(i => i.id.toUpperCase() === clean);
  if (!exists) {
    window.fetchGlobalCveLookup(clean);
  }
};

window.fetchGlobalCveLookup = async function(cveId) {
  if (!cveId) return;
  const cleanId = cveId.trim().toUpperCase();
  const searchInput = document.getElementById('cveSearchInput');
  const resultsDisplay = document.getElementById('cveResultsCountDisplay');
  if (resultsDisplay) resultsDisplay.innerHTML = `<span style="color:var(--sw-gold);">Odpytywanie oficjalnego API CVE.org (MITRE v5) dla ${cleanId}...</span>`;

  try {
    const res = await fetch(`/api/cve-lookup?cveId=${encodeURIComponent(cleanId)}`);
    const data = await res.json();
    if (res.ok && data.success && data.item) {
      if (window.cveState && window.cveState.cache && Array.isArray(window.cveState.cache.items)) {
        const existingIdx = window.cveState.cache.items.findIndex(i => i.id.toUpperCase() === cleanId);
        if (existingIdx >= 0) {
          window.cveState.cache.items[existingIdx] = data.item;
        } else {
          window.cveState.cache.items.unshift(data.item);
          window.cveState.cache.totalCount = window.cveState.cache.items.length;
        }
      }
      cveFilters.search = cleanId;
      if (searchInput) searchInput.value = cleanId;
      applyCveFiltersAndRender();
      if (typeof showToast === 'function') {
        showToast(`Pomyślnie pobrano podatność ${cleanId} z bazy globalnej CVE.org (Pre-KEV).`, 'success');
      }
    } else {
      alert(`Nie znaleziono podatności ${cleanId}: ` + (data.error || 'Błąd API'));
      if (resultsDisplay) resultsDisplay.textContent = 'Błąd wyszukiwania w bazie globalnej.';
    }
  } catch (err) {
    alert(`Błąd połączenia z API: ${err.message}`);
    if (resultsDisplay) resultsDisplay.textContent = 'Błąd połączenia z API.';
  }
};

window.handleCveCategoryChange = function(val) {
  cveFilters.category = val;
  cveFilters.currentPage = 1;
  applyCveFiltersAndRender();
};

window.handleCveSeverityChange = function(val) {
  cveFilters.minSeverity = val;
  cveFilters.currentPage = 1;
  applyCveFiltersAndRender();
};

window.handleCveAuditStatusChange = function(val) {
  cveFilters.auditStatus = val;
  cveFilters.currentPage = 1;
  applyCveFiltersAndRender();
};

window.handleCvePatchStatusChange = function(val) {
  cveFilters.patchStatus = val;
  cveFilters.currentPage = 1;
  applyCveFiltersAndRender();
};

window.handleCveWatchlistToggle = function(checked) {
  cveFilters.onlyWatchlist = Boolean(checked);
  cveFilters.currentPage = 1;
  applyCveFiltersAndRender();
};

window.handleCveRansomwareToggle = function(checked) {
  cveFilters.onlyRansomware = Boolean(checked);
  cveFilters.currentPage = 1;
  applyCveFiltersAndRender();
};

window.handleCveTranslateToggle = function(checked) {
  cveFilters.translateToPl = Boolean(checked);
  try {
    localStorage.setItem('knowops_cve_auto_translate', cveFilters.translateToPl ? 'true' : 'false');
  } catch (e) {}
  cveCardLanguageOverrides = {};
  applyCveFiltersAndRender();
};

window.toggleCveItemLanguage = function(cveId) {
  const current = cveCardLanguageOverrides[cveId] || (cveFilters.translateToPl ? 'pl' : 'en');
  cveCardLanguageOverrides[cveId] = (current === 'pl') ? 'en' : 'pl';
  applyCveFiltersAndRender();
};

window.clearCveTranslationCache = function() {
  let count = 0;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('knowops_cve_trans_') || key.startsWith('knowops_cve_live_'))) {
        localStorage.removeItem(key);
        count++;
      }
    }
  } catch (e) {}
  alert(`Wyczyszczono pamięć podręczną tłumaczeń (${count} przetłumaczonych wpisów).`);
  applyCveFiltersAndRender();
};

window.resetCveFilters = function() {
  cveFilters.search = '';
  cveFilters.category = 'all';
  cveFilters.minSeverity = 'all';
  cveFilters.patchStatus = 'all';
  cveFilters.onlyWatchlist = false;
  cveFilters.onlyRansomware = false;
  cveFilters.auditStatus = 'all';
  cveFilters.currentPage = 1;
  cveCardLanguageOverrides = {};

  const searchInput = document.getElementById('cveSearchInput');
  const catSelect = document.getElementById('cveCategorySelect');
  const sevSelect = document.getElementById('cveSeveritySelect');
  const patchSelect = document.getElementById('cvePatchStatusSelect');
  const auditSelect = document.getElementById('cveAuditStatusSelect');
  const watchToggle = document.getElementById('cveWatchlistToggle');
  const rswToggle = document.getElementById('cveRansomwareToggle');

  if (searchInput) searchInput.value = '';
  if (catSelect) catSelect.value = 'all';
  if (sevSelect) sevSelect.value = 'all';
  if (patchSelect) patchSelect.value = 'all';
  if (auditSelect) auditSelect.value = 'all';
  if (watchToggle) watchToggle.checked = false;
  if (rswToggle) rswToggle.checked = false;

  applyCveFiltersAndRender();
};

window.changeCvePage = function(newPage) {
  cveFilters.currentPage = newPage;
  applyCveFiltersAndRender();
  const container = document.getElementById('cveItemsListContainer');
  if (container) {
    container.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
};

window.updateCveAuditStatus = async function(cveId, newStatus) {
  try {
    const res = await fetch('/api/cve-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cveId,
        status: newStatus,
        notes: `Zmieniono status audytu na: ${newStatus}`
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu statusu audytu');
    }

    if (!cveFeedData.watchlist) cveFeedData.watchlist = { audited: {} };
    if (!cveFeedData.watchlist.audited) cveFeedData.watchlist.audited = {};

    if (newStatus === 'unreviewed') {
      delete cveFeedData.watchlist.audited[cveId];
    } else {
      cveFeedData.watchlist.audited[cveId] = {
        status: newStatus,
        notes: `Zmieniono status audytu na: ${newStatus}`,
        updatedAt: new Date().toISOString()
      };
    }

    applyCveFiltersAndRender();
  } catch (err) {
    alert('Błąd aktualizacji statusu audytu: ' + err.message);
  }
};

window.sendCveToKanban = async function(cveId) {
  const item = (cveFeedData.items || []).find(i => i.id === cveId);
  if (!item) {
    alert('Nie znaleziono danych dla podatności ' + cveId);
    return;
  }

  try {
    const res = await fetch('/api/cve-to-kanban', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cveId: item.id,
        vendor: item.vendor,
        product: item.product,
        title: item.title,
        description: item.description,
        score: item.score,
        severity: item.severity,
        requiredAction: item.requiredAction,
        nvdUrl: item.nvdUrl
      })
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd serwera podczas przekazywania do Kanban');
    }

    if (!cveFeedData.watchlist) cveFeedData.watchlist = { audited: {} };
    if (!cveFeedData.watchlist.audited) cveFeedData.watchlist.audited = {};
    cveFeedData.watchlist.audited[cveId] = {
      status: 'in_progress',
      notes: `Utworzono zadanie Kanban: ${cveId}`,
      updatedAt: new Date().toISOString()
    };

    applyCveFiltersAndRender();
    showToast(`Utworzono zadanie mitygacji w tablicy Kanban dla ${cveId}.`, 'success');
  } catch (err) {
    showToast('Błąd podczas tworzenia zadania w Kanban: ' + err.message, 'error');
  }
};

window.refreshCveFeedOnline = async function() {
  const btn = document.getElementById('cveRefreshBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Synchronizowanie...';
  }

  try {
    const res = await fetch('/api/cve-refresh', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd odświeżania bazy CISA KEV');
    }

    cveFeedData.items = data.items || [];
    cveFeedData.categories = data.categories || {};
    cveFeedData.watchlist = data.watchlist || null;
    cveFeedData.lastUpdated = data.lastUpdated;
    cveFeedData.isOfflineFallback = Boolean(data.isOfflineFallback);
    cveFeedData.fallbackError = data.fallbackError || '';

    const noticeEl = document.getElementById('cveOfflineNotice');
    if (noticeEl) {
      noticeEl.style.display = cveFeedData.isOfflineFallback ? 'block' : 'none';
    }

    populateCveCategorySelect();
    applyCveFiltersAndRender();
    alert('Baza podatności CISA KEV została pomyślnie zaktualizowana.');
  } catch (err) {
    alert('Błąd synchronizacji ze źródłem CISA: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Odśwież bazę CISA';
    }
  }
};

window.openCveWatchlistModal = function() {
  ensureCveWatchlistModal();
  const overlay = document.getElementById('cveWatchlistModalOverlay');
  if (!overlay) return;
  const container = document.getElementById('cveWatchlistCategoriesContainer');
  const vendorsInput = document.getElementById('cveWatchlistVendorsInput');
  const minScoreSelect = document.getElementById('cveWatchlistMinScoreSelect');
  const defaultFilterCheck = document.getElementById('cveWatchlistDefaultFilterCheck');

  const watchlist = cveFeedData.watchlist || {
    selectedCategories: Object.keys(cveFeedData.categories),
    selectedVendors: ['VMware', 'Docker', 'Linux', 'Nginx', 'Apache', 'Microsoft', 'Fortinet', 'Palo Alto', 'Cisco', 'OpenSSH'],
    minScore: 0,
    onlyKev: false
  };

  if (container) {
    let catHtml = '';
    for (const [key, cat] of Object.entries(cveFeedData.categories)) {
      const isChecked = (watchlist.selectedCategories || []).includes(key);
      catHtml += `
        <label style="display:flex; align-items:center; gap:6px; font-size:0.75rem; color:#e4e4e7; cursor:pointer;">
          <input type="checkbox" name="cveWatchlistCategory" value="${escapeHtml(key)}" ${isChecked ? 'checked' : ''} style="cursor:pointer;">
          <span>${escapeHtml(cat.name)}</span>
        </label>
      `;
    }
    container.innerHTML = catHtml;
  }

  if (vendorsInput) {
    vendorsInput.value = (watchlist.selectedVendors || []).join(', ');
  }
  if (minScoreSelect) {
    minScoreSelect.value = String(watchlist.minScore || 0);
  }
  if (defaultFilterCheck) {
    defaultFilterCheck.checked = Boolean(watchlist.onlyKev);
  }

  overlay.style.display = 'flex';
};

window.closeCveWatchlistModal = function() {
  const overlay = document.getElementById('cveWatchlistModalOverlay');
  if (overlay) overlay.style.display = 'none';
};

window.saveCveWatchlistModal = async function() {
  const overlay = document.getElementById('cveWatchlistModalOverlay');
  const catBoxes = document.querySelectorAll('input[name="cveWatchlistCategory"]:checked');
  const selectedCategories = Array.from(catBoxes).map(cb => cb.value);

  const vendorsInput = document.getElementById('cveWatchlistVendorsInput');
  const selectedVendors = (vendorsInput ? vendorsInput.value : '')
    .split(',')
    .map(v => v.trim())
    .filter(Boolean);

  const minScoreSelect = document.getElementById('cveWatchlistMinScoreSelect');
  const minScore = minScoreSelect ? parseFloat(minScoreSelect.value) : 0;

  const defaultFilterCheck = document.getElementById('cveWatchlistDefaultFilterCheck');
  const onlyKev = defaultFilterCheck ? defaultFilterCheck.checked : false;

  const payload = {
    selectedCategories,
    selectedVendors,
    minScore,
    onlyKev
  };

  try {
    const res = await fetch('/api/cve-watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu konfiguracji');
    }
    cveFeedData.watchlist = data.watchlist;
    if (data.watchlist && typeof data.watchlist.onlyKev === 'boolean') {
      const toggleEl = document.getElementById('cveWatchlistToggle');
      if (toggleEl) {
        toggleEl.checked = data.watchlist.onlyKev;
      }
      cveFilters.onlyWatchlist = data.watchlist.onlyKev;
    }
    if (overlay) overlay.style.display = 'none';
    alert('Konfiguracja Mojego Stosu Technologicznego została pomyślnie zapisana.');
    applyCveFiltersAndRender();
  } catch (err) {
    alert('Nie udało się zapisać konfiguracji: ' + err.message);
  }
};

