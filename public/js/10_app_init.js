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

