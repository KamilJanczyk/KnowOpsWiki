import fs from 'node:fs';
import { TEMPLATES_FILE, KANBAN_FILE, QUICK_NOTES_FILE, SCRATCHPAD_FILE, TABS_FILE, PLAYBOOKS_FILE, PLAYBOOK_BLOCKS_FILE } from '../core/config.mjs';
import { atomicWriteFile } from '../core/security.mjs';
import { defaultTaskTemplates, defaultPlaybooks, defaultPlaybookBlocks } from '../services/storage_service.mjs';

export async function handleWorkspaceRoutes(ctx) {
  const { req, normPath, sendJson, getBody } = ctx;
    if (normPath === '/api/task-templates' && req.method === 'GET') {
      if (fs.existsSync(TEMPLATES_FILE)) {
        const data = JSON.parse(fs.readFileSync(TEMPLATES_FILE, 'utf8'));
        return sendJson(200, data);
      }
      return sendJson(200, { templates: defaultTaskTemplates });
    }

    if (normPath === '/api/task-templates' && req.method === 'POST') {
      const body = await getBody();
      if (!body.templates || !Array.isArray(body.templates)) {
        return sendJson(400, { error: 'Wymagana tablica templates' });
      }
      atomicWriteFile(TEMPLATES_FILE, JSON.stringify({ templates: body.templates }, null, 2), 'utf8');
      return sendJson(200, { success: true, message: 'Szablony zadań zostały zapisane.' });
    }

    if (normPath === '/api/kanban' && req.method === 'GET') {
      if (fs.existsSync(KANBAN_FILE)) {
        const data = JSON.parse(fs.readFileSync(KANBAN_FILE, 'utf8'));
        return sendJson(200, data);
      }
      return sendJson(200, { tasks: [] });
    }

    if (normPath === '/api/quick-notes' && req.method === 'GET') {
      if (fs.existsSync(QUICK_NOTES_FILE)) {
        const data = JSON.parse(fs.readFileSync(QUICK_NOTES_FILE, 'utf8'));
        return sendJson(200, data);
      }
      return sendJson(200, { notes: [] });
    }

    if (normPath === '/api/scratchpad' && req.method === 'GET') {
      if (fs.existsSync(SCRATCHPAD_FILE)) {
        try {
          const data = JSON.parse(fs.readFileSync(SCRATCHPAD_FILE, 'utf8'));
          return sendJson(200, {
            content: typeof data.content === 'string' ? data.content : '',
            checklist: Array.isArray(data.checklist) ? data.checklist : [],
            updatedAt: data.updatedAt || null
          });
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu scratchpad_data.json:', e);
        }
      }
      return sendJson(200, { content: '', checklist: [], updatedAt: null });
    }

    if (normPath === '/api/tabs' && req.method === 'GET') {
      if (fs.existsSync(TABS_FILE)) {
        try {
          const data = JSON.parse(fs.readFileSync(TABS_FILE, 'utf8'));
          return sendJson(200, {
            tabs: Array.isArray(data.tabs) ? data.tabs : [],
            updatedAt: data.updatedAt || null
          });
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu tabs_data.json:', e);
        }
      }
      return sendJson(200, { tabs: [], updatedAt: null });
    }

    if (normPath === '/api/playbooks' && req.method === 'GET') {
      if (fs.existsSync(PLAYBOOKS_FILE)) {
        try {
          const data = JSON.parse(fs.readFileSync(PLAYBOOKS_FILE, 'utf8'));
          return sendJson(200, data);
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu playbooks_data.json:', e);
        }
      }
      return sendJson(200, { playbooks: [] });
    }

    if (normPath === '/api/playbook-blocks' && req.method === 'GET') {
      if (fs.existsSync(PLAYBOOK_BLOCKS_FILE)) {
        try {
          const data = JSON.parse(fs.readFileSync(PLAYBOOK_BLOCKS_FILE, 'utf8'));
          return sendJson(200, data);
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu playbook_blocks.json:', e);
        }
      }
      return sendJson(200, { blocks: [] });
    }

    if (normPath === '/api/kanban' && req.method === 'POST') {
      const body = await getBody();
      if (!body.tasks || !Array.isArray(body.tasks)) {
        return sendJson(400, { error: 'Wymagana tablica tasks' });
      }
      atomicWriteFile(KANBAN_FILE, JSON.stringify({ tasks: body.tasks }, null, 2), 'utf8');
      console.log(`[Wiki API] Zaktualizowano tablicę Kanban (${body.tasks.length} zadań)`);
      return sendJson(200, { success: true, message: 'Zadania Kanban zostały zapisane.' });
    }

    if (normPath === '/api/quick-notes' && req.method === 'POST') {
      const body = await getBody();
      if (!body.notes || !Array.isArray(body.notes)) {
        return sendJson(400, { error: 'Wymagana tablica notes' });
      }
      atomicWriteFile(QUICK_NOTES_FILE, JSON.stringify({ notes: body.notes }, null, 2), 'utf8');
      console.log(`[Wiki API] Zaktualizowano Szybkie Notatki (${body.notes.length} notatek)`);
      return sendJson(200, { success: true, message: 'Szybkie Notatki zostały zapisane.' });
    }

    if (normPath === '/api/scratchpad' && req.method === 'POST') {
      const body = await getBody();
      const content = typeof body.content === 'string' ? body.content : '';
      if (content.length > 1024 * 1024) {
        return sendJson(400, { error: 'Treść brudnopisu przekracza maksymalny limit 1MB' });
      }
      const checklist = Array.isArray(body.checklist) ? body.checklist.slice(0, 100).map(item => ({
        id: String(item.id || Date.now() + Math.random().toString(36).slice(2, 6)),
        text: String(item.text || '').replace(/[<>]/g, '').slice(0, 500),
        done: Boolean(item.done)
      })) : [];

      const record = {
        content,
        checklist,
        updatedAt: new Date().toISOString()
      };
      atomicWriteFile(SCRATCHPAD_FILE, JSON.stringify(record, null, 2), 'utf8');
      return sendJson(200, { success: true, message: 'Brudnopis został zsynchronizowany.', record });
    }

    if (normPath === '/api/tabs' && req.method === 'POST') {
      const body = await getBody();
      if (!body.tabs || !Array.isArray(body.tabs)) {
        return sendJson(400, { error: 'Wymagana tablica tabs' });
      }
      const sanitizedTabs = body.tabs.slice(0, 20).map(t => {
        let cleanPath = String(t.path || '').replace(/^#\/?/, '').trim();
        cleanPath = cleanPath.replace(/[\0\r\n]/g, '').slice(0, 300);
        let title = String(t.title || '').replace(/[<>]/g, '').trim().slice(0, 120);
        return { path: cleanPath, title };
      }).filter(t => Boolean(t.path));

      const record = {
        tabs: sanitizedTabs,
        updatedAt: Date.now()
      };
      atomicWriteFile(TABS_FILE, JSON.stringify(record, null, 2), 'utf8');
      return sendJson(200, { success: true, message: 'Zakładki zostały zsynchronizowane.', record });
    }

    if (normPath === '/api/playbooks' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      if (!body.playbooks || !Array.isArray(body.playbooks)) {
        return sendJson(400, { error: 'Wymagana tablica playbooks' });
      }
      atomicWriteFile(PLAYBOOKS_FILE, JSON.stringify({ playbooks: body.playbooks }, null, 2), 'utf8');
      console.log(`[Wiki API] Zaktualizowano procedury Playbook (${body.playbooks.length} procedur)`);
      return sendJson(200, { success: true, message: 'Procedury Playbook zostały zapisane.' });
    }

    if (normPath === '/api/playbook-blocks' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      if (!body.blocks || !Array.isArray(body.blocks)) {
        return sendJson(400, { error: 'Wymagana tablica blocks' });
      }
      atomicWriteFile(PLAYBOOK_BLOCKS_FILE, JSON.stringify({ blocks: body.blocks }, null, 2), 'utf8');
      console.log(`[Wiki API] Zaktualizowano Bibliotekę Kostek (${body.blocks.length} kostek)`);
      return sendJson(200, { success: true, message: 'Biblioteka Kostek została zapisana.' });
    }

  return false;
}
