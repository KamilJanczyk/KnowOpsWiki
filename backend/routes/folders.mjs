import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DOCS_DIR, DATA_DIR, TRASH_DIR } from '../core/config.mjs';
import { isPathInsideDocs, atomicWriteFile, checkMutatingRateLimit } from '../core/security.mjs';
import { rebuildWiki, rebuildSearchCache, syncSidebarOrderOnChange } from '../core/wiki_state.mjs';
import { getTrashManifest, saveTrashManifest } from '../services/storage_service.mjs';

export async function handleFolderRoutes(ctx) {
  const { req, res, reqUrl, normPath, sendJson, getBody } = ctx;
    if (normPath === '/api/export-folder-markdown' && (req.method === 'GET' || req.method === 'HEAD')) {
      const folderParam = reqUrl.searchParams.get('folder') || reqUrl.searchParams.get('relPath') || '';
      if (!folderParam || typeof folderParam !== 'string') {
        return sendJson(400, { error: 'Brak parametru folder' });
      }

      const decodedRel = decodeURIComponent(folderParam).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const parts = decodedRel.split('/').map(p => p.trim()).filter(Boolean);

      if (parts.length === 0 || parts.some(p => p === '..' || p === '.' || p.includes('\0'))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka folderu' });
      }

      const targetPath = path.resolve(DOCS_DIR, ...parts);
      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);

      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka poza katalogiem dokumentacji' });
      }

      if (targetPath.startsWith(trashBase + path.sep) || targetPath === trashBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można pobrać zawartości kosza' });
      }

      if (!fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Wskazany folder nie istnieje' });
      }

      const stat = fs.statSync(targetPath);
      if (!stat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka nie jest katalogiem' });
      }

      function collectMarkdownFiles(dir) {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        entries.sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));
        const fileEntries = entries.filter(e => e.isFile() && e.name.endsWith('.md') && !e.name.startsWith('.'));
        const dirEntries = entries.filter(e => e.isDirectory() && !e.name.startsWith('.') && !['.trash', 'media', 'images', 'public'].includes(e.name.toLowerCase()));

        const result = [];
        for (const f of fileEntries) {
          result.push(path.join(dir, f.name));
        }
        for (const d of dirEntries) {
          result.push(...collectMarkdownFiles(path.join(dir, d.name)));
        }
        return result;
      }

      const mdFiles = collectMarkdownFiles(targetPath);
      if (mdFiles.length === 0) {
        return sendJson(404, { error: 'Wskazany folder nie zawiera żadnych artykułów Markdown (.md)' });
      }

      const rawFolderTitle = path.basename(targetPath);
      const customTitle = (reqUrl.searchParams.get('title') || '').trim();
      const folderDisplayName = customTitle || rawFolderTitle.replace(/^\d+[a-zA-Z]?[\s._-]+/, '').replace(/_/g, ' ').trim() || rawFolderTitle;

      const docEntries = [];
      for (const filePath of mdFiles) {
        try {
          const content = fs.readFileSync(filePath, 'utf8');
          let title = '';
          const headingMatch = content.match(/^#\s+(.+)$/m);
          if (headingMatch && headingMatch[1]) {
            title = headingMatch[1].trim();
          }
          if (!title) {
            title = path.basename(filePath, '.md').replace(/^\d+[a-zA-Z]?[\s._-]+/, '').replace(/_/g, ' ').trim() || path.basename(filePath, '.md');
          }

          let body = content;
          if (body.startsWith('---')) {
            const parts = body.split('---');
            if (parts.length >= 3) {
              body = parts.slice(2).join('---');
            }
          }
          body = body.trim();

          if (!/^#\s+/m.test(body)) {
            body = `# ${title}\n\n${body}`;
          }

          docEntries.push({
            title,
            relFromFolder: path.relative(targetPath, filePath).replace(/\\/g, '/'),
            body
          });
        } catch (readErr) {
          console.error('[Wiki API] Błąd odczytu pliku podczas eksportu folderu:', filePath, readErr);
        }
      }

      if (docEntries.length === 0) {
        return sendJson(500, { error: 'Nie udało się odczytać żadnego artykułu z wybranego folderu' });
      }

      let finalMarkdown = `# ${folderDisplayName}\n\n`;
      finalMarkdown += `> Kompletna dokumentacja techniczna folderu: **${folderDisplayName}**  \n`;
      finalMarkdown += `> Liczba dokumentów: **${docEntries.length}**  \n\n`;
      finalMarkdown += `## Spis treści\n\n`;

      docEntries.forEach((entry, idx) => {
        finalMarkdown += `${idx + 1}. ${entry.title} (${entry.relFromFolder})\n`;
      });

      finalMarkdown += `\n---\n\n`;
      finalMarkdown += docEntries.map(e => e.body).join('\n\n---\n\n');

      const safeBaseName = folderDisplayName.replace(/[/\\:*?"<>|]/g, '_').trim() || 'dokumentacja';
      const asciiBaseName = safeBaseName.replace(/[^\x20-\x7E]/g, '_');
      const encodedFilename = encodeURIComponent(`${safeBaseName}.md`);

      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${asciiBaseName}.md"; filename*=UTF-8''${encodedFilename}`,
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0'
      });
      if (req.method === 'HEAD') {
        return res.end();
      }
      return res.end(finalMarkdown, 'utf8');
    }

    if (normPath === '/api/export-folder-zip' && (req.method === 'GET' || req.method === 'HEAD')) {
      const folderParam = reqUrl.searchParams.get('folder') || reqUrl.searchParams.get('relPath') || '';
      if (!folderParam || typeof folderParam !== 'string') {
        return sendJson(400, { error: 'Brak parametru folder' });
      }

      const decodedRel = decodeURIComponent(folderParam).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const parts = decodedRel.split('/').map(p => p.trim()).filter(Boolean);

      if (parts.length === 0 || parts.some(p => p === '..' || p === '.' || p.includes('\0'))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka folderu' });
      }

      const targetPath = path.resolve(DOCS_DIR, ...parts);
      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);

      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka poza katalogiem dokumentacji' });
      }

      if (targetPath.startsWith(trashBase + path.sep) || targetPath === trashBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można pobrać zawartości kosza' });
      }

      if (!fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Wskazany folder nie istnieje' });
      }

      const stat = fs.statSync(targetPath);
      if (!stat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka nie jest katalogiem' });
      }

      const entries = fs.readdirSync(targetPath).filter(f => !f.startsWith('.') && f !== '.trash');
      if (entries.length === 0) {
        return sendJson(404, { error: 'Wskazany folder jest pusty' });
      }

      const tempZipPath = path.join(os.tmpdir(), `folder_${Date.now()}_${Math.random().toString(36).slice(2)}.zip`);

      try {
        if (process.platform === 'win32') {
          execFileSync('powershell', [
            '-NoProfile',
            '-Command',
            `Compress-Archive -Path '${targetPath}\\*' -DestinationPath '${tempZipPath}' -Force`
          ], { stdio: 'pipe' });
        } else {
          execFileSync('zip', [
            '-r',
            '-q',
            tempZipPath,
            '.',
            '-x',
            '*/.trash/*',
            '*.trash*'
          ], {
            cwd: targetPath,
            stdio: 'pipe'
          });
        }

        if (!fs.existsSync(tempZipPath)) {
          return sendJson(500, { error: 'Nie udało się wygenerować archiwum ZIP dla wybranego folderu' });
        }

        const zipStat = fs.statSync(tempZipPath);
        const rawFolderTitle = path.basename(targetPath);
        const customTitle = (reqUrl.searchParams.get('title') || '').trim();
        const folderDisplayName = customTitle || rawFolderTitle.replace(/^\d+[a-zA-Z]?[\s._-]+/, '').replace(/_/g, ' ').trim() || rawFolderTitle;

        const safeBaseName = folderDisplayName.replace(/[/\\:*?"<>|]/g, '_').trim() || 'folder';
        const asciiBaseName = safeBaseName.replace(/[^\x20-\x7E]/g, '_');
        const encodedFilename = encodeURIComponent(`${safeBaseName}.zip`);

        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${asciiBaseName}.zip"; filename*=UTF-8''${encodedFilename}`,
          'Content-Length': zipStat.size,
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0'
        });

        if (req.method === 'HEAD') {
          try { fs.unlinkSync(tempZipPath); } catch (e) {}
          return res.end();
        }

        const stream = fs.createReadStream(tempZipPath);
        stream.pipe(res);
        stream.on('close', () => {
          try { fs.unlinkSync(tempZipPath); } catch (e) {}
        });
        return;
      } catch (zipErr) {
        console.error('[Wiki API] Błąd tworzenia archiwum ZIP folderu:', zipErr);
        try { if (fs.existsSync(tempZipPath)) fs.unlinkSync(tempZipPath); } catch (e) {}
        return sendJson(500, { error: `Błąd podczas kompresji folderu: ${zipErr.message}` });
      }
    }

    if (normPath === '/api/navigation' && req.method === 'GET') {
      const navFile = path.join(DOCS_DIR, 'navigation.json');
      if (fs.existsSync(navFile)) {
        try {
          const navData = JSON.parse(fs.readFileSync(navFile, 'utf8'));
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          return sendJson(200, navData);
        } catch (e) {
          console.error('[Wiki API] Błąd odczytu navigation.json:', e);
        }
      }
      return sendJson(200, { categories: [] });
    }

    if (normPath === '/api/category-groups') {
      const groupsFile = path.join(DATA_DIR, 'category_groups.json');

      if (req.method === 'GET') {
        if (fs.existsSync(groupsFile)) {
          try {
            const groups = JSON.parse(fs.readFileSync(groupsFile, 'utf8'));
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            return sendJson(200, groups);
          } catch (e) {
            console.error('[Wiki API] Błąd odczytu category_groups.json:', e);
          }
        }
        const defaultGroups = [
          {
            id: "group_os",
            title: "OS",
            sections: [
              { match: "microsoft|windows", header: "WINDOWS" },
              { match: "linux", header: "LINUX" }
            ]
          }
        ];
        try {
          if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
          fs.writeFileSync(groupsFile, JSON.stringify(defaultGroups, null, 2), 'utf8');
        } catch (e) {}
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        return sendJson(200, defaultGroups);
      }

      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const rawGroups = Array.isArray(body) ? body : (body && Array.isArray(body.groups) ? body.groups : null);
        if (!rawGroups) {
          return sendJson(400, { error: 'Oczekiwano tablicy grup w formacie JSON.' });
        }

        const sanitizedGroups = [];
        for (const g of rawGroups) {
          const title = String(g.title || '').trim().slice(0, 50);
          if (!title) continue;
          const id = String(g.id || `group_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`).trim().slice(0, 50);
          const sections = [];
          if (Array.isArray(g.sections)) {
            for (const s of g.sections) {
              const header = String(s.header || '').trim().slice(0, 50);
              const match = String(s.match || '').trim().slice(0, 100);
              if (header && match) {
                sections.push({ header, match });
              }
            }
          }
          sanitizedGroups.push({ id, title, sections });
        }

        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        atomicWriteFile(groupsFile, JSON.stringify(sanitizedGroups, null, 2), 'utf8');

        // Automatyczna aktualizacja navigation.json
        const navData = generateNavigation();
        console.log(`[Wiki API] Zaktualizowano konfigurację grup kategorii (${sanitizedGroups.length} grup)`);

        return sendJson(200, {
          success: true,
          groups: sanitizedGroups,
          navigation: navData
        });
      }
    }

    if (normPath === '/api/top-nav-order') {
      const orderFile = path.join(DATA_DIR, 'top_nav_order.json');

      if (req.method === 'GET') {
        if (fs.existsSync(orderFile)) {
          try {
            const order = JSON.parse(fs.readFileSync(orderFile, 'utf8'));
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            return sendJson(200, { order: Array.isArray(order) ? order : [] });
          } catch (e) {
            console.error('[Wiki API] Błąd odczytu top_nav_order.json:', e);
          }
        }
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        return sendJson(200, { order: [] });
      }

      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const rawOrder = Array.isArray(body) ? body : (body && Array.isArray(body.order) ? body.order : null);
        if (!rawOrder) {
          return sendJson(400, { error: 'Oczekiwano tablicy identyfikatorów kafelków w formacie JSON.' });
        }

        const sanitizedOrder = rawOrder
          .map(item => String(item || '').trim().slice(0, 80))
          .filter(Boolean);

        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        atomicWriteFile(orderFile, JSON.stringify(sanitizedOrder, null, 2), 'utf8');

        const navData = generateNavigation();
        console.log(`[Wiki API] Zaktualizowano kolejność kafelków górnego menu (${sanitizedOrder.length} pozycji)`);

        return sendJson(200, {
          success: true,
          order: sanitizedOrder,
          navigation: navData
        });
      }
    }

    if (normPath === '/api/sidebar-order') {
      const orderFile = path.join(DATA_DIR, 'sidebar_order.json');

      const readSidebarOrderMap = () => {
        if (fs.existsSync(orderFile)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(orderFile, 'utf8'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
          } catch (e) {
            console.error('[Wiki API] Błąd odczytu sidebar_order.json:', e);
          }
        }
        return {};
      };

      if (req.method === 'GET') {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        return sendJson(200, { orderMap: readSidebarOrderMap() });
      }

      if (req.method === 'POST') {
        if (!checkMutatingRateLimit(req, res)) return;
        const body = await getBody();
        const parentRelPath = String(body?.parentRelPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').trim();
        const rawOrder = Array.isArray(body?.order) ? body.order : null;
        if (!parentRelPath || parentRelPath.includes('..') || parentRelPath.length > 300 || !rawOrder) {
          return sendJson(400, { error: 'Nieprawidłowe dane kolejności elementów w menu bocznym.' });
        }

        const sanitizedOrder = [];
        const seen = new Set();
        for (const item of rawOrder) {
          const cleanName = String(item || '').trim();
          if (!cleanName || cleanName.includes('/') || cleanName.includes('\\') || cleanName.includes('..') || cleanName.length > 220) {
            continue;
          }
          if (!seen.has(cleanName)) {
            seen.add(cleanName);
            sanitizedOrder.push(cleanName);
          }
        }

        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        const orderMap = readSidebarOrderMap();
        if (sanitizedOrder.length > 0) {
          orderMap[parentRelPath] = sanitizedOrder;
        } else {
          delete orderMap[parentRelPath];
        }
        atomicWriteFile(orderFile, JSON.stringify(orderMap, null, 2), 'utf8');

        const navData = generateNavigation();
        console.log(`[Wiki API] Zaktualizowano kolejność w folderze "${parentRelPath}" (${sanitizedOrder.length} pozycji)`);

        return sendJson(200, {
          success: true,
          parentRelPath,
          order: sanitizedOrder,
          sidebarOrder: orderMap,
          navigation: navData
        });
      }
    }

    if (normPath === '/api/rescan' && (req.method === 'POST' || req.method === 'GET')) {
      console.log('[Wiki API] Ręczne odświeżenie i skanowanie bazy wiedzy...');
      const rescanResult = await rebuildWiki();
      rebuildSearchCache();
      return sendJson(200, { success: true, result: rescanResult });
    }
    if (normPath === '/api/delete-folder' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath } = body;
      if (!relPath || typeof relPath !== 'string') {
        return sendJson(400, { error: 'Brak parametru relPath' });
      }

      const decodedRel = decodeURIComponent(relPath).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const parts = decodedRel.split('/').map(p => p.trim()).filter(Boolean);

      if (parts.length === 0 || parts.some(p => p === '..' || p === '.' || p.includes('\0'))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka katalogu' });
      }

      const targetPath = path.resolve(DOCS_DIR, ...parts);
      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);

      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka poza katalogiem dokumentacji' });
      }

      if (targetPath === docsBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można usunąć katalogu głównego bazy wiedzy' });
      }

      if (targetPath === trashBase || targetPath.startsWith(trashBase + path.sep)) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można usunąć katalogu kosza systemowego' });
      }

      if (!fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Katalog nie istnieje' });
      }

      const stat = fs.statSync(targetPath);
      if (!stat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka nie jest katalogiem' });
      }

      const folderBaseName = path.basename(targetPath);
      const trashFolderName = `${Date.now()}_DIR_${folderBaseName}`;
      const destinationTrashPath = path.join(TRASH_DIR, trashFolderName);

      isApiSaving = true;
      try {
        fs.renameSync(targetPath, destinationTrashPath);
        console.log(`[Wiki API] Przeniesiono cały katalog do kosza (.trash): ${decodedRel} -> ${trashFolderName}`);
        const manifest = getTrashManifest();
        manifest.unshift({
          id: `dir_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          trashFilename: trashFolderName,
          originalRelPath: decodedRel,
          name: folderBaseName,
          type: 'directory',
          deletedAt: new Date().toISOString()
        });
        saveTrashManifest(manifest);
      } catch (renameErr) {
        console.warn(`[Wiki API] renameSync folderu nie powiodło się, próba cpSync i rmSync: ${renameErr.message}`);
        try {
          fs.cpSync(targetPath, destinationTrashPath, { recursive: true });
          fs.rmSync(targetPath, { recursive: true, force: true });
          console.log(`[Wiki API] Skopiowano do kosza i usunięto katalog: ${decodedRel}`);
          const manifest = getTrashManifest();
          manifest.unshift({
            id: `dir_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            trashFilename: trashFolderName,
            originalRelPath: decodedRel,
            name: folderBaseName,
            type: 'directory',
            deletedAt: new Date().toISOString()
          });
          saveTrashManifest(manifest);
        } catch (rmErr) {
          isApiSaving = false;
          console.error('[Wiki API] Błąd podczas usuwania katalogu:', rmErr);
          return sendJson(500, { error: `Błąd uprawnień lub operacji na plikach: ${rmErr.message}` });
        }
      }

      syncSidebarOrderOnChange({ oldRel: decodedRel, isDirectory: true, isDelete: true });
      await rebuildWiki();
      rebuildSearchCache();
      setTimeout(() => { isApiSaving = false; }, 1500);

      return sendJson(200, {
        success: true,
        message: `Katalog ${folderBaseName} został pomyślnie usunięty (zabezpieczony w koszu).`,
        deletedRelPath: decodedRel
      });
    }

    if (normPath === '/api/move-folder' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { sourceRelPath, targetParentRelPath, newFolderName } = body;

      if (!sourceRelPath || typeof sourceRelPath !== 'string') {
        return sendJson(400, { error: 'Wymagany parametr sourceRelPath' });
      }

      const decodedSource = decodeURIComponent(sourceRelPath).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const sourceParts = decodedSource.split('/').map(p => p.trim()).filter(Boolean);

      if (sourceParts.length === 0 || sourceParts.some(p => p === '..' || p === '.' || p.includes('\0') || /[<>:"|?*]/.test(p))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka źródłowa folderu' });
      }

      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);
      const sourcePath = path.resolve(DOCS_DIR, ...sourceParts);

      if (!isPathInsideDocs(sourcePath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka źródłowa poza katalogiem bazy wiedzy' });
      }
      if (sourcePath === docsBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można przenieść katalogu głównego bazy wiedzy' });
      }
      if (sourcePath === trashBase || sourcePath.startsWith(trashBase + path.sep)) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można manipulować koszem systemowym' });
      }
      if (!fs.existsSync(sourcePath)) {
        return sendJson(404, { error: 'Folder źródłowy nie istnieje' });
      }
      const sourceStat = fs.statSync(sourcePath);
      if (!sourceStat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka źródłowa nie jest katalogiem' });
      }

      // Weryfikacja katalogu docelowego nadrzędnego (targetParentRelPath moze byc puste dla korzenia docs/)
      const decodedTargetParent = (targetParentRelPath ? decodeURIComponent(targetParentRelPath) : '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      let targetParentParts = [];
      if (decodedTargetParent.length > 0) {
        targetParentParts = decodedTargetParent.split('/').map(p => p.trim()).filter(Boolean);
        if (targetParentParts.some(p => p === '..' || p === '.' || p.includes('\0') || /[<>:"|?*]/.test(p))) {
          return sendJson(400, { error: 'Nieprawidłowa ścieżka katalogu docelowego' });
        }
      }

      const targetParentPath = path.resolve(DOCS_DIR, ...targetParentParts);
      if (!isPathInsideDocs(targetParentPath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: katalog docelowy poza bazą wiedzy' });
      }
      if (targetParentPath === trashBase || targetParentPath.startsWith(trashBase + path.sep)) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można przenosić do kosza tą metodą' });
      }
      if (!fs.existsSync(targetParentPath) || !fs.statSync(targetParentPath).isDirectory()) {
        return sendJson(404, { error: 'Katalog docelowy nie istnieje' });
      }

      // Nazwa docelowa folderu
      let finalFolderName = (newFolderName && typeof newFolderName === 'string' ? decodeURIComponent(newFolderName) : '').trim();
      finalFolderName = finalFolderName.replace(/[<>:"|?*\x00/\\]/g, '_').trim();
      if (!finalFolderName || finalFolderName === '.' || finalFolderName === '..') {
        finalFolderName = path.basename(sourcePath);
      }

      const targetPath = path.resolve(targetParentPath, finalFolderName);
      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka końcowa folderu' });
      }

      // Blokada cykli / samozagnieżdżenia
      if (targetPath === sourcePath || targetPath.startsWith(sourcePath + path.sep) || targetParentPath === sourcePath || targetParentPath.startsWith(sourcePath + path.sep)) {
        return sendJson(400, { error: 'Niedozwolona operacja: nie można przenieść katalogu do samego siebie ani do jego podkatalogu.' });
      }

      // Blokada braku zmiany
      if (sourcePath === targetPath) {
        return sendJson(400, { error: 'Folder znajduje się już w wybranej lokalizacji z tą samą nazwą.' });
      }

      // Ochrona przed kolizją / nadpisaniem
      if (fs.existsSync(targetPath)) {
        return sendJson(409, { error: 'Katalog o podanej nazwie już istnieje w lokalizacji docelowej.' });
      }

      isApiSaving = true;
      try {
        fs.renameSync(sourcePath, targetPath);
        console.log(`[Wiki API] Przeniesiono folder: ${decodedSource} -> ${path.relative(DOCS_DIR, targetPath)}`);
      } catch (renameErr) {
        console.warn(`[Wiki API] renameSync folderu nie powiodło się, próba cpSync i rmSync: ${renameErr.message}`);
        try {
          fs.cpSync(sourcePath, targetPath, { recursive: true });
          fs.rmSync(sourcePath, { recursive: true, force: true });
          console.log(`[Wiki API] Skopiowano i usunięto źródłowy folder: ${decodedSource}`);
        } catch (copyErr) {
          isApiSaving = false;
          console.error('[Wiki API] Błąd podczas przenoszenia katalogu:', copyErr);
          return sendJson(500, { error: `Błąd operacji na plikach: ${copyErr.message}` });
        }
      }

      const finalRelPath = path.relative(DOCS_DIR, targetPath).replace(/\\/g, '/');
      syncSidebarOrderOnChange({ oldRel: decodedSource, newRel: finalRelPath, isDirectory: true });
      await rebuildWiki();
      rebuildSearchCache();
      setTimeout(() => { isApiSaving = false; }, 1500);

      return sendJson(200, {
        success: true,
        message: `Folder "${finalFolderName}" został pomyślnie przeniesiony.`,
        relPath: finalRelPath
      });
    }

    // Zmiana nazwy folderu / działu [dodane: bezpieczna edycja nazwy katalogu]
    if (normPath === '/api/rename-folder' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { sourceRelPath, newFolderName } = body;

      if (!sourceRelPath || typeof sourceRelPath !== 'string') {
        return sendJson(400, { error: 'Wymagany parametr sourceRelPath' });
      }

      const decodedSource = decodeURIComponent(sourceRelPath).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const sourceParts = decodedSource.split('/').map(p => p.trim()).filter(Boolean);

      if (sourceParts.length === 0 || sourceParts.some(p => p === '..' || p === '.' || p.includes('\0') || /[<>:"|?*]/.test(p))) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka źródłowa folderu' });
      }

      const docsBase = path.resolve(DOCS_DIR);
      const trashBase = path.resolve(TRASH_DIR);
      const sourcePath = path.resolve(DOCS_DIR, ...sourceParts);

      if (!isPathInsideDocs(sourcePath, docsBase)) {
        return sendJson(403, { error: 'Dostęp zablokowany: ścieżka źródłowa poza katalogiem bazy wiedzy' });
      }
      if (sourcePath === docsBase) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można zmienić nazwy katalogu głównego bazy wiedzy' });
      }
      if (sourcePath === trashBase || sourcePath.startsWith(trashBase + path.sep)) {
        return sendJson(403, { error: 'Niedozwolona operacja: nie można modyfikować kosza systemowego' });
      }
      if (!fs.existsSync(sourcePath)) {
        return sendJson(404, { error: 'Folder źródłowy nie istnieje' });
      }
      const sourceStat = fs.statSync(sourcePath);
      if (!sourceStat.isDirectory()) {
        return sendJson(400, { error: 'Wskazana ścieżka źródłowa nie jest katalogiem' });
      }

      let cleanNewName = (newFolderName && typeof newFolderName === 'string' ? decodeURIComponent(newFolderName) : '').trim();
      cleanNewName = cleanNewName.replace(/[<>:"|?*\x00/\\]/g, '_').trim().replace(/\s+/g, '_');

      if (!cleanNewName || cleanNewName === '.' || cleanNewName === '..') {
        return sendJson(400, { error: 'Nowa nazwa folderu nie może być pusta ani zawierać znaków specjalnych' });
      }

      const parentDir = path.dirname(sourcePath);
      const targetPath = path.resolve(parentDir, cleanNewName);

      if (!isPathInsideDocs(targetPath, docsBase)) {
        return sendJson(403, { error: 'Nieprawidłowa ścieżka docelowa' });
      }

      if (sourcePath === targetPath) {
        return sendJson(400, { error: 'Folder posiada już podaną nazwę' });
      }

      if (fs.existsSync(targetPath)) {
        return sendJson(409, { error: 'Katalog o podanej nazwie już istnieje w tej lokalizacji' });
      }

      isApiSaving = true;
      try {
        fs.renameSync(sourcePath, targetPath);
        console.log(`[Wiki API] Zmieniono nazwę folderu: ${decodedSource} -> ${cleanNewName}`);
      } catch (renameErr) {
        console.warn(`[Wiki API] renameSync folderu nie powiodło się, próba cpSync i rmSync: ${renameErr.message}`);
        try {
          fs.cpSync(sourcePath, targetPath, { recursive: true });
          fs.rmSync(sourcePath, { recursive: true, force: true });
          console.log(`[Wiki API] Skopiowano i usunięto źródłowy folder: ${decodedSource}`);
        } catch (copyErr) {
          isApiSaving = false;
          console.error('[Wiki API] Błąd podczas zmiany nazwy katalogu:', copyErr);
          return sendJson(500, { error: `Błąd operacji na plikach: ${copyErr.message}` });
        }
      }

      const finalRelPath = path.relative(DOCS_DIR, targetPath).replace(/\\/g, '/');
      syncSidebarOrderOnChange({ oldRel: decodedSource, newRel: finalRelPath, isDirectory: true });
      try {
        await rebuildWiki();
        rebuildSearchCache();
      } catch (buildErr) {
        console.error('[Wiki API] Błąd rekompilacji po zmianie nazwy folderu:', buildErr);
      } finally {
        setTimeout(() => { isApiSaving = false; }, 1500);
      }

      return sendJson(200, {
        success: true,
        message: `Nazwa katalogu została pomyślnie zmieniona na "${cleanNewName}".`,
        oldRelPath: decodedSource,
        newRelPath: finalRelPath
      });
    }
  return false;
}
