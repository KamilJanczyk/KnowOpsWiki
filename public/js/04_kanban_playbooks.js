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

