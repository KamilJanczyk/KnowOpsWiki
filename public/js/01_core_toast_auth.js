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

