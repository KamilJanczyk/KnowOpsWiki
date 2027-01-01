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

