import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { DATA_DIR, RSS_FEEDS_FILE, KANBAN_FILE, INVENTORY_IMAGES_DIR } from '../core/config.mjs';
import { isPathInsideDocs, atomicWriteFile, checkMutatingRateLimit, validateExternalHttpUrl } from '../core/security.mjs';
import { parseRssFeed } from '../core/markdown.mjs';
import {
  defaultRssFeeds,
  getOvertimeData, saveOvertimeData, calculateOvertimeStats,
  getMpkData, saveMpkData, calculateMpkStats,
  getInventoryData, saveInventoryData, calculateInventoryStats
} from '../services/storage_service.mjs';
import {
  fetchCveFeed, getCveWatchlist, saveCveWatchlist, setCveAuditStatus,
  translateLiveText, batchTranslateLive, getTranslationsCache, lookupCveGlobal
} from '../../cve_engine.mjs';

export async function handleOpsToolsRoutes(ctx) {
  const { req, res, reqUrl, normPath, sendJson, getBody } = ctx;
    if (normPath === '/api/server-stats' && req.method === 'GET') {
      try {
        const startCpuTimes = os.cpus().map(cpu => cpu.times);
        await new Promise(resolve => setTimeout(resolve, 100));
        const endCpuTimes = os.cpus().map(cpu => cpu.times);

        let idleDiff = 0;
        let totalDiff = 0;
        for (let i = 0; i < startCpuTimes.length; i++) {
          const s = startCpuTimes[i];
          const e = endCpuTimes[i];
          const sTotal = s.user + s.nice + s.sys + s.idle + s.irq;
          const eTotal = e.user + e.nice + e.sys + e.idle + e.irq;
          totalDiff += (eTotal - sTotal);
          idleDiff += (e.idle - s.idle);
        }
        const cpuUsage = totalDiff > 0 ? (1 - idleDiff / totalDiff) * 100 : 0;

        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const usedMem = totalMem - freeMem;
        const ramUsagePercent = (usedMem / totalMem) * 100;

        let disk = { total: 0, used: 0, free: 0, percent: 0 };
        try {
          const dfOutput = await new Promise((resolve, reject) => {
            execFile('df', ['-B1', '/'], (err, stdout) => {
              if (err) reject(err);
              else resolve(stdout);
            });
          });
          const lines = dfOutput.trim().split('\n');
          if (lines.length >= 2) {
            const parts = lines[1].split(/\s+/).filter(Boolean);
            if (parts.length >= 5) {
              disk.total = parseInt(parts[1], 10);
              disk.used = parseInt(parts[2], 10);
              disk.free = parseInt(parts[3], 10);
              disk.percent = disk.total > 0 ? (disk.used / disk.total) * 100 : 0;
            }
          }
        } catch (e) {
          console.warn('Błąd odczytu dysku df:', e.message);
        }

        const osInfo = {
          platform: os.platform(),
          release: os.release(),
          type: os.type(),
          uptime: os.uptime(),
          hostname: os.hostname(),
          cpuModel: os.cpus().length > 0 ? os.cpus()[0].model : 'Nieznany',
          cpuCores: os.cpus().length
        };

        return sendJson(200, {
          cpu: { usage: cpuUsage },
          ram: { total: totalMem, used: usedMem, free: freeMem, percent: ramUsagePercent },
          disk,
          os: osInfo
        });

      } catch (err) {
        console.error('[Wiki API Server Stats Error]', err);
        return sendJson(500, { error: 'Błąd pobierania statystyk serwera.' });
      }
    }
    if (normPath === '/api/rss-feeds') {
      if (req.method === 'GET') {
        const data = fs.readFileSync(RSS_FEEDS_FILE, 'utf8');
        return sendJson(200, JSON.parse(data));
      }
      if (req.method === 'POST') {
        const body = await getBody();
        if (!body.feeds || !Array.isArray(body.feeds)) {
          return sendJson(400, { error: 'Nieprawidłowy format danych. Oczekiwano tablicy feeds.' });
        }
        for (const f of body.feeds) {
          if (f && f.url && !validateExternalHttpUrl(f.url).ok) {
            return sendJson(400, { error: "Niedozwolony adres URL w feedzie RSS (ochrona SSRF)." });
          }
        }
        atomicWriteFile(RSS_FEEDS_FILE, JSON.stringify({ feeds: body.feeds }, null, 2), 'utf8');
        return sendJson(200, { success: true, message: 'Konfiguracja feedów RSS została zapisana.' });
      }
    }

    if (normPath === '/api/rss-articles' && req.method === 'GET') {
      const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
      const feedId = parsedUrl.searchParams.get('feedId');
      
      const feedsData = JSON.parse(fs.readFileSync(RSS_FEEDS_FILE, 'utf8'));
      const feeds = feedsData.feeds || [];

      if (feedId === 'all') {
        // Pobierz artykuły ze wszystkich aktywnych feedów
        const activeFeeds = feeds.filter(f => f.enabled);
        const allArticles = [];
        
        for (const feed of activeFeeds) {
          try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 6000); // 6s timeout
            
            if (!validateExternalHttpUrl(feed.url).ok) { clearTimeout(timeoutId); continue; }
            const response = await fetch(feed.url, { redirect: "error", signal: controller.signal });
            clearTimeout(timeoutId);
            
            if (response.ok) {
              const xmlText = await response.text();
              const articles = parseRssFeed(xmlText);
              // Oznacz artykuły z którego feeda pochodzą
              articles.forEach(art => {
                art.feedName = feed.name;
                art.feedId = feed.id;
              });
              allArticles.push(...articles);
            }
          } catch (e) {
            console.warn(`[RSS Engine] Błąd pobierania feeda ${feed.name}:`, e.message);
          }
        }
        
        // Zwróć zmergowane artykuły
        return sendJson(200, { articles: allArticles });
      } else {
        const feed = feeds.find(f => f.id === feedId);
        if (!feed) {
          return sendJson(404, { error: 'Nie odnaleziono zadanego feeda RSS' });
        }

        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 6000);
          if (!validateExternalHttpUrl(feed.url).ok) { clearTimeout(timeoutId); return sendJson(403, { error: "Niedozwolony URL feeda RSS (ochrona SSRF)." }); }
          const response = await fetch(feed.url, { redirect: "error", signal: controller.signal });
          clearTimeout(timeoutId);

          if (!response.ok) {
            return sendJson(500, { error: 'Błąd serwera źródłowego feeda RSS.' });
          }

          const xmlText = await response.text();
          const articles = parseRssFeed(xmlText);
          articles.forEach(art => {
            art.feedName = feed.name;
            art.feedId = feed.id;
          });
          return sendJson(200, { articles });
        } catch (e) {
          console.error('[RSS Engine] Błąd pobierania feeda:', e);
          return sendJson(500, { error: 'Nie udało się pobrać feeda RSS.' });
        }
      }
    }

    // ================= SILNIK TRANSLACJI NA ŻYWO (LIVE TRANSLATION) ================= //
    if (normPath === '/api/translate-live' && req.method === 'POST') {
      try {
        const body = await getBody();
        const { text, texts, items, targetLang = 'pl', sourceLang = 'en' } = body || {};

        if (typeof text === 'string') {
          if (text.length > 5000) return sendJson(400, { error: 'Tekst przekracza dopuszczalny limit 5000 znaków.' });
          const translation = await translateLiveText(text, targetLang, sourceLang);
          return sendJson(200, { success: true, translation });
        }

        if (Array.isArray(texts)) {
          if (texts.length > 50) return sendJson(400, { error: 'Maksymalnie 50 tekstów na pojedyncze zapytanie wsadowe.' });
          const translations = await Promise.all(texts.map(t => translateLiveText(String(t), targetLang, sourceLang)));
          return sendJson(200, { success: true, translations });
        }

        if (Array.isArray(items)) {
          if (items.length > 50) return sendJson(400, { error: 'Maksymalnie 50 elementów na pojedyncze zapytanie wsadowe.' });
          const translatedItems = await batchTranslateLive(items, targetLang, sourceLang);
          return sendJson(200, { success: true, items: translatedItems });
        }

        return sendJson(400, { error: 'Wymagany parametr text, texts lub items.' });
      } catch (err) {
        console.error('[Translate API Error]', err);
        return sendJson(500, { error: 'Błąd podczas przetwarzania translacji na żywo.' });
      }
    }

    // ================= RADAR PODATNOŚCI CVE ================= //
    if (normPath === '/api/cve-feed' && req.method === 'GET') {
      try {
        const feed = await fetchCveFeed(false);
        const watchlist = getCveWatchlist();
        return sendJson(200, { success: true, ...feed, watchlist });
      } catch (err) {
        console.error('[CVE API Error]', err);
        return sendJson(500, { error: 'Nie udało się załadować bazy podatności CVE.' });
      }
    }

    if (normPath === '/api/cve-refresh' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      try {
        const feed = await fetchCveFeed(true);
        const watchlist = getCveWatchlist();
        return sendJson(200, { success: true, message: 'Baza podatności CISA KEV została pomyślnie zaktualizowana.', ...feed, watchlist });
      } catch (err) {
        console.error('[CVE API Refresh Error]', err);
        return sendJson(500, { error: 'Błąd podczas odświeżania bazy CVE ze źródła CISA.' });
      }
    }

    if (normPath === '/api/cve-lookup' && req.method === 'GET') {
      const urlObj = new URL(req.url, 'http://localhost');
      const query = (urlObj.searchParams.get('cveId') || urlObj.searchParams.get('q') || '').trim();
      if (!query) {
        return sendJson(400, { error: 'Wymagany parametr cveId lub q' });
      }

      try {
        const result = await lookupCveGlobal(query);
        if (!result || !result.success) {
          return sendJson(404, { error: result?.error || `Nie znaleziono podatności ${query} w globalnych rejestrach CVE.` });
        }
        return sendJson(200, result);
      } catch (err) {
        return sendJson(500, { error: `Błąd podczas odpytywania bazy globalnej: ${err.message}` });
      }
    }

    if (normPath === '/api/cve-watchlist') {
      if (req.method === 'GET') {
        const watchlist = getCveWatchlist();
        return sendJson(200, { success: true, watchlist });
      }
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const updated = saveCveWatchlist(body);
        return sendJson(200, { success: true, watchlist: updated });
      }
    }

    if (normPath === '/api/cve-status' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { cveId, status, notes } = body;
      if (!cveId) return sendJson(400, { error: 'Wymagany parametr cveId' });
      try {
        const resData = setCveAuditStatus(cveId, status, notes);
        return sendJson(200, { success: true, status: resData });
      } catch (err) {
        return sendJson(400, { error: err.message });
      }
    }

    if (normPath === '/api/cve-to-kanban' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { cveId, vendor, product, title, description, score, severity, requiredAction, nvdUrl } = body;
      if (!cveId) return sendJson(400, { error: 'Wymagany parametr cveId' });

      try {
        const kanbanFile = path.join(DATA_DIR, 'kanban_data.json');
        let kanbanData = { tasks: [] };
        if (fs.existsSync(kanbanFile)) {
          try {
            kanbanData = JSON.parse(fs.readFileSync(kanbanFile, 'utf8'));
            if (!Array.isArray(kanbanData.tasks)) kanbanData.tasks = [];
          } catch (e) {
            kanbanData = { tasks: [] };
          }
        }

        const taskTitle = `[${cveId}] Mitygacja ${vendor ? vendor + ' ' : ''}${product || ''}`.trim();
        const taskPriority = severity === 'CRITICAL' ? 'critical' : (severity === 'HIGH' ? 'high' : 'medium');
        const taskDesc = `Podatność: ${cveId}\nProdukt: ${vendor || '-'} ${product || ''}\nKrytyczność: ${severity || 'HIGH'} (CVSS: ${score || '-'})\nWymagane działanie: ${requiredAction || 'Aktualizacja oprogramowania'}\nSzczegóły NVD: ${nvdUrl || 'https://nvd.nist.gov/vuln/detail/' + cveId}\n\nOpis techniczny:\n${description || title || ''}`;

        const newTask = {
          id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: taskTitle,
          description: taskDesc,
          priority: taskPriority,
          status: 'todo',
          subtasks: [
            { id: `sub_${Date.now()}_1`, text: 'Weryfikacja występowania podatności w środowisku', done: false },
            { id: `sub_${Date.now()}_2`, text: 'Wykonanie backupu i zastosowanie poprawki / patcha', done: false },
            { id: `sub_${Date.now()}_3`, text: 'Testy weryfikacyjne i wdrożenie produkcyjne', done: false }
          ],
          createdAt: new Date().toISOString()
        };

        kanbanData.tasks.unshift(newTask);
        atomicWriteFile(kanbanFile, JSON.stringify(kanbanData, null, 2), 'utf8');

        // Automatyczne ustawienie statusu audytu w watchlist na in_progress
        setCveAuditStatus(cveId, 'in_progress', `Utworzono zadanie w Kanbanie: ${newTask.title}`);

        return sendJson(200, { success: true, taskId: newTask.id, message: `Utworzono zadanie w Kanbanie dla ${cveId}.` });
      } catch (err) {
        console.error('[CVE to Kanban Error]', err);
        return sendJson(500, { error: `Błąd podczas tworzenia zadania w Kanban: ${err.message}` });
      }
    }

    // ================= EWIDENCJA NADGODZIN ================= //
    if (normPath === '/api/overtime') {
      if (req.method === 'GET') {
        const data = getOvertimeData();
        return sendJson(200, {
          success: true,
          entries: data.entries,
          stats: calculateOvertimeStats(data.entries)
        });
      }

      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { date, startTime, endTime, hours, description } = body;

        const parsedHours = Math.round((parseFloat(hours) || 0) * 100) / 100;
        if (parsedHours <= 0) {
          return sendJson(400, { error: 'Ilość godzin musi być większa od 0.' });
        }

        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        const finalDate = (date && dateRegex.test(date))
          ? date
          : new Date().toISOString().split('T')[0];

        const newEntry = {
          id: `ovt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          date: finalDate,
          startTime: String(startTime || '').trim(),
          endTime: String(endTime || '').trim(),
          hours: parsedHours,
          description: String(description || '').trim().slice(0, 500),
          isTaken: false,
          createdAt: new Date().toISOString()
        };

        const data = getOvertimeData();
        data.entries.unshift(newEntry);
        data.entries.sort((a, b) => new Date(b.date) - new Date(a.date));
        saveOvertimeData(data);

        return sendJson(200, {
          success: true,
          entry: newEntry,
          entries: data.entries,
          stats: calculateOvertimeStats(data.entries)
        });
      }

      if (req.method === 'DELETE') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id } = body;
        if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

        const data = getOvertimeData();
        data.entries = data.entries.filter(e => e.id !== id);
        saveOvertimeData(data);

        return sendJson(200, {
          success: true,
          entries: data.entries,
          stats: calculateOvertimeStats(data.entries)
        });
      }
    }

    if (normPath === '/api/overtime-toggle' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { id, isTaken } = body;
      if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

      const data = getOvertimeData();
      const target = data.entries.find(e => e.id === id);
      if (!target) {
        return sendJson(404, { error: 'Nie znaleziono wpisu o podanym id' });
      }

      target.isTaken = Boolean(isTaken);
      target.updatedAt = new Date().toISOString();
      saveOvertimeData(data);

      return sendJson(200, {
        success: true,
        entry: target,
        entries: data.entries,
        stats: calculateOvertimeStats(data.entries)
      });
    }

    // ================= ROZLICZANIE PROJEKTÓW MPK ================= //
    if (normPath === '/api/mpk') {
      if (req.method === 'GET') {
        const data = getMpkData();
        return sendJson(200, {
          success: true,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }
    }

    if (normPath === '/api/mpk/project') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id, name, code, allocatedHours } = body;

        const pName = String(name || '').trim().slice(0, 150);
        if (!pName) {
          return sendJson(400, { error: 'Nazwa projektu jest wymagana.' });
        }

        const parsedHours = Math.round((parseFloat(allocatedHours) || 0) * 100) / 100;
        if (parsedHours <= 0) {
          return sendJson(400, { error: 'Pula godzin projektu musi być większa od 0.' });
        }

        const data = getMpkData();
        let project = id ? data.projects.find(p => p.id === id) : null;
        if (project) {
          project.name = pName;
          project.code = String(code || '').trim().slice(0, 50);
          project.allocatedHours = parsedHours;
          project.updatedAt = new Date().toISOString();
        } else {
          project = {
            id: `mpk_proj_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            name: pName,
            code: String(code || '').trim().slice(0, 50),
            allocatedHours: parsedHours,
            active: true,
            createdAt: new Date().toISOString()
          };
          data.projects.push(project);
        }

        saveMpkData(data);
        return sendJson(200, {
          success: true,
          project,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }

      if (req.method === 'DELETE') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id } = body;
        if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

        const data = getMpkData();
        data.projects = data.projects.filter(p => p.id !== id);
        data.entries = data.entries.filter(e => e.projectId !== id);
        saveMpkData(data);

        return sendJson(200, {
          success: true,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }
    }

    if (normPath === '/api/mpk/reorder') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { projectIds } = body;
        if (!Array.isArray(projectIds)) {
          return sendJson(400, { error: 'Wymagana tablica identyfikatorów projektów projectIds.' });
        }

        const data = getMpkData();
        const pMap = new Map(data.projects.map(p => [p.id, p]));
        const reordered = [];
        for (const id of projectIds) {
          if (pMap.has(id)) {
            reordered.push(pMap.get(id));
            pMap.delete(id);
          }
        }
        for (const remaining of pMap.values()) {
          reordered.push(remaining);
        }
        data.projects = reordered;
        saveMpkData(data);

        return sendJson(200, {
          success: true,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }
    }

    if (normPath === '/api/mpk/entry') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id, projectId, date, hours, description } = body;

        const data = getMpkData();
        let entry = id ? data.entries.find(e => e.id === id) : null;

        if (!entry && !projectId) {
          return sendJson(400, { error: 'Wymagany identyfikator projektu (projectId).' });
        }

        const parsedHours = Math.round((parseFloat(hours) || 0) * 100) / 100;
        if (parsedHours <= 0) {
          return sendJson(400, { error: 'Ilość godzin musi być większa od 0.' });
        }

        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        const finalDate = (date && dateRegex.test(date))
          ? date
          : new Date().toISOString().split('T')[0];

        if (entry) {
          entry.date = finalDate;
          entry.hours = parsedHours;
          entry.description = String(description || '').trim().slice(0, 500);
          if (projectId) entry.projectId = projectId;
          entry.updatedAt = new Date().toISOString();
        } else {
          entry = {
            id: `mpk_ent_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            projectId,
            date: finalDate,
            hours: parsedHours,
            description: String(description || '').trim().slice(0, 500),
            isReported: false,
            createdAt: new Date().toISOString()
          };
          data.entries.unshift(entry);
        }

        data.entries.sort((a, b) => new Date(b.date) - new Date(a.date));
        saveMpkData(data);

        return sendJson(200, {
          success: true,
          entry,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }

      if (req.method === 'DELETE') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id } = body;
        if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

        const data = getMpkData();
        data.entries = data.entries.filter(e => e.id !== id);
        saveMpkData(data);

        return sendJson(200, {
          success: true,
          projects: data.projects,
          entries: data.entries,
          stats: calculateMpkStats(data.projects, data.entries)
        });
      }
    }

    if (normPath === '/api/mpk/toggle' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { id, isReported } = body;
      if (!id) return sendJson(400, { error: 'Wymagany parametr id' });

      const data = getMpkData();
      const target = data.entries.find(e => e.id === id);
      if (!target) {
        return sendJson(404, { error: 'Nie znaleziono wpisu o podanym id' });
      }

      target.isReported = (typeof isReported === 'boolean') ? isReported : !target.isReported;
      target.updatedAt = new Date().toISOString();
      saveMpkData(data);

      return sendJson(200, {
        success: true,
        entry: target,
        projects: data.projects,
        entries: data.entries,
        stats: calculateMpkStats(data.projects, data.entries)
      });
    }

    // ================= INWENTARYZACJA SPRZĘTU (HOMELAB ASSET MANAGEMENT) ================= //
    if (normPath === '/api/inventory') {
      if (req.method === 'GET') {
        const items = getInventoryData();
        return sendJson(200, {
          success: true,
          items,
          stats: calculateInventoryStats(items)
        });
      }
    }

    if (normPath === '/api/inventory/item') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const { id, name, category, subcategory, capacity, specs, serialNumber, location, status, assignedHost, images, notes, createdAt } = body;

        const itemName = String(name || '').trim().slice(0, 200);
        if (!itemName) {
          return sendJson(400, { error: 'Nazwa podzespołu / sprzętu jest wymagana.' });
        }

        const validStatuses = ['wolny', 'w_uzyciu', 'do_testow', 'zarezerwowany', 'uszkodzony'];
        const itemStatus = validStatuses.includes(status) ? status : 'wolny';

        const sanitizedImages = Array.isArray(images)
          ? images.filter(img => typeof img === 'string' && img.startsWith('/public/images/')).slice(0, 20)
          : [];

        const items = getInventoryData();
        let item = id ? items.find(i => i.id === id) : null;
        const now = Date.now();
        let itemCreatedAt = now;
        if (createdAt) {
          const parsed = typeof createdAt === 'number' ? createdAt : new Date(createdAt).getTime();
          if (!isNaN(parsed) && parsed > 0) itemCreatedAt = parsed;
        }

        if (item) {
          item.name = itemName;
          item.category = String(category || 'inne').trim().toLowerCase().slice(0, 50);
          item.subcategory = String(subcategory || '').trim().slice(0, 50);
          item.capacity = String(capacity || '').trim().slice(0, 50);
          item.specs = (typeof specs === 'object' && specs !== null) ? specs : { details: String(specs || '').trim().slice(0, 500) };
          item.serialNumber = String(serialNumber || '').trim().slice(0, 100);
          item.location = String(location || 'Nieokreślona').trim().slice(0, 150);
          item.status = itemStatus;
          item.assignedHost = String(assignedHost || '').trim().slice(0, 150);
          item.images = sanitizedImages;
          item.notes = String(notes || '').trim().slice(0, 2000);
          if (createdAt) {
            item.createdAt = itemCreatedAt;
          }
          item.updatedAt = now;
        } else {
          item = {
            id: `inv_${now}_${crypto.randomBytes(3).toString('hex')}`,
            name: itemName,
            category: String(category || 'inne').trim().toLowerCase().slice(0, 50),
            subcategory: String(subcategory || '').trim().slice(0, 50),
            capacity: String(capacity || '').trim().slice(0, 50),
            specs: (typeof specs === 'object' && specs !== null) ? specs : { details: String(specs || '').trim().slice(0, 500) },
            serialNumber: String(serialNumber || '').trim().slice(0, 100),
            location: String(location || 'Nieokreślona').trim().slice(0, 150),
            status: itemStatus,
            assignedHost: String(assignedHost || '').trim().slice(0, 150),
            images: sanitizedImages,
            notes: String(notes || '').trim().slice(0, 2000),
            createdAt: itemCreatedAt,
            updatedAt: now
          };
          items.unshift(item);
        }

        saveInventoryData(items);
        return sendJson(200, {
          success: true,
          item,
          items,
          stats: calculateInventoryStats(items)
        });
      }

      if (req.method === 'DELETE') {
        if (!checkMutatingRateLimit(req, res)) return;
        const urlObj = new URL(req.url, 'http://localhost');
        let id = urlObj.searchParams.get('id');
        if (!id) {
          const body = await getBody();
          id = body?.id;
        }

        if (!id) {
          return sendJson(400, { error: 'Wymagany parametr id pozycji' });
        }

        let items = getInventoryData();
        const initialLen = items.length;
        items = items.filter(i => i.id !== id);

        if (items.length === initialLen) {
          return sendJson(404, { error: 'Nie znaleziono pozycji o podanym id' });
        }

        saveInventoryData(items);
        return sendJson(200, {
          success: true,
          deletedId: id,
          items,
          stats: calculateInventoryStats(items)
        });
      }
    }

    if (normPath === '/api/inventory/bulk') {
      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const rawItems = Array.isArray(body?.items) ? body.items : null;
        if (!rawItems || rawItems.length === 0) {
          return sendJson(400, { error: 'Wymagana tablica items zawierająca co najmniej 1 pozycję' });
        }

        if (rawItems.length > 500) {
          return sendJson(400, { error: 'Maksymalna liczba pozycji w jednym imporcie wynosi 500' });
        }

        const validStatuses = ['wolny', 'w_uzyciu', 'do_testow', 'zarezerwowany', 'uszkodzony'];
        const items = getInventoryData();
        const now = Date.now();
        const added = [];

        for (let i = 0; i < rawItems.length; i++) {
          const raw = rawItems[i];
          if (!raw || typeof raw !== 'object') continue;
          const itemName = String(raw.name || '').trim().slice(0, 200);
          if (!itemName) continue;

          const itemStatus = validStatuses.includes(raw.status) ? raw.status : 'wolny';
          let itemCreatedAt = now;
          if (raw.createdAt) {
            const parsed = typeof raw.createdAt === 'number' ? raw.createdAt : new Date(raw.createdAt).getTime();
            if (!isNaN(parsed) && parsed > 0) itemCreatedAt = parsed;
          }

          const newItem = {
            id: `inv_${now}_${crypto.randomBytes(3).toString('hex')}_${i}`,
            name: itemName,
            category: String(raw.category || 'inne').trim().toLowerCase().slice(0, 50),
            subcategory: String(raw.subcategory || '').trim().slice(0, 50),
            capacity: String(raw.capacity || '').trim().slice(0, 50),
            specs: (typeof raw.specs === 'object' && raw.specs !== null) ? raw.specs : { details: String(raw.specs || '').trim().slice(0, 500) },
            serialNumber: String(raw.serialNumber || '').trim().slice(0, 100),
            location: String(raw.location || 'Magazyn').trim().slice(0, 150),
            status: itemStatus,
            assignedHost: String(raw.assignedHost || '').trim().slice(0, 150),
            images: [],
            notes: String(raw.notes || '').trim().slice(0, 2000),
            createdAt: itemCreatedAt,
            updatedAt: now
          };

          items.unshift(newItem);
          added.push(newItem);
        }

        if (added.length === 0) {
          return sendJson(400, { error: 'Żadna z przesłanych pozycji nie zawierała poprawnej nazwy' });
        }

        saveInventoryData(items);
        return sendJson(200, {
          success: true,
          count: added.length,
          added,
          items,
          stats: calculateInventoryStats(items)
        });
      }
    }

    if (normPath === '/api/inventory/upload-image' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { filename, base64Data } = body;

      if (!filename || !base64Data) {
        return sendJson(400, { error: 'Wymagane parametry: filename i base64Data' });
      }

      const allowedExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
      const ext = (path.extname(filename) || '.jpg').toLowerCase();
      if (!allowedExts.includes(ext)) {
        return sendJson(400, { error: 'Niedozwolone rozszerzenie pliku obrazu. Dozwolone: png, jpg, jpeg, gif, webp' });
      }

      const pureBase64 = base64Data.replace(/^data:image\/[^;]+;base64,/, '').replace(/\s/g, '');
      const imageBuffer = Buffer.from(pureBase64, 'base64');

      if (imageBuffer.length > 10 * 1024 * 1024) {
        return sendJson(400, { error: 'Rozmiar pliku przekracza dopuszczalny limit 10MB' });
      }

      // Weryfikacja sygnatury binarnej (Magic Bytes)
      const isPng = imageBuffer.length >= 8 && imageBuffer[0] === 0x89 && imageBuffer[1] === 0x50 && imageBuffer[2] === 0x4e && imageBuffer[3] === 0x47;
      const isJpg = imageBuffer.length >= 3 && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff;
      const isGif = imageBuffer.length >= 6 && imageBuffer[0] === 0x47 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x38;
      const isWebp = imageBuffer.length >= 12 && imageBuffer[0] === 0x52 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x46 && imageBuffer[8] === 0x57 && imageBuffer[9] === 0x45 && imageBuffer[10] === 0x42 && imageBuffer[11] === 0x50;

      const isValidSignature = (ext === '.png' && isPng) || ((ext === '.jpg' || ext === '.jpeg') && isJpg) || (ext === '.gif' && isGif) || (ext === '.webp' && isWebp);
      if (!isValidSignature) {
        return sendJson(400, { error: 'Plik nie jest prawidłowym obrazem (niezgodna sygnatura binarna).' });
      }

      if (!fs.existsSync(INVENTORY_IMAGES_DIR)) {
        try { fs.mkdirSync(INVENTORY_IMAGES_DIR, { recursive: true }); } catch (e) {}
      }

      const cleanName = path.basename(filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);
      const uniqueFilename = `inv_${Date.now()}_${cleanName}${ext}`;
      const targetPath = path.join(INVENTORY_IMAGES_DIR, uniqueFilename);

      try {
        fs.writeFileSync(targetPath, imageBuffer);
      } catch (err) {
        if (err.code === 'EACCES') {
          console.error('[Wiki API] EACCES inventory upload: sudo chown -R 1000:1000 public/images && sudo chmod -R 775 public/images');
          return sendJson(500, { error: 'Błąd uprawnień zapisu pliku obrazu na serwerze.' });
        }
        console.error('[Wiki API] Błąd zapisu zdjęcia inwentarza:', err);
        return sendJson(500, { error: 'Błąd zapisu pliku obrazu na serwerze.' });
      }

      const publicUrl = `/public/images/inventory/${uniqueFilename}`;
      return sendJson(200, {
        success: true,
        filename: uniqueFilename,
        url: publicUrl,
        imageUrl: publicUrl
      });
    }
  return false;
}
