// ================= SYSTEM POWIADOMIEŃ TOAST I ELIMINACJA OKIEN BLOKUJĄCYCH ================= //
function showToast(message, type = 'info', duration = 3200) {
  if (!message) return;
  if (typeof document === 'undefined') return;
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  const safeType = ['success', 'error', 'warning', 'info'].includes(type) ? type : 'info';
  toast.className = `knowops-toast knowops-toast-${safeType}`;
  
  const textSpan = document.createElement('span');
  textSpan.style.flex = '1';
  textSpan.textContent = String(message);
  toast.appendChild(textSpan);

  const closeBtn = document.createElement('button');
  closeBtn.className = 'knowops-toast-close';
  closeBtn.innerHTML = '&times;';
  closeBtn.onclick = () => {
    toast.classList.remove('show');
    setTimeout(() => { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 250);
  };
  toast.appendChild(closeBtn);

  container.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.add('show');
  });

  const timer = setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 250);
  }, duration);

  toast.addEventListener('mouseenter', () => clearTimeout(timer));
}

if (typeof window !== 'undefined') {
  window.showToast = showToast;
  // Bezpieczne zastąpienie blokujących okienek dialogowych przeglądarki nienaruszającymi pracy toastami
  window.alert = function(msg) {
    if (!msg) return;
    const str = String(msg);
    const isErr = /błąd|error|niepoprawn|nie można|brak|nieprawidłow|failed/i.test(str);
    const isSucc = /pomyślnie|sukces|zapisano|skopiowano|utworzono|zmieniono|usunięto|przywrócono|opróżniono/i.test(str);
    const type = isErr ? 'error' : (isSucc ? 'success' : 'info');
    showToast(str, type);
  };
  window.confirm = function() {
    // Bezwzględna eliminacja blokowania interfejsu modalnym oknem potwierdzenia przeglądarki na górze ekranu
    return true;
  };
}

let currentCategory = 'kanban_board';
let currentSubcategory = '';
let navigationData = null;

// Shared States
let kanbanTasks = [];
let quickNotes = [];
let monitorIntervalId = null;

// Single-User Auth & Session State (6-Hour TTL)
const AUTH_TOKEN_KEY = 'knowops_auth_token';
const AUTH_EXPIRES_KEY = 'knowops_auth_expires';
let authSessionTimer = null;
let isAuthRequired = false;
let isWikiContentInitialized = false;

function getStoredToken() {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  const expires = parseInt(localStorage.getItem(AUTH_EXPIRES_KEY) || '0', 10);
  if (!token) return null;
  if (expires && Date.now() > expires) {
    clearStoredAuth();
    return null;
  }
  return token;
}

function setStoredAuth(token, sessionHours = 6) {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
  const expires = Date.now() + (sessionHours * 60 * 60 * 1000);
  localStorage.setItem(AUTH_EXPIRES_KEY, String(expires));
  scheduleSessionTimeout(expires);
}

function clearStoredAuth() {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_EXPIRES_KEY);
  if (authSessionTimer) {
    clearTimeout(authSessionTimer);
    authSessionTimer = null;
  }
}

function scheduleSessionTimeout(expiresAt) {
  if (authSessionTimer) clearTimeout(authSessionTimer);
  const remainingMs = Math.max(0, expiresAt - Date.now());
  authSessionTimer = setTimeout(() => {
    lockSession('Sesja wygasła. Wprowadź hasło dostępu.');
  }, remainingMs);
}

function showLockScreen(subtitle = 'Wprowadź hasło dostępu, aby odblokować bazę wiedzy.') {
  const overlay = document.getElementById('authLockOverlay');
  const subEl = document.getElementById('authLockSubtitle');
  const errEl = document.getElementById('authLockError');
  const pwdInput = document.getElementById('authPasswordInput');
  const btnLock = document.getElementById('btnHeaderLock');

  if (subEl) subEl.innerText = subtitle;
  if (errEl) {
    errEl.innerText = '';
    errEl.style.display = 'none';
  }
  if (pwdInput) {
    pwdInput.value = '';
  }
  if (btnLock) {
    btnLock.style.display = 'none';
  }
  if (overlay) {
    overlay.style.display = 'flex';
    setTimeout(() => {
      if (pwdInput) pwdInput.focus();
    }, 50);
  }
}

function hideLockScreen() {
  const overlay = document.getElementById('authLockOverlay');
  const btnLock = document.getElementById('btnHeaderLock');
  if (overlay) overlay.style.display = 'none';
  if (btnLock && isAuthRequired) btnLock.style.display = 'inline-flex';
}

async function lockSession(reason = 'Panel zablokowany.') {
  clearStoredAuth();
  showLockScreen(reason);
}

async function manualLockSession() {
  const token = getStoredToken();
  if (token) {
    try {
      await originalFetch('/api/logout', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
    } catch {}
  }
  lockSession('Panel został pomyślnie zablokowany.');
}
window.manualLockSession = manualLockSession;

async function handleAuthSubmit(e) {
  if (e) e.preventDefault();
  const pwdInput = document.getElementById('authPasswordInput');
  const errEl = document.getElementById('authLockError');
  const submitBtn = document.getElementById('authSubmitBtn');
  const password = pwdInput ? pwdInput.value : '';

  if (!password) {
    if (errEl) {
      errEl.innerText = 'Wprowadź hasło dostępu.';
      errEl.style.display = 'block';
    }
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerText = 'Weryfikacja...';
  }
  if (errEl) {
    errEl.style.display = 'none';
  }

  try {
    const res = await originalFetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    const data = await res.json();
    if (res.status === 200 && data.success && data.token) {
      setStoredAuth(data.token, data.sessionHours || 6);
      hideLockScreen();
      await initializeWikiContent();
    } else if (res.status === 429) {
      if (errEl) {
        errEl.innerText = data.error || 'Zbyt wiele nieudanych prób logowania. Odczekaj minutę.';
        errEl.style.display = 'block';
      }
    } else {
      if (errEl) {
        errEl.innerText = data.error || 'Nieprawidłowe hasło administratora.';
        errEl.style.display = 'block';
      }
      if (pwdInput) {
        pwdInput.value = '';
        pwdInput.focus();
      }
    }
  } catch (err) {
    if (errEl) {
      errEl.innerText = 'Błąd połączenia z serwerem: ' + err.message;
      errEl.style.display = 'block';
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerText = 'Odblokuj panel';
    }
  }
}
window.handleAuthSubmit = handleAuthSubmit;

// Global Fetch Wrapper injecting Bearer Token and handling 401
const originalFetch = window.fetch;
window.fetch = async function(url, options = {}) {
  const opts = { ...options };
  opts.headers = opts.headers ? new Headers(opts.headers) : new Headers();

  const token = getStoredToken();
  if (token && !opts.headers.has('Authorization')) {
    opts.headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await originalFetch(url, opts);

  if (res.status === 401 && isAuthRequired) {
    const isLoginEndpoint = typeof url === 'string' && url.includes('/api/login');
    if (!isLoginEndpoint) {
      clearStoredAuth();
      showLockScreen('Sesja wygasła. Wprowadź hasło dostępu.');
    }
  }

  return res;
};

async function initializeWikiContent() {
  if (isWikiContentInitialized) return;
  isWikiContentInitialized = true;
  ensureEditorToolbarTagsButton();
  if (typeof window.initDocTabs === 'function') {
    window.initDocTabs();
  }
  await loadNavigation();
  await handleHashNavigation();
  await loadRightSidebarKanban();
  if (typeof window.initRightSidebarTabState === 'function') {
    await window.initRightSidebarTabState();
  }
  if (typeof window.initScratchpad === 'function') {
    await window.initScratchpad();
  }
  if (typeof window.initSidebarCollapseState === 'function') {
    window.initSidebarCollapseState();
  }
  if (typeof window.updateUnifiedHeaderHeight === 'function') {
    window.updateUnifiedHeaderHeight();
  }
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

window.addEventListener('resize', () => {
  if (typeof window.updateUnifiedHeaderHeight === 'function') window.updateUnifiedHeaderHeight();
});
document.addEventListener('DOMContentLoaded', async () => {
  // Weryfikacja stanu autoryzacji z serwera
  try {
    const authRes = await originalFetch('/api/check-auth?t=' + Date.now());
    const authData = await authRes.json();
    isAuthRequired = Boolean(authData.authRequired);

    if (isAuthRequired) {
      const token = getStoredToken();
      if (!token) {
        showLockScreen('Wprowadź hasło dostępu, aby odblokować bazę wiedzy.');
      } else {
        const verifyRes = await originalFetch('/api/check-auth', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const verifyData = await verifyRes.json();
        if (verifyData.authenticated) {
          hideLockScreen();
          const expires = parseInt(localStorage.getItem(AUTH_EXPIRES_KEY) || '0', 10);
          if (expires) scheduleSessionTimeout(expires);
          await initializeWikiContent();
        } else {
          clearStoredAuth();
          showLockScreen('Sesja wygasła. Wprowadź hasło dostępu.');
        }
      }
    } else {
      hideLockScreen();
      await initializeWikiContent();
    }
  } catch (err) {
    console.error('[KnowOps Auth] Błąd weryfikacji autoryzacji:', err);
    await initializeWikiContent();
  }

  // Obsługa globalnej wyszukiwarki
  const searchInput = document.getElementById('globalSearchInput');
  if (searchInput) {
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const query = searchInput.value.trim();
        triggerGlobalSearch(query);
      }
    });
  }

  // Zamknięcie otwartych okien modalnych klawiszem Esc, skrót Alt+N dla brudnopisu, Alt+D dla Split View oraz Ctrl+L dla blokady
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const overlays = document.querySelectorAll('.custom-modal-overlay');
      overlays.forEach(modal => { modal.style.display = 'none'; });
      if (typeof window.closeScratchpad === 'function') {
        window.closeScratchpad();
      }
    }
    if (e.altKey && (e.key === 'n' || e.key === 'N' || e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      if (typeof window.toggleScratchpad === 'function') {
        window.toggleScratchpad();
      }
    }
    if (e.altKey && (e.key === 't' || e.key === 'T')) {
      e.preventDefault();
      if (typeof window.addCurrentPageToTabs === 'function') {
        window.addCurrentPageToTabs();
      }
    }
    if (e.altKey && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      if (typeof window.toggleSplitView === 'function') {
        window.toggleSplitView();
      }
    }
    if (e.altKey && (e.key === 'b' || e.key === 'B')) {
      e.preventDefault();
      if (typeof window.toggleLeftSidebar === 'function') {
        window.toggleLeftSidebar();
      }
    }
    if (e.altKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (typeof window.toggleRightSidebar === 'function') {
        window.toggleRightSidebar();
      }
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      const searchInput = document.getElementById('globalSearchInput');
      if (searchInput) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
    }
    if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) {
      if (isAuthRequired && (!document.getElementById('authLockOverlay') || document.getElementById('authLockOverlay').style.display !== 'flex')) {
        e.preventDefault();
        manualLockSession();
      }
    }
  });

  function extractTargetRoute(el) {
    if (!el) return null;
    const anchor = el.closest('a');
    if (anchor && anchor.getAttribute('href')) {
      const href = anchor.getAttribute('href');
      if (href.startsWith('#/')) return decodeURIComponent(href.replace(/^#\/?/, '')).trim();
      if (href.startsWith('#')) return decodeURIComponent(href.replace(/^#/, '')).trim();
    }
    const topicItem = el.closest('.topic-item');
    if (topicItem) {
      const childA = topicItem.querySelector('a[href^="#/"]');
      if (childA) return decodeURIComponent(childA.getAttribute('href').replace(/^#\/?/, '')).trim();
    }
    if (el.dataset && el.dataset.relPath) return el.dataset.relPath.trim();
    return null;
  }

  // Otwieranie odnośników w nowej zakładce aplikacji przy kliknięciu kółkiem myszy (scroll / ŚPM)
  document.addEventListener('auxclick', (e) => {
    if (e.button === 1) {
      if (e.target.closest('.doc-tab') || e.target.closest('.doc-tabs-bar')) return;
      const route = extractTargetRoute(e.target);
      if (route) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof window.openDocTabAndSwitch === 'function') {
          window.openDocTabAndSwitch(route);
        }
      }
    }
  });

  // Otwieranie w zakładce (Ctrl+LPM) lub otwarcie w kolumnie obok (Alt+LPM)
  document.addEventListener('click', (e) => {
    if (e.altKey && e.button === 0) {
      if (e.target.closest('.doc-tab') || e.target.closest('.doc-tabs-bar')) return;
      if (e.target.closest('.header') || e.target.closest('.top-dropdown-menu') || e.target.closest('.topic-group-header') || e.target.closest('#currentDeptToolbar')) return;
      const route = extractTargetRoute(e.target);
      if (route && route.toLowerCase().endsWith('.md')) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof window.openSplitView === 'function') {
          window.openSplitView(route);
        }
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.target.closest('.doc-tab') || e.target.closest('.doc-tabs-bar')) return;
      const route = extractTargetRoute(e.target);
      if (route) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof window.openDocTabAndSwitch === 'function') {
          window.openDocTabAndSwitch(route);
        }
      }
    }
  }, true);

  window.addEventListener('hashchange', async () => {
    if (isAuthRequired && !getStoredToken()) {
      showLockScreen();
      return;
    }
    await handleHashNavigation();
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') {
      if (isAuthRequired && !getStoredToken()) {
        showLockScreen();
        return;
      }
      await loadNavigation();
      if (typeof renderSidebar === 'function') {
        await renderSidebar();
      }
    }
  });
});

async function loadNavigation() {
  try {
    let data = null;
    try {
      const apiRes = await fetch('/api/navigation?t=' + Date.now());
      if (apiRes.ok) {
        data = await apiRes.json();
      }
    } catch (e) {
      console.warn('[loadNavigation] Błąd pobierania z /api/navigation:', e);
    }



    if (data) {
      navigationData = data;
      renderTopCategories(data.categories || []);
      renderSidebarTagCloud(data.allTags || []);
    }
  } catch (err) {
    console.error('Błąd ładowania nawigacji:', err);
  }
}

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

/* ===== SILNIK WIDOKU DZIELONEGO (SPLIT VIEW / DUAL COLUMN) ===== */
window.isSplitViewActive = false;
window.secondaryArticlePath = null;

function renderSecondaryPicker() {
  const contentArea = document.getElementById('secondaryArticleContentArea');
  const breadcrumbArea = document.getElementById('secondaryBreadcrumbArea');
  if (breadcrumbArea) {
    breadcrumbArea.innerHTML = `<span style="color:var(--sw-gold); font-weight:700;">Widok Podzielony</span> - Wybierz dokument pomocniczy`;
  }
  if (!contentArea) return;

  const currentPath = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).trim() || 'kanban';
  const allTabs = [...openDocTabs];
  if (browsingTab && !allTabs.some(t => t.path === browsingTab.path)) {
    allTabs.unshift(browsingTab);
  }
  const tabs = allTabs.filter(t => t.path !== currentPath);
  let tabsHtml = '';
  if (tabs.length > 0) {
    tabsHtml = `<div style="margin-bottom:16px; min-width:0; overflow:hidden;">
      <div style="font-size:0.75rem; color:#a1a1aa; margin-bottom:8px; font-weight:600;">OTWARTE ZAKŁADKI:</div>
      <div style="display:flex; flex-direction:column; gap:6px; min-width:0;">
        ${tabs.map(t => `
          <button type="button" class="split-picker-tab-btn" onclick="window.loadSecondaryArticle('${escapeHtml(t.path)}')">
            <span class="split-picker-tab-title">${escapeHtml(t.title)}</span>
            <span class="split-picker-tab-path">${escapeHtml(t.path)}</span>
          </button>
        `).join('')}
      </div>
    </div>`;
  }

  contentArea.innerHTML = `
    <div style="padding:20px; background:#18181b; border:1px solid #27272a; border-radius:6px; margin-top:10px;">
      <h3 style="color:var(--sw-gold); margin-top:0; font-size:1.0rem;">DRUGA KOLUMNA DOKUMENTU</h3>
      <p style="font-size:0.8rem; color:#a1a1aa; line-height:1.5;">
        Możesz czytać dwa artykuły jednocześnie obok siebie. Wybierz stronę z powyższej listy zakładek lub kliknij odnośnik w lewym panelu z klawiszem <strong>Alt</strong>.
      </p>
      ${tabsHtml}
      <div style="font-size:0.75rem; color:#71717a; border-top:1px solid #27272a; padding-top:10px; margin-top:12px;">
        Wskazówka: Użyj skrótu <strong>Alt+D</strong>, aby szybko włączać lub wyłączać podział ekranu.
      </div>
    </div>
  `;
}

window.renderSecondaryPicker = renderSecondaryPicker;

window.openSplitView = async function(path) {
  const container = document.getElementById('splitViewContainer');
  const inner = document.getElementById('contentInnerContainer');
  const rightPane = document.getElementById('splitPaneRight');
  if (!container || !rightPane) return;

  window.isSplitViewActive = true;
  container.classList.add('split-active');
  if (inner) inner.classList.add('split-expanded');
  rightPane.style.display = 'flex';

  const splitBtns = document.querySelectorAll('.btn-split-toggle');
  splitBtns.forEach(btn => {
    btn.classList.add('active');
    btn.textContent = 'Zamknij Split';
  });

  if (path) {
    await window.loadSecondaryArticle(path);
  } else if (!window.secondaryArticlePath) {
    renderSecondaryPicker();
  }
};

window.closeSplitView = function() {
  const container = document.getElementById('splitViewContainer');
  const inner = document.getElementById('contentInnerContainer');
  const rightPane = document.getElementById('splitPaneRight');
  if (!container || !rightPane) return;

  window.isSplitViewActive = false;
  window.secondaryArticlePath = null;
  container.classList.remove('split-active');
  if (inner) inner.classList.remove('split-expanded');
  rightPane.style.display = 'none';

  const splitBtns = document.querySelectorAll('.btn-split-toggle');
  splitBtns.forEach(btn => {
    btn.classList.remove('active');
    btn.textContent = 'Podziel Ekran';
  });
};

window.toggleSplitView = function(path) {
  if (window.isSplitViewActive) {
    if (path && path !== window.secondaryArticlePath) {
      window.loadSecondaryArticle(path);
    } else {
      window.closeSplitView();
    }
  } else {
    window.openSplitView(path);
  }
};

window.loadSecondaryArticle = async function(articlePath) {
  articlePath = decodeURIComponent(articlePath || '').replace(/^#\/?/, '').trim();
  if (!articlePath) return;

  window.secondaryArticlePath = articlePath;
  const rightPane = document.getElementById('splitPaneRight');
  const contentArea = document.getElementById('secondaryArticleContentArea');
  const breadcrumbArea = document.getElementById('secondaryBreadcrumbArea');
  if (!contentArea) return;

  if (rightPane && rightPane.style.display === 'none') {
    window.openSplitView(articlePath);
    return;
  }

  if (breadcrumbArea) {
    breadcrumbArea.innerHTML = `<span style="color:var(--sw-gold); font-weight:700;">Podgląd obok:</span> ${escapeHtml(articlePath)}`;
  }
  contentArea.innerHTML = `<p style="padding:20px; color:#888;">Ładowanie dokumentu pomocniczego...</p>`;

  try {
    let markdownText = '';
    let renderedHtml = '';
    const apiRes = await fetch(`/api/get-page?relPath=${encodeURIComponent(articlePath)}&t=` + Date.now());
    if (apiRes.ok) {
      const apiData = await apiRes.json();
      markdownText = apiData.content || '';
      renderedHtml = apiData.renderedHtml || '';
    }


    if (!markdownText && !renderedHtml) {
      contentArea.innerHTML = `<p style="color:#ef4444; padding:20px;">Nie udało się załadować pliku: ${escapeHtml(articlePath)}</p>`;
      return;
    }

    contentArea.innerHTML = `<div class="markdown-body">${renderedHtml}</div>`;

    if (typeof renderMermaidDiagrams === 'function') {
      renderMermaidDiagrams(contentArea);
    }
    if (typeof addCopyButtons === 'function') {
      addCopyButtons(contentArea);
    }

  } catch (err) {
    contentArea.innerHTML = `<p style="color:#ef4444; padding:20px;">Błąd: ${escapeHtml(err.message)}</p>`;
  }
};

async function handleHashNavigation() {
  if (monitorIntervalId) {
    clearInterval(monitorIntervalId);
    monitorIntervalId = null;
  }
  const hash = decodeURIComponent(window.location.hash.replace('#/', ''));
  hideArticleActionBar();

  if (!hash || hash === 'kanban') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    await loadKanbanBoard();
    return;
  }
  if (hash === 'playbooks') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    await loadPlaybooks();
    return;
  }
  if (hash === 'notes') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    await loadQuickNotes();
    return;
  }
  if (hash === 'tool/passgen') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderPassphraseGenerator();
    return;
  }
  if (hash === 'tool/cidr') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderCidrCalculator();
    return;
  }
  if (hash === 'tool/raid') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderRaidCalculator();
    return;
  }
  if (hash === 'tool/monitor') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderServerMonitor();
    return;
  }
  if (hash === 'tool/cve') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderCveRadar();
    return;
  }
  if (hash === 'tool/rss') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderRssReader();
    return;
  }
  if (hash === 'tool/overtime') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderOvertimeModule();
    return;
  }
  if (hash === 'tool/mpk') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderMpkModule();
    return;
  }
  if (hash === 'tool/inventory') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderInventoryModule();
    return;
  }
  if (hash === 'tool/instrukcja') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderWikiInstruction();
    return;
  }
  if (hash === 'tool/admin') {
    selectCategory('kanban_board', '');
    renderDocTabs();
    renderAdminCenter();
    return;
  }

  // Handle category/subcategory link e.g. "01_Sciagi/06_Komendy_GNU_Linux"
  const parts = hash.split('/');
  if (navigationData) {
    const cat = navigationData.categories.find(c => c.id === parts[0]);
    if (cat) {
      if (parts.length === 2) {
        if (parts[1].endsWith('.md')) {
          selectCategory(cat.id, 'glowne');
          await loadArticle(hash);
          return;
        }
        const sub = cat.subcategories && cat.subcategories.find(s => s.id === parts[1]);
        if (sub && sub.files && sub.files.length > 0) {
          selectCategory(cat.id, sub.id);
          const directFile = sub.files.find(f => {
            const fileDir = f.relPath.substring(0, f.relPath.lastIndexOf('/'));
            return fileDir === sub.relPath;
          });
          const targetFile = directFile || sub.files[0];
          window.location.hash = '#/' + targetFile.relPath;
          return;
        }
      } else if (parts.length >= 3) {
        selectCategory(parts[0], parts[1]);
        await loadArticle(hash);
        return;
      }
    }
  }

  await loadArticle(hash);
}


function renderMermaidDiagrams(container = null) {
  if (typeof mermaid === 'undefined') return;

  if (!window._mermaidInitialized) {
    try {
      mermaid.initialize({
        startOnLoad: false,
        theme: 'dark',
        themeVariables: {
          darkMode: true,
          background: '#0d0d0e',
          mainBkg: '#18181b',
          nodeBorder: '#3b82f6',
          lineColor: '#eab308',
          textColor: '#f4f4f5',
          primaryColor: '#1e3a8a',
          primaryTextColor: '#f4f4f5',
          primaryBorderColor: '#3b82f6',
          secondaryColor: '#27272a',
          tertiaryColor: '#18181b',
          fontFamily: 'Inter, system-ui, sans-serif'
        },
        securityLevel: 'loose'
      });
      window._mermaidInitialized = true;
    } catch (e) {
      console.warn('[Mermaid Init Warning]', e);
    }
  }

  const target = container || document;
  const mermaidBlocks = target.querySelectorAll('pre code.language-mermaid, pre code.lang-mermaid, div.mermaid, pre.mermaid, code.language-mermaid');

  if (mermaidBlocks.length === 0) return;

  mermaidBlocks.forEach((block, index) => {
    let rawCode = block.innerText || block.textContent;
    rawCode = rawCode.trim();

    let parentEl = block;
    if (block.tagName.toLowerCase() === 'code' && block.parentElement && block.parentElement.tagName.toLowerCase() === 'pre') {
      parentEl = block.parentElement;
    }

    const div = document.createElement('div');
    div.className = 'mermaid';
    div.id = 'mermaid-id-' + Date.now() + '-' + Math.floor(Math.random() * 1000) + '-' + index;
    div.textContent = rawCode;

    if (parentEl && parentEl.parentNode) {
      parentEl.parentNode.replaceChild(div, parentEl);
    }
  });

  setTimeout(() => {
    try {
      if (typeof mermaid.run === 'function') {
        mermaid.run({ querySelector: '.mermaid' });
      } else if (typeof mermaid.init === 'function') {
        mermaid.init(undefined, target.querySelectorAll('.mermaid'));
      }
    } catch (e) {
      console.warn('[Wiki API Mermaid Render Error]', e);
    }
  }, 50);
}

function addCopyButtons(container = null) {
  const target = container || document.getElementById('articleContentArea');
  if (!target) return;

  const preBlocks = target.querySelectorAll('pre');
  preBlocks.forEach((pre) => {
    if (pre.classList.contains('mermaid') || pre.closest('.mermaid')) return;

    pre.style.position = 'relative';

    // Syntax Highlighting przez highlight.js [dodane: punkt 8]
    if (typeof hljs !== 'undefined') {
      const codeEl = pre.querySelector('code');
      if (codeEl && !codeEl.dataset.highlighted) {
        hljs.highlightElement(codeEl);
      }
    }

    // Dodanie przycisku kopiowania, jeśli jeszcze nie istnieje
    if (!pre.querySelector('.copy-code-btn')) {
      const btn = document.createElement('button');
      btn.className = 'copy-code-btn';
      btn.textContent = 'Kopiuj';
      btn.type = 'button';

      btn.addEventListener('click', async () => {
        const code = pre.querySelector('code');
        let rawText = '';
        if (code) {
          rawText = code.textContent || '';
        } else {
          const clone = pre.cloneNode(true);
          clone.querySelectorAll('.copy-code-btn, .btn-code-collapse').forEach(el => el.remove());
          rawText = clone.textContent || '';
        }
        const textToCopy = (rawText || '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"');

        try {
          await navigator.clipboard.writeText(textToCopy);

          // Usuniecie podswietlenia z poprzedniego bloku i podswietlenie aktualnego
          document.querySelectorAll('pre.code-block-last-copied').forEach(el => {
            el.classList.remove('code-block-last-copied');
          });
          pre.classList.add('code-block-last-copied');

          btn.textContent = 'Skopiowano!';
          btn.classList.add('copied');
          setTimeout(() => {
            btn.textContent = 'Kopiuj';
            btn.classList.remove('copied');
          }, 1500);
        } catch (err) {
          console.warn('Blad kopiowania:', err);
          btn.textContent = 'Blad';
        }
      });

      pre.appendChild(btn);
    }

    // Wariant 1: Automatyczne zwijanie dlugich blokow kodu (od 16 linii wzwyz)
    const codeEl = pre.querySelector('code');
    let rawContent = '';
    if (codeEl) {
      rawContent = codeEl.textContent || '';
    } else {
      const clone = pre.cloneNode(true);
      clone.querySelectorAll('.copy-code-btn, .btn-code-collapse').forEach(el => el.remove());
      rawContent = clone.textContent || '';
    }
    const lines = rawContent.trim().split('\n');
    const lineCount = lines.length;

    if (lineCount >= 16 && !pre.querySelector('.btn-code-collapse')) {
      pre.classList.add('code-block-collapsible', 'code-block-collapsed');

      const collapseBtn = document.createElement('button');
      collapseBtn.className = 'btn-code-collapse';
      collapseBtn.type = 'button';
      collapseBtn.textContent = `Rozwiń kod (${lineCount} linii)`;
      collapseBtn.title = `Kliknij, aby rozwinąć kod (${lineCount} linii)`;

      collapseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isCollapsed = pre.classList.contains('code-block-collapsed');
        if (isCollapsed) {
          pre.classList.remove('code-block-collapsed');
          pre.classList.add('code-block-expanded');
          collapseBtn.textContent = 'Zwiń kod';
          collapseBtn.title = 'Kliknij, aby zwinąć kod';
        } else {
          pre.classList.remove('code-block-expanded');
          pre.classList.add('code-block-collapsed');
          collapseBtn.textContent = `Rozwiń kod (${lineCount} linii)`;
          collapseBtn.title = `Kliknij, aby rozwinąć kod (${lineCount} linii)`;
          const rect = pre.getBoundingClientRect();
          if (rect.top < 80) {
            pre.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }
      });

      pre.appendChild(collapseBtn);
    }
  });

  if (typeof window.setupInlineCodeCopy === 'function') {
    window.setupInlineCodeCopy(target);
  }
  if (typeof window.updateUnifiedHeaderHeight === 'function') {
    window.updateUnifiedHeaderHeight();
  }
}

// Usunięcie nagłówka YAML frontmatter przed parsowaniem i kopiowaniem
function stripMarkdownFrontmatter(text) {
  if (!text || typeof text !== 'string') return '';
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  if (trimmed.startsWith('---')) {
    const secondDash = trimmed.indexOf('---', 3);
    if (secondDash !== -1) {
      return trimmed.substring(secondDash + 3).replace(/^(\r?\n)+/, '');
    }
  }
  return text;
}
window.stripMarkdownFrontmatter = stripMarkdownFrontmatter;

// Load Article with robust fallback
let currentArticlePath = '';

async function loadArticle(articlePath) {
  articlePath = decodeURIComponent(articlePath).replace(/^#\/?/, "");
  currentArticlePath = articlePath;
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  const mainContent = document.querySelector('.main-content');
  if (mainContent) {
    mainContent.scrollTop = 0;
  }

  try {
    let markdownText = '';
    let renderedHtml = '';
    
    window.currentMtime = '';
    try {
      const apiRes = await fetch(`/api/get-page?relPath=${encodeURIComponent(articlePath)}&t=` + Date.now());
      if (apiRes.ok) {
        const apiData = await apiRes.json();
        markdownText = apiData.content || '';
        renderedHtml = apiData.renderedHtml || '';
        if (apiData.mtime) {
          window.currentMtime = new Date(apiData.mtime).toLocaleString('pl-PL');
        }
        if (apiData.status) {
          window.currentArticleStatus = apiData.status;
        }
      }
    } catch (e) {
      console.warn('[loadArticle] Nie udało się pobrać metadanych z API:', e);
    }



    if (markdownText === null || typeof markdownText === "undefined") {
      throw new Error(`Plik ${articlePath} nie został odnaleziony na serwerze.`);
    }

    window.currentArticleMarkdown = markdownText;

    const pathParts = articlePath.split('/');
    if (breadcrumbArea) {
      const bCrumbText = pathParts.map(p => p.replace('.md', '').replace(/_/g, ' ')).join(' &gt; ');
      breadcrumbArea.innerHTML = bCrumbText;
    }

    function extractStatusFromMarkdown(md, fallback = 'untested') {
      if (!md || !md.startsWith('---')) return fallback;
      const secondDash = md.indexOf('---', 3);
      if (secondDash === -1) return fallback;
      const fm = md.substring(3, secondDash);
      const m = fm.match(/status:\s*['"]?([a-zA-Z_-]+)['"]?/i);
      if (m && m[1]) {
        const val = m[1].trim().toLowerCase();
        if (val === 'tested' || val === 'przetestowane') return 'tested';
        if (val === 'partial' || val === 'czesciowo' || val === 'częściowo') return 'partial';
        if (val === 'untested' || val === 'nieprzetestowane') return 'untested';
      }
      return fallback;
    }

    const docStatus = window.currentArticleStatus || extractStatusFromMarkdown(markdownText, 'untested');
    window.currentArticleStatus = docStatus;

    const statusBadgeLabels = {
      'tested': 'STATUS: PRZETESTOWANE',
      'partial': 'STATUS: CZĘŚCIOWO',
      'untested': 'STATUS: NIEPRZETESTOWANE'
    };
    const currentStatusText = statusBadgeLabels[docStatus] || 'STATUS: NIEPRZETESTOWANE';

    const actionBar = document.getElementById('articleActionBar');
    if (actionBar) {
      actionBar.style.display = 'none';
      actionBar.innerHTML = '';
    }

    function findNavFile(rel) {
      if (!navigationData || !navigationData.categories) return null;
      function search(items) {
        for (const it of items) {
          if (it.type === 'file' && it.relPath === rel) return it;
          if (it.type === 'directory' && it.items) {
            const f = search(it.items);
            if (f) return f;
          }
        }
        return null;
      }
      for (const cat of navigationData.categories) {
        for (const sub of (cat.subcategories || [])) {
          if (sub.items) {
            const f = search(sub.items);
            if (f) return f;
          }
          if (sub.files) {
            const f = sub.files.find(file => file.relPath === rel);
            if (f) return f;
          }
        }
      }
      return null;
    }

    const navFile = findNavFile(articlePath);
    let tagsHtml = '';
    if (navFile && Array.isArray(navFile.tags) && navFile.tags.length > 0) {
      tagsHtml = `<div class="article-tags-bar">` +
        navFile.tags.map(t => `<span class="tag-pill" onclick="window.filterByTag('${escapeHtml(t)}')">#${escapeHtml(t)}</span>`).join('') +
        `</div>`;
    }

    contentArea.innerHTML = tagsHtml + `<div class="markdown-body">${renderedHtml}</div>`;
    if (typeof window.attachArticleFloatingToc === "function") {
      window.attachArticleFloatingToc(contentArea);
    }
    renderMermaidDiagrams();
    addCopyButtons();

    let resolvedDocTitle = (navFile && navFile.title) ? navFile.title : null;
    if (!resolvedDocTitle && markdownText) {
      const h1Match = markdownText.match(/^#\s+(.+)$/m);
      if (h1Match) {
        resolvedDocTitle = h1Match[1].replace(/[*_`]/g, '').trim();
      }
    }
    if (!resolvedDocTitle) {
      resolvedDocTitle = getDocTabTitleForPath(articlePath);
    }
    const existingTab = openDocTabs.find(t => t.path === articlePath);
    if (existingTab && resolvedDocTitle && existingTab.title !== resolvedDocTitle) {
      existingTab.title = resolvedDocTitle;
      saveDocTabsToStorage();
    }
    if (browsingTab && browsingTab.path === articlePath && resolvedDocTitle && browsingTab.title !== resolvedDocTitle) {
      browsingTab.title = resolvedDocTitle;
      saveBrowsingTabToStorage();
    }
    if (typeof renderDocTabs === 'function') {
      renderDocTabs();
    }

  } catch (err) {
    hideArticleActionBar();
    if (typeof renderDocTabs === 'function') {
      renderDocTabs();
    }
    contentArea.innerHTML = `<div class="markdown-body">
      <h2>Błąd ładowania artykułu</h2>
      <p style="color:#ef4444;">Nie udało się załadować pliku: ${articlePath} (${err.message})</p>
    </div>`;
  }
}

window.copyCurrentArticleMarkdown = async function(btn) {
  try {
    let text = window.currentArticleMarkdown || '';
    if (!text) {
      const contentEl = document.querySelector('#articleContentArea .markdown-body');
      if (contentEl) text = contentEl.innerText || '';
    }
    text = stripMarkdownFrontmatter(text);
    if (!text) {
      if (btn) btn.textContent = 'Brak treści';
      return;
    }
    await navigator.clipboard.writeText(text);
    if (btn) {
      const originalText = btn.textContent;
      btn.textContent = 'SKOPIOWANO!';
      btn.style.borderColor = '#22c55e';
      btn.style.color = '#86efac';
      setTimeout(() => {
        btn.textContent = originalText;
        btn.style.borderColor = '#3f3f46';
        btn.style.color = '#ffffff';
      }, 1500);
    }
  } catch (err) {
    console.warn('Błąd kopiowania artykułu:', err);
    if (btn) {
      btn.textContent = 'BŁĄD';
      setTimeout(() => {
        btn.textContent = 'KOPIUJ';
      }, 1500);
    }
  }
};

window.toggleStatusDropdown = function(event) {
  if (event) event.stopPropagation();
  const dd = document.getElementById('articleStatusDropdown');
  if (dd) {
    dd.style.display = (dd.style.display === 'none' || !dd.style.display) ? 'flex' : 'none';
  }
};

document.addEventListener('click', (e) => {
  const dd = document.getElementById('articleStatusDropdown');
  if (dd && dd.style.display !== 'none') {
    if (!e.target.closest('.article-status-container')) {
      dd.style.display = 'none';
    }
  }
});

window.setArticleVerificationStatus = async function(newStatus) {
  if (!currentArticlePath) return;
  const dropdown = document.getElementById('articleStatusDropdown');
  if (dropdown) dropdown.style.display = 'none';

  try {
    const res = await fetch('/api/set-article-status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ relPath: currentArticlePath, status: newStatus })
    });

    if (!res.ok) {
      const err = await res.json();
      alert('Błąd podczas zapisywania statusu: ' + (err.error || res.statusText));
      return;
    }

    window.currentArticleStatus = newStatus;

    // Aktualizacja badge w nagłówku artykułu
    const badge = document.getElementById('btnArticleStatusBadge');
    const label = document.getElementById('articleStatusLabel');
    if (badge && label) {
      badge.className = `btn-status-badge status-${newStatus}`;
      const statusTexts = {
        'tested': 'STATUS: PRZETESTOWANE',
        'partial': 'STATUS: CZĘŚCIOWO',
        'untested': 'STATUS: NIEPRZETESTOWANE'
      };
      label.innerText = statusTexts[newStatus] || 'STATUS: NIEPRZETESTOWANE';
    }

    // Zaktualizuj zaznaczenie w menu dropdown
    const dropItems = document.querySelectorAll('#articleStatusDropdown .status-dropdown-item');
    dropItems.forEach(di => di.classList.remove('selected'));
    const matchingDi = document.querySelector(`#articleStatusDropdown .status-dropdown-item[onclick*="${newStatus}"]`);
    if (matchingDi) matchingDi.classList.add('selected');

    // Aktualizacja kropki w drzewie bocznym oraz w doku
    const dots = document.querySelectorAll(`li.topic-item[data-rel="${CSS.escape(currentArticlePath)}"] .status-dot, li.topic-item a[href="#/${CSS.escape(currentArticlePath)}"] .status-dot`);
    dots.forEach(dot => {
      dot.className = `status-dot status-${newStatus}`;
      const statusTitle = newStatus === 'tested' ? 'Przetestowane' : (newStatus === 'partial' ? 'Testowane częściowo' : 'Nieprzetestowane');
      dot.setAttribute('title', 'Status: ' + statusTitle);
    });

    // Zaktualizuj stan w navigationData w pamięci klienta
    if (navigationData && navigationData.categories) {
      function updateStatus(items) {
        for (const it of items) {
          if (it.type === 'file' && it.relPath === currentArticlePath) {
            it.status = newStatus;
          }
          if (it.type === 'directory' && it.items) {
            updateStatus(it.items);
          }
        }
      }
      for (const cat of navigationData.categories) {
        for (const sub of (cat.subcategories || [])) {
          if (sub.items) updateStatus(sub.items);
          if (sub.files) {
            for (const f of sub.files) {
              if (f.relPath === currentArticlePath) f.status = newStatus;
            }
          }
        }
      }
    }

  } catch (err) {
    alert('Błąd sieci podczas aktualizacji statusu: ' + err.message);
  }
};

window.exportArticleOfflineHtml = async function() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (!contentArea) return;

  const docTitle = document.title.replace(' - KnowOps Wiki', '').trim() || 'dokument';
  const breadcrumbText = breadcrumbArea ? breadcrumbArea.innerText : '';

  const clone = contentArea.cloneNode(true);
  const actionHeader = clone.querySelector('.article-action-header');
  if (actionHeader) actionHeader.remove();

  const images = clone.querySelectorAll('img');
  for (const img of images) {
    const src = img.getAttribute('src');
    if (src && !src.startsWith('data:')) {
      try {
        const response = await fetch(src);
        if (response.ok) {
          const blob = await response.blob();
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          img.setAttribute('src', dataUrl);
        }
      } catch (err) {
        console.warn(`[Offline Export] Nie udało się przekonwertować grafiki ${src}:`, err);
      }
    }
  }

  const inlineStyles = `
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #0c0c0e; color: #d4d4d8; padding: 24px; line-height: 1.6; max-width: 960px; margin: 0 auto; }
    h1, h2, h3, h4 { color: #ffffff; margin-top: 1.4em; margin-bottom: 0.6em; }
    h1 { border-bottom: 2px solid #27272a; padding-bottom: 6px; font-size: 1.8rem; }
    h2 { border-bottom: 1px solid #27272a; padding-bottom: 4px; font-size: 1.4rem; color: #facc15; }
    a { color: #60a5fa; text-decoration: none; }
    a:hover { text-decoration: underline; }
    code { background: #18181b; border: 1px solid #27272a; padding: 2px 5px; border-radius: 4px; font-family: monospace; font-size: 0.88em; color: #facc15; }
    pre { background: #18181b; border: 1px solid #27272a; padding: 14px; border-radius: 6px; overflow-x: auto; }
    pre code { background: none; border: none; padding: 0; color: #e4e4e7; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 0.88rem; }
    th, td { border: 1px solid #27272a; padding: 8px 12px; text-align: left; }
    th { background: #18181b; color: #ffffff; }
    img { max-width: 100%; height: auto; border-radius: 4px; margin: 10px 0; border: 1px solid #27272a; }
    blockquote { border-left: 4px solid #3f3f46; padding-left: 14px; color: #a1a1aa; margin: 12px 0; }
    .breadcrumb { font-size: 0.78rem; color: #71717a; margin-bottom: 16px; border-bottom: 1px solid #222; padding-bottom: 6px; }
    .tag-pill { display: inline-block; background: #1e293b; color: #60a5fa; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; margin-right: 6px; }
    .callout { margin: 14px 0; padding: 12px 16px; border-radius: 6px; border-left: 4px solid #3b82f6; background: rgba(24, 24, 27, 0.7); }
    .callout-header { font-size: 0.75rem; font-weight: 800; text-transform: uppercase; margin-bottom: 6px; letter-spacing: 0.5px; }
    .callout-note { border-left-color: #3b82f6; background: rgba(59, 130, 246, 0.08); } .callout-note .callout-header { color: #60a5fa; }
    .callout-tip { border-left-color: #10b981; background: rgba(16, 185, 129, 0.08); } .callout-tip .callout-header { color: #34d399; }
    .callout-important { border-left-color: #8b5cf6; background: rgba(139, 92, 246, 0.08); } .callout-important .callout-header { color: #a78bfa; }
    .callout-warning { border-left-color: #f59e0b; background: rgba(245, 158, 11, 0.08); } .callout-warning .callout-header { color: #fbbf24; }
    .callout-caution { border-left-color: #ef4444; background: rgba(239, 68, 68, 0.08); } .callout-caution .callout-header { color: #f87171; }
    .export-footer { margin-top: 36px; padding-top: 14px; border-top: 1px solid #27272a; font-size: 0.72rem; color: #71717a; text-align: center; }
  `;

  const fullHtml = `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(docTitle)} - KnowOps Wiki Offline</title>
  <style>${inlineStyles}</style>
</head>
<body>
  <div class="breadcrumb">${escapeHtml(breadcrumbText)}</div>
  <div class="article-content">
    ${clone.innerHTML}
  </div>
  <div class="export-footer">
    Dokument wyeksportowany z KnowOps Wiki w dniu ${new Date().toLocaleString('pl-PL')} w trybie autonomicznym (Offline / Base64).
  </div>
</body>
</html>`;

  const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
  const downloadUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeFilename = docTitle.replace(/[<>:"/\\|?*]/g, '_').trim() + '_offline.html';
  a.href = downloadUrl;
  a.download = safeFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 2000);
};

// ================= KANBAN & NOTES MODULES ================= //

async function loadKanbanBoard() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');

  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Tablica Kanban';

  try {
    const kanbanRes = await fetch('/api/kanban?t=' + Date.now());

    if (kanbanRes.ok) {
      const data = await kanbanRes.json();
      kanbanTasks = data.tasks || [];
    }

    // Automatyczna migracja zadan todo do in_progress
    let hasMigrated = false;
    for (const t of kanbanTasks) {
      if (t.status === 'todo') {
        t.status = 'in_progress';
        hasMigrated = true;
      }
    }
    if (hasMigrated) {
      await saveKanbanTasks();
    }

    const archivedCount = kanbanTasks.filter(t => t.archived || t.status === 'done').length;

    let html = `<div class="kanban-wrapper">
      <div class="tool-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <h2 style="margin:0;">TABLICA ZADAŃ SYSTEMOWYCH KANBAN</h2>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <button class="btn-action" onclick="openAddTaskModal()">+ Nowe Zadanie</button>
          <button class="btn-action btn-archive" onclick="openArchiveModal()">Archiwum Zadań (${archivedCount})</button>
        </div>
      </div>

      <div class="kanban-grid">
        <div class="kanban-col" id="col-in_progress">
          <div class="col-title col-progress-title">ZADANIA W TRAKCIE REALIZACJI</div>
          <div class="task-cards-container" id="cards-in_progress"></div>
        </div>
      </div>
    </div>`;

    contentArea.innerHTML = html;
    renderKanbanCards();
    await loadRightSidebarKanban();

  } catch (err) {
    contentArea.innerHTML = `<p style="color:#ef4444;">Błąd ładowania tablicy: ${escapeHtml(err.message)}</p>`;
  }
}

let modalDraftSubtasks = [];
let editingTaskId = null;

function renderKanbanCards() {
  const statuses = ['in_progress'];
  statuses.forEach(status => {
    const container = document.getElementById(`cards-${status}`);
    if (!container) return;

    const filtered = kanbanTasks.filter(t => t.status === status && !t.archived);
    const prioWeights = { high: 3, medium: 2, low: 1 };
    filtered.sort((a, b) => {
      const hasOrderA = typeof a.sidebarOrder === 'number';
      const hasOrderB = typeof b.sidebarOrder === 'number';
      if (hasOrderA && hasOrderB) return a.sidebarOrder - b.sidebarOrder;
      if (hasOrderA) return -1;
      if (hasOrderB) return 1;

      const aTotal = (a.subtasks || []).length;
      const aDone = (a.subtasks || []).filter(s => s.done).length;
      const aFinished = aTotal > 0 && aDone === aTotal;

      const bTotal = (b.subtasks || []).length;
      const bDone = (b.subtasks || []).filter(s => s.done).length;
      const bFinished = bTotal > 0 && bDone === bTotal;

      if (aFinished !== bFinished) return aFinished ? 1 : -1;
      return (prioWeights[b.priority || 'medium'] || 2) - (prioWeights[a.priority || 'medium'] || 2);
    });
    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-card">Brak zadań w tej kolumnie</div>`;
      return;
    }

    let cardsHtml = '';
    for (const t of filtered) {
      const priorityClass = `prio-${t.priority || 'medium'}`;
      const subtasks = t.subtasks || [];
      const totalSub = subtasks.length;
      const doneSub = subtasks.filter(s => s.done).length;
      const progressPercent = totalSub > 0 ? Math.round((doneSub / totalSub) * 100) : 0;

      const safeId = escapeHtml(t.id);
      const quickSubtaskHtml = `
        <div class="card-quick-subtask">
          <input type="text" id="quickSubtaskInput_${safeId}" placeholder="+ Dodaj podzadanie..." class="quick-subtask-input" onkeydown="if(event.key==='Enter'){ event.preventDefault(); window.addQuickSubtask('${safeId}'); }">
          <button class="btn-quick-subtask" onclick="window.addQuickSubtask('${safeId}')" title="Dodaj podzadanie">+</button>
        </div>
      `;

      let subtasksHtml = '';
      if (totalSub > 0) {
        const sortedSubtasks = [...subtasks].sort((a, b) => {
          if (a.done === b.done) return 0;
          return a.done ? 1 : -1;
        });

        subtasksHtml = `<div class="subtasks-container">
          <div class="subtasks-header">
            <span>Podzadania (${doneSub}/${totalSub})</span>
            <span>${progressPercent}%</span>
          </div>
          <div class="subtask-progress-bar">
            <div class="subtask-progress-fill" style="width: ${progressPercent}%;"></div>
          </div>
          ${sortedSubtasks.map(s => {
            const safeSubTitle = escapeHtml(s.title);
            const safeTaskId = escapeHtml(t.id);
            const safeSubId = escapeHtml(s.id);
            const completedAtHtml = s.done && s.completedAt 
              ? `<span class="subtask-completed-at" title="Ukończono: ${escapeHtml(s.completedAt)}">(${escapeHtml(s.completedAt)})</span>` 
              : '';
            return `
            <label class="subtask-checkbox-item">
              <input type="checkbox" ${s.done ? 'checked' : ''} onchange="toggleSubtask('${safeTaskId}', '${safeSubId}')">
              <span class="${s.done ? 'subtask-done' : ''}">${safeSubTitle}</span>${completedAtHtml}
            </label>
          `;}).join('')}
          ${quickSubtaskHtml}
        </div>`;
      } else {
        subtasksHtml = `<div class="subtasks-container" style="padding:6px 8px; margin-top:6px;">
          ${quickSubtaskHtml}
        </div>`;
      }

      const safeCat = escapeHtml(t.category || 'SysAdmin');
      const safePrio = escapeHtml((t.priority || 'medium').toUpperCase());
      const safeTitle = escapeHtml(t.title);
      const safeDesc = t.description ? `<div class="card-desc">${escapeHtml(t.description)}</div>` : '';
      const safeDate = escapeHtml(t.createdAt || '');

      cardsHtml += `<div class="kanban-card ${priorityClass}">
        <div class="card-head">
          <span class="card-cat">${safeCat}</span>
          <span class="card-prio">${safePrio}</span>
        </div>
        <div class="card-title">${safeTitle}</div>
        ${safeDesc}
        ${subtasksHtml}
        <div class="card-footer">
          <span class="card-date">${safeDate}</span>
          <div class="card-actions">
            <button onclick="openEditTaskModal('${safeId}')" title="Edytuj / Podzadania" style="background:#27272a; color:#f4f4f5; padding:2px 6px; font-size:0.7rem;">Edytuj</button>
            <button onclick="archiveTask('${safeId}')" style="background:#10b981; color:#fff;" title="Przenieś do Zrobione / Archiwum">Zrobione</button>
          </div>
        </div>
      </div>`;
    }
    container.innerHTML = cardsHtml;
  });
}

async function toggleSubtask(taskId, subtaskId) {
  const task = kanbanTasks.find(t => t.id === taskId);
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
      renderKanbanCards();
    }
  }
}

window.addQuickSubtask = async function(taskId) {
  const input = document.getElementById(`quickSubtaskInput_${taskId}`);
  if (!input) return;
  const title = input.value.trim();
  if (!title) return;

  const task = kanbanTasks.find(t => t.id === taskId);
  if (!task) return;

  if (!task.subtasks) task.subtasks = [];
  task.subtasks.push({
    id: 'sub-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    title: title,
    done: false
  });

  input.value = '';
  await saveKanbanTasks();
  renderKanbanCards();
};

async function openAddTaskModal() {
  await loadTaskTemplates();
  if (!kanbanTasks || kanbanTasks.length === 0) {
    try {
      const res = await fetch('/api/kanban?t=' + Date.now());
      const data = await res.json();
      kanbanTasks = data.tasks || [];
    } catch (e) {
      console.warn('Nie udało się pobrać zadań:', e);
    }
  }

  editingTaskId = null;
  modalDraftSubtasks = [];
  document.getElementById('taskTitleInput').value = '';
  document.getElementById('taskDescInput').value = '';
  document.getElementById('taskCategorySelect').value = 'SysAdmin';
  document.getElementById('taskPrioritySelect').value = 'medium';
  document.getElementById('newSubtaskInput').value = '';
  renderModalSubtasks();
  
  const modal = document.getElementById('addTaskModalOverlay');
  if (modal) modal.style.display = 'flex';
}

function openEditTaskModal(taskId) {
  const task = kanbanTasks.find(t => t.id === taskId);
  if (!task) return;

  editingTaskId = taskId;
  modalDraftSubtasks = JSON.parse(JSON.stringify(task.subtasks || []));
  
  document.getElementById('taskTitleInput').value = task.title || '';
  document.getElementById('taskDescInput').value = task.description || '';
  document.getElementById('taskCategorySelect').value = task.category || 'SysAdmin';
  document.getElementById('taskPrioritySelect').value = task.priority || 'medium';
  document.getElementById('newSubtaskInput').value = '';
  renderModalSubtasks();

  const modal = document.getElementById('addTaskModalOverlay');
  if (modal) modal.style.display = 'flex';
}

function closeAddTaskModal() {
  editingTaskId = null;
  modalDraftSubtasks = [];
  const modal = document.getElementById('addTaskModalOverlay');
  if (modal) modal.style.display = 'none';
}

function addSubtaskToModal() {
  const input = document.getElementById('newSubtaskInput');
  const title = input.value.trim();
  if (!title) return;

  modalDraftSubtasks.push({
    id: 'sub_' + Date.now() + '_' + Math.floor(Math.random()*1000),
    title,
    done: false
  });
  input.value = '';
  renderModalSubtasks();
}

function removeSubtaskFromModal(idx) {
  modalDraftSubtasks.splice(idx, 1);
  renderModalSubtasks();
}

function renderModalSubtasks() {
  const container = document.getElementById('modalSubtasksList');
  if (!container) return;

  if (modalDraftSubtasks.length === 0) {
    container.innerHTML = '<div style="font-size:0.72rem; color:#666; font-style:italic;">Brak zdefiniowanych podzadań.</div>';
    return;
  }

  let html = '';
  modalDraftSubtasks.forEach((sub, idx) => {
    const timeLabel = sub.done && sub.completedAt ? ` <small style="color:#71717a;">(${escapeHtml(sub.completedAt)})</small>` : '';
    html += `<div class="modal-subtask-item">
      <span>${escapeHtml(sub.title)}${timeLabel}</span>
      <button type="button" class="note-del-btn" onclick="removeSubtaskFromModal(${idx})">X</button>
    </div>`;
  });
  container.innerHTML = html;
}

async function saveKanbanTasks() {
  try {
    const res = await fetch('/api/kanban', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tasks: kanbanTasks })
    });
    if (!res.ok) {
      throw new Error(`Błąd serwera HTTP ${res.status}`);
    }
    await loadRightSidebarKanban();
  } catch (err) {
    alert('Błąd zapisywania zadania na serwerze: ' + err.message);
  }
}

async function submitNewTask() {
  const title = document.getElementById('taskTitleInput').value.trim();
  if (!title) {
    alert('Proszę podać tytuł zadania.');
    return;
  }

  const category = document.getElementById('taskCategorySelect').value;
  const priority = document.getElementById('taskPrioritySelect').value;
  const description = document.getElementById('taskDescInput').value.trim();

  if (!kanbanTasks) kanbanTasks = [];

  if (editingTaskId) {
    const task = kanbanTasks.find(t => t.id === editingTaskId);
    if (task) {
      task.title = title;
      task.category = category;
      task.priority = priority;
      task.description = description;
      task.subtasks = modalDraftSubtasks;
    }
  } else {
    const newTask = {
      id: 'task_' + Date.now(),
      title,
      category,
      priority,
      status: 'in_progress',
      archived: false,
      description,
      subtasks: modalDraftSubtasks,
      createdAt: new Date().toISOString().split('T')[0]
    };
    kanbanTasks.push(newTask);
  }

  await saveKanbanTasks();
  closeAddTaskModal();
  await loadKanbanBoard();
}

function openArchiveModal() {
  const listContainer = document.getElementById('archivedTasksList');
  if (!listContainer) return;

  const archived = kanbanTasks.filter(t => t.archived || t.status === 'done');
  if (archived.length === 0) {
    listContainer.innerHTML = '<p style="color:#888; text-align:center; padding:20px;">Brak zarchiwizowanych / wykonanych zadań.</p>';
  } else {
    let html = '';
    for (const t of archived) {
      html += `<div class="archived-item">
        <div>
          <div class="archived-title">[OK] ${t.title}</div>
          <div class="archived-meta">${t.category || 'SysAdmin'} | ${t.createdAt || ''} ${t.description ? ' - ' + t.description : ''}</div>
        </div>
        <div style="display:flex; gap:8px;">
          <button class="btn-secondary" onclick="restoreTask('${t.id}')">Przywróć</button>
          <button class="note-del-btn" onclick="deleteTaskPermanently('${t.id}')" title="Usuń trwale">X</button>
        </div>
      </div>`;
    }
    listContainer.innerHTML = html;
  }

  const modal = document.getElementById('archiveModalOverlay');
  if (modal) modal.style.display = 'flex';
}

function closeArchiveModal() {
  const modal = document.getElementById('archiveModalOverlay');
  if (modal) modal.style.display = 'none';
}

async function moveTask(taskId, dir) {
  const statuses = ['in_progress'];
  const task = kanbanTasks.find(t => t.id === taskId);
  if (!task) return;

  let idx = statuses.indexOf(task.status);
  if (dir === 'next' && idx < statuses.length - 1) idx++;
  if (dir === 'prev' && idx > 0) idx--;

  task.status = statuses[idx];
  await saveKanbanTasks();
  renderKanbanCards();
}

async function archiveTask(taskId) {
  const task = kanbanTasks.find(t => t.id === taskId);
  if (task) {
    task.status = 'done';
    task.archived = true;
    await saveKanbanTasks();
    await loadKanbanBoard();
  }
}

async function restoreTask(taskId) {
  const task = kanbanTasks.find(t => t.id === taskId);
  if (task) {
    task.status = 'in_progress';
    task.archived = false;
    await saveKanbanTasks();
    openArchiveModal();
    await loadKanbanBoard();
  }
}

async function deleteTaskPermanently(taskId) {
  kanbanTasks = kanbanTasks.filter(t => t.id !== taskId);
  await saveKanbanTasks();
  openArchiveModal();
  await loadKanbanBoard();
}

// Quick Notes Module
async function loadQuickNotes() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Szybkie Notatki';

  try {
    const res = await fetch('/api/quick-notes?t=' + Date.now());
    const data = await res.json();
    quickNotes = data.notes || [];

    let html = `<div class="notes-wrapper">
      <div class="tool-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <h2>SZYBKIE NOTATKI ADMINISTRACYJNE</h2>
        <div style="display:flex; gap:10px; align-items:center;">
          <input type="text" id="notesSearchInput" oninput="filterNotesCards(this.value)" placeholder="Szukaj notatki..." style="background:#18181b; border:1px solid #333; color:#fff; padding:6px 12px; border-radius:4px; font-size:0.75rem; width:200px;">
          <button class="btn-action" onclick="addQuickNote()">+ Nowa Notatka</button>
        </div>
      </div>

      <div class="notes-grid" id="notesGrid" style="margin-top:14px;"></div>
    </div>`;

    contentArea.innerHTML = html;
    renderNotesCards();

  } catch (err) {
    contentArea.innerHTML = `<p style="color:#ef4444;">Błąd ładowania notatek: ${err.message}</p>`;
  }
}

function renderNotesCards(notesToRender = null) {
  const container = document.getElementById('notesGrid');
  if (!container) return;

  const activeNotes = notesToRender || quickNotes;

  if (activeNotes.length === 0) {
    container.innerHTML = `<p style="color:#888;">Brak notatek${notesToRender ? ' spełniających kryteria wyszukiwania' : ''}.</p>`;
    return;
  }

  let html = '';
  for (const n of activeNotes) {
    const safeTitle = escapeHtml(n.title || '');
    const safeContent = escapeHtml(n.content || '');
    const safeColor = escapeHtml(n.color || 'gold');
    const safeId = escapeHtml(n.id || '');
    html += `<div class="note-card note-color-${safeColor}">
      <div class="note-head">
        <input type="text" class="note-title-input" id="note-title-${safeId}" value="${safeTitle}" oninput="updateNote('${safeId}', 'title', this.value)" placeholder="Tytuł notatki...">
        <button class="note-del-btn" onclick="deleteNote('${safeId}')" title="Usuń notatkę">X</button>
      </div>
      <textarea class="note-body-input" oninput="updateNote('${safeId}', 'content', this.value)" placeholder="Treść notatki...">${safeContent}</textarea>
    </div>`;
  }
  container.innerHTML = html;
}

let saveNotesTimeout = null;

function addQuickNote() {
  const newNote = {
    id: 'note_' + Date.now(),
    title: 'Nowa Notatka',
    color: 'gold',
    content: '',
    updatedAt: new Date().toISOString().split('T')[0]
  };
  quickNotes.unshift(newNote);
  saveNotesImmediately();

  // Reset filtra wyszukiwania
  const searchInput = document.getElementById('notesSearchInput');
  if (searchInput) searchInput.value = '';

  renderNotesCards();
  
  setTimeout(() => {
    const el = document.getElementById('note-title-' + newNote.id);
    if (el) { el.focus(); el.select(); }
  }, 50);
}

function updateNote(id, field, val) {
  const note = quickNotes.find(n => n.id === id);
  if (note) {
    note[field] = val;
    if (saveNotesTimeout) clearTimeout(saveNotesTimeout);
    saveNotesTimeout = setTimeout(() => {
      saveNotesImmediately();
    }, 400);
  }
}

window.filterNotesCards = function(query) {
  const filtered = quickNotes.filter(n => 
    (n.title || '').toLowerCase().includes(query.toLowerCase()) ||
    (n.content || '').toLowerCase().includes(query.toLowerCase())
  );
  renderNotesCards(filtered);
};

function deleteNote(id) {
  quickNotes = quickNotes.filter(n => n.id !== id);
  saveNotesImmediately();
  
  const searchInput = document.getElementById('notesSearchInput');
  if (searchInput && searchInput.value) {
    filterNotesCards(searchInput.value);
  } else {
    renderNotesCards();
  }
}

function saveNotesImmediately() {
  fetch('/api/quick-notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes: quickNotes })
  });
}

// ==========================================
// Moduł Playbooków i Procedur Wieloetapowych
// (Integracja z Tablicą Kanban i Modalem Roboczym)
// ==========================================
let playbooksData = [];
let playbookBlocksData = [];
let playbooksSubView = 'playbooks';
let currentActivePlaybookId = null;
let currentEditingBlockId = null;
let draftNewPlaybookBlocks = [];

async function loadPlaybooks() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Procedury i Playbooki';

  try {
    const [pbRes, blkRes] = await Promise.all([
      fetch('/api/playbooks?t=' + Date.now()),
      fetch('/api/playbook-blocks?t=' + Date.now()).catch(() => ({ ok: false }))
    ]);
    if (pbRes.ok) {
      const pbData = await pbRes.json();
      playbooksData = pbData.playbooks || [];
    }
    if (blkRes && blkRes.ok) {
      const blkData = await blkRes.json();
      playbookBlocksData = blkData.blocks || [];
    }

    const html = `<div class="playbooks-wrapper">
      <div class="tool-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <div>
          <h2 style="margin:0 0 4px 0;">PROCEDURY I PLAYBOOKI WIELOETAPOWE (RUNBOOKS)</h2>
          <p style="font-size:0.72rem; color:#aaa; margin:0;">Składaj procedury z gotowych kostek lub uruchamiaj istniejące checklisty wdrożeniowe.</p>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <div class="pb-subview-tabs">
            <button type="button" id="btnPbTabPlaybooks" class="pb-subview-tab ${playbooksSubView === 'playbooks' ? 'active' : ''}" onclick="window.switchPlaybooksSubView('playbooks')">Procedury (${playbooksData.length})</button>
            <button type="button" id="btnPbTabBlocks" class="pb-subview-tab ${playbooksSubView === 'blocks' ? 'active' : ''}" onclick="window.switchPlaybooksSubView('blocks')">Biblioteka Kostek (${playbookBlocksData.length})</button>
          </div>
          <input type="text" id="kpbSearchInput" oninput="filterKanbanPlaybooks(this.value)" placeholder="${playbooksSubView === 'blocks' ? 'Filtruj kostki...' : 'Filtruj procedury...'}" style="background:#18181b; border:1px solid #333; color:#fff; padding:6px 12px; border-radius:4px; font-size:0.75rem; width:180px;">
          <button type="button" class="btn-secondary" onclick="window.openPlaybookBlockModal()" style="padding:6px 12px; font-size:0.75rem; border-color:#3b82f6; color:#60a5fa;">+ Nowa Kostka</button>
          <button type="button" class="btn-action" onclick="openAddPlaybookModal()" style="padding:6px 14px; font-size:0.75rem;">+ Nowa Procedura</button>
        </div>
      </div>

      <div class="kanban-playbooks-grid" id="kanbanPlaybooksGrid" style="margin-top:6px; display:${playbooksSubView === 'playbooks' ? 'grid' : 'none'};"></div>
      <div class="kanban-playbooks-grid" id="playbookBlocksGrid" style="margin-top:6px; display:${playbooksSubView === 'blocks' ? 'grid' : 'none'};"></div>
    </div>`;

    contentArea.innerHTML = html;
    renderKanbanPlaybookCards();
    renderPlaybookBlocksGrid();
  } catch (err) {
    contentArea.innerHTML = `<p style="color:#ef4444;">Błąd ładowania procedur i playbooków: ${escapeHtml(err.message)}</p>`;
  }
}

window.switchPlaybooksSubView = function(mode) {
  playbooksSubView = mode === 'blocks' ? 'blocks' : 'playbooks';
  const btnPb = document.getElementById('btnPbTabPlaybooks');
  const btnBlk = document.getElementById('btnPbTabBlocks');
  const pbGrid = document.getElementById('kanbanPlaybooksGrid');
  const blkGrid = document.getElementById('playbookBlocksGrid');
  const searchEl = document.getElementById('kpbSearchInput');

  if (btnPb) btnPb.classList.toggle('active', playbooksSubView === 'playbooks');
  if (btnBlk) btnBlk.classList.toggle('active', playbooksSubView === 'blocks');
  if (pbGrid) pbGrid.style.display = playbooksSubView === 'playbooks' ? 'grid' : 'none';
  if (blkGrid) blkGrid.style.display = playbooksSubView === 'blocks' ? 'grid' : 'none';
  if (searchEl) {
    searchEl.placeholder = playbooksSubView === 'blocks' ? 'Filtruj kostki...' : 'Filtruj procedury...';
    filterKanbanPlaybooks(searchEl.value);
  }
};

function updatePlaybooksHeaderCounts() {
  const btnPb = document.getElementById('btnPbTabPlaybooks');
  const btnBlk = document.getElementById('btnPbTabBlocks');
  if (btnPb) btnPb.textContent = `Procedury (${playbooksData.length})`;
  if (btnBlk) btnBlk.textContent = `Biblioteka Kostek (${playbookBlocksData.length})`;
}

function renderKanbanPlaybookCards(filterQuery = '') {
  const container = document.getElementById('kanbanPlaybooksGrid');
  if (!container) return;

  const query = (filterQuery || '').toLowerCase().trim();
  const list = playbooksData.filter(pb => {
    if (!query) return true;
    return (pb.title || '').toLowerCase().includes(query) ||
           (pb.category || '').toLowerCase().includes(query) ||
           (pb.description || '').toLowerCase().includes(query);
  });

  if (list.length === 0) {
    container.innerHTML = `<div style="grid-column: 1 / -1; background:#141416; border:1px dashed #333; border-radius:6px; padding:24px; text-align:center; color:#71717a; font-size:0.78rem;">
      Brak procedur do wyświetlenia${query ? ' dla podanego filtra' : ''}. Użyj przycisku [+ Nowa Procedura], aby utworzyć playbook.
    </div>`;
    return;
  }

  let html = '';
  list.forEach(pb => {
    const stages = pb.stages || [];
    const totalTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.length : 0), 0);
    const doneTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.filter(t => t.done).length : 0), 0);
    const percent = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);
    const isCompleted = totalTasks > 0 && doneTasks === totalTasks;

    html += `<div class="kanban-playbook-card ${isCompleted ? 'is-completed' : ''}" onclick="openPlaybookDetailModal('${pb.id}')" title="Kliknij, aby otworzyć procedurę">
      <div>
        <div class="kpb-card-top">
          <span class="playbook-cat-tag">${escapeHtml(pb.category || 'Inne')}</span>
          <span style="font-size:0.65rem; color:${isCompleted ? '#34d399' : '#a1a1aa'}; font-weight:600;">${isCompleted ? 'UKOŃCZONY' : 'W TOKU'}</span>
        </div>
        <div class="kpb-card-title">${escapeHtml(pb.title)}</div>
        ${pb.description ? `<div class="kpb-card-desc">${escapeHtml(pb.description)}</div>` : ''}
      </div>

      <div>
        <div class="kpb-card-progress">
          <div style="display:flex; justify-content:space-between; font-size:0.68rem; color:#a1a1aa; margin-bottom:4px;">
            <span>Postęp: ${doneTasks}/${totalTasks}</span>
            <span>${percent}%</span>
          </div>
          <div class="playbook-progress-bar" style="height:6px;">
            <div class="playbook-progress-fill ${isCompleted ? 'completed' : ''}" style="width:${percent}%;"></div>
          </div>
        </div>
        <div class="kpb-card-meta">
          <span>${stages.length} ${stages.length === 1 ? 'etap' : (stages.length < 5 ? 'etapy' : 'etapów')} | ${escapeHtml(pb.createdAt || '')}</span>
          <div style="display:flex; align-items:center; gap:4px;">
            <button type="button" class="toolbar-btn" style="padding:1px 6px; font-size:0.64rem; border-color:#2563eb; color:#60a5fa;" onclick="event.stopPropagation(); window.openClonePlaybookModal('${pb.id}')" title="Utwórz nową niezależną kopię dla konkretnego klienta / serwera">Klonuj</button>
            <button type="button" class="toolbar-btn" style="padding:1px 6px; font-size:0.64rem; border-color:#059669; color:#34d399;" onclick="event.stopPropagation(); window.exportPlaybookMarkdown('${pb.id}')" title="Pobierz jako plik Markdown (.md)">.MD</button>
            <button type="button" class="toolbar-btn" style="padding:1px 6px; font-size:0.64rem; border-color:#0d9488; color:#2dd4bf;" onclick="event.stopPropagation(); window.exportPlaybookHtml('${pb.id}')" title="Pobierz jako samodzielny plik HTML (.html)">.HTML</button>
          </div>
        </div>
      </div>
    </div>`;
  });

  container.innerHTML = html;
}

function filterKanbanPlaybooks(query) {
  if (playbooksSubView === 'blocks') {
    renderPlaybookBlocksGrid(query);
  } else {
    renderKanbanPlaybookCards(query);
  }
}

function renderPlaybookBlocksGrid(filterQuery = '') {
  const container = document.getElementById('playbookBlocksGrid');
  if (!container) return;

  const query = (filterQuery || '').toLowerCase().trim();
  const list = playbookBlocksData.filter(blk => {
    if (!query) return true;
    return (blk.title || '').toLowerCase().includes(query) ||
           (blk.category || '').toLowerCase().includes(query) ||
           (blk.description || '').toLowerCase().includes(query) ||
           (blk.tasks || []).some(t => String(t).toLowerCase().includes(query));
  });

  if (list.length === 0) {
    container.innerHTML = `<div style="grid-column: 1 / -1; background:#141416; border:1px dashed #333; border-radius:6px; padding:24px; text-align:center; color:#71717a; font-size:0.78rem;">
      Brak kostek do wyświetlenia${query ? ' dla podanego filtra' : ''}. Użyj przycisku [+ Nowa Kostka], aby dodać moduł etapu.
    </div>`;
    return;
  }

  let html = '';
  list.forEach(blk => {
    const tasks = Array.isArray(blk.tasks) ? blk.tasks : [];
    const previewItems = tasks.slice(0, 4).map(t => `<li>- ${escapeHtml(t)}</li>`).join('');
    const moreLine = tasks.length > 4 ? `<li style="color:#71717a; font-style:italic;">+ jeszcze ${tasks.length - 4} zadań...</li>` : '';

    html += `<div class="kanban-playbook-card" onclick="window.openPlaybookBlockModal('${blk.id}')" title="Kliknij, aby edytować tę kostkę">
      <div>
        <div class="kpb-card-top">
          <span class="playbook-cat-tag">${escapeHtml(blk.category || 'Inne')}</span>
          <span style="font-size:0.65rem; color:#60a5fa; font-weight:600;">${tasks.length} ${tasks.length === 1 ? 'zadanie' : (tasks.length < 5 ? 'zadania' : 'zadań')}</span>
        </div>
        <div class="kpb-card-title">${escapeHtml(blk.title)}</div>
        ${blk.description ? `<div class="kpb-card-desc">${escapeHtml(blk.description)}</div>` : ''}
        ${tasks.length > 0 ? `<ul class="pb-block-preview-tasks">${previewItems}${moreLine}</ul>` : ''}
      </div>

      <div class="kpb-card-meta">
        <button type="button" class="toolbar-btn" style="padding:2px 7px; font-size:0.65rem; border-color:#eab308; color:#facc15;" onclick="event.stopPropagation(); window.openAddPlaybookModal(['${blk.id}'])" title="Utwórz nową procedurę rozpoczynając od tej kostki">+ Użyj w procedurze</button>
        <div style="display:flex; align-items:center; gap:4px;">
          <button type="button" class="toolbar-btn" style="padding:2px 6px; font-size:0.64rem;" onclick="event.stopPropagation(); window.openPlaybookBlockModal('${blk.id}')" title="Edytuj kostkę">Edytuj</button>
          <button type="button" class="toolbar-btn" style="padding:2px 6px; font-size:0.64rem;" onclick="event.stopPropagation(); window.duplicatePlaybookBlock('${blk.id}')" title="Duplikuj kostkę">Kopiuj</button>
          <button type="button" class="toolbar-btn" style="padding:2px 6px; font-size:0.64rem; border-color:#7f1d1d; color:#fca5a5;" onclick="event.stopPropagation(); window.deletePlaybookBlock('${blk.id}')" title="Usuń kostkę">X</button>
        </div>
      </div>
    </div>`;
  });

  container.innerHTML = html;
}

function openPlaybookDetailModal(playbookId) {
  const pb = playbooksData.find(p => p.id === playbookId);
  if (!pb) return;

  currentActivePlaybookId = playbookId;
  const overlay = document.getElementById('playbookDetailModalOverlay');
  if (!overlay) return;

  renderPlaybookDetailModalContent();
  overlay.style.display = 'flex';
}

function closePlaybookDetailModal() {
  const overlay = document.getElementById('playbookDetailModalOverlay');
  if (overlay) overlay.style.display = 'none';
  currentActivePlaybookId = null;
  renderKanbanPlaybookCards();
}

function renderPlaybookDetailModalContent() {
  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  if (!pb) return;

  const catBadge = document.getElementById('pbDetailCategoryBadge');
  if (catBadge) catBadge.textContent = pb.category || 'Ogólne';

  const titleEl = document.getElementById('pbDetailTitle');
  if (titleEl) titleEl.textContent = pb.title;

  const descEl = document.getElementById('pbDetailDesc');
  if (descEl) {
    if (pb.description) {
      descEl.textContent = pb.description;
      descEl.style.display = 'block';
    } else {
      descEl.style.display = 'none';
    }
  }

  const stages = pb.stages || [];
  const totalTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.length : 0), 0);
  const doneTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.filter(t => t.done).length : 0), 0);
  const percent = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);
  const isCompleted = totalTasks > 0 && doneTasks === totalTasks;

  const progText = document.getElementById('pbDetailProgressText');
  if (progText) {
    progText.textContent = `Postęp realizacji: ${doneTasks} / ${totalTasks} zadań (${percent}%)`;
  }
  const progPercent = document.getElementById('pbDetailProgressPercent');
  if (progPercent) {
    progPercent.textContent = `${percent}%`;
  }
  const progBarFill = document.getElementById('pbDetailProgressBarFill');
  if (progBarFill) {
    progBarFill.style.width = `${percent}%`;
    if (isCompleted) {
      progBarFill.classList.add('completed');
    } else {
      progBarFill.classList.remove('completed');
    }
  }

  const stagesContainer = document.getElementById('pbDetailStagesContainer');
  if (!stagesContainer) return;

  let stagesHtml = '';
  stages.forEach(st => {
    const stageTasks = st.tasks || [];
    const stTotal = stageTasks.length;
    const stDone = stageTasks.filter(t => t.done).length;
    const isStDone = stTotal > 0 && stDone === stTotal;

    stagesHtml += `<div class="playbook-stage-card ${isStDone ? 'all-done' : ''}" style="margin-bottom:12px;">
      <div class="playbook-stage-head" style="padding:8px 12px;">
        <div class="playbook-stage-title-wrap">
          <span class="playbook-stage-title" style="font-size:0.82rem;">${escapeHtml(st.title)}</span>
          <span style="font-size:0.68rem; color:#a1a1aa;">(${stDone}/${stTotal})</span>
          <span class="playbook-stage-badge ${isStDone ? 'done' : 'in-progress'}">${isStDone ? 'UKOŃCZONY' : 'W TOKU'}</span>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <button onclick="window.saveStageAsPlaybookBlock('${st.id}')" class="toolbar-btn" style="color:#60a5fa; border-color:#1d4ed8; padding:2px 6px; font-size:0.68rem;" title="Zapisz ten etap jako wielorazową kostkę w Bibliotece Kostek">[Zapisz jako Kostkę]</button>
          <button onclick="deletePlaybookStageFromDetail('${st.id}')" class="toolbar-btn" style="color:#ef4444; border-color:#521b1b; padding:2px 6px; font-size:0.68rem;" title="Usuń ten etap">[Usuń etap]</button>
        </div>
      </div>

      <div class="playbook-task-list">`;

    if (stageTasks.length === 0) {
      stagesHtml += `<div style="padding:8px 12px; font-size:0.72rem; color:#71717a; font-style:italic;">Brak zadań w tym etapie. Dodaj pierwsze zadanie poniżej.</div>`;
    } else {
      stageTasks.forEach(tsk => {
        stagesHtml += `<div class="playbook-task-item" style="padding:6px 12px;">
          <div class="playbook-task-left">
            <input type="checkbox" id="modal_chk_${pb.id}_${st.id}_${tsk.id}" ${tsk.done ? 'checked' : ''} onchange="togglePlaybookTaskFromDetail('${st.id}', '${tsk.id}')" style="cursor:pointer; accent-color:var(--sw-gold); width:15px; height:15px;">
            <label for="modal_chk_${pb.id}_${st.id}_${tsk.id}" class="playbook-task-label ${tsk.done ? 'task-done' : ''}">${escapeHtml(tsk.title)}</label>
          </div>
          <div class="playbook-task-actions">
            <button onclick="deletePlaybookTaskFromDetail('${st.id}', '${tsk.id}')" class="playbook-task-del" title="Usuń zadanie">[x]</button>
          </div>
        </div>`;
      });
    }

    stagesHtml += `</div>
      <div class="playbook-add-task-row" style="padding:6px 12px;">
        <input type="text" id="modalNewTaskInput_${st.id}" placeholder="Wpisz zadanie i wciśnij Enter..." class="playbook-add-task-input" style="padding:4px 8px; font-size:0.74rem;" onkeydown="if(event.key==='Enter'){ addPlaybookTaskFromDetail('${st.id}'); }">
        <button class="btn-action" style="padding:3px 10px; font-size:0.72rem;" onclick="addPlaybookTaskFromDetail('${st.id}')">[+] Dodaj</button>
      </div>
    </div>`;
  });

  stagesContainer.innerHTML = stagesHtml;
}

async function togglePlaybookTaskFromDetail(stageId, taskId) {
  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  if (!pb) return;
  const st = (pb.stages || []).find(s => s.id === stageId);
  if (!st) return;
  const tsk = (st.tasks || []).find(t => t.id === taskId);
  if (!tsk) return;

  tsk.done = !tsk.done;
  await savePlaybooksImmediately();
  renderPlaybookDetailModalContent();
  renderKanbanPlaybookCards();
}

async function addPlaybookTaskFromDetail(stageId) {
  const input = document.getElementById(`modalNewTaskInput_${stageId}`);
  if (!input) return;
  const val = input.value.trim();
  if (!val) return;

  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  if (!pb) return;
  const st = (pb.stages || []).find(s => s.id === stageId);
  if (!st) return;

  if (!st.tasks) st.tasks = [];
  st.tasks.push({
    id: 'tsk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    title: val,
    done: false
  });

  input.value = '';
  await savePlaybooksImmediately();
  renderPlaybookDetailModalContent();
  renderKanbanPlaybookCards();
}

async function deletePlaybookTaskFromDetail(stageId, taskId) {
  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  if (!pb) return;
  const st = (pb.stages || []).find(s => s.id === stageId);
  if (!st || !st.tasks) return;

  st.tasks = st.tasks.filter(t => t.id !== taskId);
  await savePlaybooksImmediately();
  renderPlaybookDetailModalContent();
  renderKanbanPlaybookCards();
}

async function addCurrentPlaybookStagePrompt() {
  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  if (!pb) return;

  const nextLetter = String.fromCharCode(65 + (pb.stages ? pb.stages.length : 0));
  const defaultTitle = `Etap ${nextLetter}: Nowy Krok Procedury`;
  const stageTitle = prompt('Podaj nazwę nowego etapu procedury:', defaultTitle);
  if (!stageTitle || !stageTitle.trim()) return;

  if (!pb.stages) pb.stages = [];
  pb.stages.push({
    id: 'st_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    title: stageTitle.trim(),
    tasks: []
  });

  await savePlaybooksImmediately();
  renderPlaybookDetailModalContent();
  renderKanbanPlaybookCards();
}

async function deletePlaybookStageFromDetail(stageId) {
  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  if (!pb) return;

  pb.stages = (pb.stages || []).filter(s => s.id !== stageId);
  await savePlaybooksImmediately();
  renderPlaybookDetailModalContent();
  renderKanbanPlaybookCards();
  showToast('Etap procedury został pomyślnie usunięty.', 'info');
}

async function resetCurrentPlaybookTasks() {
  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  if (!pb) return;

  if (pb.stages) {
    pb.stages.forEach(st => {
      if (st.tasks) st.tasks.forEach(t => { t.done = false; });
    });
  }

  await savePlaybooksImmediately();
  renderPlaybookDetailModalContent();
  renderKanbanPlaybookCards();
  showToast('Zresetowano zadania w bieżącej procedurze.', 'info');
}

async function deleteCurrentPlaybook() {
  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  if (!pb) return;
  const pbTitle = pb.title || '';

  playbooksData = playbooksData.filter(p => p.id !== currentActivePlaybookId);
  await savePlaybooksImmediately();
  closePlaybookDetailModal();
  renderKanbanPlaybookCards();
  updatePlaybooksHeaderCounts();
  showToast(`Procedura "${pbTitle}" została usunięta.`, 'info');
}

function openAddPlaybookModal(preselectedBlockIds = []) {
  const overlay = document.getElementById('addPlaybookModalOverlay');
  if (!overlay) return;

  draftNewPlaybookBlocks = [];
  if (Array.isArray(preselectedBlockIds) && preselectedBlockIds.length > 0) {
    preselectedBlockIds.forEach(bid => {
      const blk = playbookBlocksData.find(b => b.id === bid);
      if (blk) {
        draftNewPlaybookBlocks.push({
          blockId: blk.id,
          title: blk.title,
          category: blk.category,
          tasks: Array.isArray(blk.tasks) ? [...blk.tasks] : []
        });
      }
    });
  }

  overlay.style.display = 'flex';
  const titleInput = document.getElementById('playbookTitleInput');
  if (titleInput) {
    titleInput.value = '';
    titleInput.focus();
  }
  const descInput = document.getElementById('playbookDescInput');
  if (descInput) descInput.value = '';
  const searchInput = document.getElementById('pbBuilderSearchInput');
  if (searchInput) searchInput.value = '';

  renderAddPlaybookBlockPicker('');
  renderAddPlaybookSelectedBlocks();
}

function closeAddPlaybookModal() {
  const overlay = document.getElementById('addPlaybookModalOverlay');
  if (overlay) overlay.style.display = 'none';
}

window.renderAddPlaybookBlockPicker = function(query = '') {
  const container = document.getElementById('pbBuilderAvailableList');
  if (!container) return;

  const q = (query || '').toLowerCase().trim();
  const list = playbookBlocksData.filter(blk => {
    if (!q) return true;
    return (blk.title || '').toLowerCase().includes(q) ||
           (blk.category || '').toLowerCase().includes(q);
  });

  if (list.length === 0) {
    container.innerHTML = `<div style="font-size:0.7rem; color:#71717a; padding:10px; text-align:center;">Brak dostępnych kostek.</div>`;
    return;
  }

  container.innerHTML = list.map(blk => {
    const tCount = Array.isArray(blk.tasks) ? blk.tasks.length : 0;
    return `<div class="pb-builder-item">
      <div style="min-width:0; flex:1;">
        <div style="font-weight:700; font-size:0.90rem; color:#f4f4f5; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(blk.title)}">${escapeHtml(blk.title)}</div>
        <div style="font-size:0.78rem; color:#a1a1aa; margin-top:2px;">${tCount} zadań</div>
      </div>
      <button type="button" class="toolbar-btn" style="padding:4px 12px; font-size:0.78rem; border-color:#eab308; color:#facc15; flex-shrink:0;" onclick="window.addBlockToNewPlaybookDraft('${blk.id}')">+ Dodaj</button>
    </div>`;
  }).join('');
};

function renderAddPlaybookSelectedBlocks() {
  const container = document.getElementById('pbBuilderSelectedList');
  const countEl = document.getElementById('pbBuilderSelectedCount');
  const fallbackWrap = document.getElementById('playbookFallbackStageWrap');
  if (countEl) countEl.textContent = String(draftNewPlaybookBlocks.length);
  if (fallbackWrap) fallbackWrap.style.opacity = draftNewPlaybookBlocks.length > 0 ? '0.45' : '1';
  if (!container) return;

  if (draftNewPlaybookBlocks.length === 0) {
    container.innerHTML = `<div style="font-size:0.7rem; color:#71717a; padding:10px; text-align:center;">Nie wybrano kostek – utworzy się procedura z jednym pustym etapem.</div>`;
    return;
  }

  container.innerHTML = draftNewPlaybookBlocks.map((blk, idx) => `
    <div class="pb-builder-item">
      <div style="min-width:0; flex:1;">
        <div style="font-weight:700; font-size:0.90rem; color:#facc15; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(blk.title)}">${idx + 1}. ${escapeHtml(blk.title)}</div>
        <div style="font-size:0.78rem; color:#d4d4d8; margin-top:2px;">${blk.tasks.length} zadań</div>
      </div>
      <div style="display:flex; gap:3px; flex-shrink:0;">
        <button type="button" class="toolbar-btn" style="padding:1px 5px; font-size:0.64rem;" ${idx === 0 ? 'disabled' : ''} onclick="window.moveDraftBlock(${idx}, -1)" title="Przesuń wyżej">^</button>
        <button type="button" class="toolbar-btn" style="padding:1px 5px; font-size:0.64rem;" ${idx === draftNewPlaybookBlocks.length - 1 ? 'disabled' : ''} onclick="window.moveDraftBlock(${idx}, 1)" title="Przesuń niżej">v</button>
        <button type="button" class="toolbar-btn" style="padding:1px 5px; font-size:0.64rem; border-color:#7f1d1d; color:#fca5a5;" onclick="window.removeDraftBlock(${idx})" title="Usuń z listy">X</button>
      </div>
    </div>
  `).join('');
}

window.addBlockToNewPlaybookDraft = function(blockId) {
  const blk = playbookBlocksData.find(b => b.id === blockId);
  if (!blk) return;
  draftNewPlaybookBlocks.push({
    blockId: blk.id,
    title: blk.title,
    category: blk.category,
    tasks: Array.isArray(blk.tasks) ? [...blk.tasks] : []
  });
  renderAddPlaybookSelectedBlocks();
};

window.moveDraftBlock = function(idx, delta) {
  const target = idx + delta;
  if (target < 0 || target >= draftNewPlaybookBlocks.length) return;
  const item = draftNewPlaybookBlocks.splice(idx, 1)[0];
  draftNewPlaybookBlocks.splice(target, 0, item);
  renderAddPlaybookSelectedBlocks();
};

window.removeDraftBlock = function(idx) {
  draftNewPlaybookBlocks.splice(idx, 1);
  renderAddPlaybookSelectedBlocks();
};

function instantiateStageFromBlock(blk, stageIndex = 0) {
  const uid = Date.now() + '_' + stageIndex + '_' + Math.random().toString(36).substring(2, 6);
  return {
    id: 'st_' + uid,
    title: `Etap ${stageIndex + 1}: ${blk.title}`,
    tasks: (Array.isArray(blk.tasks) ? blk.tasks : []).map((tTitle, tIdx) => ({
      id: `tsk_${uid}_${tIdx}`,
      title: String(tTitle),
      done: false
    }))
  };
}

async function submitNewPlaybook() {
  const titleInput = document.getElementById('playbookTitleInput');
  const catSelect = document.getElementById('playbookCategorySelect');
  const stageInput = document.getElementById('playbookInitialStageInput');
  const descInput = document.getElementById('playbookDescInput');

  const title = titleInput ? titleInput.value.trim() : '';
  if (!title) {
    alert('Wprowadź tytuł procedury.');
    return;
  }

  const category = catSelect ? catSelect.value : 'Infrastruktura';
  const initialStageTitle = (stageInput && stageInput.value.trim()) ? stageInput.value.trim() : 'Etap A: Inicjalizacja';
  const description = descInput ? descInput.value.trim() : '';

  const today = new Date().toISOString().split('T')[0];

  const stages = draftNewPlaybookBlocks.length > 0
    ? draftNewPlaybookBlocks.map((blk, idx) => instantiateStageFromBlock(blk, idx))
    : [{ id: 'st_1', title: initialStageTitle, tasks: [] }];

  const newPb = {
    id: 'pb_' + Date.now(),
    title: title,
    category: category,
    description: description,
    createdAt: today,
    stages
  };

  playbooksData.unshift(newPb);
  await savePlaybooksImmediately();
  closeAddPlaybookModal();
  if (playbooksSubView !== 'playbooks') {
    window.switchPlaybooksSubView('playbooks');
  } else {
    renderKanbanPlaybookCards();
  }
  updatePlaybooksHeaderCounts();
  openPlaybookDetailModal(newPb.id);
}

let cloningSourcePlaybookId = null;

window.getCurrentActivePlaybookId = function() {
  return currentActivePlaybookId;
};

window.openClonePlaybookModal = async function(sourcePlaybookId) {
  if (!playbooksData || playbooksData.length === 0) {
    try {
      const res = await fetch('/api/playbooks?t=' + Date.now());
      if (res.ok) {
        const data = await res.json();
        playbooksData = data.playbooks || [];
      }
    } catch (e) {}
  }
  const src = playbooksData.find(p => p.id === sourcePlaybookId);
  if (!src) return;

  cloningSourcePlaybookId = sourcePlaybookId;
  const overlay = document.getElementById('clonePlaybookModalOverlay');
  if (!overlay) return;

  const titleInput = document.getElementById('clonePbTitleInput');
  const descInput = document.getElementById('clonePbDescInput');
  const resetChk = document.getElementById('clonePbResetDoneCheckbox');
  const pinChk = document.getElementById('clonePbPinRightCheckbox');

  const today = new Date().toISOString().split('T')[0];
  if (titleInput) titleInput.value = `${src.title} (${today})`;
  if (descInput) descInput.value = src.description || '';
  if (resetChk) resetChk.checked = true;
  if (pinChk) pinChk.checked = true;

  overlay.style.display = 'flex';
  setTimeout(() => titleInput && titleInput.focus(), 50);
};

window.closeClonePlaybookModal = function() {
  const overlay = document.getElementById('clonePlaybookModalOverlay');
  if (overlay) overlay.style.display = 'none';
  cloningSourcePlaybookId = null;
};

window.submitClonePlaybook = async function() {
  const src = playbooksData.find(p => p.id === cloningSourcePlaybookId);
  if (!src) return;

  const titleEl = document.getElementById('clonePbTitleInput');
  const descEl = document.getElementById('clonePbDescInput');
  const resetDone = document.getElementById('clonePbResetDoneCheckbox')?.checked !== false;
  const pinRight = document.getElementById('clonePbPinRightCheckbox')?.checked === true;

  const newTitle = (titleEl?.value || '').trim();
  if (!newTitle) {
    alert('Podaj nazwę nowego wdrożenia.');
    return;
  }

  const ts = Date.now();
  const clonedStages = (src.stages || []).map((st, sIdx) => ({
    id: `st_${ts}_${sIdx}_${Math.random().toString(36).substring(2, 6)}`,
    title: st.title,
    tasks: (st.tasks || []).map((tsk, tIdx) => ({
      id: `tsk_${ts}_${sIdx}_${tIdx}_${Math.random().toString(36).substring(2, 6)}`,
      title: tsk.title,
      done: resetDone ? false : Boolean(tsk.done)
    }))
  }));

  const newPb = {
    id: `pb_${ts}_${Math.random().toString(36).substring(2, 6)}`,
    title: newTitle,
    category: src.category || 'Infrastruktura',
    description: (descEl?.value || '').trim(),
    createdAt: new Date().toISOString().split('T')[0],
    stages: clonedStages
  };

  playbooksData.unshift(newPb);
  await savePlaybooksImmediately();
  window.closeClonePlaybookModal();
  renderKanbanPlaybookCards();
  updatePlaybooksHeaderCounts();

  if (pinRight && typeof window.pinPlaybookToRightSidebar === 'function') {
    await window.pinPlaybookToRightSidebar(newPb.id, { openSidebar: true });
  }
  openPlaybookDetailModal(newPb.id);
};

// ================= BIBLIOTEKA KOSTEK (CRUD + WSTAWIANIE DO PROCEDURY) ================= //

async function savePlaybookBlocksImmediately() {
  try {
    const res = await fetch('/api/playbook-blocks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blocks: playbookBlocksData })
    });
    if (!res.ok) {
      const err = await res.json();
      console.error('[PlaybookBlocks] Błąd zapisu na serwerze:', err);
    }
  } catch (err) {
    console.error('[PlaybookBlocks] Błąd połączenia sieciowego:', err);
  }
}

window.openPlaybookBlockModal = function(blockId = null) {
  const overlay = document.getElementById('playbookBlockModalOverlay');
  if (!overlay) return;

  currentEditingBlockId = blockId;
  const modalTitle = document.getElementById('playbookBlockModalTitle');
  const titleInput = document.getElementById('pbBlockTitleInput');
  const catSelect = document.getElementById('pbBlockCategorySelect');
  const descInput = document.getElementById('pbBlockDescInput');
  const tasksTextarea = document.getElementById('pbBlockTasksTextarea');

  if (blockId) {
    const blk = playbookBlocksData.find(b => b.id === blockId);
    if (!blk) return;
    if (modalTitle) modalTitle.textContent = 'EDYTUJ KOSTKĘ (MODUŁ ETAPU)';
    if (titleInput) titleInput.value = blk.title || '';
    if (catSelect) catSelect.value = blk.category || 'Inne';
    if (descInput) descInput.value = blk.description || '';
    if (tasksTextarea) tasksTextarea.value = (blk.tasks || []).join('\n');
  } else {
    if (modalTitle) modalTitle.textContent = 'NOWA KOSTKA (MODUŁ ETAPU)';
    if (titleInput) titleInput.value = '';
    if (catSelect) catSelect.value = 'Sprzęt';
    if (descInput) descInput.value = '';
    if (tasksTextarea) tasksTextarea.value = '';
  }

  overlay.style.display = 'flex';
  if (titleInput) setTimeout(() => titleInput.focus(), 40);
};

window.closePlaybookBlockModal = function() {
  const overlay = document.getElementById('playbookBlockModalOverlay');
  if (overlay) overlay.style.display = 'none';
  currentEditingBlockId = null;
};

window.submitPlaybookBlock = async function() {
  const titleInput = document.getElementById('pbBlockTitleInput');
  const catSelect = document.getElementById('pbBlockCategorySelect');
  const descInput = document.getElementById('pbBlockDescInput');
  const tasksTextarea = document.getElementById('pbBlockTasksTextarea');

  const title = titleInput ? titleInput.value.trim() : '';
  if (!title) {
    alert('Wprowadź nazwę kostki.');
    return;
  }

  const tasks = (tasksTextarea ? tasksTextarea.value : '')
    .split(/\r?\n/)
    .map(line => line.replace(/^[-*]\s*\[\s*[xX ]?\s*\]\s*/, '').replace(/^[-*]\s+/, '').trim())
    .filter(Boolean);

  if (currentEditingBlockId) {
    const blk = playbookBlocksData.find(b => b.id === currentEditingBlockId);
    if (blk) {
      blk.title = title;
      blk.category = catSelect ? catSelect.value : (blk.category || 'Moduł');
      blk.description = descInput ? descInput.value.trim() : (blk.description || '');
      blk.tasks = tasks;
    }
  } else {
    playbookBlocksData.push({
      id: 'blk_' + Date.now(),
      title,
      category: catSelect ? catSelect.value : 'Moduł',
      description: descInput ? descInput.value.trim() : '',
      tasks
    });
  }

  await savePlaybookBlocksImmediately();
  window.closePlaybookBlockModal();
  renderPlaybookBlocksGrid(document.getElementById('kpbSearchInput')?.value || '');
  updatePlaybooksHeaderCounts();
  showToast('Kostka została zapisana w bibliotece.', 'success');
};

window.duplicatePlaybookBlock = async function(blockId) {
  const blk = playbookBlocksData.find(b => b.id === blockId);
  if (!blk) return;

  playbookBlocksData.push({
    id: 'blk_' + Date.now(),
    title: `${blk.title} (Kopia)`,
    category: blk.category || 'Inne',
    description: blk.description || '',
    tasks: Array.isArray(blk.tasks) ? [...blk.tasks] : []
  });

  await savePlaybookBlocksImmediately();
  renderPlaybookBlocksGrid(document.getElementById('kpbSearchInput')?.value || '');
  updatePlaybooksHeaderCounts();
  showToast('Zduplikowano kostkę w bibliotece.', 'info');
};

window.deletePlaybookBlock = async function(blockId) {
  const blk = playbookBlocksData.find(b => b.id === blockId);
  if (!blk) return;
  if (!confirm(`Czy na pewno usunąć kostkę "${blk.title}" z biblioteki? Istniejące procedury nie zostaną zmienione.`)) {
    return;
  }

  playbookBlocksData = playbookBlocksData.filter(b => b.id !== blockId);
  await savePlaybookBlocksImmediately();
  renderPlaybookBlocksGrid(document.getElementById('kpbSearchInput')?.value || '');
  updatePlaybooksHeaderCounts();
  showToast('Usunięto kostkę z biblioteki.', 'info');
};

window.saveStageAsPlaybookBlock = async function(stageId) {
  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  if (!pb) return;
  const st = (pb.stages || []).find(s => s.id === stageId);
  if (!st) return;

  const cleanTitle = String(st.title || 'Nowa kostka').replace(/^Etap\s+[A-Z0-9]+:\s*/i, '').trim() || st.title;
  const tasks = (st.tasks || []).map(t => t.title).filter(Boolean);

  playbookBlocksData.push({
    id: 'blk_' + Date.now(),
    title: cleanTitle,
    category: pb.category || 'Inne',
    description: `Zapisano z procedury: ${pb.title}`,
    tasks
  });

  await savePlaybookBlocksImmediately();
  renderPlaybookBlocksGrid(document.getElementById('kpbSearchInput')?.value || '');
  updatePlaybooksHeaderCounts();
  showToast(`Etap "${cleanTitle}" zapisano w Bibliotece Kostek.`, 'success');
};

window.openInsertBlockModal = async function() {
  const overlay = document.getElementById('insertBlockModalOverlay');
  if (!overlay) return;
  if (!playbookBlocksData || playbookBlocksData.length === 0) {
    try {
      const res = await fetch('/api/playbook-blocks?t=' + Date.now());
      if (res.ok) {
        const data = await res.json();
        playbookBlocksData = data.blocks || [];
      }
    } catch (e) {}
  }
  const searchInput = document.getElementById('insertBlockSearchInput');
  if (searchInput) searchInput.value = '';
  renderInsertBlockList('');
  overlay.style.display = 'flex';
  if (searchInput) setTimeout(() => searchInput.focus(), 40);
};

window.closeInsertBlockModal = function() {
  const overlay = document.getElementById('insertBlockModalOverlay');
  if (overlay) overlay.style.display = 'none';
};

window.renderInsertBlockList = function(query = '') {
  const container = document.getElementById('insertBlockListContainer');
  if (!container) return;
  const q = (query || '').toLowerCase().trim();
  const list = playbookBlocksData.filter(blk => {
    if (!q) return true;
    return (blk.title || '').toLowerCase().includes(q) ||
           (blk.category || '').toLowerCase().includes(q);
  });

  if (list.length === 0) {
    container.innerHTML = `<div style="font-size:0.74rem; color:#71717a; padding:14px; text-align:center;">Brak pasujących kostek w bibliotece.</div>`;
    return;
  }

  container.innerHTML = list.map(blk => {
    const tCount = Array.isArray(blk.tasks) ? blk.tasks.length : 0;
    return `<div class="pb-builder-item" style="padding:8px 10px;">
      <div style="min-width:0; flex:1;">
        <div style="font-weight:700; color:#facc15; font-size:0.78rem;">${escapeHtml(blk.title)}</div>
        <div style="font-size:0.68rem; color:#a1a1aa;">${escapeHtml(blk.category || 'Inne')} | ${tCount} zadań${blk.description ? ' | ' + escapeHtml(blk.description) : ''}</div>
      </div>
      <button type="button" class="btn-action" style="padding:4px 10px; font-size:0.72rem; flex-shrink:0;" onclick="window.insertBlockIntoCurrentPlaybook('${blk.id}')">Wstaw</button>
    </div>`;
  }).join('');
};

window.insertBlockIntoCurrentPlaybook = async function(blockId) {
  const pb = playbooksData.find(p => p.id === currentActivePlaybookId);
  const blk = playbookBlocksData.find(b => b.id === blockId);
  if (!pb || !blk) return;

  if (!pb.stages) pb.stages = [];
  const newStage = instantiateStageFromBlock(blk, pb.stages.length);
  pb.stages.push(newStage);

  await savePlaybooksImmediately();
  window.closeInsertBlockModal();
  renderPlaybookDetailModalContent();
  renderKanbanPlaybookCards();
  showToast(`Wstawiono kostkę "${blk.title}" jako nowy etap.`, 'success');
};

async function savePlaybooksImmediately() {
  try {
    const res = await fetch('/api/playbooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playbooks: playbooksData })
    });
    if (!res.ok) {
      const err = await res.json();
      console.error('[Playbooks] Błąd zapisu na serwerze:', err);
    } else if (typeof window.renderRightSidebarPlaybook === 'function') {
      window.renderRightSidebarPlaybook();
    }
  } catch (err) {
    console.error('[Playbooks] Błąd połączenia sieciowego:', err);
  }
}

function triggerClientTextDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const downloadUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 2000);
}

function buildPlaybookMarkdown(pb) {
  const stages = pb.stages || [];
  const totalTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.length : 0), 0);
  const doneTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.filter(t => t.done).length : 0), 0);
  const percent = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);

  let md = `# ${pb.title || 'Procedura'}\n\n`;
  md += `- Kategoria: ${pb.category || 'Inne'}\n`;
  if (pb.createdAt) {
    md += `- Data utworzenia: ${pb.createdAt}\n`;
  }
  md += `- Postęp realizacji: ${doneTasks} / ${totalTasks} (${percent}%)\n\n`;

  if (pb.description) {
    md += `> ${String(pb.description).replace(/\r?\n/g, '\n> ')}\n\n`;
  }

  stages.forEach(st => {
    const stageTasks = st.tasks || [];
    const stDone = stageTasks.filter(t => t.done).length;
    md += `## ${st.title || 'Etap'} (${stDone}/${stageTasks.length})\n\n`;
    if (stageTasks.length === 0) {
      md += `_Brak zadań w tym etapie._\n\n`;
    } else {
      stageTasks.forEach(tsk => {
        md += `- [${tsk.done ? 'x' : ' '}] ${tsk.title || ''}\n`;
      });
      md += `\n`;
    }
  });

  return md.trim() + '\n';
}

function buildPlaybookStandaloneHtml(pb) {
  const stages = pb.stages || [];
  const totalTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.length : 0), 0);
  const doneTasks = stages.reduce((acc, st) => acc + (st.tasks ? st.tasks.filter(t => t.done).length : 0), 0);
  const percent = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);
  const isCompleted = totalTasks > 0 && doneTasks === totalTasks;

  const stagesHtml = stages.map((st, sIdx) => {
    const stageTasks = st.tasks || [];
    const stDone = stageTasks.filter(t => t.done).length;
    const isStDone = stageTasks.length > 0 && stDone === stageTasks.length;

    const tasksHtml = stageTasks.length === 0
      ? '<div class="empty-stage">Brak zadań w tym etapie.</div>'
      : stageTasks.map((tsk, tIdx) => {
          const chkId = `pb_chk_${sIdx}_${tIdx}`;
          return `<label class="task-row" for="${chkId}">
            <input type="checkbox" id="${chkId}" class="pb-chk" ${tsk.done ? 'checked' : ''} onchange="recalcProgress()" />
            <span class="task-text ${tsk.done ? 'done' : ''}">${escapeHtml(tsk.title || '')}</span>
          </label>`;
        }).join('');

    return `<section class="stage-card ${isStDone ? 'stage-done' : ''}" data-stage-idx="${sIdx}">
      <div class="stage-head">
        <span class="stage-title">${escapeHtml(st.title || 'Etap')}</span>
        <span class="stage-count">(${stDone}/${stageTasks.length})</span>
      </div>
      <div class="task-list">${tasksHtml}</div>
    </section>`;
  }).join('');

  const inlineStyles = `
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #0c0c0e; color: #e4e4e7; padding: 24px; line-height: 1.5; max-width: 920px; margin: 0 auto; }
    .pb-header { border-bottom: 1px solid #27272a; padding-bottom: 14px; margin-bottom: 18px; }
    .pb-meta { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 8px; font-size: 0.78rem; color: #a1a1aa; }
    .pb-cat { background: #27272a; color: #facc15; padding: 2px 8px; border-radius: 4px; font-weight: 700; text-transform: uppercase; font-size: 0.7rem; letter-spacing: 0.5px; }
    h1 { margin: 0 0 8px 0; font-size: 1.5rem; color: #ffffff; }
    .pb-desc { margin: 0; font-size: 0.88rem; color: #a1a1aa; }
    .progress-box { background: #141416; border: 1px solid #27272a; border-radius: 6px; padding: 12px 14px; margin-bottom: 18px; }
    .progress-head { display: flex; justify-content: space-between; font-size: 0.8rem; font-weight: 600; margin-bottom: 6px; color: #d4d4d8; }
    .progress-bar { width: 100%; height: 8px; background: #27272a; border-radius: 4px; overflow: hidden; }
    .progress-fill { height: 100%; background: ${isCompleted ? '#10b981' : '#eab308'}; transition: width 0.2s ease; }
    .stage-card { background: #141416; border: 1px solid #27272a; border-radius: 6px; margin-bottom: 14px; overflow: hidden; }
    .stage-card.stage-done { border-color: #065f46; }
    .stage-head { background: #18181b; padding: 10px 14px; border-bottom: 1px solid #27272a; display: flex; justify-content: space-between; align-items: center; font-weight: 700; font-size: 0.9rem; color: #facc15; }
    .stage-count { font-size: 0.78rem; color: #a1a1aa; font-weight: 600; }
    .task-row { display: flex; align-items: flex-start; gap: 10px; padding: 9px 14px; border-top: 1px solid #202024; cursor: pointer; font-size: 0.85rem; }
    .task-row:first-child { border-top: none; }
    .task-row:hover { background: #1c1c20; }
    .pb-chk { margin-top: 3px; accent-color: #eab308; width: 15px; height: 15px; cursor: pointer; flex-shrink: 0; }
    .task-text.done { text-decoration: line-through; color: #71717a; }
    .empty-stage { padding: 10px 14px; font-size: 0.8rem; color: #71717a; font-style: italic; }
    .export-footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #27272a; font-size: 0.74rem; color: #71717a; text-align: center; }
  `;

  return `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(pb.title || 'Procedura')} - KnowOps Wiki Playbook</title>
  <style>${inlineStyles}</style>
</head>
<body>
  <header class="pb-header">
    <div class="pb-meta">
      <span class="pb-cat">${escapeHtml(pb.category || 'Inne')}</span>
      ${pb.createdAt ? `<span>Utworzono: ${escapeHtml(pb.createdAt)}</span>` : ''}
    </div>
    <h1>${escapeHtml(pb.title || 'Procedura')}</h1>
    ${pb.description ? `<p class="pb-desc">${escapeHtml(pb.description)}</p>` : ''}
  </header>

  <div class="progress-box">
    <div class="progress-head">
      <span id="pbProgText">Postęp realizacji: ${doneTasks} / ${totalTasks} zadań (${percent}%)</span>
      <span id="pbProgPct">${percent}%</span>
    </div>
    <div class="progress-bar">
      <div id="pbProgFill" class="progress-fill" style="width:${percent}%;"></div>
    </div>
  </div>

  <main>${stagesHtml}</main>

  <footer class="export-footer">
    Procedura wyeksportowana z KnowOps Wiki w dniu ${new Date().toLocaleString('pl-PL')} (samodzielny dokument HTML).
  </footer>

  <script>
    function recalcProgress() {
      const stages = document.querySelectorAll('.stage-card');
      let total = 0;
      let done = 0;
      stages.forEach(st => {
        const chks = st.querySelectorAll('.pb-chk');
        let stDone = 0;
        chks.forEach(chk => {
          total++;
          const txt = chk.nextElementSibling;
          if (chk.checked) {
            done++;
            stDone++;
            if (txt) txt.classList.add('done');
          } else {
            if (txt) txt.classList.remove('done');
          }
        });
        const countEl = st.querySelector('.stage-count');
        if (countEl) countEl.textContent = '(' + stDone + '/' + chks.length + ')';
        if (chks.length > 0 && stDone === chks.length) {
          st.classList.add('stage-done');
        } else {
          st.classList.remove('stage-done');
        }
      });
      const pct = total === 0 ? 0 : Math.round((done / total) * 100);
      const txtEl = document.getElementById('pbProgText');
      const pctEl = document.getElementById('pbProgPct');
      const fillEl = document.getElementById('pbProgFill');
      if (txtEl) txtEl.textContent = 'Postęp realizacji: ' + done + ' / ' + total + ' zadań (' + pct + '%)';
      if (pctEl) pctEl.textContent = pct + '%';
      if (fillEl) {
        fillEl.style.width = pct + '%';
        fillEl.style.background = (total > 0 && done === total) ? '#10b981' : '#eab308';
      }
    }
  <\/script>
</body>
</html>`;
}

window.exportPlaybookMarkdown = function(playbookId) {
  const pb = playbooksData.find(p => p.id === playbookId);
  if (!pb) return;
  const md = buildPlaybookMarkdown(pb);
  const safeName = (pb.title || 'procedura').replace(/[<>:"/\\|?*]/g, '_').trim() || 'procedura';
  triggerClientTextDownload(md, `${safeName}.md`, 'text/markdown;charset=utf-8');
};

window.exportCurrentPlaybookMarkdown = function() {
  if (!currentActivePlaybookId) return;
  window.exportPlaybookMarkdown(currentActivePlaybookId);
};

window.exportPlaybookHtml = function(playbookId) {
  const pb = playbooksData.find(p => p.id === playbookId);
  if (!pb) return;
  const html = buildPlaybookStandaloneHtml(pb);
  const safeName = (pb.title || 'procedura').replace(/[<>:"/\\|?*]/g, '_').trim() || 'procedura';
  triggerClientTextDownload(html, `${safeName}.html`, 'text/html;charset=utf-8');
};

window.exportCurrentPlaybookHtml = function() {
  if (!currentActivePlaybookId) return;
  window.exportPlaybookHtml(currentActivePlaybookId);
};

function renderPassphraseGenerator() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Hasłomat SecOps';

  contentArea.innerHTML = `<div class="passgen-box" style="max-width:700px; background:#111; border:1px solid #333; padding:20px; border-radius:6px;">
    <h2 style="color:var(--sw-gold); margin-bottom:6px;">HASŁOMAT SECOPS (SŁOWNIKOWY GENERATOR HASEŁ)</h2>
    <p style="font-size:0.75rem; color:#aaa; margin-bottom:16px;">Generowanie odpornych haseł słownikowych (Diceware) z estymacją entropii Shannona w bitach.</p>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:16px;">
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Liczba słów:</label>
        <select id="passWordsCount" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px;">
          <option value="4">4 słowa (~51 bitów entropii)</option>
          <option value="5" selected>5 słów (~64 bity entropii - zalecane)</option>
          <option value="6">6 słów (~77 bitów entropii)</option>
        </select>
      </div>
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Separator:</label>
        <select id="passSeparator" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px;">
          <option value="-">Myślnik (-)</option>
          <option value=".">Kropka (.)</option>
          <option value="_">Podkreślenie (_)</option>
          <option value=" ">Spacja ( )</option>
        </select>
      </div>
    </div>

    <button class="btn-action" onclick="generatePassphraseNow()" style="margin-bottom:16px;">Wygeneruj Bezpieczne Hasło</button>

    <div id="passphraseResult" style="display:none; background:#18181b; border:1px solid #333; padding:14px; border-radius:4px;">
      <div style="font-size:0.75rem; color:#888; margin-bottom:4px;">Wygenerowane Hasło:</div>
      <div id="generatedPassphraseText" style="font-family:monospace; font-size:1.1rem; color:var(--sw-gold); font-weight:700; word-break:break-all; margin-bottom:8px;"></div>
      <div id="entropyInfo" style="font-size:0.7rem; color:#34d399;"></div>
    </div>
  </div>`;
}

function generatePassphraseNow() {
  const wordList = ['alfa', 'brawo', 'cyfra', 'delta', 'ekran', 'fizyka', 'granit', 'haslo', 'impuls', 'jantar', 'kabel', 'laser', 'marta', 'numer', 'optyka', 'piston', 'radar', 'serwer', 'twardy', 'wirus', 'ziemia', 'wektor', 'baza', 'skrypt', 'pamięć'];
  const count = parseInt(document.getElementById('passWordsCount').value, 10);
  const sep = document.getElementById('passSeparator').value;

  let chosen = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(Math.random() * wordList.length);
    chosen.push(wordList[r]);
  }

  const pass = chosen.join(sep);
  const entropy = Math.round(count * Math.log2(wordList.length));

  document.getElementById('generatedPassphraseText').innerText = pass;
  document.getElementById('entropyInfo').innerText = `Estymowana entropia: ~${entropy} bitów.`;
  document.getElementById('passphraseResult').style.display = 'block';
}

function renderCidrCalculator() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Kalkulator CIDR';

  contentArea.innerHTML = `<div class="cidr-box" style="max-width:700px; background:#111; border:1px solid #333; padding:20px; border-radius:6px;">
    <h2 style="color:var(--sw-gold); margin-bottom:6px;">KALKULATOR SIECI IP I MASKI CIDR</h2>
    <p style="font-size:0.75rem; color:#aaa; margin-bottom:16px;">Przeliczanie podsieci IPv4, maski podsieci, liczby adresów, zakresu użytkowego oraz podgląd binarny.</p>

    <div style="display:grid; grid-template-columns:2fr 1fr; gap:12px; margin-bottom:16px;">
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Adres IP i Maska (CIDR):</label>
        <input type="text" id="cidrInput" value="192.168.1.135/24" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px;" placeholder="np. 10.0.0.0/16">
      </div>
      <div style="display:flex; align-items:flex-end;">
        <button class="btn-action" onclick="calculateCidrNow()" style="width:100%;">Przelicz Podsieć</button>
      </div>
    </div>

    <div id="cidrResult" style="display:none; background:#18181b; border:1px solid #333; padding:14px; border-radius:4px; font-size:0.8rem;">
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:14px;">
        <div><strong>Adres Sieci:</strong> <span id="resNetIp" style="color:var(--sw-gold);"></span></div>
        <div><strong>Maska Podsieci:</strong> <span id="resSubnetMask" style="color:var(--sw-gold);"></span></div>
        <div><strong>Pierwszy Host:</strong> <span id="resFirstIp"></span></div>
        <div><strong>Ostatni Host:</strong> <span id="resLastIp"></span></div>
        <div><strong>Adres Rozgłoszeniowy:</strong> <span id="resBcastIp"></span></div>
        <div><strong>Liczba Hostów:</strong> <span id="resHostsCount" style="color:#34d399;"></span></div>
      </div>
      
      <div style="margin-top:14px; padding-top:12px; border-top:1px dashed #333; font-family:monospace; font-size:0.82rem; color:#ffffff; line-height:1.5; letter-spacing:0.5px;">
        <div>IP (Binarnie):    <span id="binIp" style="color:var(--sw-gold); font-weight:700;"></span></div>
        <div>Maska (Binarnie): <span id="binMask" style="color:#ffffff; font-weight:700;"></span></div>
        <div>Sieć (Binarnie):  <span id="binNet" style="color:#ffffff; font-weight:700;"></span></div>
      </div>

      <div id="subnetSplitterBox" style="margin-top: 18px; padding-top: 14px; border-top: 1px solid #333;">
        <h3 style="color:#fff; font-size:0.85rem; margin-bottom:8px;">PODZIAŁ NA PODSIECI (SUBNETTING)</h3>
        <div style="display:grid; grid-template-columns:2fr 1fr; gap:12px; margin-bottom:12px;">
          <div>
            <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.7rem;">Wybierz liczbę podsieci:</label>
            <select id="splitCountSelect" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.75rem;">
              <option value="2">2 podsieci (+1 bit maski)</option>
              <option value="4">4 podsieci (+2 bity maski)</option>
              <option value="8">8 podsieci (+3 bity maski)</option>
              <option value="16">16 podsieci (+4 bity maski)</option>
              <option value="32">32 podsieci (+5 bitów maski)</option>
              <option value="64">64 podsieci (+6 bitów maski)</option>
            </select>
          </div>
          <div style="display:flex; align-items:flex-end;">
            <button class="btn-action" onclick="splitSubnetNow()" style="width:100%; font-size:0.75rem; padding:6px 0;">Podziel Sieć</button>
          </div>
        </div>
        
        <div id="splitResultsTableContainer" style="display:none; max-height: 250px; overflow-y: auto; border: 1px solid #222; border-radius: 4px; margin-top: 10px;">
          <table style="width:100%; border-collapse:collapse; font-size:0.72rem; text-align:left; color:#ccc;">
            <thead>
              <tr style="background:#18181b; border-bottom:1px solid #333;">
                <th style="padding:6px; color:var(--sw-gold);">#</th>
                <th style="padding:6px; color:var(--sw-gold);">Podsieć (CIDR)</th>
                <th style="padding:6px; color:var(--sw-gold);">Zakres Hostów</th>
                <th style="padding:6px; color:var(--sw-gold);">Rozgłoszeniowy (Broadcast)</th>
              </tr>
            </thead>
            <tbody id="splitResultsTableBody"></tbody>
          </table>
        </div>
      </div>
    </div>
  </div>`;
}

function calculateCidrNow() {
  const val = document.getElementById('cidrInput').value.trim();
  const parts = val.split('/');
  if (parts.length !== 2) {
    alert('Wprowadź poprawny format CIDR np. 192.168.1.0/24');
    return;
  }

  const ipStr = parts[0];
  const maskBits = parseInt(parts[1], 10);

  const ipRegex = /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
  if (!ipRegex.test(ipStr)) {
    alert('Wprowadź poprawny adres IPv4 (np. 192.168.1.135)');
    return;
  }

  if (isNaN(maskBits) || maskBits < 0 || maskBits > 32) {
    alert('Maska CIDR musi być z zakresu 0 - 32');
    return;
  }

  function ipToLong(ip) {
    return ip.split('.').reduce((acc, octet) => (acc << 8) + parseInt(octet, 10), 0) >>> 0;
  }

  function longToIp(long) {
    return [
      (long >>> 24) & 255,
      (long >>> 16) & 255,
      (long >>> 8) & 255,
      long & 255
    ].join('.');
  }

  function ipToBinaryString(long) {
    const binary = (long >>> 0).toString(2).padStart(32, '0');
    return [
      binary.substring(0, 8),
      binary.substring(8, 16),
      binary.substring(16, 24),
      binary.substring(24, 32)
    ].join('.');
  }

  const ipLong = ipToLong(ipStr);
  const maskLong = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  const netLong = (ipLong & maskLong) >>> 0;
  const bcastLong = (netLong | ~maskLong) >>> 0;

  let firstHostStr = '';
  let lastHostStr = '';
  let usableHosts = 0;
  const totalHosts = Math.pow(2, 32 - maskBits);

  if (maskBits <= 30) {
    firstHostStr = longToIp(netLong + 1);
    lastHostStr = longToIp(bcastLong - 1);
    usableHosts = totalHosts - 2;
  } else if (maskBits === 31) {
    firstHostStr = longToIp(netLong);
    lastHostStr = longToIp(bcastLong);
    usableHosts = 2;
  } else if (maskBits === 32) {
    firstHostStr = longToIp(netLong);
    lastHostStr = longToIp(netLong);
    usableHosts = 1;
  }

  document.getElementById('resNetIp').innerText = longToIp(netLong);
  document.getElementById('resSubnetMask').innerText = `${longToIp(maskLong)} (/${maskBits})`;
  document.getElementById('resFirstIp').innerText = firstHostStr;
  document.getElementById('resLastIp').innerText = lastHostStr;
  document.getElementById('resBcastIp').innerText = longToIp(bcastLong);
  document.getElementById('resHostsCount').innerText = `${usableHosts} (ogółem: ${totalHosts})`;

  document.getElementById('binIp').innerText = ipToBinaryString(ipLong);
  document.getElementById('binMask').innerText = ipToBinaryString(maskLong);
  document.getElementById('binNet').innerText = ipToBinaryString(netLong);

  // Ukryj stare wyniki podziału
  document.getElementById('splitResultsTableContainer').style.display = 'none';

  document.getElementById('cidrResult').style.display = 'block';
}

window.splitSubnetNow = function() {
  const val = document.getElementById('cidrInput').value.trim();
  const parts = val.split('/');
  if (parts.length !== 2) return;

  const ipStr = parts[0];
  const maskBits = parseInt(parts[1], 10);
  const borrowBits = parseInt(document.getElementById('splitCountSelect').value, 10);
  const newMaskBits = maskBits + Math.log2(borrowBits);

  if (newMaskBits > 32) {
    alert(`Nie można podzielić sieci /${maskBits} na ${borrowBits} podsieci, ponieważ maska przekroczyłaby /32.`);
    return;
  }

  function ipToLong(ip) {
    return ip.split('.').reduce((acc, octet) => (acc << 8) + parseInt(octet, 10), 0) >>> 0;
  }

  function longToIp(long) {
    return [
      (long >>> 24) & 255,
      (long >>> 16) & 255,
      (long >>> 8) & 255,
      long & 255
    ].join('.');
  }

  const ipLong = ipToLong(ipStr);
  const maskLong = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  const netLong = (ipLong & maskLong) >>> 0;

  const newSubnetSize = Math.pow(2, 32 - newMaskBits);
  const tbody = document.getElementById('splitResultsTableBody');
  tbody.innerHTML = '';

  for (let i = 0; i < borrowBits; i++) {
    const subNetLong = (netLong + i * newSubnetSize) >>> 0;
    const subBcastLong = (subNetLong + newSubnetSize - 1) >>> 0;

    let hostRangeStr = '';
    if (newMaskBits <= 30) {
      hostRangeStr = `${longToIp(subNetLong + 1)} - ${longToIp(subBcastLong - 1)}`;
    } else if (newMaskBits === 31) {
      hostRangeStr = `${longToIp(subNetLong)} - ${longToIp(subBcastLong)}`;
    } else {
      hostRangeStr = `${longToIp(subNetLong)}`;
    }

    const tr = document.createElement('tr');
    tr.style.borderBottom = '1px solid #222';
    tr.style.background = i % 2 === 0 ? '#111' : '#0c0c0c';
    tr.innerHTML = `
      <td style="padding:6px; color:#888;">#${i + 1}</td>
      <td style="padding:6px; font-weight:bold; color:var(--sw-gold);">${longToIp(subNetLong)}/${newMaskBits}</td>
      <td style="padding:6px;">${hostRangeStr}</td>
      <td style="padding:6px; color:#aaa;">${longToIp(subBcastLong)}</td>
    `;
    tbody.appendChild(tr);
  }

  document.getElementById('splitResultsTableContainer').style.display = 'block';
}

function renderRaidCalculator() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Kalkulator RAID &amp; ZFS';

  contentArea.innerHTML = `<div class="raid-box" style="max-width:700px; background:#111; border:1px solid #333; padding:20px; border-radius:6px; line-height:1.5;">
    <h2 style="color:var(--sw-gold); margin-bottom:6px;">KALKULATOR POJEMNOŚCI I WYDAJNOŚCI RAID / ZFS</h2>
    <p style="font-size:0.75rem; color:#aaa; margin-bottom:16px;">Szybkie planowanie i szacowanie przestrzeni dyskowej oraz wydajności I/O macierzy standardowych oraz systemów plików ZFS.</p>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:12px;">
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Typ macierzy (RAID/ZFS):</label>
        <select id="raidType" onchange="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
          <option value="raid0">RAID 0 (Striping - wydajność)</option>
          <option value="raid1">RAID 1 (Mirroring - bezpieczeństwo)</option>
          <option value="raid5">RAID 5 / ZFS RAIDZ1 (Pojedyncza parzystość)</option>
          <option value="raid6">RAID 6 / ZFS RAIDZ2 (Podwójna parzystość)</option>
          <option value="raidz3">ZFS RAIDZ3 (Potrójna parzystość)</option>
          <option value="raid10" selected>RAID 10 / ZFS Mirror Stripe (Przeplatany mirror)</option>
        </select>
      </div>
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Typ i szybkość dysku bazowego:</label>
        <select id="raidDriveType" onchange="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
          <option value="hdd">HDD 7.2k RPM (~150 MB/s)</option>
          <option value="sata_ssd" selected>SATA SSD (~500 MB/s)</option>
          <option value="nvme_ssd">NVMe SSD (~3000 MB/s)</option>
        </select>
      </div>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:12px; margin-bottom:12px;">
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Liczba dysków:</label>
        <input type="number" id="raidDriveCount" value="4" min="2" max="32" oninput="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
      </div>
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Pojemność jednego dysku:</label>
        <input type="number" id="raidDriveSize" value="2" min="1" step="any" oninput="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
      </div>
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Jednostka:</label>
        <select id="raidDriveUnit" onchange="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
          <option value="TB" selected>TB (Terabajty)</option>
          <option value="GB">GB (Gigabajty)</option>
        </select>
      </div>
    </div>

    <div id="raidValidationError" style="color:#ef4444; font-size:0.75rem; font-weight:bold; margin-top:8px; display:none; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); padding:8px; border-radius:4px;"></div>

    <div id="raidResultBox" style="margin-top:16px; background:#18181b; border:1px solid #333; padding:14px; border-radius:4px; font-size:0.8rem; display:none;">
      <div style="margin-bottom:8px;"><strong>Pojemność użyteczna (Netto):</strong> <span id="raidUsableSpace" style="color:var(--sw-gold); font-weight:bold; font-size:0.95rem;"></span></div>
      <div style="margin-bottom:8px;"><strong>Narzut nadmiarowości (Parity/Mirror):</strong> <span id="raidOverheadSpace" style="color:#ffffff;"></span></div>
      <div style="margin-bottom:8px;"><strong>Odporność na awarie:</strong> <span id="raidFaultTolerance" style="color:#ffffff; font-weight:bold;"></span></div>
      <div style="margin-bottom:8px;"><strong>Szacowana wydajność odczytu:</strong> <span id="raidReadSpeed" style="color:#ffffff;"></span></div>
      <div style="margin-bottom:8px;"><strong>Szacowana wydajność zapisu:</strong> <span id="raidWriteSpeed" style="color:#ffffff;"></span></div>
    </div>
  </div>`;

  calculateRaidNow();
}

window.calculateRaidNow = function() {
  const type = document.getElementById('raidType').value;
  const n = parseInt(document.getElementById('raidDriveCount').value, 10);
  const size = parseFloat(document.getElementById('raidDriveSize').value);
  const unit = document.getElementById('raidDriveUnit').value;
  const driveType = document.getElementById('raidDriveType').value;
  const errorDiv = document.getElementById('raidValidationError');
  const resultBox = document.getElementById('raidResultBox');

  if (!errorDiv || !resultBox) return;

  if (isNaN(n) || n < 2) {
    errorDiv.innerText = 'Liczba dysków musi wynosić co najmniej 2.';
    errorDiv.style.display = 'block';
    resultBox.style.display = 'none';
    return;
  }
  if (isNaN(size) || size <= 0) {
    errorDiv.innerText = 'Pojemność dysku musi być większa od 0.';
    errorDiv.style.display = 'block';
    resultBox.style.display = 'none';
    return;
  }

  let isError = false;

  if (type === 'raid5' && n < 3) {
    errorDiv.innerText = 'RAID 5 / ZFS RAIDZ1 wymaga minimum 3 dysków.';
    isError = true;
  } else if (type === 'raid6' && n < 4) {
    errorDiv.innerText = 'RAID 6 / ZFS RAIDZ2 wymaga minimum 4 dysków.';
    isError = true;
  } else if (type === 'raidz3' && n < 5) {
    errorDiv.innerText = 'ZFS RAIDZ3 wymaga minimum 5 dysków.';
    isError = true;
  } else if (type === 'raid10') {
    if (n < 4) {
      errorDiv.innerText = 'RAID 10 wymaga minimum 4 dysków.';
      isError = true;
    } else if (n % 2 !== 0) {
      errorDiv.innerText = 'RAID 10 wymaga parzystej liczby dysków.';
      isError = true;
    }
  }

  if (isError) {
    errorDiv.style.display = 'block';
    resultBox.style.display = 'none';
    return;
  }

  errorDiv.style.display = 'none';
  resultBox.style.display = 'block';

  let dSpeedRead = 150;
  let dSpeedWrite = 150;
  if (driveType === 'sata_ssd') {
    dSpeedRead = 500;
    dSpeedWrite = 480;
  } else if (driveType === 'nvme_ssd') {
    dSpeedRead = 3000;
    dSpeedWrite = 2500;
  }

  let usable = 0;
  let tolerance = '';
  let readSpeed = 0;
  let writeSpeed = 0;

  switch(type) {
    case 'raid0':
      usable = n * size;
      tolerance = '0 dysków (awaria dowolnego dysku niszczy macierz)';
      readSpeed = n * dSpeedRead;
      writeSpeed = n * dSpeedWrite;
      break;
    case 'raid1':
      usable = size;
      tolerance = `${n - 1} dysków (wymaga przetrwania co najmniej 1 dysku)`;
      readSpeed = n * dSpeedRead;
      writeSpeed = dSpeedWrite;
      break;
    case 'raid5':
      usable = (n - 1) * size;
      tolerance = '1 dysk';
      readSpeed = (n - 1) * dSpeedRead;
      writeSpeed = (n / 4) * dSpeedWrite; // szacunek write penalty
      break;
    case 'raid6':
      usable = (n - 2) * size;
      tolerance = '2 dyski';
      readSpeed = (n - 2) * dSpeedRead;
      writeSpeed = (n / 6) * dSpeedWrite; // szacunek write penalty
      break;
    case 'raidz3':
      usable = (n - 3) * size;
      tolerance = '3 dyski';
      readSpeed = (n - 3) * dSpeedRead;
      writeSpeed = (n / 8) * dSpeedWrite;
      break;
    case 'raid10':
      usable = (n / 2) * size;
      tolerance = 'od 1 do ' + (n / 2) + ' dysków (maks. 1 dysk na parę mirror)';
      readSpeed = n * dSpeedRead;
      writeSpeed = (n / 2) * dSpeedWrite;
      break;
  }

  const overhead = (n * size) - usable;

  document.getElementById('raidUsableSpace').innerText = `${usable.toFixed(2)} ${unit}`;
  document.getElementById('raidOverheadSpace').innerText = `${overhead.toFixed(2)} ${unit} (${((overhead / (n * size)) * 100).toFixed(0)}%)`;
  document.getElementById('raidFaultTolerance').innerText = tolerance;
  document.getElementById('raidReadSpeed').innerText = `~${readSpeed.toFixed(0)} MB/s (${(readSpeed / dSpeedRead).toFixed(1)}x prędkości pojedynczego dysku)`;
  document.getElementById('raidWriteSpeed').innerText = `~${writeSpeed.toFixed(0)} MB/s (${(writeSpeed / dSpeedWrite).toFixed(1)}x prędkości pojedynczego dysku)`;
};

function renderServerMonitor() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Monitor Serwera';

  contentArea.innerHTML = `<div class="monitor-box" style="max-width:800px; background:#111; border:1px solid #333; padding:20px; border-radius:6px; line-height:1.5;">
    <h2 style="color:var(--sw-gold); margin-bottom:4px;">MONITOR ZASOBÓW SERWERA</h2>
    <p style="font-size:0.75rem; color:#aaa; margin-bottom:20px;">Dane o obciążeniu podzespołów systemowych pobierane na żywo z serwera w odstępie 3-sekundowym.</p>

    <div id="monitorErrorMsg" style="color:#ef4444; font-size:0.75rem; font-weight:bold; margin-bottom:12px; display:none; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); padding:8px; border-radius:4px;"></div>

    <div style="display:grid; grid-template-columns:1fr; gap:16px; margin-bottom:20px;">
      <!-- CPU CARD -->
      <div style="background:#18181b; border:1px solid #333; padding:14px; border-radius:4px;">
        <div style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:0.78rem;">
          <span style="font-weight:bold; color:#fff;">PROCESOR (CPU)</span>
          <span id="cpuUsageVal" style="color:var(--sw-gold); font-weight:bold;">0.0%</span>
        </div>
        <div style="background:#222; border-radius:4px; height:10px; overflow:hidden; width:100%;">
          <div id="cpuUsageBar" style="background:#10b981; height:100%; width:0%; transition:width 0.4s ease, background-color 0.4s ease;"></div>
        </div>
      </div>

      <!-- RAM CARD -->
      <div style="background:#18181b; border:1px solid #333; padding:14px; border-radius:4px;">
        <div style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:0.78rem;">
          <span style="font-weight:bold; color:#fff;">PAMIĘĆ RAM</span>
          <span id="ramUsageVal" style="color:var(--sw-gold); font-weight:bold;">0 / 0 MB (0%)</span>
        </div>
        <div style="background:#222; border-radius:4px; height:10px; overflow:hidden; width:100%;">
          <div id="ramUsageBar" style="background:#10b981; height:100%; width:0%; transition:width 0.4s ease, background-color 0.4s ease;"></div>
        </div>
      </div>

      <!-- DISK CARD -->
      <div style="background:#18181b; border:1px solid #333; padding:14px; border-radius:4px;">
        <div style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:0.78rem;">
          <span style="font-weight:bold; color:#fff;">ZASOBY DYSKOWE (/)</span>
          <span id="diskUsageVal" style="color:var(--sw-gold); font-weight:bold;">0 / 0 GB (0%)</span>
        </div>
        <div style="background:#222; border-radius:4px; height:10px; overflow:hidden; width:100%;">
          <div id="diskUsageBar" style="background:#10b981; height:100%; width:0%; transition:width 0.4s ease, background-color 0.4s ease;"></div>
        </div>
      </div>
    </div>

    <!-- SYSTEM SYSTEM INFO -->
    <div style="background:#18181b; border:1px solid #333; padding:14px; border-radius:4px; font-size:0.78rem;">
      <h3 style="color:var(--sw-gold); font-size:0.82rem; margin-top:0; margin-bottom:10px; border-bottom:1px solid #222; padding-bottom:6px;">INFORMACJE O SYSTEMIE OPERACYJNYM</h3>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
        <div><strong>Serwer (Hostname):</strong> <span id="sysHostname" style="color:#ccc;">-</span></div>
        <div><strong>System (Platform):</strong> <span id="sysPlatform" style="color:#ccc;">-</span></div>
        <div><strong>Model procesora:</strong> <span id="sysCpuModel" style="color:#ccc;">-</span></div>
        <div><strong>Rdzenie logiczne:</strong> <span id="sysCpuCores" style="color:#ccc;">-</span></div>
        <div><strong>Czas działania (Uptime):</strong> <span id="sysUptime" style="color:#ccc;">-</span></div>
        <div><strong>Wersja jądra (Kernel):</strong> <span id="sysKernel" style="color:#ccc;">-</span></div>
      </div>
    </div>
  </div>`;

  async function updateMonitor() {
    try {
      const res = await fetch('/api/server-stats');
      if (!res.ok) throw new Error('Błąd komunikacji z serwerem statystyk');
      const data = await res.json();

      const errorDiv = document.getElementById('monitorErrorMsg');
      if (errorDiv) errorDiv.style.display = 'none';

      // Update CPU
      const cpuUsage = data.cpu.usage;
      const cpuValSpan = document.getElementById('cpuUsageVal');
      const cpuBar = document.getElementById('cpuUsageBar');
      if (cpuValSpan) cpuValSpan.innerText = `${cpuUsage.toFixed(1)}%`;
      if (cpuBar) {
        cpuBar.style.width = `${cpuUsage}%`;
        cpuBar.style.backgroundColor = cpuUsage > 85 ? '#ef4444' : (cpuUsage > 70 ? '#f59e0b' : '#10b981');
      }

      // Update RAM
      const ram = data.ram;
      const ramValSpan = document.getElementById('ramUsageVal');
      const ramBar = document.getElementById('ramUsageBar');
      const ramUsedMb = ram.used / (1024 * 1024);
      const ramTotalMb = ram.total / (1024 * 1024);
      if (ramValSpan) ramValSpan.innerText = `${ramUsedMb.toFixed(0)} / ${ramTotalMb.toFixed(0)} MB (${ram.percent.toFixed(0)}%)`;
      if (ramBar) {
        ramBar.style.width = `${ram.percent}%`;
        ramBar.style.backgroundColor = ram.percent > 85 ? '#ef4444' : (ram.percent > 70 ? '#f59e0b' : '#10b981');
      }

      // Update Disk
      const disk = data.disk;
      const diskValSpan = document.getElementById('diskUsageVal');
      const diskBar = document.getElementById('diskUsageBar');
      const diskUsedGb = disk.used / (1024 * 1024 * 1024);
      const diskTotalGb = disk.total / (1024 * 1024 * 1024);
      if (diskValSpan) diskValSpan.innerText = `${diskUsedGb.toFixed(1)} / ${diskTotalGb.toFixed(1)} GB (${disk.percent.toFixed(0)}%)`;
      if (diskBar) {
        diskBar.style.width = `${disk.percent}%`;
        diskBar.style.backgroundColor = disk.percent > 90 ? '#ef4444' : (disk.percent > 75 ? '#f59e0b' : '#10b981');
      }

      // Update System Info
      const os = data.os;
      const hostnameSpan = document.getElementById('sysHostname');
      const platformSpan = document.getElementById('sysPlatform');
      const cpuModelSpan = document.getElementById('sysCpuModel');
      const cpuCoresSpan = document.getElementById('sysCpuCores');
      const uptimeSpan = document.getElementById('sysUptime');
      const kernelSpan = document.getElementById('sysKernel');

      if (hostnameSpan) hostnameSpan.innerText = os.hostname;
      if (platformSpan) platformSpan.innerText = `${os.platform} (${os.type})`;
      if (cpuModelSpan) cpuModelSpan.innerText = os.cpuModel;
      if (cpuCoresSpan) cpuCoresSpan.innerText = `${os.cpuCores} vCPU`;
      if (kernelSpan) kernelSpan.innerText = os.release;

      if (uptimeSpan) {
        const u = os.uptime;
        const days = Math.floor(u / 86400);
        const hours = Math.floor((u % 86400) / 3600);
        const mins = Math.floor((u % 3600) / 60);
        let uptimeStr = '';
        if (days > 0) uptimeStr += `${days} d, `;
        if (hours > 0 || days > 0) uptimeStr += `${hours} h, `;
        uptimeStr += `${mins} m`;
        uptimeSpan.innerText = uptimeStr;
      }

    } catch (e) {
      const errorDiv = document.getElementById('monitorErrorMsg');
      if (errorDiv) {
        errorDiv.innerText = e.message;
        errorDiv.style.display = 'block';
      }
    }
  }

  updateMonitor();
  monitorIntervalId = setInterval(updateMonitor, 3000);
}

// RSS Reader Module [dodane]
let rssFeeds = [];
let selectedRssFeedId = 'all';
let currentRssVisibleArticles = [];

async function renderRssReader() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Biuletyn RSS SecOps';

  contentArea.innerHTML = `
    <div class="rss-wrapper" style="width:100%; line-height:1.5;">
      <h2 style="color:var(--sw-gold); margin-bottom:6px; text-transform:uppercase;">Biuletyny Bezpieczeństwa RSS</h2>
      <p style="font-size:0.75rem; color:#aaa; margin-bottom:16px;">Skanowanie najnowszych podatności, ostrzeżeń oraz biuletynów bezpieczeństwa z zdefiniowanych źródeł.</p>

      <div style="display:grid; grid-template-columns:1fr 2fr; gap:20px; margin-top:14px; align-items:start;">
        <!-- Panel boczny: Źródła RSS -->
        <div style="background:#111; border:1px solid #333; padding:16px; border-radius:6px;">
          <h3 style="color:#fff; font-size:0.85rem; margin-top:0; margin-bottom:10px; border-bottom:1px solid #222; padding-bottom:6px;">ŹRÓDŁA FEEDÓW</h3>
          
          <div id="rssFeedsList" style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">
            <p style="font-size:0.72rem; color:#666;">Ładowanie kanałów...</p>
          </div>

          <div style="border-top:1px solid #222; padding-top:12px; margin-top:12px;">
            <h4 style="color:var(--sw-gold); font-size:0.75rem; margin-top:0; margin-bottom:8px;">DODAJ NOWY KANAŁ</h4>
            <div style="display:flex; flex-direction:column; gap:8px;">
              <input type="text" id="newRssName" placeholder="Nazwa kanału..." style="background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.72rem;">
              <input type="text" id="newRssUrl" placeholder="Adres URL feeda..." style="background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.72rem;">
              <button class="btn-action" onclick="addNewRssFeed()" style="font-size:0.72rem; padding:6px;">Dodaj kanał</button>
            </div>
          </div>
        </div>

        <!-- Panel główny: Artykuły -->
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div style="background:#111; border:1px solid #333; padding:12px 16px; border-radius:6px; display:flex; justify-content:space-between; align-items:center;">
            <div>
              <label style="color:#ccc; font-size:0.75rem; margin-right:8px;">Filtruj źródło:</label>
              <select id="rssFeedFilterSelect" onchange="changeRssFeedFilter(this.value)" style="background:#18181b; border:1px solid #333; color:#fff; padding:6px 10px; border-radius:4px; font-size:0.75rem; outline:none;">
                <option value="all">Wszystkie aktywne</option>
              </select>
            </div>
            <div style="display:flex; gap:10px; align-items:center;">
              <button class="btn-action" onclick="markAllCurrentRssAsRead()" style="font-size:0.75rem; padding:6px 12px; background:#1e3a8a; border:1px solid #3b82f6; color:#fff;" title="Oznacz wpisy z zaznaczonych źródeł jako przeczytane">Oznacz zaznaczone jako przeczytane</button>
              <div id="rssRestoreBtnContainer"></div>
              <button class="btn-action" onclick="refreshRssArticles()" style="font-size:0.75rem; padding:6px 12px;">Odśwież wpisy</button>
            </div>
          </div>

          <div id="rssArticlesContainer">
            <p style="font-size:0.8rem; color:#888;">Ładowanie artykułów...</p>
          </div>
        </div>
      </div>
    </div>
  `;

  await loadRssFeeds();
}

async function loadRssFeeds() {
  try {
    const res = await fetch('/api/rss-feeds?t=' + Date.now());
    const data = await res.json();
    rssFeeds = data.feeds || [];
    
    renderRssFeedsList();
    populateRssFilterSelect();
    await refreshRssArticles();
  } catch (err) {
    const feedsList = document.getElementById('rssFeedsList');
    if (feedsList) feedsList.innerHTML = `<p style="color:#ef4444; font-size:0.72rem;">Błąd ładowania: ${err.message}</p>`;
  }
}

function renderRssFeedsList() {
  const container = document.getElementById('rssFeedsList');
  if (!container) return;

  if (rssFeeds.length === 0) {
    container.innerHTML = '<p style="font-size:0.72rem; color:#888;">Brak zdefiniowanych kanałów.</p>';
    return;
  }

  let html = '';
  for (const feed of rssFeeds) {
    html += `
      <div style="display:flex; justify-content:space-between; align-items:center; background:#18181b; border:1px solid #27272a; padding:6px 8px; border-radius:4px; gap:6px;">
        <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:0.75rem; color:#e4e4e7; flex:1; min-width:0; text-overflow:ellipsis; overflow:hidden; white-space:nowrap;">
          <input type="checkbox" ${feed.enabled ? 'checked' : ''} onchange="toggleRssFeedEnabled('${feed.id}', this.checked)" style="cursor:pointer;">
          <span title="${feed.name} (${feed.url})">${feed.name}</span>
        </label>
        <button onclick="deleteRssFeed('${feed.id}')" style="background:none; border:none; color:#ef4444; cursor:pointer; font-size:0.72rem; padding:2px 4px;" title="Usuń źródło">Usuń</button>
      </div>
    `;
  }
  container.innerHTML = html;
}

function populateRssFilterSelect() {
  const select = document.getElementById('rssFeedFilterSelect');
  if (!select) return;

  let html = '<option value="all">Wszystkie aktywne</option>';
  for (const feed of rssFeeds) {
    html += `<option value="${feed.id}" ${selectedRssFeedId === feed.id ? 'selected' : ''}>${feed.name}</option>`;
  }
  select.innerHTML = html;
}

async function changeRssFeedFilter(val) {
  selectedRssFeedId = val;
  await refreshRssArticles();
}

async function refreshRssArticles() {
  const container = document.getElementById('rssArticlesContainer');
  if (!container) return;

  container.innerHTML = '<p style="font-size:0.8rem; color:#888;">Pobieranie i analizowanie artykułów...</p>';

  try {
    const res = await fetch(`/api/rss-articles?feedId=${selectedRssFeedId}&t=` + Date.now());
    if (!res.ok) {
      const errData = await res.json();
      throw new Error(errData.error || 'Nieznany błąd serwera');
    }
    const data = await res.json();
    const articles = data.articles || [];

    // Zarządzanie ukrytymi artykułami (LocalStorage)
    const hiddenArticles = JSON.parse(localStorage.getItem('knowops_wiki_hidden_rss') || '[]');
    
    const restoreContainer = document.getElementById('rssRestoreBtnContainer');
    if (restoreContainer) {
      if (hiddenArticles.length > 0) {
        restoreContainer.innerHTML = `<button class="btn-action" onclick="restoreHiddenRssArticles()" style="font-size:0.75rem; padding:6px 12px; background:#27272a; color:#ccc; border:1px solid #3f3f46;">Przywróć ukryte wpisy (${hiddenArticles.length})</button>`;
      } else {
        restoreContainer.innerHTML = '';
      }
    }

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const visibleArticles = articles.filter(art => {
      const isHidden = hiddenArticles.includes(art.link);
      if (isHidden) return false;

      if (art.pubDate) {
        const artDate = new Date(art.pubDate).getTime();
        if (!isNaN(artDate)) {
          return artDate >= sevenDaysAgo;
        }
      }
      return true;
    });

    if (visibleArticles.length === 0) {
      currentRssVisibleArticles = [];
      container.innerHTML = '<p style="font-size:0.8rem; color:#888; background:#111; border:1px solid #333; padding:16px; border-radius:6px;">Brak artykułów w tym kanale lub wszystkie zostały ukryte.</p>';
      return;
    }

    currentRssVisibleArticles = visibleArticles;
    // Sortowanie artykułów po dacie (od najświeższych)
    visibleArticles.sort((a, b) => {
      const dA = a.pubDate ? new Date(a.pubDate) : 0;
      const dB = b.pubDate ? new Date(b.pubDate) : 0;
      return dB - dA;
    });

    let html = '';
    for (const art of visibleArticles) {
      const pubDateFormatted = art.pubDate ? new Date(art.pubDate).toLocaleString('pl-PL') : 'Brak daty';
      const safeTitle = escapeHtml(art.title || 'Brak tytułu');
      const safeDesc = escapeHtml(art.description || 'Brak opisu.');
      const safeFeedName = escapeHtml(art.feedName || 'Źródło');

      let safeLink = '#';
      try {
        const u = new URL((art.link || '').trim());
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          safeLink = u.href;
        }
      } catch (e) {}
      const safeLinkAttr = escapeHtml(safeLink);

      html += `
        <div class="rss-card" style="background:#111; border:1px solid #333; padding:16px; border-radius:6px; margin-bottom:12px; transition:border-color 0.2s;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
            <span style="background:#1e293b; color:#94a3b8; font-size:0.65rem; font-weight:bold; padding:2px 6px; border-radius:4px; border:1px solid #334155;">
              ${safeFeedName}
            </span>
            <span style="font-size:0.68rem; color:#666;">
              ${escapeHtml(pubDateFormatted)}
            </span>
          </div>
          <h3 style="margin-top:4px; margin-bottom:8px; font-size:0.95rem; line-height:1.3;">
            <a href="${safeLinkAttr}" target="_blank" rel="noopener noreferrer" style="color:var(--sw-gold); text-decoration:none; font-weight:bold;">
              ${safeTitle}
            </a>
          </h3>
          <p style="font-size:0.78rem; color:#ccc; margin-bottom:10px; line-height:1.4;">
            ${safeDesc}
          </p>
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <button class="rss-hide-entry-btn" data-link="${safeLinkAttr}" style="background:none; border:none; color:#a1a1aa; cursor:pointer; font-size:0.72rem; padding:4px 0; text-decoration:underline;">
              Ukryj wpis
            </button>
            <a href="${safeLinkAttr}" target="_blank" rel="noopener noreferrer" style="font-size:0.72rem; color:#3b82f6; text-decoration:none; font-weight:bold;">
              Przejdź do artykułu &gt;
            </a>
          </div>
        </div>
      `;
    }
    container.innerHTML = html;

    container.querySelectorAll('.rss-hide-entry-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const link = btn.getAttribute('data-link');
        if (link && typeof hideRssArticle === 'function') {
          hideRssArticle(link);
        }
      });
    });

  } catch (err) {
    container.innerHTML = `
      <div style="background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); padding:16px; border-radius:6px; color:#ef4444; font-size:0.8rem;">
        Błąd pobierania biuletynów: ${err.message}
      </div>
    `;
  }
}


window.markAllCurrentRssAsRead = function() {
  if (!currentRssVisibleArticles || currentRssVisibleArticles.length === 0) {
    showToast('Brak widocznych artykułów do oznaczenia jako przeczytane.', 'warning');
    return;
  }
  const hiddenArticles = JSON.parse(localStorage.getItem('knowops_wiki_hidden_rss') || '[]');
  for (const art of currentRssVisibleArticles) {
    if (art.link && !hiddenArticles.includes(art.link)) {
      hiddenArticles.push(art.link);
    }
  }
  localStorage.setItem('knowops_wiki_hidden_rss', JSON.stringify(hiddenArticles));
  refreshRssArticles();
  showToast('Wszystkie widoczne wpisy oznaczono jako przeczytane.', 'info');
};

window.hideRssArticle = function(link) {
  const hiddenArticles = JSON.parse(localStorage.getItem('knowops_wiki_hidden_rss') || '[]');
  if (!hiddenArticles.includes(link)) {
    hiddenArticles.push(link);
    localStorage.setItem('knowops_wiki_hidden_rss', JSON.stringify(hiddenArticles));
  }
  refreshRssArticles();
};

window.restoreHiddenRssArticles = function() {
  localStorage.removeItem('knowops_wiki_hidden_rss');
  refreshRssArticles();
  showToast('Przywrócono ukryte wpisy RSS.', 'info');
};


async function toggleRssFeedEnabled(id, enabled) {
  const feed = rssFeeds.find(f => f.id === id);
  if (feed) {
    feed.enabled = enabled;
    await saveRssFeedsToServer();
  }
}

async function deleteRssFeed(id) {
  rssFeeds = rssFeeds.filter(f => f.id !== id);
  await saveRssFeedsToServer();
  renderRssFeedsList();
  populateRssFilterSelect();
  if (selectedRssFeedId === id) {
    selectedRssFeedId = 'all';
    const select = document.getElementById('rssFeedFilterSelect');
    if (select) select.value = 'all';
  }
  await refreshRssArticles();
  showToast('Źródło RSS zostało pomyślnie usunięte.', 'info');
}

async function addNewRssFeed() {
  const nameInput = document.getElementById('newRssName');
  const urlInput = document.getElementById('newRssUrl');
  if (!nameInput || !urlInput) return;

  const name = nameInput.value.trim();
  const url = urlInput.value.trim();

  if (!name || !url) {
    alert('Oba pola są wymagane.');
    return;
  }

  const newFeed = {
    id: 'rss_' + Date.now(),
    name,
    url,
    enabled: true
  };

  rssFeeds.push(newFeed);
  await saveRssFeedsToServer();

  nameInput.value = '';
  urlInput.value = '';
  
  renderRssFeedsList();
  populateRssFilterSelect();
  await refreshRssArticles();
}

async function saveRssFeedsToServer() {
  try {
    const res = await fetch('/api/rss-feeds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feeds: rssFeeds })
    });
    if (!res.ok) {
      throw new Error('Błąd serwera podczas zapisu');
    }
  } catch (err) {
    alert('Nie udało się zapisać zmian źródeł: ' + err.message);
  }
}

function renderWikiInstruction() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Instrukcja obsługi';

  contentArea.innerHTML = `<div class="instruction-box" style="max-width:880px; background:#111113; border:1px solid #27272a; padding:24px; border-radius:8px; line-height:1.6;">
    <h2 style="color:var(--sw-gold); font-size:1.15rem; margin-bottom:8px; letter-spacing:0.5px;">Instrukcja obsługi portalu KnowOps Wiki</h2>
    <p style="font-size:0.84rem; color:#a1a1aa; margin-bottom:18px;">Kompleksowy podręcznik inżynierski opisujący architekturę, nawigację, zarządzanie dokumentacją, system tagów, mechanizmy kopii zapasowych oraz wbudowane narzędzia administracyjne SecOps.</p>
    
    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">1. Główne moduły systemu</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Pulpit (tablica Kanban):</strong> wizualne zarządzanie zadaniami technicznymi w 4 kolumnach (Do zrobienia, W trakcie, Zrobione, Archiwum). Każde zadanie obsługuje podzadania (checklisty), 3 poziomy priorytetów (Wysoki, Średni, Niski) oraz szablony procedur. Inteligentne sortowanie pozycjonuje zadania z aktywnymi podzadaniami na górze kolumny, natomiast zadania w 100% ukończone opadają na spód. W prawym pasku zadań zakończone podzadania są automatycznie ukrywane dla zachowania czytelności.</li>
      <li><strong>Szybkie notatki (Quick Notes):</strong> podręczny notatnik inżynierski z natychmiastowym filtrowaniem kafelków w czasie rzeczywistym i synchronizacją w tle (plik <code>data/quick_notes.json</code>).</li>
      <li><strong>Wieloetapowe procedury operacyjne (Playbooks SOP):</strong> interaktywne procedury krok po kroku z checklistami, opisem technicznym i automatycznym zapisem stanu wykonania (plik <code>data/playbooks_data.json</code>).</li>
      <li><strong>Biuletyn RSS SecOps:</strong> automatyczny agregator podatności i biuletynów bezpieczeństwa (CERT Polska, CISA, The Hacker News) z możliwością włączania lub wyłączania źródeł, dodawania własnych kanałów RSS i oznaczania wpisów jako przeczytane.</li>
      <li><strong>Narzędzia inżynierskie:</strong> generator haseł SecOps (losowe hasła Diceware o wysokiej entropii), kalkulator CIDR (podział podsieci IPv4), kalkulator macierzy RAID i ZFS (obliczanie pojemności netto i odporności na awarie dysków) oraz monitor zasobów serwera (statystyki CPU, RAM, dysku i czasu pracy hosta).</li>
    </ul>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">2. Zarządzanie strukturą dokumentacji i folderów</h3>
    <p style="font-size:0.82rem; color:#d4d4d8; margin-bottom:12px;">Baza wiedzy opiera się na fizycznej strukturze katalogów w <code>docs/</code> z pełnym wsparciem dla wielopoziomowych podkatalogów (dowolny poziom zagnieżdżenia):</p>
    
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:16px;">
      <div style="background:#18181b; padding:12px; border:1px solid #27272a; border-radius:6px;">
        <h4 style="color:var(--sw-gold); font-size:0.8rem; margin-bottom:6px;">Dwuetapowe sortowanie i hierarchia kolorów</h4>
        <p style="font-size:0.75rem; color:#a1a1aa; line-height:1.4;">
          Kolejność w menu opiera się na prefiksach numerycznych (<code>01_</code>, <code>02_</code>). Pliki Markdown wyświetlane są zawsze przed podkatalogami. Drzewo nawigacji stosuje naprzemienne kolorowanie poziomów zagłębienia (złoty dla folderu głównego, błękitny dla podfolderu, powrót do złotego dla kolejnego poziomu), co ułatwia orientację w rozbudowanych strukturach.
        </p>
      </div>
      <div style="background:#18181b; padding:12px; border:1px solid #27272a; border-radius:6px;">
        <h4 style="color:var(--sw-gold); font-size:0.8rem; margin-bottom:6px;">Menedżer kosza bazy wiedzy (Kosz Wiki)</h4>
        <p style="font-size:0.75rem; color:#a1a1aa; line-height:1.4;">
          Usuwane artykuły i katalogi trafiają do <code>docs/.trash/</code> i są rejestrowane w pliku <code>trash_manifest.json</code>. Okno modalne <strong>Kosz Wiki</strong> pozwala na podgląd usuniętych elementów, weryfikację ich pierwotnej ścieżki i rozmiaru oraz przywrócenie ich do bazy jednym kliknięciem z automatycznym odtworzeniem brakujących folderów nadrzędnych.
        </p>
      </div>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:16px;">
      <div style="background:#18181b; padding:12px; border:1px solid #27272a; border-radius:6px;">
        <h4 style="color:var(--sw-gold); font-size:0.8rem; margin-bottom:6px;">Bezpieczne przenoszenie folderów (GUI oraz Drag and Drop)</h4>
        <p style="font-size:0.75rem; color:#a1a1aa; line-height:1.4;">
          Foldery można przenosić przyciskiem <strong>[P]</strong> w drzewie lub przeciągając myszą na docelowy folder. Okno modalne zawiera wyszukiwarkę lokalizacji w czasie rzeczywistym. Mechanizm blokuje cykle (przeniesienie folderu do samego siebie lub podkatalogu) oraz kolizje nazw (kod 409 Conflict).
        </p>
      </div>
      <div style="background:#18181b; padding:12px; border:1px solid #27272a; border-radius:6px;">
        <h4 style="color:var(--sw-gold); font-size:0.8rem; margin-bottom:6px;">Przenoszenie dokumentów i nowe strony</h4>
        <p style="font-size:0.75rem; color:#a1a1aa; line-height:1.4;">
          Dokumenty można przenosić przeciągając myszą w menu lub klikając przycisk <strong>„Przenieś dokument”</strong> na stałym pasku artykułu. Nowe strony dodaje się przyciskiem <strong>„+ Dodaj stronę / dział”</strong> w menu lub <strong>„+ Dodaj stronę w tym folderze”</strong> na belce artykułu.
        </p>
      </div>
    </div>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">3. Edytor dokumentów, pasek narzędziowy i wyróżnienia callout</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Ramki wyróżnień typu callout (admonitions GitHub i Obsidian):</strong> pełne wsparcie dla bloków wyróżnień w składni Markdown z automatycznym kolorowaniem lewej krawędzi i nagłówkiem:
        <br><code>&gt; [!NOTE]</code> – informacja techniczna (kolor błękitny),
        <br><code>&gt; [!TIP]</code> – praktyczna wskazówka (kolor szmaragdowy/zielony),
        <br><code>&gt; [!IMPORTANT]</code> – istotny warunek operacyjny (kolor fioletowy),
        <br><code>&gt; [!WARNING]</code> – ostrzeżenie przed błędem (kolor bursztynowy),
        <br><code>&gt; [!CAUTION]</code> – ryzyko awarii lub utraty danych (kolor czerwony).
        <br>Obsługiwane są również własne tytuły w pierwszej linii, np. <code>&gt; [!WARNING] Zanim zrestartujesz klaster</code>.
      </li>
      <li><strong>Pasek narzędziowy i szablony kodu:</strong> błyskawiczne wstawianie pogrubienia (<strong>B</strong>), kursywy (<em>I</em>), nagłówków (<strong>H1</strong>, <strong>H2</strong>), bloków kodu (<strong>Kod</strong>) z selektorem języków (Bash, PowerShell, YAML, JSON, Python, SQL, Dockerfile, Nginx), tabel Markdown (<strong>Tabela</strong>) oraz schematów <strong>Diagram Mermaid</strong>. Wstawienie kodu z paska automatycznie zaznacza ciało polecenia, co pozwala na natychmiastowe nadpisanie go nową zawartością lub wklejenie ze schowka (Ctrl + V). Zaznaczenie tekstu przed kliknięciem automatycznie otacza go blokiem wybranego języka.</li>
      <li><strong>Wyróżnianie składni w nakładce edytora:</strong> bloki kodu wieloliniowego (<code>&#96;&#96;&#96;język ... &#96;&#96;&#96;</code>) oraz jednoliniowego (<code>&#96;polecenie&#96;</code>) posiadają wyraźne wyróżnienie kolorystyczne (szmaragdowe tło, bursztynowy identyfikator interpretera, przyciemnione grawisy) analogicznie do grafik (błękitny akcent). Zapewnia to natychmiastową lokalizację poleceń i parametrów konfiguracyjnych w edytowanym tekście z zachowaniem pełnej synchronizacji pozycji kursora.</li>
      <li><strong>Przycisk „Tagi” w edytorze:</strong> umożliwia wstawienie lub edycję metadanych tagów YAML Frontmatter na samej górze pliku za pomocą jednego kliknięcia. Kursor automatycznie zaznacza sekcję tagów, co pozwala na natychmiastowe wpisanie słów kluczowych.</li>
      <li><strong>Wklejanie grafik ze schowka (Ctrl + V) oraz Drag & Drop:</strong> zrzuty ekranu ze schowka systemowego oraz pliki przeciągnięte na pole edytora są automatycznie przesyłane na serwer i wklejane w formacie <code>![opis](/public/images/...)</code>. Wbudowany walidator Magic Bytes dopuszcza formaty PNG, JPEG, GIF, WebP (do 5 MB).</li>
      <li><strong>Stały pasek akcji artykułu (sticky action header):</strong> podczas czytania dokumentu górna belka pozostaje stale zakotwiczona, wyświetlając czas modyfikacji oraz przyciski: <strong>„Eksportuj offline”</strong>, <strong>„+ Dodaj stronę w tym folderze”</strong>, <strong>„Przenieś dokument”</strong> oraz <strong>„Edytuj ten dokument”</strong>.</li>
      <li><strong>Autozapis (auto-save):</strong> zmiany wprowadzone w edytorze są automatycznie zapisywane na serwerze po 1.5 sekundy od zakończenia wprowadzania tekstu.</li>
    </ul>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">4. System tagów i wyszukiwanie pełnotekstowe</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Format YAML Frontmatter:</strong> tagi definiuje się na samym początku pliku Markdown w nagłówku ograniczonym potrójnymi myślnikami <code>---</code>, np. <code>tags: [cybersec, linux, nginx]</code>, jako pionową listę YAML (<code>- tag</code>) lub ciąg wartości rozdzielonych przecinkami. Do ich szybkiego wstawiania służy przycisk <strong>„Tagi”</strong> w edytorze.</li>
      <li><strong>Pigułki tagów pod artykułem:</strong> w nagłówku każdego artykułu wyświetlane są etykiety <code>#tag</code>. Kliknięcie dowolnej etykiety automatycznie uruchamia wyszukiwanie wszystkich artykułów powiązanych z tym znacznikiem.</li>
      <li><strong>Chmura tagów w menu bocznym:</strong> pod wyszukiwarką w lewym panelu znajduje się chmura najpopularniejszych tagów z licznikiem powiązanych artykułów.</li>
      <li><strong>Precyzyjne wyszukiwanie po tagach:</strong> wpisanie frazy rozpoczynającej się od znaku hash (np. <code>#soc</code> lub <code>#proxmox</code>) w globalnej wyszukiwarce wykonuje natychmiastowe filtrowanie wyłącznie po indeksie metadanych tagów.</li>
    </ul>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">5. Kopie zapasowe, retencja i czyszczenie grafik</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Automatyczny harmonogram rotacyjny (kopie auto 7):</strong> serwer w tle co 24 godziny wykonuje pełną kopię bazy wiedzy. Silnik retencji utrzymuje 7 najnowszych archiwów, automatycznie usuwając starsze pliki. W oknie <strong>Kopie Auto (7)</strong> administrator może sprawdzić listę archiwów, wygenerować kopię na żądanie lub pobrać dowolne archiwum na dysk. Dzięki montowaniu wolumenu <code>./backups</code> kopie są trwale zachowywane na maszynie hosta.</li>
      <li><strong>Szybka kopia ZIP w locie:</strong> przycisk <strong>„Kopia ZIP”</strong> generuje i natychmiast przesyła strumieniowo do przeglądarki pełne archiwum bazy wiedzy (katalogi <code>docs/</code>, <code>data/</code>, <code>public/images/</code>) z automatycznym wykluczeniem kosza systemowego.</li>
      <li><strong>Menedżer osieroconych grafik:</strong> przycisk <strong>„Oczyść grafiki”</strong> uruchamia rekurencyjny skan wszystkich podfolderów <code>public/images/</code> w poszukiwaniu nieużywanych plików. Nieużywane obrazy są bezpiecznie przenoszone do <code>public/images/.trash/</code> z odtworzeniem struktury podfolderów (bez ryzyka bezpowrotnego skasowania).</li>
    </ul>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">6. Eksport offline i narzędzia CLI</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Autonomiczny eksport offline (HTML z Base64):</strong> przycisk <strong>„Eksportuj offline”</strong> na pasku artykułu konwertuje procedurę do pojedynczego, w pełni samowystarczalnego pliku HTML. Wszystkie obrazy są automatycznie przekształcane do formatu Base64 Data URI, a w nagłówku osadzany jest kompletny arkusz stylów. Plik można bezpiecznie przenieść i otworzyć w dowolnej przeglądarce na odciętej od sieci stacji roboczej.</li>
      <li><strong>Synchronizacja nazw plików z nagłówkiem H1 (GUI oraz CLI):</strong> narzędzie dostępne w Centrum Administracyjnym pod przyciskiem <strong>„Uporządkuj nazwy z H1”</strong> oraz w konsoli (<code>./sync_markdown_filenames.sh</code>). Porównuje fizyczne nazwy plików w <code>docs/</code> z pierwszym nagłówkiem <code># Tytuł</code>, zachowuje prefiksy numeryczne i transliteruje polskie znaki diakrytyczne. Okno modalne prezentuje podgląd różnic z wykrywaniem kolizji i pozwala na selektywne zatwierdzenie zmian jednym kliknięciem bez dotykania terminala.</li>
      <li><strong>Podręczny brudnopis (scratchpad – skrót Alt+N):</strong> wciśnięcie skrótu <code>Alt + N</code> wysuwa panel roboczy z autozapisem, edytorem monospaced, szybką checklistą i przyciskiem przekształcenia notatki w nowy dokument Wiki.</li>
      <li><strong>Import z adresu URL (web scraper):</strong> przycisk <strong>„Importuj plik (MD / HTML)”</strong> w lewym panelu umożliwia pobranie artykułu z zewnętrznego adresu URL i automatyczną konwersję do Markdown z filtrowaniem treści głównej i ochroną anty-SSRF.</li>
      <li><strong>Zoptymalizowany druk i eksport do PDF:</strong> przycisk <strong>„Drukuj / PDF”</strong> (lub skrót Ctrl+P) aktywuje arkusz stylów formatu A4 portrait z marginesami 12x15mm, zapewniając dopasowanie tabel i bloków kodu bez obcinania zawartości.</li>
    </ul>
  </div>`;
}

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
document.addEventListener('keydown', function(e) {
  if (e.key === 'Tab' && e.target && e.target.tagName === 'TEXTAREA') {
    const el = e.target;
    const id = el.id;
    if (id === 'editorTextarea' || id === 'createItemContentTextarea' || id === 'scratchpadTextarea') {
      e.preventDefault();
      const start = el.selectionStart;
      const end = el.selectionEnd;

      if (e.shiftKey) {
        // Shift + Tab: usuwanie wcięcia tabulatora
        if (start === end) {
          if (start > 0 && el.value.charAt(start - 1) === '\t') {
            el.value = el.value.substring(0, start - 1) + el.value.substring(start);
            el.selectionStart = el.selectionEnd = start - 1;
          }
        } else {
          const before = el.value.substring(0, start);
          const selected = el.value.substring(start, end);
          const after = el.value.substring(end);
          const unindented = selected.replace(/^\t/gm, '');
          const diff = selected.length - unindented.length;
          el.value = before + unindented + after;
          el.selectionStart = start;
          el.selectionEnd = Math.max(start, end - diff);
        }
      } else {
        // Tab: wstawianie prawdziwego znaku tabulacji \t
        if (start !== end && el.value.substring(start, end).includes('\n')) {
          const before = el.value.substring(0, start);
          const selected = el.value.substring(start, end);
          const after = el.value.substring(end);
          const indented = selected.replace(/^/gm, '\t');
          const diff = indented.length - selected.length;
          el.value = before + indented + after;
          el.selectionStart = start;
          el.selectionEnd = end + diff;
        } else {
          let inserted = false;
          if (document.queryCommandSupported && document.queryCommandSupported('insertText')) {
            try {
              inserted = document.execCommand('insertText', false, '\t');
            } catch (err) {
              inserted = false;
            }
          }
          if (!inserted) {
            el.value = el.value.substring(0, start) + '\t' + el.value.substring(end);
            el.selectionStart = el.selectionEnd = start + 1;
          }
        }
      }

      el.dispatchEvent(new Event('input', { bubbles: true }));

      if (id === 'editorTextarea') {
        if (typeof updateEditorPreview === 'function') updateEditorPreview();
        if (typeof updateEditorHighlights === 'function') updateEditorHighlights();
      }
    }
  }
});

let currentEditingPath = '';
let autoSaveTimeout = null;

async function openEditorModal(targetPath) {
  let relPath = targetPath || currentArticlePath || decodeURIComponent(window.location.hash.replace('#/', ''));
  if (!relPath || !relPath.endsWith('.md')) {
    if (typeof currentArticlePath !== 'undefined' && currentArticlePath && currentArticlePath.endsWith('.md')) {
      relPath = currentArticlePath;
    }
  }

  if (!relPath || !relPath.endsWith('.md')) {
    alert('Wybierz z lewego menu konkretny plik dokumentu (.md), który chcesz edytować.');
    return;
  }

  currentEditingPath = relPath;

  try {
    let rawText = '';
    const apiRes = await fetch(`/api/get-page?relPath=${encodeURIComponent(relPath)}&t=` + Date.now());
    if (apiRes.ok) {
      const apiData = await apiRes.json();
      rawText = apiData.content || '';
    }

    const lastSlash = relPath.lastIndexOf('/');
    const filename = lastSlash !== -1 ? relPath.substring(lastSlash + 1) : relPath;
    const folderPath = lastSlash !== -1 ? relPath.substring(0, lastSlash) : '';

    const modalPathEl = document.getElementById('editorModalPath');
    const filenameInputEl = document.getElementById('editorModalFilenameInput');
    const folderDisplayEl = document.getElementById('editorModalFolderDisplay');
    const modalTextareaEl = document.getElementById('editorTextarea');

    if (modalPathEl) modalPathEl.innerText = relPath;
    if (filenameInputEl) filenameInputEl.value = filename;
    if (folderDisplayEl) folderDisplayEl.innerText = folderPath ? `Katalog: ${folderPath}/` : 'Katalog: docs/';

    const statusSelectEl = document.getElementById('editorModalStatusSelect');
    if (statusSelectEl) {
      let st = window.currentArticleStatus || 'untested';
      if (rawText && rawText.startsWith('---')) {
        const secondDash = rawText.indexOf('---', 3);
        if (secondDash !== -1) {
          const fm = rawText.substring(3, secondDash);
          const m = fm.match(/status:\s*['"]?([a-zA-Z_-]+)['"]?/i);
          if (m && m[1]) st = m[1].toLowerCase();
        }
      }
      if (!['tested', 'partial', 'untested'].includes(st)) st = 'untested';
      statusSelectEl.value = st;
    }

    let editorInitialText = rawText;
    if (editorInitialText && editorInitialText.startsWith('---')) {
      const secondDash = editorInitialText.indexOf('---', 3);
      if (secondDash !== -1) {
        let fm = editorInitialText.substring(3, secondDash);
        const rest = editorInitialText.substring(secondDash + 3);
        if (/status:\s*[a-zA-Z_-]+/i.test(fm)) {
          fm = fm.replace(/status:\s*[a-zA-Z_-]+\r?\n?/gi, '').trim();
          editorInitialText = fm ? `---\n${fm}\n---${rest}` : rest.replace(/^(\r?\n)+/, '');
        }
      }
    }

    if (modalTextareaEl) {
      // Sprawdź czy istnieje nowszy szkic w localStorage
      const draftKey = `knowops_draft_${relPath}`;
      const savedDraft = localStorage.getItem(draftKey);
      if (savedDraft && savedDraft !== rawText) {
        modalTextareaEl.value = savedDraft;
        const statusIndicator = document.getElementById('editorSaveStatus');
        if (statusIndicator) {
          statusIndicator.innerText = 'Przywrócono niezapisany szkic z przeglądarki';
          statusIndicator.style.color = 'var(--sw-gold)';
        }
      } else {
        modalTextareaEl.value = editorInitialText;
      }
      setupImageUploadHandlers(modalTextareaEl);
    }

    const statusIndicator = document.getElementById('editorSaveStatus');
    if (statusIndicator && !modalTextareaEl?.value.startsWith(localStorage.getItem(`knowops_draft_${relPath}`) || '___')) {
      statusIndicator.innerText = 'Wszystkie zmiany zapisane';
      statusIndicator.style.color = '#888';
    }

    const modal = document.getElementById('articleEditorModal');
    if (modal) {
      modal.style.display = 'flex';
      ensureEditorToolbarTagsButton();
      if (typeof window.updateEditorScrollSyncButton === 'function') {
        window.updateEditorScrollSyncButton();
      }
      updateEditorPreview();
    } else {
      alert('Nie znaleziono okna edytora articleEditorModal w strukturze HTML.');
    }

  } catch (err) {
    alert('Nie udało się wczytać artykułu do edycji: ' + err.message);
  }
}

async function closeEditorModal() {
  const modal = document.getElementById('articleEditorModal');
  if (modal) modal.style.display = 'none';

  if (autoSaveTimeout) {
    clearTimeout(autoSaveTimeout);
    autoSaveTimeout = null;
    await saveCurrentArticleFromModal(true);
    await loadNavigation();
    if (navigationData && navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    if (typeof renderSidebar === 'function') {
      await renderSidebar();
    }
  }

  if (currentEditingPath && typeof loadArticle === 'function') {
    await loadArticle(currentEditingPath);
  }
}

async function saveCurrentArticleFromModal(silent = false) {
  if (!currentEditingPath) return;

  const isCreatingNewDoc = typeof currentEditingPath === 'string' && currentEditingPath.startsWith('__NEW__:');
  if (isCreatingNewDoc && silent) {
    return;
  }

  const filenameInputEl = document.getElementById('editorModalFilenameInput');
  let newContent = document.getElementById('editorTextarea').value;
  newContent = newContent.replace(/[´’‘]/g, '`');

  let currentRelPath = currentEditingPath;

  if (isCreatingNewDoc) {
    const dirPath = currentEditingPath.slice('__NEW__:'.length);
    let rawCustomName = filenameInputEl ? filenameInputEl.value.trim() : '';
    let cleanNewName = '';

    if (rawCustomName) {
      cleanNewName = rawCustomName.replace(/[<>:"/\\|?*\x00]/g, '_').trim().replace(/\s+/g, '_');
    } else {
      const h1Match = newContent.match(/^#\s+(.+)$/m);
      const rawTitle = h1Match ? h1Match[1].trim() : '';
      if (!rawTitle) {
        alert('Dodaj nagłówek # Tytuł w treści dokumentu (posłuży jako nazwa pliku).');
        return;
      }
      cleanNewName = rawTitle.replace(/[<>:"/\\|?*\x00]/g, '_').trim().replace(/\s+/g, '_');
    }

    if (!cleanNewName.toLowerCase().endsWith('.md')) cleanNewName += '.md';
    currentRelPath = dirPath ? `${dirPath}/${cleanNewName}` : cleanNewName;
    currentEditingPath = currentRelPath;
    if (filenameInputEl) filenameInputEl.value = cleanNewName;

    const parts = currentRelPath.split('/');
    if (parts.length > 1) {
      let pathAcc = '';
      for (let i = 0; i < parts.length - 1; i++) {
        pathAcc = pathAcc ? `${pathAcc}/${parts[i]}` : parts[i];
        expandedDirs[pathAcc] = true;
      }
      saveExpandedDirs();
      currentCategory = parts[0];
      currentSubcategory = parts.length > 2 ? parts[1] : 'glowne';
    }
  } else if (filenameInputEl) {
    // Sprawdź czy nazwa pliku uległa zmianie w edytorze
    const rawNewName = filenameInputEl.value.trim();
    const lastSlash = currentRelPath.lastIndexOf('/');
    const oldFilename = lastSlash !== -1 ? currentRelPath.substring(lastSlash + 1) : currentRelPath;
    const dirPath = lastSlash !== -1 ? currentRelPath.substring(0, lastSlash) : '';

    let cleanNewName = rawNewName.replace(/[<>:"/\\|?*\x00]/g, '_').trim();
    if (!cleanNewName) cleanNewName = oldFilename;
    if (!cleanNewName.endsWith('.md')) cleanNewName += '.md';

    if (cleanNewName !== oldFilename) {
      try {
        const renameRes = await fetch('/api/rename-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oldPath: currentRelPath, newName: cleanNewName })
        });
        const renameData = await renameRes.json();
        if (!renameRes.ok) {
          throw new Error(renameData.error || 'Błąd zmiany nazwy pliku');
        }

        const oldRelPath = currentRelPath;
        currentRelPath = renameData.newPath || (dirPath ? `${dirPath}/${cleanNewName}` : cleanNewName);
        currentEditingPath = currentRelPath;
        filenameInputEl.value = cleanNewName;

        try { localStorage.removeItem(`knowops_draft_${oldRelPath}`); } catch (e) {}
        if (typeof window.renameDocTab === 'function') {
          window.renameDocTab(oldRelPath, currentRelPath);
        }
      } catch (renameErr) {
        if (!silent) alert('Błąd zmiany nazwy dokumentu: ' + renameErr.message);
        return;
      }
    }
  }

  // Jeśli w treści edytora znajduje się jeszcze stary wpis status: w nagłówku YAML, oczyść go
  if (newContent.startsWith('---')) {
    const secondDash = newContent.indexOf('---', 3);
    if (secondDash !== -1) {
      let frontmatter = newContent.substring(3, secondDash);
      const rest = newContent.substring(secondDash + 3);
      if (/status:\s*[a-zA-Z_-]+/i.test(frontmatter)) {
        frontmatter = frontmatter.replace(/status:\s*[a-zA-Z_-]+\r?\n?/gi, '').trim();
        newContent = frontmatter ? `---\n${frontmatter}\n---${rest}` : rest.replace(/^(\r?\n)+/, '');
      }
    }
  }

  const statusSelectEl = document.getElementById('editorModalStatusSelect');
  if (statusSelectEl) {
    const selStatus = statusSelectEl.value || 'untested';
    if (selStatus !== window.currentArticleStatus) {
      try {
        await fetch('/api/set-article-status', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
          },
          body: JSON.stringify({ relPath: currentEditingPath, status: selStatus })
        });
      } catch (stErr) {
        console.warn('[Wiki] Błąd zapisu statusu w rejestrze metadanych:', stErr);
      }
    }
    window.currentArticleStatus = selStatus;
  }

  try {
    const prevEditingPath = currentEditingPath;
    const res = await fetch('/api/save-page', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relPath: currentEditingPath, content: newContent, skipH1Rename: Boolean(silent) })
    });

    const data = await res.json();
    if (data.success) {
      try { localStorage.removeItem(`knowops_draft_${prevEditingPath}`); } catch (e) {}
      if (data.relPath && data.relPath !== prevEditingPath) {
        currentEditingPath = data.relPath;
        try { localStorage.removeItem(`knowops_draft_${currentEditingPath}`); } catch (e) {}
        if (filenameInputEl) {
          const lastSlash = currentEditingPath.lastIndexOf('/');
          filenameInputEl.value = lastSlash !== -1 ? currentEditingPath.substring(lastSlash + 1) : currentEditingPath;
        }
        if (typeof window.renameDocTab === 'function') {
          window.renameDocTab(prevEditingPath, currentEditingPath);
        }
      }
      if (autoSaveTimeout) {
        clearTimeout(autoSaveTimeout);
        autoSaveTimeout = null;
      }
      if (!silent) {
        const modal = document.getElementById('articleEditorModal');
        if (modal) modal.style.display = 'none';
        await loadNavigation();
        if (navigationData && navigationData.categories) {
          renderTopCategories(navigationData.categories);
        }
        if (typeof renderSidebar === 'function') {
          await renderSidebar();
        }
        window.location.hash = `#/${currentEditingPath}`;
        if (typeof loadArticle === 'function') {
          await loadArticle(currentEditingPath);
        }
      }
    } else {
      if (!silent) {
        alert('Błąd zapisu: ' + (data.error || 'Nieznany błąd'));
      }
    }
  } catch (err) {
    if (!silent) alert('Błąd połączenia z serwerem: ' + err.message);
  }
}

function updateEditorHighlights() {
  const textarea = document.getElementById('editorTextarea');
  const highlights = document.getElementById('editorHighlights');
  if (!textarea || !highlights) return;

  let text = textarea.value || '';
  if (text.endsWith('\n')) {
    text += ' ';
  }

  // Bezpieczne kodowanie encji HTML
  let escaped = escapeHtml(text);

  // 1. Podświetlenie bloków kodu wieloliniowego (fenced code blocks): ```język ... ```
  escaped = escaped.replace(/(```)([a-zA-Z0-9_\-]+)?([\s\S]*?)(```)/g, (match, openTicks, lang, body, closeTicks) => {
    const langSpan = lang ? `<span class="editor-code-lang">${lang}</span>` : '';
    return `<span class="editor-code-block"><span class="editor-code-ticks">${openTicks}</span>${langSpan}<span class="editor-code-body">${body}</span><span class="editor-code-ticks">${closeTicks}</span></span>`;
  });

  // 2. Podświetlenie kodu jednoliniowego (inline code): `polecenie` (z wykluczeniem wielokrotnych backtickow)
  escaped = escaped.replace(/(?<!`)(`)([^`\r\n]+)(`)(?!`)/g, '<span class="editor-code-inline"><span class="editor-code-ticks">$1</span><span class="editor-code-inline-body">$2</span><span class="editor-code-ticks">$3</span></span>');

  // 3. Podświetlenie formatki Markdown dla obrazów: ![alt](url)
  escaped = escaped.replace(/(!\[[^\]\r\n]*\]\([^\)\r\n]+\))/g, '<span class="editor-img-highlight">$1</span>');

  // 4. Podświetlenie formatki HTML dla obrazów: <img ... src="..." ...>
  escaped = escaped.replace(/(&lt;img\s+[^&>]*src=[^&>]*&gt;)/gi, '<span class="editor-img-highlight">$1</span>');

  highlights.innerHTML = escaped;
  highlights.scrollTop = textarea.scrollTop;
  highlights.scrollLeft = textarea.scrollLeft;
}

/* ===== SYNCHRONICZNE PRZEWIJANIE EDYTORA I PODGLĄDU (SCROLL SYNC) ===== */
window.isEditorScrollSyncEnabled = (localStorage.getItem('knowops_editor_scroll_sync') !== 'false');
let _isSyncingFromTextarea = false;
let _isSyncingFromPreview = false;

window.toggleEditorScrollSync = function() {
  window.isEditorScrollSyncEnabled = !window.isEditorScrollSyncEnabled;
  try {
    localStorage.setItem('knowops_editor_scroll_sync', String(window.isEditorScrollSyncEnabled));
  } catch (e) {}
  window.updateEditorScrollSyncButton();
};

window.updateEditorScrollSyncButton = function() {
  const btn = document.getElementById('btnToggleScrollSync');
  if (!btn) return;
  if (window.isEditorScrollSyncEnabled) {
    btn.textContent = 'Scroll Sync: WŁ';
    btn.style.color = '#fbbf24';
    btn.style.background = '#1c1917';
    btn.style.borderColor = '#78350f';
    btn.title = 'Przełącz synchroniczne przewijanie edytora i podglądu (obecnie: WŁĄCZONE)';
  } else {
    btn.textContent = 'Scroll Sync: WYŁ';
    btn.style.color = '#71717a';
    btn.style.background = '#18181b';
    btn.style.borderColor = '#27272a';
    btn.title = 'Przełącz synchroniczne przewijanie edytora i podglądu (obecnie: WYŁĄCZONE)';
  }
};

window.syncEditorScroll = function() {
  const textarea = document.getElementById('editorTextarea');
  const highlights = document.getElementById('editorHighlights');
  const preview = document.getElementById('editorPreview') || document.getElementById('editorPreviewArea');

  if (textarea && highlights) {
    highlights.scrollTop = textarea.scrollTop;
    highlights.scrollLeft = textarea.scrollLeft;
  }

  if (!window.isEditorScrollSyncEnabled || !textarea || !preview) return;
  if (_isSyncingFromPreview) return;

  const maxScrollText = textarea.scrollHeight - textarea.clientHeight;
  const maxScrollPreview = preview.scrollHeight - preview.clientHeight;

  if (maxScrollText > 0 && maxScrollPreview > 0) {
    _isSyncingFromTextarea = true;
    const ratio = textarea.scrollTop / maxScrollText;
    preview.scrollTop = Math.round(ratio * maxScrollPreview);
    requestAnimationFrame(() => {
      _isSyncingFromTextarea = false;
    });
  }
};

window.syncPreviewScroll = function() {
  if (!window.isEditorScrollSyncEnabled) return;
  if (_isSyncingFromTextarea) return;

  const textarea = document.getElementById('editorTextarea');
  const highlights = document.getElementById('editorHighlights');
  const preview = document.getElementById('editorPreview') || document.getElementById('editorPreviewArea');

  if (!textarea || !preview) return;

  const maxScrollText = textarea.scrollHeight - textarea.clientHeight;
  const maxScrollPreview = preview.scrollHeight - preview.clientHeight;

  if (maxScrollText > 0 && maxScrollPreview > 0) {
    _isSyncingFromPreview = true;
    const ratio = preview.scrollTop / maxScrollPreview;
    const targetScroll = Math.round(ratio * maxScrollText);
    textarea.scrollTop = targetScroll;
    if (highlights) {
      highlights.scrollTop = targetScroll;
      highlights.scrollLeft = textarea.scrollLeft;
    }
    requestAnimationFrame(() => {
      _isSyncingFromPreview = false;
    });
  }
};

let _editorPreviewTimer = null;
let _editorPreviewSeq = 0;

function updateEditorPreview() {
  const textarea = document.getElementById('editorTextarea');
  const preview = document.getElementById('editorPreview') || document.getElementById('editorPreviewArea');
  if (textarea && preview) {
    const seq = ++_editorPreviewSeq;
    const rawMd = textarea.value;
    if (_editorPreviewTimer) clearTimeout(_editorPreviewTimer);
    _editorPreviewTimer = setTimeout(async () => {
      try {
        const res = await fetch('/api/render-markdown', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ markdown: rawMd })
        });
        if (!res.ok) return;
        const data = await res.json();
        if (seq !== _editorPreviewSeq) return;
        preview.innerHTML = data.html || '';
        if (typeof renderMermaidDiagrams === 'function') {
          renderMermaidDiagrams(preview);
        }
        if (typeof addCopyButtons === 'function') {
          addCopyButtons(preview);
        }
      } catch (err) {
        console.warn('[EditorPreview] Błąd renderowania po stronie serwera:', err);
      }
    }, 120);
  }

  // Aktualizacja podświetlenia składni w edytorze
  updateEditorHighlights();

  // Zapisz szkic w localStorage w locie podczas pisania
  if (textarea && currentEditingPath) {
    try {
      localStorage.setItem(`knowops_draft_${currentEditingPath}`, textarea.value);
    } catch (e) {}
  }
}

function setupImageUploadHandlers(textarea) {
  if (!textarea || textarea.dataset.uploadInitialized === 'true') return;
  textarea.dataset.uploadInitialized = 'true';

  textarea.addEventListener('paste', async (e) => {
    const clipboardData = e.clipboardData || (e.originalEvent && e.originalEvent.clipboardData);
    if (!clipboardData) return;

    // 1. Sprawdz czy wklejany jest bezposredni plik obrazu (screenshot ze schowka)
    const items = clipboardData.items;
    if (items) {
      for (const item of items) {
        if (item.type && item.type.indexOf('image') === 0) {
          e.preventDefault();
          const file = item.getAsFile();
          if (file) {
            await uploadAndInsertImage(file, textarea);
            return;
          }
        }
      }
    }

    // 2. Sprawdz czy wklejany tekst to bezposredni URL do pliku graficznego lub GIF
    const pastedText = clipboardData.getData('text/plain')?.trim();
    if (pastedText && /^https?:\/\/[^\s]+\.(gif|png|jpe?g|webp)(\?[^\s]*)?$/i.test(pastedText)) {
      e.preventDefault();

      let urlPath = '';
      try {
        urlPath = new URL(pastedText).pathname;
      } catch (err) {
        urlPath = pastedText;
      }
      const rawName = urlPath.split('/').pop()?.split('?')[0] || 'media';
      const isGif = /\.gif$/i.test(urlPath);
      const placeholder = `\n![Pobieranie ${isGif ? 'GIF' : 'obrazu'}...](${pastedText})\n`;

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const originalVal = textarea.value;
      textarea.value = originalVal.substring(0, start) + placeholder + originalVal.substring(end);
      textarea.selectionStart = textarea.selectionEnd = start + placeholder.length;
      if (typeof updateEditorPreview === 'function') updateEditorPreview();

      try {
        const res = await fetch('/api/fetch-remote-media', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: pastedText })
        });
        const data = await res.json();
        if (res.ok && data.success && data.url) {
          const cleanName = (data.filename || rawName).replace(/^[0-9]+_/, '').replace(/\.[^.]+$/, '');
          const finalMarkdown = `\n![${cleanName}](${data.url})\n`;
          textarea.value = textarea.value.replace(placeholder, finalMarkdown);
        } else {
          const fallbackMarkdown = `\n![${rawName}](${pastedText})\n`;
          textarea.value = textarea.value.replace(placeholder, fallbackMarkdown);
        }
      } catch (fetchErr) {
        const fallbackMarkdown = `\n![${rawName}](${pastedText})\n`;
        textarea.value = textarea.value.replace(placeholder, fallbackMarkdown);
      }

      if (typeof updateEditorPreview === 'function') updateEditorPreview();
      if (typeof scheduleEditorAutoSave === 'function') scheduleEditorAutoSave();
    }
  });

  textarea.addEventListener('dragover', (e) => e.preventDefault());
  textarea.addEventListener('drop', async (e) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      for (const file of e.dataTransfer.files) {
        if (file.type.startsWith('image/')) {
          await uploadAndInsertImage(file, textarea);
        }
      }
    }
  });
}

async function uploadAndInsertImage(file, textarea) {
  const reader = new FileReader();
  reader.onload = async (e) => {
    const base64Data = e.target.result;
    try {
      const res = await fetch('/api/upload-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          base64Data
        })
      });
      const data = await res.json();
      if (data.success && data.imageUrl) {
        const imageMarkdown = `\n![${file.name}](${data.imageUrl})\n`;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        textarea.value = textarea.value.substring(0, start) + imageMarkdown + textarea.value.substring(end);
        textarea.selectionStart = textarea.selectionEnd = start + imageMarkdown.length;
        if (typeof updateEditorPreview === 'function') updateEditorPreview();
      } else {
        alert('Błąd wgrywania obrazu: ' + (data.error || 'Nieznany błąd'));
      }
    } catch (err) {
      alert('Błąd połączenia podczas wgrywania obrazu: ' + err.message);
    }
  };
  reader.readAsDataURL(file);
}


window.openAddTaskModal = openAddTaskModal;
window.openEditTaskModal = openEditTaskModal;
window.closeAddTaskModal = closeAddTaskModal;
window.addSubtaskToModal = addSubtaskToModal;
window.removeSubtaskFromModal = removeSubtaskFromModal;
window.submitNewTask = submitNewTask;


// ================= KANBAN TASK TEMPLATES MODULE ================= //

let taskTemplates = [];

async function loadTaskTemplates() {
  try {
    const res = await fetch('/api/task-templates?t=' + Date.now());
    if (res.ok) {
      const data = await res.json();
      taskTemplates = data.templates || [];
      renderTaskTemplatesSelect();
    }
  } catch (e) {
    console.warn('Nie udało się pobrać szablonów zadań:', e);
  }
}

function renderTaskTemplatesSelect() {
  const select = document.getElementById('taskTemplateSelect');
  if (!select) return;

  let html = '<option value="">-- Wybierz czysty formularz lub szablon --</option>';
  for (const tpl of taskTemplates) {
    html += `<option value="${tpl.id}">${tpl.name}</option>`;
  }
  select.innerHTML = html;
}

function applySelectedTaskTemplate() {
  const select = document.getElementById('taskTemplateSelect');
  if (!select) return;
  const tplId = select.value;
  if (!tplId) return;

  const tpl = taskTemplates.find(t => t.id === tplId);
  if (!tpl) return;

  document.getElementById('taskTitleInput').value = tpl.title || '';
  document.getElementById('taskCategorySelect').value = tpl.category || 'SysAdmin';
  document.getElementById('taskPrioritySelect').value = tpl.priority || 'medium';
  document.getElementById('taskDescInput').value = tpl.description || '';

  modalDraftSubtasks = (tpl.subtasks || []).map(s => {
    return typeof s === 'string' ? { id: 'sub_' + Date.now() + '_' + Math.floor(Math.random()*1000), title: s, done: false } : JSON.parse(JSON.stringify(s));
  });

  renderModalSubtasks();
}

async function saveCurrentDraftAsTemplate() {
  const title = document.getElementById('taskTitleInput').value.trim();
  if (!title) {
    alert('Najpierw wpisz tytuł lub treść zadania, aby zapisać je jako szablon.');
    return;
  }

  const tplName = prompt('Podaj nazwę nowego szablonu (np. "Wdrożenie Serwera Nginx"):', title);
  if (!tplName) return;

  const newTpl = {
    id: 'tpl_' + Date.now(),
    name: tplName,
    title: title,
    category: document.getElementById('taskCategorySelect').value,
    priority: document.getElementById('taskPrioritySelect').value,
    description: document.getElementById('taskDescInput').value.trim(),
    subtasks: modalDraftSubtasks.map(s => s.title)
  };

  taskTemplates.push(newTpl);
  try {
    const res = await fetch('/api/task-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templates: taskTemplates })
    });
    if (res.ok) {
      alert(`Szablon "${tplName}" został zapisany!`);
      renderTaskTemplatesSelect();
      document.getElementById('taskTemplateSelect').value = newTpl.id;
    }
  } catch (e) {
    alert('Błąd podczas zapisywania szablonu: ' + e.message);
  }
}

window.loadTaskTemplates = loadTaskTemplates;
window.renderTaskTemplatesSelect = renderTaskTemplatesSelect;
window.applySelectedTaskTemplate = applySelectedTaskTemplate;
window.saveCurrentDraftAsTemplate = saveCurrentDraftAsTemplate;


// ================= EDITOR TOOLBAR & IMAGE UPLOAD FUNCTIONS ================= //

function ensureEditorToolbarTagsButton() {
  const toolbar = document.querySelector('.editor-toolbar');
  if (!toolbar) return;

  let tagBtn = toolbar.querySelector('button[onclick*="tags"]');
  if (!tagBtn) {
    tagBtn = document.createElement('button');
    tagBtn.type = 'button';
    tagBtn.className = 'toolbar-btn';
    tagBtn.setAttribute('onclick', "insertEditorText('tags')");
    tagBtn.title = 'Wstaw lub edytuj tagi dokumentu (YAML Frontmatter)';
    tagBtn.textContent = 'Tagi';
    tagBtn.style.color = 'var(--sw-gold)';
    tagBtn.style.fontWeight = '700';

    const tableBtn = Array.from(toolbar.querySelectorAll('button')).find(b => b.textContent && b.textContent.trim().includes('Tabela'));
    if (tableBtn) {
      tableBtn.insertAdjacentElement('afterend', tagBtn);
    } else {
      toolbar.appendChild(tagBtn);
    }
  } else {
    tagBtn.style.color = 'var(--sw-gold)';
    tagBtn.style.fontWeight = '700';
    tagBtn.style.display = 'inline-block';
  }
}
window.ensureEditorToolbarTagsButton = ensureEditorToolbarTagsButton;

window.insertEditorCodeLang = function(lang = 'bash') {
  const textarea = document.getElementById('editorTextarea');
  if (!textarea) return;

  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const text = textarea.value;
  const selectedText = text.substring(start, end);

  if (lang === 'inline') {
    const codeSnippet = selectedText || 'polecenie';
    const replacement = `\`${codeSnippet}\``;
    textarea.value = text.substring(0, start) + replacement + text.substring(end);
    textarea.focus();
    if (!selectedText) {
      textarea.setSelectionRange(start + 1, start + 1 + codeSnippet.length);
    } else {
      textarea.setSelectionRange(start, start + replacement.length);
    }
  } else {
    const codeBody = selectedText || 'polecenie / kod';
    const langHeader = lang ? lang : 'bash';
    const replacement = `\n\`\`\`${langHeader}\n${codeBody}\n\`\`\`\n`;
    textarea.value = text.substring(0, start) + replacement + text.substring(end);
    textarea.focus();
    const codeStart = start + 1 + 3 + langHeader.length + 1;
    const codeEnd = codeStart + codeBody.length;
    textarea.setSelectionRange(codeStart, codeEnd);
  }

  if (typeof updateEditorPreview === 'function') updateEditorPreview();
};

window.insertEditorText = function(type) {
  const textarea = document.getElementById('editorTextarea');
  if (!textarea) return;

  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const text = textarea.value;
  const selectedText = text.substring(start, end);

  let replacement = '';
  let cursorOffset = 0;

  switch (type) {
    case 'bold':
      replacement = `**${selectedText || 'tekst'}**`;
      cursorOffset = selectedText ? 0 : -2;
      break;
    case 'italic':
      replacement = `*${selectedText || 'tekst'}*`;
      cursorOffset = selectedText ? 0 : -1;
      break;
    case 'h1':
      replacement = `\n# ${selectedText || 'Nagłówek 1'}\n`;
      break;
    case 'h2':
      replacement = `\n## ${selectedText || 'Nagłówek 2'}\n`;
      break;
    case 'code':
      window.insertEditorCodeLang('bash');
      return;
    case 'table':
      replacement = `\n| Nagłówek 1 | Nagłówek 2 |\n| --- | --- |\n| Dane 1 | Dane 2 |\n`;
      break;
    case 'tags': {
      if (text.startsWith('---')) {
        const parts = text.split('---');
        if (parts.length >= 3) {
          const frontmatter = parts[1];
          const match = frontmatter.match(/tags:\s*(\[[^\]\n]*\]|[^\n]+)/i);
          if (match) {
            const matchIndex = text.indexOf(match[0]);
            textarea.focus();
            textarea.setSelectionRange(matchIndex, matchIndex + match[0].length);
            return;
          } else {
            const endOfFm = text.indexOf('---', 3);
            const defaultTags = selectedText ? selectedText.replace(/[\r\n]/g, '').trim() : 'tag1, tag2';
            const tagLine = `tags: [${defaultTags}]\n`;
            textarea.value = text.substring(0, endOfFm) + tagLine + text.substring(endOfFm);
            textarea.focus();
            const tagSelStart = endOfFm + 7;
            textarea.setSelectionRange(tagSelStart, tagSelStart + defaultTags.length);
            if (typeof updateEditorPreview === 'function') updateEditorPreview();
            return;
          }
        }
      }

      const defaultTags = selectedText ? selectedText.replace(/[\r\n]/g, '').trim() : 'tag1, tag2';
      const fmBlock = `---\ntags: [${defaultTags}]\n---\n\n`;
      textarea.value = fmBlock + text;
      textarea.focus();
      textarea.setSelectionRange(11, 11 + defaultTags.length);
      if (typeof updateEditorPreview === 'function') updateEditorPreview();
      return;
    }
    case 'mermaid':
      replacement = `\n\`\`\`mermaid\nflowchart TD\n  Client["Docker Client (CLI)"] -->|/var/run/docker.sock| Daemon["Docker Daemon (dockerd)"]\n  Daemon -->|gRPC| Containerd["containerd"]\n  Containerd --> Runc["runc (OCI Runtime)"]\n  Runc --> Kernel["Linux Kernel: cgroups v2 / Namespaces"]\n\`\`\`\n`;
      break;
    case 'mermaid_flow':
      replacement = `\n\`\`\`mermaid\ngraph TD\n  A[Start] --> B{Decyzja?}\n  B -- Tak --> C[Proces A]\n  B -- Nie --> D[Proces B]\n  C --> E[Koniec]\n  D --> E\n\`\`\`\n`;
      break;
    case 'mermaid_seq':
      replacement = `\n\`\`\`mermaid\nsequenceDiagram\n  Klient->>Serwer: Zapytanie HTTP GET\n  Serwer->>Baza: Kwerenda SELECT\n  Baza-->>Serwer: Wynik kwerendy\n  Serwer-->>Klient: Odpowiedź JSON (200 OK)\n\`\`\`\n`;
      break;
    case 'mermaid_git':
      replacement = `\n\`\`\`mermaid\ngitGraph\n  commit\n  commit\n  branch develop\n  checkout develop\n  commit\n  commit\n  checkout main\n  merge develop\n  commit\n\`\`\`\n`;
      break;
    case 'mermaid_pie':
      replacement = `\n\`\`\`mermaid\npie title Użycie pamięci masowej\n  "Bazy Danych" : 42.5\n  "Pliki Logów" : 30.0\n  "Kopie Zapasowe" : 27.5\n\`\`\`\n`;
      break;
    case 'mermaid_gantt':
      replacement = `\n\`\`\`mermaid\ngantt\n  title Harmonogram Wdrożenia\n  dateFormat YYYY-MM-DD\n  section Przygotowanie\n  Projekt techniczny :active, des1, 2026-09-01, 5d\n  Konfiguracja sieciowa : des2, after des1, 3d\n  section Wdrożenie\n  Instalacja Kubernetes : des3, after des2, 5d\n  Testy integracyjne : des4, after des3, 2d\n\`\`\`\n`;
      break;
    case 'mermaid_state':
      replacement = `\n\`\`\`mermaid\nstateDiagram-v2\n  [*] --> Offline\n  Offline --> Online : Uruchomienie usługi\n  Online --> Awaria : Błąd krytyczny\n  Awaria --> Offline : Reset / Naprawa\n  Online --> [*] : Zatrzymanie\n\`\`\`\n`;
      break;
    case 'mermaid_class':
      replacement = `\n\`\`\`mermaid\nclassDiagram\n  class Serwer {\n    +String ip\n    +start()\n    +stop()\n  }\n\`\`\`\n`;
      break;
    case 'mermaid_ad':
      replacement = `\n\`\`\`mermaid\ngraph LR\n  DC1["DC1 (PDC Emulator)"] --> DC2["DC2 (Replica)"]\n  User["Użytkownik AD"] --> Kerberos["Usługa Kerberos/LDAP"]\n\`\`\`\n`;
      break;
    case 'mermaid_tree':
      replacement = `\n\`\`\`mermaid\ngraph TD\n  Root["Firma-OU"] --> Admins["Inżynierowie-OU"]\n  Root --> Servers["Serwery-OU"]\n\`\`\`\n`;
      break;
  }

  textarea.value = text.substring(0, start) + replacement + text.substring(end);
  textarea.focus();
  const newPos = start + replacement.length + cursorOffset;
  textarea.selectionStart = textarea.selectionEnd = newPos;
  if (typeof updateEditorPreview === 'function') updateEditorPreview();
};

window.openEditorImageUpload = function() {
  const input = document.getElementById('editorImageInput');
  if (input) input.click();
};

window.openFetchRemoteGifModal = function() {
  const modal = document.getElementById('fetchRemoteGifModalOverlay');
  const urlInput = document.getElementById('remoteGifUrlInput');
  const nameInput = document.getElementById('remoteGifNameInput');
  const statusMsg = document.getElementById('remoteGifStatusMsg');
  const submitBtn = document.getElementById('btnSubmitFetchRemoteGif');
  if (!modal) return;
  if (urlInput) urlInput.value = '';
  if (nameInput) nameInput.value = '';
  if (statusMsg) {
    statusMsg.style.display = 'none';
    statusMsg.textContent = '';
  }
  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Pobierz i Wstaw do Edytora';
  }
  modal.style.display = 'flex';
  if (urlInput) urlInput.focus();
};

window.closeFetchRemoteGifModal = function() {
  const modal = document.getElementById('fetchRemoteGifModalOverlay');
  if (modal) modal.style.display = 'none';
};

window.submitFetchRemoteGif = async function() {
  const urlInput = document.getElementById('remoteGifUrlInput');
  const nameInput = document.getElementById('remoteGifNameInput');
  const statusMsg = document.getElementById('remoteGifStatusMsg');
  const submitBtn = document.getElementById('btnSubmitFetchRemoteGif');

  const url = urlInput ? urlInput.value.trim() : '';
  const customName = nameInput ? nameInput.value.trim() : '';

  if (!url) {
    if (statusMsg) {
      statusMsg.style.display = 'block';
      statusMsg.style.background = '#7f1d1d';
      statusMsg.style.color = '#fca5a5';
      statusMsg.textContent = 'Wprowadź poprawny adres URL zasobu.';
    }
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Pobieranie zasobu...';
  }
  if (statusMsg) {
    statusMsg.style.display = 'block';
    statusMsg.style.background = '#1e293b';
    statusMsg.style.color = '#94a3b8';
    statusMsg.textContent = 'Trwa pobieranie, weryfikacja i zapisywanie pliku przez serwer...';
  }

  try {
    const res = await fetch('/api/fetch-remote-media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, customName })
    });
    const data = await res.json();

    if (res.ok && data.success && data.imageUrl) {
      const textarea = document.getElementById('editorTextarea');
      if (textarea) {
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const text = textarea.value;
        const snippet = `\n${data.markdown}\n`;
        textarea.value = text.substring(0, start) + snippet + text.substring(end);
        textarea.focus();
        textarea.selectionStart = textarea.selectionEnd = start + snippet.length;
        if (typeof updateEditorPreview === 'function') updateEditorPreview();
      }
      closeFetchRemoteGifModal();
    } else {
      if (statusMsg) {
        statusMsg.style.display = 'block';
        statusMsg.style.background = '#7f1d1d';
        statusMsg.style.color = '#fca5a5';
        statusMsg.textContent = 'Błąd: ' + (data.error || 'Nie udało się pobrać pliku.');
      }
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Spróbuj ponownie';
      }
    }
  } catch (err) {
    if (statusMsg) {
      statusMsg.style.display = 'block';
      statusMsg.style.background = '#7f1d1d';
      statusMsg.style.color = '#fca5a5';
      statusMsg.textContent = 'Błąd połączenia: ' + err.message;
    }
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Spróbuj ponownie';
    }
  }
};

window.handleEditorImageUpload = async function(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async function(e) {
    const base64Data = e.target.result;
    try {
      const res = await fetch('/api/upload-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          base64Data: base64Data
        })
      });
      const data = await res.json();
      if (data.success && data.imageUrl) {
        const textarea = document.getElementById('editorTextarea');
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const text = textarea.value;
        const snippet = `\n![${file.name}](${data.imageUrl})\n`;
        textarea.value = text.substring(0, start) + snippet + text.substring(end);
        textarea.focus();
        textarea.selectionStart = textarea.selectionEnd = start + snippet.length;
        if (typeof updateEditorPreview === 'function') updateEditorPreview();
      } else {
        alert('Błąd wgrywania obrazu: ' + (data.error || 'Nieznany błąd'));
      }
    } catch (err) {
      alert('Błąd połączenia podczas wgrywania obrazu: ' + err.message);
    }
  };
  reader.readAsDataURL(file);
};

window.deleteCurrentArticleFromModal = async function() {
  if (!currentEditingPath) return;

  const targetDocPath = currentEditingPath;
  try {
    const res = await fetch('/api/delete-page', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relPath: targetDocPath })
    });

    const data = await res.json();
    if (data.success) {
      closeEditorModal();
      if (typeof window.closeDocTab === 'function') {
        window.closeDocTab(targetDocPath);
      }
      if (typeof triggerRescan === 'function') await triggerRescan();
      const parts = targetDocPath.split('/');
      if (typeof selectCategory === 'function') selectCategory(parts[0], parts[1] || '');
      showToast('Dokument został trwale usunięty.', 'info');
    } else {
      showToast('Błąd usuwania pliku: ' + (data.error || 'Nieznany błąd'), 'error');
    }
  } catch (err) {
    showToast('Błąd połączenia z serwerem: ' + err.message, 'error');
  }
};

window.openEditorModal = openEditorModal;
window.closeEditorModal = closeEditorModal;
window.saveCurrentArticleFromModal = saveCurrentArticleFromModal;
window.updateEditorPreview = updateEditorPreview;
window.toggleEditorScrollSync = window.toggleEditorScrollSync;
window.updateEditorScrollSyncButton = window.updateEditorScrollSyncButton;
window.syncPreviewScroll = window.syncPreviewScroll;

// ================= MODUŁ LOKALNEGO WERSJONOWANIA DOKUMENTÓW (DO 10 WERSJI) ================= //

let currentHistoryRelPath = '';
let currentHistoryVersions = [];
let currentSelectedVersionId = null;

window.openDocumentHistoryModal = async function(targetRelPath = null) {
  const relPath = targetRelPath || currentEditingPath || (window.location.hash ? decodeURIComponent(window.location.hash.replace(/^#\/?/, '')) : '');
  if (!relPath || relPath.startsWith('tool/') || relPath === 'kanban' || relPath === 'kanban_board') {
    showToast('Wybierz konkretny dokument Markdown, aby sprawdzić historię wersji.', 'warning');
    return;
  }

  currentHistoryRelPath = relPath;
  currentSelectedVersionId = null;

  const overlay = document.getElementById('documentHistoryModalOverlay');
  const pathDisplay = document.getElementById('docHistoryPathDisplay');
  const countBadge = document.getElementById('docHistoryCountBadge');
  const listContainer = document.getElementById('docHistoryListContainer');
  const metaDisplay = document.getElementById('docHistoryPreviewMeta');
  const previewContent = document.getElementById('docHistoryPreviewContent');
  const btnRestore = document.getElementById('btnRestoreDocVersion');

  if (!overlay || !listContainer) return;

  if (pathDisplay) pathDisplay.textContent = relPath;
  if (metaDisplay) metaDisplay.textContent = 'Wczytywanie historii wersji...';
  if (previewContent) previewContent.textContent = '';
  if (btnRestore) btnRestore.style.display = 'none';
  if (countBadge) countBadge.textContent = '...';

  listContainer.innerHTML = '<div style="padding:12px; color:#71717a; font-size:0.75rem; text-align:center;">Pobieranie historii...</div>';
  overlay.style.display = 'flex';

  try {
    const res = await fetch(`/api/document-history?relPath=${encodeURIComponent(relPath)}&t=${Date.now()}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd odczytu historii');
    }

    currentHistoryVersions = data.versions || [];
    if (countBadge) countBadge.textContent = `(${currentHistoryVersions.length}/${data.maxVersions || 10})`;

    if (currentHistoryVersions.length === 0) {
      listContainer.innerHTML = '<div style="padding:16px 8px; color:#71717a; font-size:0.75rem; text-align:center; line-height:1.4;">Brak zapisanych wersji archiwalnych.<br><span style="font-size:0.68rem; color:#52525b;">Wersje powstają automatycznie przy każdej edycji i zapisie dokumentu (do 10 wersji).</span></div>';
      if (metaDisplay) metaDisplay.textContent = 'Dokument nie posiada jeszcze zarchiwizowanych wersji';
      return;
    }

    let listHtml = '';
    currentHistoryVersions.forEach((v, idx) => {
      const isFirst = idx === 0;
      const sizeKb = (v.size / 1024).toFixed(1);
      listHtml += `
        <div class="doc-history-item" id="history_item_${v.id}" onclick="selectDocumentVersion('${v.id}')" style="padding:8px 10px; background:#1c1c1f; border:1px solid #27272a; border-radius:4px; cursor:pointer; transition:all 0.15s ease;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
            <strong style="font-size:0.72rem; color:${isFirst ? '#38bdf8' : '#e4e4e7'};">Wersja ${currentHistoryVersions.length - idx} ${isFirst ? '(ostatnia)' : ''}</strong>
            <span style="font-size:0.65rem; color:#71717a;">${sizeKb} KB</span>
          </div>
          <div style="font-size:0.68rem; color:#a1a1aa;">${escapeHtml(v.formattedDate)}</div>
        </div>
      `;
    });
    listContainer.innerHTML = listHtml;

    selectDocumentVersion(currentHistoryVersions[0].id);
  } catch (err) {
    listContainer.innerHTML = `<div style="padding:12px; color:#ef4444; font-size:0.75rem;">Błąd: ${escapeHtml(err.message)}</div>`;
    if (metaDisplay) metaDisplay.textContent = 'Nie udało się wczytać historii';
  }
};

window.closeDocumentHistoryModal = function() {
  const overlay = document.getElementById('documentHistoryModalOverlay');
  if (overlay) overlay.style.display = 'none';
};

window.selectDocumentVersion = async function(versionId) {
  currentSelectedVersionId = versionId;
  const version = currentHistoryVersions.find(v => v.id === versionId);
  if (!version) return;

  document.querySelectorAll('.doc-history-item').forEach(el => {
    el.style.borderColor = '#27272a';
    el.style.background = '#1c1c1f';
  });
  const activeEl = document.getElementById(`history_item_${versionId}`);
  if (activeEl) {
    activeEl.style.borderColor = '#38bdf8';
    activeEl.style.background = '#0f172a';
  }

  const metaDisplay = document.getElementById('docHistoryPreviewMeta');
  const previewContent = document.getElementById('docHistoryPreviewContent');
  const btnRestore = document.getElementById('btnRestoreDocVersion');

  if (metaDisplay) {
    metaDisplay.innerHTML = `Wersja z dnia: <strong style="color:#38bdf8;">${escapeHtml(version.formattedDate)}</strong> (${(version.size / 1024).toFixed(1)} KB)`;
  }
  if (btnRestore) {
    btnRestore.style.display = 'block';
  }
  if (previewContent) {
    previewContent.textContent = 'Wczytywanie treści wersji...';
  }

  try {
    const res = await fetch(`/api/document-version?relPath=${encodeURIComponent(currentHistoryRelPath)}&versionId=${encodeURIComponent(versionId)}`);
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd pobierania wersji');
    }
    if (previewContent) {
      previewContent.textContent = data.content || '';
    }
  } catch (err) {
    if (previewContent) {
      previewContent.textContent = 'Błąd wczytywania wersji: ' + err.message;
    }
  }
};

window.submitRestoreDocumentVersion = async function() {
  if (!currentHistoryRelPath || !currentSelectedVersionId) return;

  const btnRestore = document.getElementById('btnRestoreDocVersion');
  if (btnRestore) {
    btnRestore.disabled = true;
    btnRestore.textContent = 'Przywracanie...';
  }

  try {
    const res = await fetch('/api/document-restore', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ relPath: currentHistoryRelPath, versionId: currentSelectedVersionId })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd przywracania wersji');
    }

    const editorModal = document.getElementById('articleEditorModal');
    if (editorModal && editorModal.style.display !== 'none' && currentEditingPath === currentHistoryRelPath) {
      const textarea = document.getElementById('editorTextarea');
      if (textarea) {
        textarea.value = data.content;
        updateEditorPreview();
      }
    }

    closeDocumentHistoryModal();
    showToast(data.message || 'Pomyślnie przywrócono wybraną wersję dokumentu.', 'success');

    if (typeof loadArticle === 'function') {
      await loadArticle(currentHistoryRelPath);
    }
  } catch (err) {
    showToast(`Błąd podczas przywracania wersji: ${err.message}`, 'error');
  } finally {
    if (btnRestore) {
      btnRestore.disabled = false;
      btnRestore.textContent = 'PRZYWRÓĆ TĘ WERSJĘ';
    }
  }
};


// ================= MODUŁ USUWANIA FOLDERÓW / DZIAŁÓW ================= //

function getFolderStats(relPath) {
  let fileCount = 0;
  let dirCount = 0;

  function countRecursive(items) {
    for (const it of (items || [])) {
      if (it.type === 'directory') {
        dirCount++;
        countRecursive(it.items);
      } else if (it.type === 'file') {
        fileCount++;
      }
    }
  }

  if (navigationData && navigationData.categories) {
    for (const cat of navigationData.categories) {
      if (cat.id === relPath) {
        for (const sub of (cat.subcategories || [])) {
          if (sub.id !== 'glowne') dirCount++;
          countRecursive(sub.items || []);
        }
        return { fileCount, dirCount };
      }
      for (const sub of (cat.subcategories || [])) {
        if (sub.relPath === relPath) {
          countRecursive(sub.items || []);
          return { fileCount, dirCount };
        }
        function searchNested(items) {
          for (const it of (items || [])) {
            if (it.relPath === relPath && it.type === 'directory') {
              countRecursive(it.items || []);
              return true;
            }
            if (it.type === 'directory' && searchNested(it.items)) {
              return true;
            }
          }
          return false;
        }
        if (searchNested(sub.items || [])) {
          return { fileCount, dirCount };
        }
      }
    }
  }

  return { fileCount, dirCount };
}

window.openDeleteFolderModal = function(relPath, folderTitle) {
  const modal = document.getElementById('deleteFolderModalOverlay');
  const titleDisplay = document.getElementById('deleteFolderTitleDisplay');
  const pathDisplay = document.getElementById('deleteFolderPathDisplay');
  const targetRelInput = document.getElementById('deleteFolderTargetRel');
  const filesCountSpan = document.getElementById('deleteFolderFilesCount');
  const dirsCountSpan = document.getElementById('deleteFolderDirsCount');

  if (!modal || !targetRelInput) return;

  targetRelInput.value = relPath;
  if (titleDisplay) titleDisplay.innerText = folderTitle || relPath;
  if (pathDisplay) pathDisplay.innerText = relPath;

  const stats = getFolderStats(relPath);
  if (filesCountSpan) filesCountSpan.innerText = stats.fileCount;
  if (dirsCountSpan) dirsCountSpan.innerText = stats.dirCount;

  modal.style.display = 'flex';
};

window.closeDeleteFolderModal = function() {
  const modal = document.getElementById('deleteFolderModalOverlay');
  if (modal) modal.style.display = 'none';
};

window.submitDeleteFolder = async function() {
  const relPathInput = document.getElementById('deleteFolderTargetRel');
  const relPath = relPathInput ? relPathInput.value.trim() : '';

  if (!relPath) {
    showToast('Brak wskazanej ścieżki katalogu do usunięcia.', 'warning');
    return;
  }

  try {
    const res = await fetch('/api/delete-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relPath })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nieznany błąd serwera');

    window.closeDeleteFolderModal();
    showToast(data.message || 'Katalog został pomyślnie usunięty.', 'info');

    const currentHash = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
    if (currentHash === relPath || currentHash.startsWith(relPath + '/')) {
      window.location.hash = '#/kanban';
    }

    await loadNavigation();
  } catch (err) {
    showToast(`Błąd podczas usuwania katalogu: ${err.message}`, 'error');
  }
};

// ================= PRZENOSZENIE CAŁEGO KATALOGU / DZIAŁU ================= //

let moveFolderAllTargets = [];

function collectValidMoveFolderTargets(sourceRelPath) {
  const targets = [];
  targets.push({
    relPath: '',
    title: '[Katalog Główny Bazy Wiedzy]',
    breadcrumb: 'Baza Wiedzy (Poziom Główny)'
  });

  if (!navigationData || !navigationData.categories) return targets;

  function recurseItems(items, parentBreadcrumb) {
    if (!items || !Array.isArray(items)) return;
    for (const it of items) {
      if (it.type === 'directory') {
        if (it.relPath === sourceRelPath || it.relPath.startsWith(sourceRelPath + '/')) {
          continue;
        }
        const bCrumb = parentBreadcrumb ? `${parentBreadcrumb} > ${it.title}` : it.title;
        targets.push({
          relPath: it.relPath,
          title: it.title,
          breadcrumb: bCrumb
        });
        recurseItems(it.items, bCrumb);
      }
    }
  }

  for (const cat of navigationData.categories) {
    if (cat.id === 'kanban_board') continue;
    if (cat.id === sourceRelPath || cat.id.startsWith(sourceRelPath + '/')) {
      continue;
    }
    targets.push({
      relPath: cat.id,
      title: cat.title,
      breadcrumb: cat.title
    });

    for (const sub of (cat.subcategories || [])) {
      if (sub.id === 'glowne') continue;
      if (sub.relPath === sourceRelPath || sub.relPath.startsWith(sourceRelPath + '/')) {
        continue;
      }
      const bCrumb = `${cat.title} > ${sub.title}`;
      targets.push({
        relPath: sub.relPath,
        title: sub.title,
        breadcrumb: bCrumb
      });
      recurseItems(sub.items, bCrumb);
    }
  }

  return targets;
}

window.renderMoveFolderTargetList = function(targets, selectedRel = '') {
  const listContainer = document.getElementById('moveFolderTargetList');
  const countSpan = document.getElementById('moveFolderTargetCount');
  if (!listContainer) return;

  if (countSpan) {
    countSpan.innerText = `${targets.length} lokalizacji`;
  }

  if (targets.length === 0) {
    listContainer.innerHTML = '<div style="padding:12px; text-align:center; color:#666; font-size:0.75rem;">Brak dostępnych folderów docelowych</div>';
    return;
  }

  let html = '';
  for (const t of targets) {
    const isSelected = (t.relPath === selectedRel);
    const selectedClass = isSelected ? 'move-folder-item selected' : 'move-folder-item';
    html += `<div class="${selectedClass}" data-rel="${escapeHtml(t.relPath)}" onclick="window.selectMoveFolderTarget('${escapeHtml(t.relPath)}')">
      <div style="min-width:0; overflow:hidden;">
        <div style="font-weight:600; color:${isSelected ? 'var(--sw-gold)' : '#ffffff'}; font-size:0.75rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
          ${escapeHtml(t.title)}
        </div>
        <div style="font-size:0.65rem; color:#888; font-family:monospace; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
          ${escapeHtml(t.breadcrumb || t.relPath || '/')}
        </div>
      </div>
      <div style="font-size:0.65rem; color:#555; font-family:monospace; margin-left:8px; flex-shrink:0;">
        ${escapeHtml(t.relPath || '/')}
      </div>
    </div>`;
  }
  listContainer.innerHTML = html;
};

window.onMoveFolderTargetInput = function(query) {
  const currentVal = (query || '').trim().toLowerCase();
  const inputEl = document.getElementById('moveFolderTargetInput');
  const selectedRel = inputEl ? inputEl.value.trim() : '';

  if (!currentVal) {
    window.renderMoveFolderTargetList(moveFolderAllTargets, selectedRel);
    return;
  }
  const filtered = moveFolderAllTargets.filter(t =>
    t.title.toLowerCase().includes(currentVal) ||
    (t.breadcrumb && t.breadcrumb.toLowerCase().includes(currentVal)) ||
    t.relPath.toLowerCase().includes(currentVal)
  );
  window.renderMoveFolderTargetList(filtered, selectedRel);
};

window.selectMoveFolderTarget = function(relPath) {
  const targetInput = document.getElementById('moveFolderTargetInput');
  if (targetInput) targetInput.value = relPath;

  const items = document.querySelectorAll('#moveFolderTargetList .move-folder-item');
  items.forEach(el => {
    if (el.getAttribute('data-rel') === relPath) {
      el.classList.add('selected');
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else {
      el.classList.remove('selected');
    }
  });
};

window.openMoveFolderModal = function(sourceRelPath, folderTitle) {
  const modal = document.getElementById('moveFolderModalOverlay');
  const currentPathInput = document.getElementById('moveFolderCurrentPath');
  const targetInput = document.getElementById('moveFolderTargetInput');
  const nameInput = document.getElementById('moveFolderNameInput');

  if (!modal || !currentPathInput) return;

  currentPathInput.value = sourceRelPath;
  const folderBaseName = sourceRelPath.split('/').pop();
  if (nameInput) nameInput.value = folderBaseName;

  const currentParent = sourceRelPath.includes('/') ? sourceRelPath.substring(0, sourceRelPath.lastIndexOf('/')) : '';
  if (targetInput) targetInput.value = currentParent;

  moveFolderAllTargets = collectValidMoveFolderTargets(sourceRelPath);
  window.renderMoveFolderTargetList(moveFolderAllTargets, currentParent);

  modal.style.display = 'flex';
};

window.closeMoveFolderModal = function() {
  const modal = document.getElementById('moveFolderModalOverlay');
  if (modal) modal.style.display = 'none';
};

window.submitMoveFolder = async function() {
  const currentPathInput = document.getElementById('moveFolderCurrentPath');
  const targetInput = document.getElementById('moveFolderTargetInput');
  const nameInput = document.getElementById('moveFolderNameInput');

  const sourceRelPath = currentPathInput ? currentPathInput.value.trim() : '';
  const targetParentRelPath = targetInput ? targetInput.value.trim() : '';
  const newFolderName = nameInput ? nameInput.value.trim() : '';

  if (!sourceRelPath) {
    alert('Brak wskazanej ścieżki folderu źródłowego.');
    return;
  }

  if (targetParentRelPath === sourceRelPath || targetParentRelPath.startsWith(sourceRelPath + '/')) {
    alert('Niedozwolona operacja: nie można przenieść katalogu do samego siebie ani do jego podfolderu.');
    return;
  }

  const currentParent = sourceRelPath.includes('/') ? sourceRelPath.substring(0, sourceRelPath.lastIndexOf('/')) : '';
  const originalName = sourceRelPath.split('/').pop();
  if (currentParent === targetParentRelPath && (!newFolderName || newFolderName === originalName)) {
    alert('Folder znajduje się już w tej lokalizacji z tą samą nazwą.');
    return;
  }

  try {
    const res = await fetch('/api/move-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceRelPath,
        targetParentRelPath,
        newFolderName: newFolderName || originalName
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nieznany błąd serwera');

    window.closeMoveFolderModal();
    alert(data.message || 'Folder został pomyślnie przeniesiony.');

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
};

// ================= POBIERANIE CAŁEGO FOLDERU JAKO ARCHIWUM ZIP (WSZYSTKIE PLIKI .MD) ================= //

window.downloadFolderAsZip = async function(relPath, folderTitle, btnElem) {
  if (!relPath) return;
  const originalText = btnElem ? btnElem.innerText : 'ZIP';
  if (btnElem) {
    btnElem.innerText = '...';
    btnElem.disabled = true;
  }
  try {
    const token = typeof getStoredToken === 'function' ? getStoredToken() : '';
    const headers = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const queryParams = new URLSearchParams({
      folder: relPath,
      title: folderTitle || ''
    });
    if (token) {
      queryParams.set('token', token);
    }

    const res = await fetch(`/api/export-folder-zip?${queryParams.toString()}`, {
      method: 'GET',
      headers
    });

    if (!res.ok) {
      let errMsg = 'Błąd podczas pobierania archiwum ZIP.';
      try {
        const errJson = await res.json();
        if (errJson && errJson.error) errMsg = errJson.error;
      } catch (e) {}
      alert(errMsg);
      return;
    }

    let filename = `${(folderTitle || 'folder').replace(/[/\\:*?"<>|]/g, '_')}.zip`;
    const disp = res.headers.get('Content-Disposition');
    if (disp) {
      const matchUtf8 = disp.match(/filename\*=UTF-8''([^;]+)/i);
      if (matchUtf8 && matchUtf8[1]) {
        filename = decodeURIComponent(matchUtf8[1]);
      } else {
        const matchPlain = disp.match(/filename="?([^";]+)"?/i);
        if (matchPlain && matchPlain[1]) {
          filename = matchPlain[1];
        }
      }
    }

    const blob = await res.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(downloadUrl);
  } catch (err) {
    console.error('Błąd pobierania archiwum ZIP:', err);
    alert('Wystąpił błąd podczas generowania archiwum ZIP: ' + err.message);
  } finally {
    if (btnElem) {
      btnElem.innerText = originalText;
      btnElem.disabled = false;
    }
  }
};

// ================= POBIERANIE CAŁEGO FOLDERU JAKO MARKDOWN (.MD) ================= //

window.downloadFolderAsMarkdown = async function(relPath, folderTitle, btnElem) {
  if (!relPath) return;
  const originalText = btnElem ? btnElem.innerText : 'MD';
  if (btnElem) {
    btnElem.innerText = '...';
    btnElem.disabled = true;
  }
  try {
    const token = typeof getStoredToken === 'function' ? getStoredToken() : '';
    const headers = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const queryParams = new URLSearchParams({
      folder: relPath,
      title: folderTitle || ''
    });
    if (token) {
      queryParams.set('token', token);
    }

    const res = await fetch(`/api/export-folder-markdown?${queryParams.toString()}`, {
      method: 'GET',
      headers
    });

    if (!res.ok) {
      let errMsg = 'Błąd podczas pobierania folderu.';
      try {
        const errJson = await res.json();
        if (errJson && errJson.error) errMsg = errJson.error;
      } catch (e) {}
      alert(errMsg);
      return;
    }

    let filename = `${(folderTitle || 'folder').replace(/[/\\:*?"<>|]/g, '_')}.md`;
    const disp = res.headers.get('Content-Disposition');
    if (disp) {
      const matchUtf8 = disp.match(/filename\*=UTF-8''([^;]+)/i);
      if (matchUtf8 && matchUtf8[1]) {
        filename = decodeURIComponent(matchUtf8[1]);
      } else {
        const matchPlain = disp.match(/filename="?([^";]+)"?/i);
        if (matchPlain && matchPlain[1]) {
          filename = matchPlain[1];
        }
      }
    }

    const blob = await res.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(downloadUrl);
  } catch (err) {
    console.error('Błąd pobierania folderu Markdown:', err);
    alert('Wystąpił błąd podczas generowania pliku Markdown: ' + err.message);
  } finally {
    if (btnElem) {
      btnElem.innerText = originalText;
      btnElem.disabled = false;
    }
  }
};

// ================= ZMIANA NAZWY FOLDERU / DZIAŁU [dodane] ================= //

let currentRenameSourcePath = '';

window.openRenameFolderModal = function(sourceRelPath, folderTitle) {
  const modal = document.getElementById('renameFolderModalOverlay');
  const pathInput = document.getElementById('renameFolderCurrentPath');
  const nameInput = document.getElementById('renameFolderNameInput');

  if (!modal || !pathInput || !nameInput) return;

  currentRenameSourcePath = sourceRelPath;
  pathInput.value = sourceRelPath;

  const folderBaseName = sourceRelPath.split('/').pop();
  nameInput.value = folderBaseName;

  modal.style.display = 'flex';
  setTimeout(() => {
    nameInput.focus();
    nameInput.select();
  }, 50);
};

window.closeRenameFolderModal = function() {
  const modal = document.getElementById('renameFolderModalOverlay');
  if (modal) modal.style.display = 'none';
  currentRenameSourcePath = '';
};

window.submitRenameFolder = async function() {
  const nameInput = document.getElementById('renameFolderNameInput');
  const newName = nameInput ? nameInput.value.trim() : '';

  if (!currentRenameSourcePath) {
    alert('Brak wskazanej ścieżki folderu do zmiany nazwy.');
    return;
  }

  if (!newName) {
    alert('Proszę podać nową nazwę folderu.');
    return;
  }

  const oldBaseName = currentRenameSourcePath.split('/').pop();
  if (newName === oldBaseName) {
    alert('Nowa nazwa jest identyczna z dotychczasową.');
    return;
  }

  try {
    const res = await fetch('/api/rename-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceRelPath: currentRenameSourcePath,
        newFolderName: newName
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nieznany błąd serwera');

    const oldRel = data.oldRelPath || currentRenameSourcePath;
    const newRel = data.newRelPath;

    window.closeRenameFolderModal();

    // Aktualizacja rozwiniętych katalogów w localStorage
    if (expandedDirs[oldRel]) {
      delete expandedDirs[oldRel];
      expandedDirs[newRel] = true;
    }
    for (const key of Object.keys(expandedDirs)) {
      if (key.startsWith(oldRel + '/')) {
        const updatedKey = key.replace(oldRel, newRel);
        expandedDirs[updatedKey] = expandedDirs[key];
        delete expandedDirs[key];
      }
    }
    saveExpandedDirs();

    // Aktualizacja bieżącej kategorii lub działu jeśli dotyczyło zmienianego folderu
    if (currentCategory === oldRel || currentCategory === oldBaseName) {
      currentCategory = newRel;
    }
    if (currentSubcategory === oldRel || currentSubcategory === oldBaseName) {
      currentSubcategory = newRel.includes('/') ? newRel.split('/').pop() : newRel;
    }

    // Jeśli użytkownik jest w pliku z tego folderu, zaktualizuj hash URL
    const currentHash = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
    if (currentHash === oldRel || currentHash.startsWith(oldRel + '/')) {
      const newHashRel = currentHash.replace(oldRel, newRel);
      window.location.hash = `#/${newHashRel}`;
    }

    await loadNavigation();
    if (navigationData && navigationData.categories) {
      renderTopCategories(navigationData.categories);
    }
    if (typeof renderSidebar === 'function') {
      await renderSidebar();
    }
    alert(data.message || 'Nazwa folderu została pomyślnie zmieniona.');
  } catch (err) {
    alert(`Błąd podczas zmiany nazwy folderu: ${err.message}`);
  }
};

// ================= CZYSZCZENIE OSIEROCONYCH GRAFIK ================= //

function ensureOrphanedImagesModalInDOM() {
  let overlay = document.getElementById('orphanedImagesModalOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'orphanedImagesModalOverlay';
    overlay.className = 'custom-modal-overlay';
    overlay.style.display = 'none';
    overlay.innerHTML = `
    <div class="custom-modal" style="max-width: 680px; width: 95%;">
      <div class="modal-header">
        <h3 style="color:#60a5fa;">CZYSZCZENIE OSIEROCONYCH GRAFIK</h3>
        <button class="modal-close-btn" onclick="closeOrphanedImagesModal()">X</button>
      </div>
      <div class="modal-body">
        <p style="font-size:0.8rem; color:#ccc; margin-bottom:12px; line-height:1.4;">
          Poniższe pliki graficzne i animacje GIF z folderów <code>public/images/</code> oraz <code>public/gifs/</code> nie są linkowane w żadnym aktywnym dokumencie Markdown. Możesz je bezpiecznie przenieść do kosza systemowego.
        </p>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <div style="font-size:0.75rem; color:#a1a1aa;">
            Znaleziono: <strong id="orphanedCountDisplay" style="color:var(--sw-gold);">0</strong> grafik (<span id="orphanedSizeDisplay" style="color:#fff;">0 MB</span>)
          </div>
          <div style="display:flex; gap:8px;">
            <button class="btn-secondary" style="font-size:0.68rem; padding:3px 8px;" onclick="toggleSelectAllOrphaned(true)">Zaznacz wszystkie</button>
            <button class="btn-secondary" style="font-size:0.68rem; padding:3px 8px;" onclick="toggleSelectAllOrphaned(false)">Odznacz</button>
          </div>
        </div>
        <div id="orphanedImagesList" style="max-height: 280px; overflow-y: auto; background: #0c0c0e; border: 1px solid #333336; border-radius: 6px; padding: 8px; display: flex; flex-direction: column; gap: 6px;">
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-secondary" onclick="closeOrphanedImagesModal()">Zamknij</button>
        <button class="btn-action" id="btnDeleteSelectedOrphaned" style="background:#ef4444; color:#fff; font-weight:bold;" onclick="submitDeleteOrphanedImages()">Usuń zaznaczone grafiki</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);
  }
  return overlay;
}

window.openOrphanedImagesModal = async function() {
  const overlay = ensureOrphanedImagesModalInDOM();
  const listEl = document.getElementById('orphanedImagesList');
  const countDisplay = document.getElementById('orphanedCountDisplay');
  const sizeDisplay = document.getElementById('orphanedSizeDisplay');
  const deleteBtn = document.getElementById('btnDeleteSelectedOrphaned');

  if (!overlay || !listEl) return;
  overlay.style.display = 'flex';
  document.body.style.cursor = 'wait';
  listEl.innerHTML = '<div style="text-align:center; padding:24px; color:#a1a1aa; font-size:0.82rem;">Trwa rekurencyjne skanowanie bazy wiedzy w poszukiwaniu nieużywanych grafik...</div>';
  if (countDisplay) countDisplay.textContent = '...';
  if (sizeDisplay) sizeDisplay.textContent = '...';
  if (deleteBtn) deleteBtn.disabled = true;

  try {
    const res = await fetch('/api/orphaned-images?t=' + Date.now());
    if (!res.ok) throw new Error(`Błąd serwera: ${res.status}`);
    const data = await res.json();

    const count = data.count || 0;
    const totalMb = ((data.totalBytes || 0) / 1024 / 1024).toFixed(2);
    if (countDisplay) countDisplay.textContent = count;
    if (sizeDisplay) sizeDisplay.textContent = `${totalMb} MB`;

    if (count === 0) {
      listEl.innerHTML = '<div style="text-align:center; padding:24px; color:#10b981; font-size:0.85rem; line-height:1.5;">Brak osieroconych grafik i animacji GIF w public/images/ oraz public/gifs/.<br><span style="color:#a1a1aa; font-size:0.75rem;">Wszystkie pliki graficzne są aktywnie używane w dokumentacji.</span></div>';
      if (deleteBtn) deleteBtn.disabled = true;
      return;
    }

    if (deleteBtn) deleteBtn.disabled = false;
    let html = '';
    for (const img of data.orphaned) {
      const safeName = escapeHtml(img.filename);
      const safeRel = escapeHtml(img.relPath || img.filename);
      const safeUrl = escapeHtml(img.url);
      const sizeKb = (img.size / 1024).toFixed(1);
      const dateStr = img.mtime ? new Date(img.mtime).toLocaleString('pl-PL') : 'Brak daty';

      const isGif = img.storageType === 'gif' || (img.relPath && img.relPath.startsWith('gifs/')) || (img.filename && img.filename.toLowerCase().endsWith('.gif'));
      const typeBadge = isGif
        ? `<span style="font-size:0.62rem; background:#4c1d95; color:#c084fc; padding:1px 5px; border-radius:3px; font-family:monospace; margin-right:4px; font-weight:700;">GIF</span>`
        : `<span style="font-size:0.62rem; background:#1e293b; color:#94a3b8; padding:1px 5px; border-radius:3px; font-family:monospace; margin-right:4px;">IMG</span>`;

      const folderBadge = img.relPath && img.relPath.includes('/')
        ? `<span style="font-size:0.62rem; background:#27272a; color:#60a5fa; padding:1px 5px; border-radius:3px; font-family:monospace; margin-right:4px;">${escapeHtml(img.relPath.substring(0, img.relPath.lastIndexOf('/')))}</span>`
        : `<span style="font-size:0.62rem; background:#27272a; color:#a1a1aa; padding:1px 5px; border-radius:3px; font-family:monospace; margin-right:4px;">katalog główny</span>`;

      html += `<div class="orphaned-img-card">
        <input type="checkbox" class="orphaned-img-checkbox" value="${safeRel}" style="cursor:pointer; width:16px; height:16px;">
        <img src="${safeUrl}" alt="${safeName}" class="orphaned-img-thumb" loading="lazy" onerror="this.style.display='none'">
        <div style="flex:1; min-width:0;">
          <div style="display:flex; align-items:center; gap:4px; overflow:hidden;">
            ${typeBadge}
            ${folderBadge}
            <span style="font-size:0.75rem; font-weight:600; color:#ffffff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${safeRel}">${safeName}</span>
          </div>
          <div style="font-size:0.68rem; color:#888; margin-top:3px;">Rozmiar: <span style="color:#ddd;">${sizeKb} KB</span> | Zmodyfikowano: <span style="color:#aaa;">${dateStr}</span></div>
        </div>
      </div>`;
    }
    listEl.innerHTML = html;
  } catch (err) {
    listEl.innerHTML = `<div style="text-align:center; padding:20px; color:#ef4444;">Błąd pobierania listy grafik: ${escapeHtml(err.message)}</div>`;
  } finally {
    document.body.style.cursor = 'default';
  }
};

window.closeOrphanedImagesModal = function() {
  const overlay = document.getElementById('orphanedImagesModalOverlay');
  if (overlay) overlay.style.display = 'none';
};

window.toggleSelectAllOrphaned = function(checked) {
  const checkboxes = document.querySelectorAll('#orphanedImagesList .orphaned-img-checkbox');
  checkboxes.forEach(cb => { cb.checked = !!checked; });
};

window.submitDeleteOrphanedImages = async function() {
  const checkboxes = document.querySelectorAll('#orphanedImagesList .orphaned-img-checkbox:checked');
  const filenames = Array.from(checkboxes).map(cb => cb.value);

  if (filenames.length === 0) {
    showToast('Proszę zaznaczyć co najmniej jedną grafikę do usunięcia.', 'warning');
    return;
  }

  const deleteBtn = document.getElementById('btnDeleteSelectedOrphaned');
  const originalText = deleteBtn ? deleteBtn.textContent : '';
  if (deleteBtn) {
    deleteBtn.disabled = true;
    deleteBtn.textContent = 'Przenoszenie do kosza...';
  }

  try {
    const res = await fetch('/api/delete-orphaned-images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filenames })
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Błąd serwera');

    showToast(result.message || `Przeniesiono ${filenames.length} grafik do kosza.`, 'info');
    await window.openOrphanedImagesModal();
  } catch (err) {
    showToast(`Błąd podczas usuwania grafik: ${err.message}`, 'error');
  } finally {
    if (deleteBtn) {
      deleteBtn.disabled = false;
      deleteBtn.textContent = originalText;
    }
  }
};

// ================= MENEDŻER KOSZA BAZY WIEDZY ================= //

window.openTrashDocumentsModal = async function() {
  const overlay = document.getElementById('trashDocumentsModalOverlay');
  const listEl = document.getElementById('trashDocumentsList');
  const countDisplay = document.getElementById('trashDocumentsCount');

  if (!overlay || !listEl) return;
  overlay.style.display = 'flex';
  document.body.style.cursor = 'wait';
  listEl.innerHTML = '<div style="text-align:center; padding:24px; color:#a1a1aa; font-size:0.82rem;">Ładowanie zawartości kosza dokumentacji...</div>';
  if (countDisplay) countDisplay.textContent = '...';

  try {
    const res = await fetch('/api/trash-documents?t=' + Date.now());
    if (!res.ok) throw new Error(`Błąd serwera: ${res.status}`);
    const data = await res.json();
    const items = data.items || [];

    if (countDisplay) countDisplay.textContent = items.length;

    if (items.length === 0) {
      listEl.innerHTML = '<div style="text-align:center; padding:24px; color:#10b981; font-size:0.85rem; line-height:1.5;">Kosz bazy wiedzy jest pusty.<br><span style="color:#a1a1aa; font-size:0.75rem;">Brak usuniętych artykułów lub folderów w docs/.trash/.</span></div>';
      return;
    }

    let html = '';
    for (const item of items) {
      const isDir = item.type === 'directory';
      const safeId = escapeHtml(item.id);
      const safeName = escapeHtml(item.name || item.trashFilename);
      const safeOrig = escapeHtml(item.originalRelPath || item.name || 'brak ścieżki');
      const dateStr = item.deletedAt ? new Date(item.deletedAt).toLocaleString('pl-PL') : 'Brak daty';
      const sizeStr = item.size ? `${(item.size / 1024).toFixed(1)} KB` : (isDir ? 'Katalog' : '< 1 KB');
      const typeBadge = isDir
        ? '<span style="font-size:0.62rem; background:#1e3a8a; color:#93c5fd; padding:2px 6px; border-radius:3px; font-weight:700;">KATALOG</span>'
        : '<span style="font-size:0.62rem; background:#27272a; color:#a1a1aa; padding:2px 6px; border-radius:3px; font-weight:700;">DOKUMENT</span>';

      html += `<div style="display:flex; justify-content:space-between; align-items:center; background:#141416; border:1px solid #27272a; border-radius:4px; padding:8px 12px; gap:10px;">
        <div style="flex:1; min-width:0;">
          <div style="display:flex; align-items:center; gap:6px; margin-bottom:3px;">
            ${typeBadge}
            <span style="font-size:0.82rem; font-weight:600; color:#ffffff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${safeName}</span>
          </div>
          <div style="font-size:0.7rem; color:#888;">
            Pierwotna ścieżka: <code style="color:#facc15; font-size:0.72rem;">${safeOrig}</code>
          </div>
          <div style="font-size:0.68rem; color:#71717a; margin-top:2px;">
            Usunięto: ${dateStr} | Rozmiar: ${sizeStr}
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-shrink:0;">
          <button class="btn-action" style="background:#166534; border:1px solid #22c55e; color:#fff; font-size:0.68rem; padding:4px 8px; border-radius:4px;" onclick="restoreTrashedDocument('${safeId}')" title="Przywróć do pierwotnej lokalizacji">Przywróć</button>
          <button class="btn-action" style="background:#7f1d1d; border:1px solid #ef4444; color:#fca5a5; font-size:0.68rem; padding:4px 8px; border-radius:4px;" onclick="purgeTrashedDocument('${safeId}')" title="Usuń trwale ten element">Usuń trwale</button>
        </div>
      </div>`;
    }
    listEl.innerHTML = html;
  } catch (err) {
    listEl.innerHTML = `<div style="text-align:center; padding:20px; color:#ef4444;">Błąd ładowania kosza: ${escapeHtml(err.message)}</div>`;
  } finally {
    document.body.style.cursor = 'default';
  }
};

window.closeTrashDocumentsModal = function() {
  const overlay = document.getElementById('trashDocumentsModalOverlay');
  if (overlay) overlay.style.display = 'none';
};

window.restoreTrashedDocument = async function(id) {
  try {
    const res = await fetch('/api/restore-document', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Błąd przywracania');

    showToast(data.message || 'Pomyślnie przywrócono element.', 'success');
    await window.openTrashDocumentsModal();
    if (typeof loadNavigation === 'function') loadNavigation();
  } catch (err) {
    showToast(`Błąd: ${err.message}`, 'error');
  }
};

window.purgeTrashedDocument = async function(id) {
  try {
    const res = await fetch('/api/purge-trash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Błąd trwałego usuwania');

    showToast('Element został trwale usunięty z kosza.', 'info');
    await window.openTrashDocumentsModal();
  } catch (err) {
    showToast(`Błąd: ${err.message}`, 'error');
  }
};

window.purgeAllTrashDocuments = async function() {
  try {
    const res = await fetch('/api/purge-trash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ all: true })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Błąd opróżniania kosza');

    showToast(data.message || 'Kosz został opróżniony.', 'info');
    await window.openTrashDocumentsModal();
  } catch (err) {
    showToast(`Błąd: ${err.message}`, 'error');
  }
};

// ================= MENEDŻER ROTACYJNYCH KOPII ZAPASOWYCH ================= //

window.openBackupsModal = async function() {
  const overlay = document.getElementById('backupsModalOverlay');
  const listEl = document.getElementById('backupsListContainer');
  const countDisplay = document.getElementById('backupsCountDisplay');

  if (!overlay || !listEl) return;
  overlay.style.display = 'flex';
  document.body.style.cursor = 'wait';
  listEl.innerHTML = '<div style="text-align:center; padding:24px; color:#a1a1aa; font-size:0.82rem;">Pobieranie listy kopii zapasowych...</div>';
  if (countDisplay) countDisplay.textContent = '...';

  try {
    const res = await fetch('/api/backups-list?t=' + Date.now());
    if (!res.ok) throw new Error(`Błąd serwera: ${res.status}`);
    const data = await res.json();
    const backups = data.backups || [];
    const scheduler = data.scheduler || {};

    const modeEl = document.getElementById('backupSchedMode');
    const keepEl = document.getElementById('backupSchedKeep');
    const lastEl = document.getElementById('backupSchedLast');
    const nextEl = document.getElementById('backupSchedNext');
    const permWarning = document.getElementById('backupsPermWarning');

    if (modeEl) {
      if (!scheduler.enabled) {
        modeEl.textContent = 'Wyłączony';
      } else if (scheduler.scheduleTime) {
        modeEl.textContent = `Codziennie o ${scheduler.scheduleTime}`;
      } else {
        modeEl.textContent = `Cykliczny (co ${scheduler.intervalHours || 24}h)`;
      }
    }
    if (keepEl) {
      keepEl.textContent = `${scheduler.keepCount || 7} najnowszych kopii`;
    }
    if (lastEl) {
      if (scheduler.lastBackupTime) {
        const lastDate = new Date(scheduler.lastBackupTime);
        const statusSuffix = scheduler.lastBackupStatus === 'error' ? ' (Błąd)' : '';
        lastEl.textContent = lastDate.toLocaleString('pl-PL') + statusSuffix;
        lastEl.style.color = scheduler.lastBackupStatus === 'error' ? '#f87171' : '#e4e4e7';
      } else {
        lastEl.textContent = 'Brak wykonanych kopii';
        lastEl.style.color = '#a1a1aa';
      }
    }
    if (nextEl) {
      if (scheduler.nextBackupTime) {
        const nextDate = new Date(scheduler.nextBackupTime);
        nextEl.textContent = nextDate.toLocaleString('pl-PL');
      } else {
        nextEl.textContent = '-';
      }
    }
    if (permWarning) {
      if (scheduler.isWritable === false) {
        permWarning.style.display = 'block';
        permWarning.innerHTML = `<strong>BŁĄD UPRAWNIEŃ ZAPISU:</strong> Katalog <code>backups/</code> nie posiada uprawnień do zapisu dla procesu kontenera (UID 1000). Wykonaj na hoście Linux:<br><code style="background:#18181b; padding:3px 8px; border-radius:3px; display:inline-block; margin-top:5px; color:#fef08a;">chmod -R 777 ./backups || chown -R 1000:1000 ./backups</code>`;
      } else {
        permWarning.style.display = 'none';
      }
    }

    if (countDisplay) countDisplay.textContent = backups.length;

    if (backups.length === 0) {
      listEl.innerHTML = '<div style="text-align:center; padding:24px; color:#a1a1aa; font-size:0.85rem; line-height:1.5;">Brak zarchiwizowanych kopii zapasowych na serwerze.<br><span style="font-size:0.75rem;">Kliknij "Utwórz Kopię Teraz", aby wygenerować pierwsze archiwum.</span></div>';
      return;
    }

    const token = typeof getStoredToken === 'function' ? getStoredToken() : '';
    const tokenQuery = token ? `&token=${encodeURIComponent(token)}` : '';

    let html = '';
    for (const b of backups) {
      const safeFilename = escapeHtml(b.filename);
      const sizeMb = ((b.size || 0) / 1024 / 1024).toFixed(2);
      const dateStr = b.mtime ? new Date(b.mtime).toLocaleString('pl-PL') : 'Brak daty';

      html += `<div style="display:flex; justify-content:space-between; align-items:center; background:#141416; border:1px solid #27272a; border-radius:4px; padding:8px 12px; gap:10px;">
        <div style="flex:1; min-width:0;">
          <div style="display:flex; align-items:center; gap:6px; margin-bottom:3px;">
            <span style="font-size:0.62rem; background:#1e3a8a; color:#93c5fd; padding:2px 6px; border-radius:3px; font-weight:700;">ARCHIWUM</span>
            <span style="font-size:0.8rem; font-weight:600; color:#ffffff; font-family:monospace;">${safeFilename}</span>
          </div>
          <div style="font-size:0.68rem; color:#888;">
            Utworzono: <span style="color:#ccc;">${dateStr}</span> | Rozmiar: <span style="color:#ddd;">${sizeMb} MB</span>
          </div>
        </div>
        <div>
          <a href="/api/backups-download?filename=${encodeURIComponent(b.filename)}${tokenQuery}" class="btn-action" style="display:inline-block; background:#0284c7; border:1px solid #38bdf8; color:#fff; font-size:0.68rem; padding:4px 10px; border-radius:4px; text-decoration:none;" download="${safeFilename}">Pobierz Archiwum</a>
        </div>
      </div>`;
    }
    listEl.innerHTML = html;
  } catch (err) {
    listEl.innerHTML = `<div style="text-align:center; padding:20px; color:#ef4444;">Błąd ładowania kopii zapasowych: ${escapeHtml(err.message)}</div>`;
  } finally {
    document.body.style.cursor = 'default';
  }
};

window.closeBackupsModal = function() {
  const overlay = document.getElementById('backupsModalOverlay');
  if (overlay) overlay.style.display = 'none';
};

window.triggerManualBackup = async function() {
  const btn = document.getElementById('btnTriggerManualBackup');
  const originalText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Tworzenie kopii...';
  }

  try {
    const res = await fetch('/api/create-backup', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Błąd tworzenia kopii zapasowej');

    alert(data.message || 'Pomyślnie utworzono kopię zapasową.');
    await window.openBackupsModal();
  } catch (err) {
    alert(`Błąd: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }
};

// ================= SYNCHRONIZACJA NAZW PLIKÓW Z NAGŁÓWKIEM H1 ================= //

let currentSyncItems = [];

function ensureSyncFilenamesModalInDOM() {
  let overlay = document.getElementById('syncFilenamesModalOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'syncFilenamesModalOverlay';
    overlay.className = 'custom-modal-overlay';
    overlay.style.display = 'none';
    overlay.innerHTML = `
    <div class="custom-modal" style="max-width: 840px; width: 95%;">
      <div class="modal-header">
        <h3 style="color:#6ee7b7;">SYNCHRONIZACJA NAZW PLIKÓW Z H1</h3>
        <button class="modal-close-btn" onclick="closeSyncFilenamesModal()">X</button>
      </div>
      <div class="modal-body">
        <p style="font-size:0.8rem; color:#ccc; margin-bottom:12px; line-height:1.4;">
          Poniższe pliki Markdown w folderze <code>docs/</code> posiadają nazwy różniące się od pierwszego nagłówka <code># Tytuł</code> w ich treści. Prefiksy numeryczne (np. <code>01_</code>) są automatycznie zachowywane, a polskie znaki diakrytyczne transliterowane. Zaznacz pozycje, które chcesz zaktualizować.
        </p>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <div style="font-size:0.75rem; color:#a1a1aa;">
            Wykryto rozbieżności: <strong id="syncFilenamesCountDisplay" style="color:var(--sw-gold);">0</strong>
          </div>
          <div style="display:flex; gap:8px;">
            <button class="btn-secondary" style="font-size:0.68rem; padding:3px 8px;" onclick="toggleSelectAllSyncFilenames(true)">Zaznacz wszystkie</button>
            <button class="btn-secondary" style="font-size:0.68rem; padding:3px 8px;" onclick="toggleSelectAllSyncFilenames(false)">Odznacz</button>
          </div>
        </div>
        <div id="syncFilenamesList" style="max-height: 380px; overflow-y: auto; background: #0c0c0e; border: 1px solid #333336; border-radius: 6px; padding: 8px; display: flex; flex-direction: column; gap: 8px;">
        </div>
      </div>
      <div class="modal-footer" style="display:flex; justify-content:space-between; align-items:center;">
        <div id="syncFilenamesSelectedCount" style="font-size:0.75rem; color:#a1a1aa;">Zaznaczono: 0</div>
        <div style="display:flex; gap:8px;">
          <button class="btn-secondary" onclick="closeSyncFilenamesModal()">Zamknij</button>
          <button class="btn-action" id="btnApplySyncFilenames" style="background:#059669; border:1px solid #10b981; color:#ffffff; font-weight:bold; font-size:0.75rem; padding:6px 14px;" onclick="submitSyncFilenames()">Zastosuj zaznaczone zmiany</button>
        </div>
      </div>
    </div>`;
    document.body.appendChild(overlay);
  }
  return overlay;
}

window.openSyncFilenamesModal = async function() {
  const overlay = ensureSyncFilenamesModalInDOM();
  const listEl = document.getElementById('syncFilenamesList');
  const countDisplay = document.getElementById('syncFilenamesCountDisplay');
  const applyBtn = document.getElementById('btnApplySyncFilenames');
  const selectedCountEl = document.getElementById('syncFilenamesSelectedCount');

  if (!overlay || !listEl) return;
  overlay.style.display = 'flex';
  document.body.style.cursor = 'wait';
  listEl.innerHTML = '<div style="text-align:center; padding:24px; color:#a1a1aa; font-size:0.82rem;">Trwa skanowanie dokumentów Markdown i porównywanie z nagłówkami H1...</div>';
  if (countDisplay) countDisplay.textContent = '...';
  if (applyBtn) applyBtn.disabled = true;

  try {
    const res = await fetch('/api/sync-filenames-preview?t=' + Date.now());
    if (!res.ok) throw new Error(`Błąd serwera: ${res.status}`);
    const data = await res.json();
    currentSyncItems = data.items || [];

    if (countDisplay) countDisplay.textContent = currentSyncItems.length;

    if (currentSyncItems.length === 0) {
      listEl.innerHTML = '<div style="text-align:center; padding:24px; color:#10b981; font-size:0.85rem; line-height:1.5;">Wszystkie pliki Markdown są w 100% zgodne z nagłówkami H1.<br><span style="color:#a1a1aa; font-size:0.75rem;">Brak nazw wymagających aktualizacji.</span></div>';
      if (applyBtn) applyBtn.disabled = true;
      if (selectedCountEl) selectedCountEl.textContent = 'Zaznaczono: 0';
      return;
    }

    let html = '';
    for (let idx = 0; idx < currentSyncItems.length; idx++) {
      const item = currentSyncItems[idx];
      const isCollision = item.status === 'KOLIZJA' || item.targetExists;
      const safeRel = escapeHtml(item.relPath);
      const safeCurrent = escapeHtml(item.currentName);
      const safeH1 = escapeHtml(item.h1Title);
      const safeTarget = escapeHtml(item.targetName);
      const dirPath = item.relPath.includes('/') ? item.relPath.substring(0, item.relPath.lastIndexOf('/')) : 'katalog główny';

      html += `<div style="background:#141416; border:1px solid ${isCollision ? '#ef4444' : '#27272a'}; border-radius:6px; padding:10px 12px; display:flex; align-items:flex-start; gap:10px;">
        <input type="checkbox" class="sync-filename-checkbox" data-index="${idx}" ${isCollision ? 'disabled' : 'checked'} onchange="updateSyncFilenamesSelectedCount()" style="cursor:pointer; width:16px; height:16px; margin-top:3px;">
        <div style="flex:1; min-width:0;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <span style="font-size:0.68rem; color:#60a5fa; background:#1e293b; padding:1px 6px; border-radius:3px; font-family:monospace;">${escapeHtml(dirPath)}</span>
            ${isCollision ? '<span style="font-size:0.65rem; color:#ef4444; font-weight:700;">KOLIZJA: PLIK DOCELOWY JUŻ ISTNIEJE</span>' : '<span style="font-size:0.65rem; color:#10b981; font-weight:600;">GOTOWY DO ZMIANY</span>'}
          </div>
          <div style="font-size:0.78rem; font-weight:600; color:#e4e4e7; margin-bottom:4px;">
            Nagłówek: <span style="color:#ffffff;"># ${safeH1}</span>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; font-family:monospace; font-size:0.72rem; margin-top:6px;">
            <div style="background:#1f1f23; padding:4px 8px; border-radius:4px; border:1px solid #3f3f46; color:#f87171; word-break:break-all;">
              <span style="font-size:0.62rem; color:#a1a1aa; display:block;">Aktualna nazwa:</span>
              ${safeCurrent}
            </div>
            <div style="background:#064e3b; padding:4px 8px; border-radius:4px; border:1px solid #059669; color:#6ee7b7; word-break:break-all;">
              <span style="font-size:0.62rem; color:#a7f3d0; display:block;">Sugerowana nowa nazwa:</span>
              ${safeTarget}
            </div>
          </div>
        </div>
      </div>`;
    }

    listEl.innerHTML = html;
    if (applyBtn) applyBtn.disabled = false;
    updateSyncFilenamesSelectedCount();
  } catch (err) {
    listEl.innerHTML = `<div style="text-align:center; padding:20px; color:#ef4444;">Błąd skanowania bazy dokumentów: ${escapeHtml(err.message)}</div>`;
  } finally {
    document.body.style.cursor = 'default';
  }
};

window.closeSyncFilenamesModal = function() {
  const overlay = document.getElementById('syncFilenamesModalOverlay');
  if (overlay) overlay.style.display = 'none';
};

window.toggleSelectAllSyncFilenames = function(select) {
  const checkboxes = document.querySelectorAll('.sync-filename-checkbox:not(:disabled)');
  checkboxes.forEach(cb => cb.checked = Boolean(select));
  updateSyncFilenamesSelectedCount();
};

window.updateSyncFilenamesSelectedCount = function() {
  const checked = document.querySelectorAll('.sync-filename-checkbox:checked');
  const countEl = document.getElementById('syncFilenamesSelectedCount');
  const applyBtn = document.getElementById('btnApplySyncFilenames');
  if (countEl) countEl.textContent = `Zaznaczono: ${checked.length}`;
  if (applyBtn) applyBtn.disabled = (checked.length === 0);
};

window.submitSyncFilenames = async function() {
  const checkedBoxes = Array.from(document.querySelectorAll('.sync-filename-checkbox:checked'));
  if (checkedBoxes.length === 0) {
    alert('Nie zaznaczono żadnych plików do zmiany nazwy.');
    return;
  }

  const selectedItems = checkedBoxes.map(cb => {
    const idx = parseInt(cb.getAttribute('data-index'), 10);
    return currentSyncItems[idx];
  }).filter(Boolean);

  const applyBtn = document.getElementById('btnApplySyncFilenames');
  if (applyBtn) {
    applyBtn.disabled = true;
    applyBtn.textContent = 'Trwa zmiana nazw...';
  }

  try {
    const res = await fetch('/api/sync-filenames-apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: selectedItems.map(it => ({
          relPath: it.relPath,
          targetName: it.targetName
        }))
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Błąd serwera');

    const currentHash = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
    for (const item of selectedItems) {
      if (currentHash === item.relPath) {
        const dir = item.relPath.includes('/') ? item.relPath.substring(0, item.relPath.lastIndexOf('/')) : '';
        const newDocRel = dir ? `${dir}/${item.targetName}` : item.targetName;
        window.location.hash = `#/${newDocRel}`;
        break;
      }
    }

    showToast(data.message || `Pomyślnie zaktualizowano nazwy ${data.renamedCount} plików.`, 'success');
    window.closeSyncFilenamesModal();
    if (typeof loadNavigation === 'function') {
      await loadNavigation();
    }
  } catch (err) {
    showToast(`Błąd podczas aktualizacji nazw: ${err.message}`, 'error');
  } finally {
    if (applyBtn) {
      applyBtn.disabled = false;
      applyBtn.textContent = 'Zastosuj zaznaczone zmiany';
    }
  }
};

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

// ================= EWIDENCJA NADGODZIN ================= //

let overtimeData = {
  entries: [],
  stats: { totalHours: 0, takenHours: 0, remainingHours: 0 }
};

let overtimeFilterMonth = 'all';

async function renderOvertimeModule() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Ewidencja Nadgodzin';

  const todayStr = new Date().toISOString().split('T')[0];

  let timeOptionsStart = '<option value="">-- Wybierz (lub wpisz h) --</option>';
  let timeOptionsEnd = '<option value="">-- Wybierz (lub wpisz h) --</option>';
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 30) {
      const hh = String(h).padStart(2, '0');
      const mm = String(m).padStart(2, '0');
      const timeVal = `${hh}:${mm}`;
      timeOptionsStart += `<option value="${timeVal}">${timeVal}</option>`;
      timeOptionsEnd += `<option value="${timeVal}">${timeVal}</option>`;
    }
  }

  contentArea.innerHTML = `
    <div class="overtime-wrapper" style="width:100%; line-height:1.5;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:14px; border-bottom:1px solid #27272a; padding-bottom:14px;">
        <div>
          <h2 style="color:var(--sw-gold); margin:0 0 6px 0; text-transform:uppercase; font-size:1.3rem; letter-spacing:0.5px;">EWIDENCJA NADGODZIN</h2>
          <p style="font-size:0.78rem; color:#aaa; margin:0;">
            Szybka rejestracja wypracowanych nadgodzin, automatyczne wyliczanie czasu oraz bilans godzin odebranych.
          </p>
        </div>
        <div>
          <button class="btn-action" onclick="window.loadOvertimeData()" style="font-size:0.75rem; padding:6px 14px;">
            Odśwież Listę
          </button>
        </div>
      </div>

      <!-- 1. Pasek Bilansu (3 Kolumny z Wyświetlaniem Godzin na Samej Górze) -->
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:20px;">
        <div style="background:#111; border:1px solid #333; border-radius:6px; padding:12px 16px;">
          <div style="font-size:0.7rem; color:#888; text-transform:uppercase; font-weight:600;">1. Przepracowane Nadgodziny (Łącznie)</div>
          <div id="ovtStatTotal" style="font-size:1.5rem; font-weight:700; color:var(--sw-gold); margin-top:4px;">0.0 h</div>
        </div>

        <div style="background:#111; border:1px solid #166534; border-radius:6px; padding:12px 16px;">
          <div style="font-size:0.7rem; color:#86efac; text-transform:uppercase; font-weight:600;">2. Odebrane / Rozliczone (Wolne)</div>
          <div id="ovtStatTaken" style="font-size:1.5rem; font-weight:700; color:#4ade80; margin-top:4px;">0.0 h</div>
        </div>

        <div style="background:#111; border:1px solid #1e3a8a; border-radius:6px; padding:12px 16px;">
          <div style="font-size:0.7rem; color:#93c5fd; text-transform:uppercase; font-weight:600;">3. Pozostały Bilans Netto (Do Odebrania)</div>
          <div id="ovtStatRemaining" style="font-size:1.5rem; font-weight:700; color:#38bdf8; margin-top:4px;">0.0 h</div>
        </div>
      </div>

      <!-- 2. Formularz Dodawania Nadgodzin (Nad Historią, Poniżej Bilansu) -->
      <div style="background:#111; border:1px solid #27272a; border-radius:6px; padding:16px; margin-bottom:20px;">
        <h3 style="color:#fff; font-size:0.85rem; margin:0 0 12px 0; text-transform:uppercase; letter-spacing:0.4px;">Szybki Formularz: Dodaj Nadgodziny</h3>

        <form id="overtimeForm" onsubmit="window.submitOvertimeForm(event)" style="display:flex; flex-direction:column; gap:12px;">
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px;">
            <div>
              <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">1. DATA (ROK-MIESIĄC-DZIEŃ):</label>
              <input type="date" id="ovtDateInput" value="${todayStr}" required style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
            </div>

            <div>
              <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">2. GODZINA ROZPOCZĘCIA:</label>
              <select id="ovtStartTimeSelect" onchange="window.handleOvertimeTimeChange()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
                ${timeOptionsStart}
              </select>
            </div>

            <div>
              <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">3. GODZINA ZAKOŃCZENIA:</label>
              <select id="ovtEndTimeSelect" onchange="window.handleOvertimeTimeChange()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
                ${timeOptionsEnd}
              </select>
            </div>

            <div>
              <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">4. ILOŚĆ GODZIN (H):</label>
              <input type="number" id="ovtHoursInput" step="0.5" min="0.5" max="24" placeholder="np. 2.5" required style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
            </div>
          </div>

          <!-- Szybki wybór popularnych wartości -->
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; background:#18181b; padding:8px 12px; border-radius:4px; border:1px solid #27272a;">
            <span style="font-size:0.7rem; color:#888; font-weight:600;">Szybki wybór:</span>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(0.5)" style="font-size:0.7rem; padding:3px 8px;">0.5h (30m)</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(1.0)" style="font-size:0.7rem; padding:3px 8px;">1h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(1.5)" style="font-size:0.7rem; padding:3px 8px;">1.5h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(2.0)" style="font-size:0.7rem; padding:3px 8px;">2h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(2.5)" style="font-size:0.7rem; padding:3px 8px;">2.5h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(3.0)" style="font-size:0.7rem; padding:3px 8px;">3h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(4.0)" style="font-size:0.7rem; padding:3px 8px;">4h</button>
          </div>

          <div>
            <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">5. OPIS / PRZYCZYNA NADGODZIN:</label>
            <input type="text" id="ovtDescInput" placeholder="np. Awaria sieci po godzinach, wdrożenie produkcyjne SAN..." required style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:8px 12px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
          </div>

          <div style="display:flex; justify-content:flex-end;">
            <button type="submit" class="btn-action" style="padding:8px 20px; font-size:0.8rem; font-weight:bold;">
              + Zapisz Nadgodziny
            </button>
          </div>
        </form>
      </div>

      <!-- 3. Historia i Tabela Wpisów (Na Samym Dole) -->
      <div style="background:#111; border:1px solid #27272a; border-radius:6px; padding:16px; margin-bottom:30px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px; border-bottom:1px solid #222; padding-bottom:10px;">
          <h3 style="color:var(--sw-gold); font-size:0.88rem; margin:0; text-transform:uppercase;">HISTORIA I WIDOK OGÓLNY WPISÓW</h3>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <label style="font-size:0.72rem; color:#aaa;">Filtruj miesiąc:</label>
            <select id="ovtMonthFilterSelect" onchange="window.handleOvertimeMonthFilter(this.value)" style="background:#18181b; border:1px solid #333; color:#fff; padding:4px 8px; border-radius:4px; font-size:0.75rem;">
              <option value="all">Wszystkie wpisy</option>
            </select>
            <button class="btn-secondary" onclick="window.copyOvertimeAsExcel()" style="font-size:0.72rem; padding:4px 10px;" title="Kopiuj dane w formacie TSV gotowym do wklejenia w Excel / Google Sheets">
              Kopiuj do Excela
            </button>
            <button class="btn-secondary" onclick="window.copyOvertimeAsMarkdown()" style="font-size:0.72rem; padding:4px 10px;" title="Kopiuj jako tabelę w formacie Markdown">
              Kopiuj Tabela Markdown
            </button>
            <button class="btn-secondary" onclick="window.copyOvertimeAsTextReport()" style="font-size:0.72rem; padding:4px 10px;" title="Kopiuj jako sformatowany raport tekstowy">
              Kopiuj Raport Tekstowy
            </button>
          </div>
        </div>

        <div id="overtimeListContainer">
          <div style="text-align:center; padding:20px; color:#888; font-size:0.8rem;">Pobieranie ewidencji nadgodzin...</div>
        </div>
      </div>
    </div>
  `;

  await loadOvertimeData();
}

window.handleOvertimeTimeChange = function() {
  const startEl = document.getElementById('ovtStartTimeSelect');
  const endEl = document.getElementById('ovtEndTimeSelect');
  const hoursEl = document.getElementById('ovtHoursInput');
  if (!startEl || !endEl || !hoursEl) return;

  const startVal = startEl.value;
  const endVal = endEl.value;
  if (!startVal || !endVal) return;

  const [sH, sM] = startVal.split(':').map(Number);
  const [eH, eM] = endVal.split(':').map(Number);

  let startMins = sH * 60 + sM;
  let endMins = eH * 60 + eM;

  if (endMins <= startMins) {
    endMins += 24 * 60;
  }

  const diffMins = endMins - startMins;
  const diffHours = Math.round((diffMins / 60) * 10) / 10;
  if (diffHours > 0) {
    hoursEl.value = String(diffHours);
  }
};

window.setQuickOvertimeHours = function(val) {
  const hoursEl = document.getElementById('ovtHoursInput');
  if (hoursEl) hoursEl.value = String(val);
};

window.loadOvertimeData = async function() {
  try {
    const res = await fetch('/api/overtime?t=' + Date.now());
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd pobierania danych nadgodzin');
    }

    overtimeData.entries = data.entries || [];
    overtimeData.stats = data.stats || { totalHours: 0, takenHours: 0, remainingHours: 0 };

    populateOvertimeMonthFilterSelect();
    renderOvertimeTableAndStats();
  } catch (err) {
    const container = document.getElementById('overtimeListContainer');
    if (container) {
      container.innerHTML = `
        <div style="background:#271010; border:1px solid #7f1d1d; color:#fca5a5; padding:14px; border-radius:4px; font-size:0.8rem;">
          Błąd pobierania ewidencji nadgodzin: ${escapeHtml(err.message)}
        </div>
      `;
    }
  }
};

function populateOvertimeMonthFilterSelect() {
  const select = document.getElementById('ovtMonthFilterSelect');
  if (!select) return;

  const monthsSet = new Set();
  for (const entry of overtimeData.entries) {
    if (entry.date && entry.date.length >= 7) {
      monthsSet.add(entry.date.slice(0, 7));
    }
  }

  const sortedMonths = Array.from(monthsSet).sort().reverse();
  let html = '<option value="all">Wszystkie wpisy</option>';
  for (const ym of sortedMonths) {
    html += `<option value="${escapeHtml(ym)}" ${overtimeFilterMonth === ym ? 'selected' : ''}>${escapeHtml(ym)}</option>`;
  }
  select.innerHTML = html;
  select.value = overtimeFilterMonth;
}

window.handleOvertimeMonthFilter = function(val) {
  overtimeFilterMonth = val;
  renderOvertimeTableAndStats();
};

function renderOvertimeTableAndStats() {
  const container = document.getElementById('overtimeListContainer');
  if (!container) return;

  const entries = overtimeData.entries || [];

  const filtered = entries.filter(e => {
    if (overtimeFilterMonth !== 'all' && e.date && !e.date.startsWith(overtimeFilterMonth)) {
      return false;
    }
    return true;
  });

  let totalHours = 0;
  let takenHours = 0;
  for (const e of filtered) {
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours) || 0;
    totalHours += h;
    if (e.isTaken) takenHours += h;
  }
  const remainingHours = totalHours - takenHours;

  const statTotal = document.getElementById('ovtStatTotal');
  const statTaken = document.getElementById('ovtStatTaken');
  const statRemaining = document.getElementById('ovtStatRemaining');

  if (statTotal) statTotal.textContent = (Math.round(totalHours * 100) / 100).toFixed(1) + ' h';
  if (statTaken) statTaken.textContent = (Math.round(takenHours * 100) / 100).toFixed(1) + ' h';
  if (statRemaining) statRemaining.textContent = (Math.round(remainingHours * 100) / 100).toFixed(1) + ' h';

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="background:#18181b; border:1px solid #27272a; padding:24px; text-align:center; color:#888; border-radius:4px; font-size:0.8rem;">
        Brak zarejestrowanych nadgodzin w wybranym okresie.
      </div>
    `;
    return;
  }

  let tableHtml = `
    <div style="overflow-x:auto;">
      <table style="width:100%; border-collapse:collapse; font-size:0.78rem; text-align:left;">
        <thead>
          <tr style="background:#18181b; border-bottom:1px solid #333; color:#a1a1aa; font-size:0.7rem; text-transform:uppercase;">
            <th style="padding:8px 10px; width:110px;">Data</th>
            <th style="padding:8px 10px; width:160px;">Godziny / Czas</th>
            <th style="padding:8px 10px;">Opis / Przyczyna Nadgodzin</th>
            <th style="padding:8px 10px; width:140px; text-align:center;">Odebrane</th>
            <th style="padding:8px 10px; width:90px; text-align:right;">Akcje</th>
          </tr>
        </thead>
        <tbody>
  `;

  for (const e of filtered) {
    const id = escapeHtml(e.id);
    const date = escapeHtml(e.date || '-');
    const hours = typeof e.hours === 'number' ? e.hours.toFixed(1) : parseFloat(e.hours || 0).toFixed(1);
    const startT = escapeHtml(e.startTime || '');
    const endT = escapeHtml(e.endTime || '');
    const timeDisplay = (startT && endT) ? `${startT} - ${endT} (${hours}h)` : `${hours}h`;
    const desc = escapeHtml(e.description || '-');
    const isTaken = Boolean(e.isTaken);

    const rowBg = isTaken ? 'background:#052e16; opacity:0.8;' : 'background:#111;';
    const statusText = isTaken
      ? '<span style="color:#86efac; font-weight:600; font-size:0.7rem;">ODEBRANE</span>'
      : '<span style="color:#aaa; font-size:0.7rem;">DO ODEBRANIA</span>';

    tableHtml += `
      <tr style="${rowBg} border-bottom:1px solid #222;">
        <td style="padding:10px; font-family:monospace; font-weight:bold; color:var(--sw-gold);">${date}</td>
        <td style="padding:10px; color:#fff; font-weight:600;">${timeDisplay}</td>
        <td style="padding:10px; color:#d4d4d8;">${desc}</td>
        <td style="padding:10px; text-align:center;">
          <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;">
            <input type="checkbox" ${isTaken ? 'checked' : ''} onchange="window.toggleOvertimeItem('${id}', this.checked)" style="cursor:pointer; width:15px; height:15px;">
            ${statusText}
          </label>
        </td>
        <td style="padding:10px; text-align:right;">
          <button class="btn-secondary" onclick="window.deleteOvertimeItem('${id}')" style="font-size:0.68rem; padding:3px 8px; border-color:#7f1d1d; color:#fca5a5;" title="Usuń wpis nadgodzin">
            Usuń
          </button>
        </td>
      </tr>
    `;
  }

  tableHtml += `
        </tbody>
      </table>
    </div>
  `;

  container.innerHTML = tableHtml;
}

window.submitOvertimeForm = async function(e) {
  if (e) e.preventDefault();
  const dateInput = document.getElementById('ovtDateInput');
  const startSelect = document.getElementById('ovtStartTimeSelect');
  const endSelect = document.getElementById('ovtEndTimeSelect');
  const hoursInput = document.getElementById('ovtHoursInput');
  const descInput = document.getElementById('ovtDescInput');

  if (!dateInput || !hoursInput || !descInput) return;

  const date = dateInput.value;
  const startTime = startSelect ? startSelect.value : '';
  const endTime = endSelect ? endSelect.value : '';
  const hours = parseFloat(hoursInput.value) || 0;
  const description = descInput.value.trim();

  if (hours <= 0) {
    alert('Podaj prawidłową ilość godzin (większą od 0).');
    return;
  }
  if (!description) {
    alert('Podaj opis lub przyczynę nadgodzin.');
    return;
  }

  try {
    const res = await fetch('/api/overtime', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, startTime, endTime, hours, description })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu nadgodzin');
    }

    overtimeData.entries = data.entries || [];
    overtimeData.stats = data.stats || { totalHours: 0, takenHours: 0, remainingHours: 0 };

    descInput.value = '';
    if (startSelect) startSelect.value = '';
    if (endSelect) endSelect.value = '';

    populateOvertimeMonthFilterSelect();
    renderOvertimeTableAndStats();
  } catch (err) {
    alert('Błąd dodawania nadgodzin: ' + err.message);
  }
};

window.toggleOvertimeItem = async function(id, isTaken) {
  try {
    const res = await fetch('/api/overtime-toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, isTaken })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd aktualizacji stanu');
    }

    overtimeData.entries = data.entries || [];
    overtimeData.stats = data.stats || { totalHours: 0, takenHours: 0, remainingHours: 0 };

    renderOvertimeTableAndStats();
  } catch (err) {
    alert('Błąd aktualizacji stanu nadgodzin: ' + err.message);
    await loadOvertimeData();
  }
};

window.deleteOvertimeItem = async function(id) {
  try {
    const res = await fetch('/api/overtime', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd usuwania wpisu');
    }

    overtimeData.entries = data.entries || [];
    overtimeData.stats = data.stats || { totalHours: 0, takenHours: 0, remainingHours: 0 };

    populateOvertimeMonthFilterSelect();
    renderOvertimeTableAndStats();
    showToast('Wpis nadgodzin został pomyślnie usunięty.', 'info');
  } catch (err) {
    showToast('Błąd usuwania wpisu nadgodzin: ' + err.message, 'error');
  }
};

function getFilteredOvertimeEntries() {
  const entries = overtimeData.entries || [];
  return entries.filter(e => {
    if (overtimeFilterMonth !== 'all' && e.date && !e.date.startsWith(overtimeFilterMonth)) {
      return false;
    }
    return true;
  });
}

window.copyOvertimeAsExcel = function() {
  const filtered = getFilteredOvertimeEntries();
  if (filtered.length === 0) {
    alert('Brak wpisów nadgodzin do skopiowania w wybranym okresie.');
    return;
  }

  let tsv = 'Data\tGodziny\tZakres czasu\tOpis / Przyczyna\tStatus\n';
  let totalH = 0;
  let takenH = 0;

  for (const e of filtered) {
    const d = e.date || '';
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours || 0);
    totalH += h;
    if (e.isTaken) takenH += h;

    const startT = e.startTime || '';
    const endT = e.endTime || '';
    const range = (startT && endT) ? `${startT} - ${endT}` : '-';
    const desc = (e.description || '').replace(/[\t\r\n]/g, ' ');
    const status = e.isTaken ? 'ODEBRANE' : 'DO ODEBRANIA';

    tsv += `${d}\t${h.toFixed(1)}\t${range}\t${desc}\t${status}\n`;
  }

  const remH = totalH - takenH;
  tsv += `PODSUMOWANIE\tSuma: ${totalH.toFixed(1)}h\tOdebrane: ${takenH.toFixed(1)}h\tPozostało: ${remH.toFixed(1)}h\t-\n`;

  navigator.clipboard.writeText(tsv).then(() => {
    alert('Tabela (format Excel / TSV) została skopiowana do schowka.');
  }).catch(err => {
    alert('Nie udało się skopiować tabeli: ' + err.message);
  });
};

window.copyOvertimeAsMarkdown = function() {
  const filtered = getFilteredOvertimeEntries();
  if (filtered.length === 0) {
    alert('Brak wpisów nadgodzin do skopiowania w wybranym okresie.');
    return;
  }

  let md = '| Data | Godziny | Zakres czasu | Opis / Przyczyna | Status |\n';
  md += '| --- | --- | --- | --- | --- |\n';
  let totalH = 0;
  let takenH = 0;

  for (const e of filtered) {
    const d = e.date || '';
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours || 0);
    totalH += h;
    if (e.isTaken) takenH += h;

    const startT = e.startTime || '';
    const endT = e.endTime || '';
    const range = (startT && endT) ? `${startT} - ${endT}` : '-';
    const desc = (e.description || '').replace(/\|/g, '\\|');
    const status = e.isTaken ? 'ODEBRANE' : 'DO ODEBRANIA';

    md += `| ${d} | ${h.toFixed(1)}h | ${range} | ${desc} | ${status} |\n`;
  }

  const remH = totalH - takenH;
  md += `\n**Podsumowanie:** Suma: **${totalH.toFixed(1)}h** | Odebrane: **${takenH.toFixed(1)}h** | Pozostało: **${remH.toFixed(1)}h**\n`;

  navigator.clipboard.writeText(md).then(() => {
    alert('Tabela w formacie Markdown została skopiowana do schowka.');
  }).catch(err => {
    alert('Nie udało się skopiować tabeli: ' + err.message);
  });
};

window.copyOvertimeAsTextReport = function() {
  const filtered = getFilteredOvertimeEntries();
  if (filtered.length === 0) {
    alert('Brak wpisów nadgodzin do skopiowania w wybranym okresie.');
    return;
  }

  const monthLabel = overtimeFilterMonth === 'all' ? 'Wszystkie okresy' : `Okres: ${overtimeFilterMonth}`;
  let txt = `RAPORT EWIDENCJI NADGODZIN (${monthLabel})\n`;
  txt += `Data wygenerowania: ${new Date().toISOString().split('T')[0]}\n`;
  txt += `==================================================\n\n`;

  let totalH = 0;
  let takenH = 0;

  for (const e of filtered) {
    const d = e.date || '';
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours || 0);
    totalH += h;
    if (e.isTaken) takenH += h;

    const startT = e.startTime || '';
    const endT = e.endTime || '';
    const range = (startT && endT) ? ` (${startT} - ${endT})` : '';
    const desc = e.description || '-';
    const status = e.isTaken ? '[ODEBRANE]' : '[DO ODEBRANIA]';

    txt += `- ${d}: ${h.toFixed(1)}h${range} - ${desc} ${status}\n`;
  }

  const remH = totalH - takenH;
  txt += `\n--------------------------------------------------\n`;
  txt += `BILANS GODZIN:\n`;
  txt += `  * Łącznie wypracowane: ${totalH.toFixed(1)} h\n`;
  txt += `  * Odebrane / wolne:    ${takenH.toFixed(1)} h\n`;
  txt += `  * Pozostało netto:     ${remH.toFixed(1)} h\n`;

  navigator.clipboard.writeText(txt).then(() => {
    alert('Raport tekstowy został skopiowany do schowka.');
  }).catch(err => {
    alert('Nie udało się skopiować raportu: ' + err.message);
  });
};

// ================= ROZLICZANIE PROJEKTÓW MPK ================= //

let mpkState = {
  projects: [],
  entries: [],
  stats: {
    totalAllocatedHours: 0,
    totalLoggedHours: 0,
    totalReportedHours: 0,
    totalPendingHours: 0,
    projectStats: {}
  }
};
let isNewProjectFormOpen = false;
const mpkExpandedProjectIds = new Set();

async function renderMpkModule() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Projekty MPK';
  if (!contentArea) return;

  contentArea.innerHTML = `
    <div class="mpk-wrapper" style="width:100%; line-height:1.5;">
      <!-- Pasek tytułowy modułu -->
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:14px; border-bottom:1px solid #27272a; padding-bottom:14px;">
        <div>
          <h2 style="color:var(--sw-gold); margin:0 0 6px 0; text-transform:uppercase; font-size:1.3rem; letter-spacing:0.5px;">ROZLICZANIE PROJEKTÓW MPK</h2>
          <p style="font-size:0.78rem; color:#aaa; margin:0;">
            Płaska ewidencja godzin w projektach z kontrolą limitów budżetowych i statusem zaraportowania do kalendarza pracy.
          </p>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <span id="mpkGlobalPendingBadge" class="mpk-badge-pending zero" style="height:28px; padding:0 12px; font-size:0.74rem;" title="Łączna suma wszystkich nieodznaczonych godzin we wszystkich projektach">
            Do wpisania: 0.0 h
          </span>
          <button type="button" class="btn-action" onclick="window.toggleNewMpkProjectForm()" style="font-size:0.75rem; padding:6px 14px;">
            + Nowy Projekt MPK
          </button>
          <button type="button" class="btn-secondary" onclick="window.toggleAllMpkProjects(true)" style="font-size:0.75rem; padding:6px 12px;">
            Rozwiń Wszystkie
          </button>
          <button type="button" class="btn-secondary" onclick="window.toggleAllMpkProjects(false)" style="font-size:0.75rem; padding:6px 12px;">
            Zwiń Wszystkie
          </button>
          <button type="button" class="btn-secondary" onclick="window.loadMpkData()" style="font-size:0.75rem; padding:6px 12px;">
            Odśwież
          </button>
        </div>
      </div>

      <!-- Formularz Nowego Projektu (zwijany/rozwijany) -->
      <div id="mpkNewProjectContainer" style="display:none; background:#18181b; border:1px solid #3f3f46; border-radius:6px; padding:16px; margin-bottom:20px;">
        <h3 style="color:var(--sw-gold); font-size:0.85rem; margin:0 0 12px 0; text-transform:uppercase;">Utwórz Nowy Projekt MPK</h3>
        <form onsubmit="window.submitNewMpkProject(event)" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; align-items:flex-end;">
          <div>
            <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">Nazwa Projektu:</label>
            <input type="text" id="mpkNewProjName" placeholder="np. Migracja Domeny Active Directory" required style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
          </div>
          <div>
            <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">Kod / Numer MPK (opcjonalnie):</label>
            <input type="text" id="mpkNewProjCode" placeholder="np. MPK-1042" style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
          </div>
          <div>
            <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">Zakres / Pula Godzin (h):</label>
            <input type="number" id="mpkNewProjHours" step="0.5" min="0.5" max="10000" placeholder="np. 40.0" required style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
          </div>
          <div style="display:flex; gap:8px;">
            <button type="submit" class="btn-action" style="padding:7px 16px; font-size:0.78rem;">
              Zapisz Projekt
            </button>
            <button type="button" class="btn-secondary" onclick="window.toggleNewMpkProjectForm(false)" style="padding:7px 12px; font-size:0.78rem;">
              Anuluj
            </button>
          </div>
        </form>
      </div>

      <!-- 2. Lista Projektów jeden pod drugim (Widok Tabelaryczny Excel-like) -->
      <div id="mpkProjectsListContainer">
        <div style="text-align:center; padding:30px; color:#888; font-size:0.8rem;">Pobieranie projektów MPK...</div>
      </div>
    </div>
  `;

  await loadMpkData();
}

window.toggleNewMpkProjectForm = function(forceOpen) {
  const container = document.getElementById('mpkNewProjectContainer');
  if (!container) return;
  if (typeof forceOpen === 'boolean') {
    isNewProjectFormOpen = forceOpen;
  } else {
    isNewProjectFormOpen = (container.style.display === 'none');
  }
  container.style.display = isNewProjectFormOpen ? 'block' : 'none';
  if (isNewProjectFormOpen) {
    const nameInput = document.getElementById('mpkNewProjName');
    if (nameInput) nameInput.focus();
  }
};

window.loadMpkData = async function() {
  try {
    const res = await fetch('/api/mpk?t=' + Date.now());
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd pobierania projektów MPK');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || { totalAllocatedHours: 0, totalLoggedHours: 0, totalPendingHours: 0, projectStats: {} };

    renderMpkProjectsAndStats();
  } catch (err) {
    const container = document.getElementById('mpkProjectsListContainer');
    if (container) {
      container.innerHTML = `
        <div style="background:#271010; border:1px solid #7f1d1d; color:#fca5a5; padding:14px; border-radius:4px; font-size:0.8rem;">
          Błąd pobierania projektów MPK: ${escapeHtml(err.message)}
        </div>
      `;
    }
  }
};

function renderMpkProjectsAndStats() {
  const stats = mpkState.stats || {};
  const container = document.getElementById('mpkProjectsListContainer');
  if (!container) return;

  const globalPendingEl = document.getElementById('mpkGlobalPendingBadge');
  if (globalPendingEl) {
    const totalPending = (mpkState.entries || [])
      .filter(e => !e.isReported)
      .reduce((acc, e) => acc + (typeof e.hours === 'number' ? e.hours : parseFloat(e.hours) || 0), 0);
    globalPendingEl.innerHTML = `Do wpisania: <strong>${totalPending.toFixed(1)} h</strong>`;
    globalPendingEl.className = totalPending > 0 ? 'mpk-badge-pending' : 'mpk-badge-pending zero';
  }

  if (mpkState.projects.length === 0) {
    container.innerHTML = `
      <div style="background:#18181b; border:1px solid #27272a; padding:32px; text-align:center; color:#888; border-radius:6px; font-size:0.85rem;">
        Brak zdefiniowanych projektów MPK.<br>
        <button type="button" class="btn-action" onclick="window.toggleNewMpkProjectForm(true)" style="margin-top:12px; font-size:0.75rem; padding:6px 14px; background:#166534; border:1px solid #22c55e;">
          + Utwórz Pierwszy Projekt
        </button>
      </div>
    `;
    return;
  }

  const todayStr = new Date().toISOString().split('T')[0];
  let html = '';

  for (let i = 0; i < mpkState.projects.length; i++) {
    const proj = mpkState.projects[i];
    const pid = proj.id;
    const isFirst = (i === 0);
    const isLast = (i === mpkState.projects.length - 1);
    const pStats = (stats.projectStats && stats.projectStats[pid]) || {
      allocatedHours: proj.allocatedHours || 0,
      loggedHours: 0,
      reportedHours: 0,
      pendingHours: 0,
      remainingHours: proj.allocatedHours || 0,
      isExceeded: false,
      exceededHours: 0
    };

    const isExceeded = pStats.isExceeded;
    const projEntries = mpkState.entries.filter(e => e.projectId === pid);

    // Suma godzin oczekujących na przepisanie do kalendarza (status: DO WPISANIA)
    const pendingHours = projEntries
      .filter(e => !e.isReported)
      .reduce((acc, e) => acc + (typeof e.hours === 'number' ? e.hours : parseFloat(e.hours) || 0), 0);

    const pendingBadgeHtml = (pendingHours > 0)
      ? `<span class="mpk-badge-pending" title="Godziny oczekujące na wpisanie do kalendarza (status: DO WPISANIA)">Do wpisania: ${pendingHours.toFixed(1)} h</span>`
      : `<span class="mpk-badge-pending zero" title="Wszystkie zarejestrowane godziny zostały już zaraportowane w kalendarzu">Do wpisania: 0.0 h</span>`;

    // Nagłówek statusu pozostało / przekroczenie
    let balanceBadgeHtml = '';
    if (isExceeded) {
      balanceBadgeHtml = `
        <span class="mpk-badge-exceeded" title="Zalogowano więcej godzin niż zakładał budżet projektu">
          PRZEKROCZENIE: -${pStats.exceededHours.toFixed(1)} h (zalogowano: ${pStats.loggedHours.toFixed(1)}h / limit: ${pStats.allocatedHours.toFixed(1)}h)
        </span>
      `;
    } else {
      balanceBadgeHtml = `
        <span class="mpk-badge-ok" title="Dostępny budżet w projekcie">
          Pozostało: ${pStats.remainingHours.toFixed(1)} h / ${pStats.allocatedHours.toFixed(1)} h
        </span>
      `;
    }

    // Tabela wpisów projektu
    let entriesTableHtml = '';
    if (projEntries.length === 0) {
      entriesTableHtml = `
        <div style="padding:14px; text-align:center; color:#666; font-size:0.75rem; font-style:italic;">
          Brak zarejestrowanych godzin w tym projekcie. Dodaj pierwszy wpis powyżej.
        </div>
      `;
    } else {
      let rowsHtml = '';
      for (const e of projEntries) {
        const eid = escapeHtml(e.id);
        const date = escapeHtml(e.date || '-');
        const hours = typeof e.hours === 'number' ? e.hours.toFixed(1) : parseFloat(e.hours || 0).toFixed(1);
        const desc = escapeHtml(e.description || '-');
        const isReported = Boolean(e.isReported);

        const rowBg = isReported ? 'background:#052e16; opacity:0.85;' : 'background:#111;';
        const statusBtn = isReported
          ? `<button type="button" class="btn-mpk-status reported" onclick="window.toggleMpkEntry('${eid}', false)" title="Zaraportowano w kalendarzu. Kliknij, aby cofnąć.">ZARAPORTOWANE</button>`
          : `<button type="button" class="btn-mpk-status pending" onclick="window.toggleMpkEntry('${eid}', true)" title="Wpis oczekuje na przepisanie do kalendarza w pracy. Kliknij, aby odznaczyć jako zaraportowane.">DO WPISANIA</button>`;

        rowsHtml += `
          <tr style="${rowBg} border-bottom:1px solid #222;">
            <td style="padding:7px 10px; font-weight:600; color:#e4e4e7; font-family:monospace;">${date}</td>
            <td style="padding:7px 10px; font-weight:700; color:var(--sw-gold); font-family:monospace;">${hours} h</td>
            <td style="padding:7px 10px; color:#d4d4d8;">${desc}</td>
            <td style="padding:7px 10px; text-align:center;">${statusBtn}</td>
            <td style="padding:7px 10px; text-align:right; white-space:nowrap;">
              <button type="button" class="btn-secondary" onclick="window.editMpkEntry('${eid}')" style="font-size:0.68rem; padding:2px 7px; margin-right:4px;" title="Edytuj ten wpis">Edytuj</button>
              <button type="button" class="btn-danger" onclick="window.deleteMpkEntry('${eid}')" style="font-size:0.68rem; padding:2px 7px;" title="Usuń ten wpis">Usuń</button>
            </td>
          </tr>
        `;
      }

      entriesTableHtml = `
        <div style="overflow-x:auto;">
          <table style="width:100%; border-collapse:collapse; font-size:0.78rem; text-align:left;">
            <thead>
              <tr style="background:#18181b; border-bottom:1px solid #333; color:#a1a1aa; font-size:0.7rem; text-transform:uppercase;">
                <th style="padding:7px 10px; width:110px;">Data</th>
                <th style="padding:7px 10px; width:90px;">Godziny</th>
                <th style="padding:7px 10px;">Opis Zrealizowanego Zadania</th>
                <th style="padding:7px 10px; width:140px; text-align:center;">W Kalendarzu</th>
                <th style="padding:7px 10px; width:110px; text-align:right;">Akcje</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      `;
    }

    const isExpanded = mpkExpandedProjectIds.has(pid);

    html += `
      <div class="mpk-project-card" style="background:#111; border:1px solid #27272a; border-radius:6px; margin-bottom:14px; overflow:hidden;">
        <!-- Pasek Nagłówkowy Projektu (Zwijanie / Rozwijanie) -->
        <div class="mpk-project-header" onclick="window.toggleMpkProjectDetails('${pid}')" style="background:#18181b; padding:10px 16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; cursor:pointer; user-select:none;">
          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
            <span id="mpkCollapseInd_${pid}" style="font-size:0.7rem; color:var(--sw-gold); font-weight:700; font-family:monospace; background:#27272a; border:1px solid #3f3f46; padding:2px 7px; border-radius:3px;">${isExpanded ? '[-] ZWIŃ' : '[+] ROZWIŃ'}</span>
            ${proj.code ? `<span style="background:#27272a; border:1px solid var(--sw-gold); color:var(--sw-gold); font-size:0.68rem; font-weight:700; padding:2px 6px; border-radius:3px; font-family:monospace;">${escapeHtml(proj.code)}</span>` : ''}
            <span style="font-size:0.92rem; font-weight:700; color:#ffffff;">${escapeHtml(proj.name)}</span>
          </div>
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;" onclick="event.stopPropagation()">
            ${balanceBadgeHtml}
            ${pendingBadgeHtml}
            <button type="button" class="btn-secondary" onclick="window.moveMpkProject('${pid}', -1)" style="font-size:0.7rem; padding:3px 8px;" title="Przesuń projekt w górę" ${isFirst ? 'disabled style="opacity:0.35; cursor:not-allowed;"' : ''}>GÓRA</button>
            <button type="button" class="btn-secondary" onclick="window.moveMpkProject('${pid}', 1)" style="font-size:0.7rem; padding:3px 8px;" title="Przesuń projekt w dół" ${isLast ? 'disabled style="opacity:0.35; cursor:not-allowed;"' : ''}>DÓŁ</button>
            <button type="button" class="btn-secondary" onclick="window.toggleEditMpkProject('${pid}')" style="font-size:0.7rem; padding:3px 10px;" title="Edytuj nazwę, kod lub pulę godzin projektu">
              Edytuj Projekt
            </button>
            <button type="button" class="btn-danger" onclick="window.deleteMpkProject('${pid}', '${escapeHtml(proj.name)}')" style="font-size:0.7rem; padding:3px 10px;" title="Usuń ten projekt i wszystkie jego wpisy">
              Usuń Projekt
            </button>
          </div>
        </div>

        <!-- Ciało Projektu (domyślnie zwinięte: widoczny tylko górny pasek) -->
        <div id="mpkProjectBody_${pid}" style="display:${isExpanded ? 'block' : 'none'}; border-top:1px solid #222;">
          <!-- Formularz Edycji Projektu (zwijany/rozwijany) -->
          <div id="mpkEditPanel_${pid}" style="display:none; background:#18181b; border-bottom:1px solid #3f3f46; padding:12px 16px;">
            <form onsubmit="window.saveEditMpkProject(event, '${pid}')" style="display:flex; align-items:flex-end; gap:10px; flex-wrap:wrap;">
              <div style="flex:2; min-width:180px;">
                <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:3px; font-weight:600;">Nazwa Projektu:</label>
                <input type="text" id="mpkEditName_${pid}" value="${escapeHtml(proj.name)}" required style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:6px 8px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              </div>
              <div style="width:130px;">
                <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:3px; font-weight:600;">Kod / MPK:</label>
                <input type="text" id="mpkEditCode_${pid}" value="${escapeHtml(proj.code || '')}" placeholder="np. MPK-101" style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:6px 8px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              </div>
              <div style="width:120px;">
                <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:3px; font-weight:600;">Pula Godzin (h):</label>
                <input type="number" id="mpkEditHours_${pid}" value="${proj.allocatedHours}" step="0.5" min="0.5" max="10000" required style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:6px 8px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              </div>
              <div style="display:flex; gap:6px;">
                <button type="submit" class="btn-action" style="padding:6px 14px; font-size:0.75rem;">
                  Zapisz Zmiany
                </button>
                <button type="button" class="btn-secondary" onclick="window.toggleEditMpkProject('${pid}', false)" style="padding:6px 10px; font-size:0.75rem;">
                  Anuluj
                </button>
              </div>
            </form>
          </div>

          <!-- Szybki wiersz dodawania godzin (Inline Excel-like) -->
          <div style="background:#141416; border-bottom:1px solid #222; padding:10px 16px;">
            <form onsubmit="window.submitMpkEntry(event, '${pid}')" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <input type="date" id="mpkDate_${pid}" value="${todayStr}" required style="height:28px; background:#111; border:1px solid #333; color:#fff; padding:0 8px; border-radius:4px; font-size:0.75rem; width:130px; box-sizing:border-box;">
              <input type="number" id="mpkHours_${pid}" step="0.5" min="0.5" max="24" placeholder="h (np. 2)" required style="height:28px; background:#111; border:1px solid #333; color:#fff; padding:0 8px; border-radius:4px; font-size:0.75rem; width:80px; box-sizing:border-box;">
              <div style="display:flex; gap:4px;">
                <button type="button" class="btn-secondary" onclick="window.setMpkHoursField('${pid}', 1.0)" style="font-size:0.7rem; padding:3px 8px;">+1h</button>
                <button type="button" class="btn-secondary" onclick="window.setMpkHoursField('${pid}', 2.0)" style="font-size:0.7rem; padding:3px 8px;">+2h</button>
                <button type="button" class="btn-secondary" onclick="window.setMpkHoursField('${pid}', 4.0)" style="font-size:0.7rem; padding:3px 8px;">+4h</button>
                <button type="button" class="btn-secondary" onclick="window.setMpkHoursField('${pid}', 8.0)" style="font-size:0.7rem; padding:3px 8px;">+8h</button>
              </div>
              <input type="text" id="mpkDesc_${pid}" placeholder="Opis zrealizowanego zadania..." required style="height:28px; flex:1; min-width:180px; background:#111; border:1px solid #333; color:#fff; padding:0 8px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              <button type="submit" class="btn-action" style="padding:5px 14px; font-size:0.75rem;">
                + Dodaj Wpis
              </button>
            </form>
          </div>

          <!-- Tabela Wpisów Projektu -->
          ${entriesTableHtml}
        </div>
      </div>
    `;
  }

  container.innerHTML = html;
}

window.setMpkHoursField = function(pid, hours) {
  const el = document.getElementById(`mpkHours_${pid}`);
  if (el) el.value = hours;
};

window.submitNewMpkProject = async function(event) {
  if (event) event.preventDefault();
  const nameEl = document.getElementById('mpkNewProjName');
  const codeEl = document.getElementById('mpkNewProjCode');
  const hoursEl = document.getElementById('mpkNewProjHours');
  if (!nameEl || !hoursEl) return;

  const name = nameEl.value.trim();
  const code = codeEl ? codeEl.value.trim() : '';
  const allocatedHours = parseFloat(hoursEl.value) || 0;

  if (!name) {
    alert('Wprowadź nazwę projektu.');
    return;
  }
  if (allocatedHours <= 0) {
    alert('Pula godzin musi być większa od zera.');
    return;
  }

  try {
    const res = await fetch('/api/mpk/project', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ name, code, allocatedHours })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd tworzenia projektu');
    }

    nameEl.value = '';
    if (codeEl) codeEl.value = '';
    hoursEl.value = '';
    window.toggleNewMpkProjectForm(false);

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    renderMpkProjectsAndStats();
  } catch (err) {
    alert('Nie udało się utworzyć projektu: ' + err.message);
  }
};

window.deleteMpkProject = async function(pid, pName) {
  try {
    const res = await fetch('/api/mpk/project', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: pid })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd usuwania projektu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    renderMpkProjectsAndStats();
    showToast(`Projekt "${pName}" został pomyślnie usunięty.`, 'info');
  } catch (err) {
    showToast('Nie udało się usunąć projektu: ' + err.message, 'error');
  }
};

window.submitMpkEntry = async function(event, pid) {
  if (event) event.preventDefault();
  const dateEl = document.getElementById(`mpkDate_${pid}`);
  const hoursEl = document.getElementById(`mpkHours_${pid}`);
  const descEl = document.getElementById(`mpkDesc_${pid}`);
  if (!dateEl || !hoursEl || !descEl) return;

  const date = dateEl.value;
  const hours = parseFloat(hoursEl.value) || 0;
  const description = descEl.value.trim();

  if (hours <= 0) {
    showToast('Ilość godzin musi być większa od zera.', 'warning');
    return;
  }
  if (!description) {
    showToast('Wprowadź opis wykonanego zadania.', 'warning');
    return;
  }

  try {
    const res = await fetch('/api/mpk/entry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ projectId: pid, date, hours, description })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd dodawania wpisu');
    }

    hoursEl.value = '';
    descEl.value = '';

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    mpkExpandedProjectIds.add(pid);
    renderMpkProjectsAndStats();
    showToast('Pomyślnie dodano godziny do projektu.', 'success');
  } catch (err) {
    showToast('Nie udało się dodać wpisu: ' + err.message, 'error');
  }
};

window.deleteMpkEntry = async function(eid) {
  const targetEntry = (mpkState.entries || []).find(e => e.id === eid);
  const targetPid = targetEntry ? targetEntry.projectId : null;

  try {
    const res = await fetch('/api/mpk/entry', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: eid })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd usuwania wpisu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    if (targetPid) mpkExpandedProjectIds.add(targetPid);
    renderMpkProjectsAndStats();
    showToast('Wpis godzin został pomyślnie usunięty.', 'info');
  } catch (err) {
    showToast('Nie udało się usunąć wpisu: ' + err.message, 'error');
  }
};

window.toggleMpkEntry = async function(eid, isReported) {
  const targetEntry = (mpkState.entries || []).find(e => e.id === eid);
  const targetPid = targetEntry ? targetEntry.projectId : null;

  try {
    const res = await fetch('/api/mpk/toggle', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: eid, isReported })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd aktualizacji statusu wpisu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    if (targetPid) mpkExpandedProjectIds.add(targetPid);
    renderMpkProjectsAndStats();
  } catch (err) {
    alert('Nie udało się zmienić statusu: ' + err.message);
  }
};

window.toggleMpkProjectDetails = function(pid, event) {
  if (event) event.stopPropagation();
  const body = document.getElementById(`mpkProjectBody_${pid}`);
  const ind = document.getElementById(`mpkCollapseInd_${pid}`);
  if (!body) return;
  const isCurrentlyHidden = (body.style.display === 'none');
  body.style.display = isCurrentlyHidden ? 'block' : 'none';
  if (ind) {
    ind.textContent = isCurrentlyHidden ? '[-] ZWIŃ' : '[+] ROZWIŃ';
  }
  if (isCurrentlyHidden) {
    mpkExpandedProjectIds.add(pid);
  } else {
    mpkExpandedProjectIds.delete(pid);
  }
};

window.toggleAllMpkProjects = function(expand) {
  for (const proj of mpkState.projects) {
    const pid = proj.id;
    const body = document.getElementById(`mpkProjectBody_${pid}`);
    const ind = document.getElementById(`mpkCollapseInd_${pid}`);
    if (body) {
      body.style.display = expand ? 'block' : 'none';
    }
    if (ind) {
      ind.textContent = expand ? '[-] ZWIŃ' : '[+] ROZWIŃ';
    }
    if (expand) {
      mpkExpandedProjectIds.add(pid);
    } else {
      mpkExpandedProjectIds.delete(pid);
    }
  }
};

window.toggleEditMpkProject = function(pid, forceOpen) {
  const panel = document.getElementById(`mpkEditPanel_${pid}`);
  const body = document.getElementById(`mpkProjectBody_${pid}`);
  const ind = document.getElementById(`mpkCollapseInd_${pid}`);
  if (!panel) return;
  const isVisible = (typeof forceOpen === 'boolean') ? forceOpen : (panel.style.display === 'none');
  panel.style.display = isVisible ? 'block' : 'none';
  if (isVisible) {
    if (body) body.style.display = 'block';
    if (ind) ind.textContent = '[-] ZWIŃ';
    mpkExpandedProjectIds.add(pid);
    const input = document.getElementById(`mpkEditName_${pid}`);
    if (input) input.focus();
  }
};

window.saveEditMpkProject = async function(event, pid) {
  if (event) event.preventDefault();
  const nameEl = document.getElementById(`mpkEditName_${pid}`);
  const codeEl = document.getElementById(`mpkEditCode_${pid}`);
  const hoursEl = document.getElementById(`mpkEditHours_${pid}`);
  if (!nameEl || !hoursEl) return;

  const name = nameEl.value.trim();
  const code = codeEl ? codeEl.value.trim() : '';
  const allocatedHours = parseFloat(hoursEl.value) || 0;

  if (!name) {
    alert('Nazwa projektu jest wymagana.');
    return;
  }
  if (allocatedHours <= 0) {
    alert('Pula godzin musi być większa od zera.');
    return;
  }

  try {
    const res = await fetch('/api/mpk/project', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: pid, name, code, allocatedHours })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu projektu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    renderMpkProjectsAndStats();
  } catch (err) {
    alert('Nie udało się zapisać zmian w projekcie: ' + err.message);
  }
};

window.editMpkEntry = async function(eid) {
  const entry = (mpkState.entries || []).find(e => e.id === eid);
  if (!entry) return;

  const newDate = prompt('Data wpisu (RRRR-MM-DD):', entry.date || '');
  if (newDate === null) return;
  const newHoursStr = prompt('Ilość godzin (h):', entry.hours);
  if (newHoursStr === null) return;
  const newHours = parseFloat(newHoursStr);
  if (isNaN(newHours) || newHours <= 0) {
    alert('Ilość godzin musi być większa od zera.');
    return;
  }
  const newDesc = prompt('Opis zrealizowanego zadania:', entry.description || '');
  if (newDesc === null) return;
  if (!newDesc.trim()) {
    alert('Opis zadania jest wymagany.');
    return;
  }

  try {
    const res = await fetch('/api/mpk/entry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: eid, projectId: entry.projectId, date: newDate.trim(), hours: newHours, description: newDesc.trim() })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu wpisu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    renderMpkProjectsAndStats();
  } catch (err) {
    alert('Nie udało się zapisać zmian wpisu: ' + err.message);
  }
};

window.moveMpkProject = async function(pid, direction) {
  if (!mpkState || !Array.isArray(mpkState.projects) || mpkState.projects.length <= 1) return;
  const currentIndex = mpkState.projects.findIndex(p => p.id === pid);
  if (currentIndex === -1) return;

  const targetIndex = currentIndex + direction;
  if (targetIndex < 0 || targetIndex >= mpkState.projects.length) return;

  const temp = mpkState.projects[currentIndex];
  mpkState.projects[currentIndex] = mpkState.projects[targetIndex];
  mpkState.projects[targetIndex] = temp;

  renderMpkProjectsAndStats();

  try {
    const res = await fetch('/api/mpk/reorder', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ projectIds: mpkState.projects.map(p => p.id) })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu kolejności projektów');
    }
  } catch (err) {
    console.error('[MPK Reorder Error]', err);
    await loadMpkData();
  }
};

window.renderMpkModule = renderMpkModule;

/* ===== TRYB SKUPIENIA (FOCUS MODE) I ZWIJANIE LEWEGO PANELU BOCZNEGO ===== */
function updateUnifiedHeaderHeight() {
  const hdr = document.getElementById('unifiedDocHeader');
  if (hdr) {
    const h = hdr.offsetHeight;
    if (h > 0) {
      document.documentElement.style.setProperty('--unified-header-height', h + 'px');
    }
  }
}
window.updateUnifiedHeaderHeight = updateUnifiedHeaderHeight;

window.toggleLeftSidebar = function() {
  const sidebar = document.getElementById('leftSidebarContainer');
  const btn = document.getElementById('btnToggleSidebar');
  if (!sidebar) return;

  const isCollapsed = sidebar.classList.toggle('collapsed');
  try {
    localStorage.setItem('knowops_sidebar_collapsed', isCollapsed ? 'true' : 'false');
  } catch (e) {}

  if (btn) {
    if (isCollapsed) {
      btn.classList.add('collapsed');
      btn.textContent = 'Rozwiń';
      btn.title = 'Rozwiń lewy panel boczny (Alt+B)';
    } else {
      btn.classList.remove('collapsed');
      btn.textContent = 'Panel';
      btn.title = 'Zwiń lewy panel / tryb skupienia (Alt+B)';
    }
  }

  setTimeout(updateUnifiedHeaderHeight, 240);
};

window.toggleRightSidebar = function() {
  const sidebar = document.getElementById('rightKanbanSidebar');
  const btn = document.getElementById('btnToggleRightSidebar');
  if (!sidebar) return;

  const isCollapsed = sidebar.classList.toggle('collapsed');
  try {
    localStorage.setItem('knowops_right_sidebar_collapsed', isCollapsed ? 'true' : 'false');
  } catch (e) {}

  if (btn) {
    btn.classList.toggle('collapsed', isCollapsed);
    btn.textContent = isCollapsed ? 'Rozwiń Zadania' : 'Zadania';
    btn.title = isCollapsed ? 'Rozwiń prawy panel zadań i wyszukiwarki (Alt+K)' : 'Zwiń prawy panel zadań i wyszukiwarki (Alt+K)';
  }

  setTimeout(updateUnifiedHeaderHeight, 240);
};

function initSidebarCollapseState() {
  try {
    const saved = localStorage.getItem('knowops_sidebar_collapsed');
    if (saved === 'true') {
      const sidebar = document.getElementById('leftSidebarContainer');
      const btn = document.getElementById('btnToggleSidebar');
      if (sidebar) sidebar.classList.add('collapsed');
      if (btn) {
        btn.classList.add('collapsed');
        btn.textContent = 'Rozwiń';
        btn.title = 'Rozwiń lewy panel boczny (Alt+B)';
      }
    }
    const savedRight = localStorage.getItem('knowops_right_sidebar_collapsed');
    if (savedRight === 'true') {
      const rightSidebar = document.getElementById('rightKanbanSidebar');
      const rightBtn = document.getElementById('btnToggleRightSidebar');
      if (rightSidebar) rightSidebar.classList.add('collapsed');
      if (rightBtn) {
        rightBtn.classList.add('collapsed');
        rightBtn.textContent = 'Rozwiń Zadania';
        rightBtn.title = 'Rozwiń prawy panel zadań i wyszukiwarki (Alt+K)';
      }
    }
  } catch (e) {}
}
window.initSidebarCollapseState = initSidebarCollapseState;
window.toggleRightSidebar = window.toggleRightSidebar;

/* ===== CLICK-TO-COPY DLA ELEMENTÓW INLINE CODE ===== */
function setupInlineCodeCopy(container = null) {
  const target = container || document.getElementById('articleContentArea');
  if (!target) return;

  const codeEls = target.querySelectorAll('code');
  codeEls.forEach((code) => {
    if (code.closest('pre') || code.closest('.mermaid') || code.dataset.copyInitialized === 'true') return;
    code.dataset.copyInitialized = 'true';
    code.classList.add('inline-code-copyable');
    code.title = 'Kliknij, aby skopiować';

    code.addEventListener('click', async (e) => {
      if (code.closest('a') && (e.ctrlKey || e.metaKey)) return;
      e.stopPropagation();

      const rawText = code.textContent || '';
      const textToCopy = rawText.trim().replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
      if (!textToCopy) return;

      try {
        await navigator.clipboard.writeText(textToCopy);
        code.classList.add('copied');
        code.title = 'Skopiowano!';
        setTimeout(() => {
          code.classList.remove('copied');
          code.title = 'Kliknij, aby skopiować';
        }, 1200);
      } catch (err) {
        console.warn('Błąd kopiowania inline:', err);
      }
    });
  });
}
window.setupInlineCodeCopy = setupInlineCodeCopy;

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
