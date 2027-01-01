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

