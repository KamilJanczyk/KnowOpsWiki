import fs from 'node:fs';
import path from 'node:path';
import { DOCS_DIR, TRASH_DIR, STATUSES_FILE } from '../core/config.mjs';
import { isPathInsideDocs, atomicWriteFile, checkMutatingRateLimit } from '../core/security.mjs';
import { renderMarkdownServer } from '../core/markdown.mjs';
import { rebuildWiki, rebuildSearchCache, getSearchCache, syncSidebarOrderOnChange, setApiSaving } from '../core/wiki_state.mjs';
import { getArticleStatuses, saveArticleStatuses, archiveDocumentVersion, listDocumentVersions, getDocumentVersionContent, getTrashManifest, saveTrashManifest } from '../services/storage_service.mjs';
import { extractMarkdownStatus } from '../../build_navigation.mjs';
import { extractFirstH1, computeTargetFilename } from '../../scripts/sync_markdown_filenames.mjs';

export async function handlePageRoutes(ctx) {
  const { req, res, reqUrl, normPath, sendJson, getBody } = ctx;
  const searchCache = getSearchCache();
    if (normPath === '/api/search' && req.method === 'GET') {
      const query = reqUrl.searchParams.get('q') || '';
      if (!query.trim()) {
        return sendJson(200, { results: [] });
      }

      const results = [];
      const searchTokens = query.toLowerCase().split(/\s+/).filter(Boolean);

      searchCache.forEach(item => {
        const titleLower = item.title.toLowerCase();
        const allTokensMatch = searchTokens.every(token => {
          if (token.startsWith('#')) {
            const cleanTag = token.slice(1).toLowerCase();
            return item.tags && item.tags.some(t => t.toLowerCase() === cleanTag);
          }
          return item.contentLower.includes(token) || 
                 titleLower.includes(token) || 
                 (item.tags && item.tags.some(t => t.toLowerCase().includes(token)));
        });

        if (allTokensMatch) {
          let snippet = '';
          const firstToken = searchTokens[0] || '';
          const idx = item.contentLower.indexOf(firstToken);
          if (idx !== -1) {
            const start = Math.max(0, idx - 40);
            const end = Math.min(item.content.length, idx + firstToken.length + 80);
            snippet = item.content.substring(start, end).replace(/\r?\n/g, ' ');
          } else {
            snippet = item.content.substring(0, 120).replace(/\r?\n/g, ' ');
          }

          results.push({
            relPath: item.relPath,
            title: item.title,
            snippet: snippet.trim(),
            tags: item.tags || []
          });
        }
      });

      return sendJson(200, { results });
    }

    if (normPath === '/api/get-page' && req.method === 'GET') {
      const relPath = reqUrl.searchParams.get('relPath');
      if (!relPath) return sendJson(400, { error: 'Brak parametru relPath' });

      const targetPath = path.resolve(DOCS_DIR, relPath);
      if (!isPathInsideDocs(targetPath) || !fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Plik nie istnieje' });
      }

      const stat = fs.statSync(targetPath);
      const content = fs.readFileSync(targetPath, 'utf8');
      const renderedHtml = renderMarkdownServer(content);
      const normRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const statuses = getArticleStatuses();
      const status = statuses[normRel] || extractMarkdownStatus(targetPath);
      return sendJson(200, { relPath, content, renderedHtml, mtime: stat.mtime.toISOString(), status });
    }

    if (normPath === '/api/render-markdown' && req.method === 'POST') {
      const body = await getBody();
      const markdown = typeof body.markdown === 'string' ? body.markdown : '';
      const html = renderMarkdownServer(markdown);
      return sendJson(200, { success: true, html });
    }
    if (normPath === '/api/delete-page' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath } = body;
      if (!relPath) return sendJson(400, { error: 'Brak parametru relPath' });

      const targetPath = path.resolve(DOCS_DIR, relPath);
      if (!isPathInsideDocs(targetPath) || !fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Plik nie istnieje' });
      }

      // Bezpieczny kosz (Obsidian-style trash bin) - zachowaj plik w .trash przed usunięciem
      try {
        const trashFilename = `${Date.now()}_${path.basename(targetPath)}`;
        const trashPath = path.join(TRASH_DIR, trashFilename);
        fs.renameSync(targetPath, trashPath);
        console.log(`[Wiki API] Przeniesiono plik do kosza (.trash): ${trashFilename}`);

        const manifest = getTrashManifest();
        manifest.unshift({
          id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          trashFilename,
          originalRelPath: relPath.replace(/\\/g, '/'),
          name: path.basename(targetPath),
          type: 'file',
          deletedAt: new Date().toISOString()
        });
        saveTrashManifest(manifest);
      } catch (err) {
        fs.unlinkSync(targetPath);
        console.log(`[Wiki API] Usunięto plik (bezpośrednio): ${relPath}`);
      }

      const parentDir = path.dirname(targetPath);
      if (parentDir !== DOCS_DIR && fs.existsSync(parentDir)) {
        const remaining = fs.readdirSync(parentDir);
        if (remaining.length === 0) {
          try { fs.rmdirSync(parentDir); } catch (e) {}
          console.log(`[Wiki API] Usunięto pusty podkatalog: ${parentDir}`);
        }
      }

      try {
        const normRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
        const statuses = getArticleStatuses();
        if (statuses[normRel]) {
          delete statuses[normRel];
          saveArticleStatuses(statuses);
        }
        syncSidebarOrderOnChange({ oldRel: normRel, isDirectory: false, isDelete: true });
      } catch (e) {}

      await rebuildWiki();
      rebuildSearchCache();
      return sendJson(200, { success: true, message: 'Artykuł został usunięty.' });
    }
    if (normPath === '/api/rename-file' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { oldPath, newName } = body;

      if (!oldPath || !newName) {
        return sendJson(400, { error: 'Wymagane parametry: oldPath i newName' });
      }

      let decodedOld = decodeURIComponent(oldPath).replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      let sanitizedOld = decodedOld.replace(/[<>:"|?*\x00]/g, '_');
      const sourcePath = path.resolve(DOCS_DIR, sanitizedOld);

      if (!isPathInsideDocs(sourcePath) || !fs.existsSync(sourcePath)) {
        return sendJson(404, { error: 'Plik źródłowy nie istnieje' });
      }

      const dirName = path.dirname(sanitizedOld);
      let cleanNewName = newName.trim().replace(/[<>:"|?*\x00]/g, '_').replace(/\s+/g, '_');
      if (cleanNewName === '..' || cleanNewName === '.') cleanNewName = 'file.md';
      if (!cleanNewName.endsWith('.md')) cleanNewName += '.md';

      const newRelPath = dirName === '.' ? cleanNewName : `${dirName}/${cleanNewName}`;
      const targetPath = path.resolve(DOCS_DIR, newRelPath);

      if (!isPathInsideDocs(targetPath)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka docelowa' });
      }

      if (sourcePath !== targetPath && fs.existsSync(targetPath)) {
        return sendJson(409, { error: 'Plik o podanej nazwie już istnieje w katalogu docelowym' });
      }

      setApiSaving(true);
      fs.renameSync(sourcePath, targetPath);
      console.log(`[Wiki API] Zmieniono nazwę pliku: ${sanitizedOld} -> ${newRelPath}`);

      // Przeniesienie powiązanej historii wersji (jeśli istnieje)
      try {
        const oldHistoryDir = path.resolve(HISTORY_DIR, sanitizedOld);
        const newHistoryDir = path.resolve(HISTORY_DIR, newRelPath);
        if (fs.existsSync(oldHistoryDir)) {
          const newHistoryParent = path.dirname(newHistoryDir);
          if (!fs.existsSync(newHistoryParent)) fs.mkdirSync(newHistoryParent, { recursive: true });
          fs.renameSync(oldHistoryDir, newHistoryDir);
        }
      } catch (hRenameErr) {
        console.warn('[Wiki History Rename]', hRenameErr.message);
      }

      try {
        const statuses = getArticleStatuses();
        if (statuses[sanitizedOld]) {
          statuses[newRelPath] = statuses[sanitizedOld];
          delete statuses[sanitizedOld];
          saveArticleStatuses(statuses);
        }
      } catch (e) {}
      syncSidebarOrderOnChange({ oldRel: sanitizedOld, newRel: newRelPath, isDirectory: false });

      rebuildWiki().then(() => {
        rebuildSearchCache();
        setApiSaving(false);
      }).catch(e => {
        console.error('[Wiki API Rename Error]', e);
        setApiSaving(false);
      });

      return sendJson(200, {
        success: true,
        message: 'Nazwa pliku została zmieniona.',
        oldPath: sanitizedOld,
        newPath: newRelPath
      });
    }

    if (normPath === '/api/set-article-status' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath, status } = body;

      if (!relPath || !status) {
        return sendJson(400, { error: 'Wymagane parametry: relPath i status' });
      }

      const validStatuses = ['tested', 'partial', 'untested'];
      const normStatus = String(status).trim().toLowerCase();
      if (!validStatuses.includes(normStatus)) {
        return sendJson(400, { error: 'Nieprawidłowy status. Dopuszczalne: tested, partial, untested' });
      }

      let decodedPath = decodeURIComponent(relPath).replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      let sanitizedRelPath = decodedPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const targetPath = path.resolve(DOCS_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(targetPath) || !fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Plik nie istnieje' });
      }

      try {
        const statuses = getArticleStatuses();
        if (normStatus === 'untested') {
          delete statuses[sanitizedRelPath];
        } else {
          statuses[sanitizedRelPath] = normStatus;
        }
        saveArticleStatuses(statuses);

        // Jeśli plik posiada jeszcze stary nagłówek frontmatter ze statusem, oczyść go z pliku
        try {
          const content = fs.readFileSync(targetPath, 'utf8');
          if (content.startsWith('---')) {
            const secondDash = content.indexOf('---', 3);
            if (secondDash !== -1) {
              let fm = content.substring(3, secondDash);
              const rest = content.substring(secondDash + 3);
              if (/status:\s*[a-zA-Z_-]+/i.test(fm)) {
                fm = fm.replace(/status:\s*[a-zA-Z_-]+\r?\n?/gi, '').trim();
                const cleanContent = fm ? `--- \n${fm}\n---${rest}` : rest.replace(/^(\r?\n)+/, '');
                fs.writeFileSync(targetPath, cleanContent, 'utf8');
              }
            }
          }
        } catch (cleanErr) {}

        // Odświeżenie nawigacji
        try {
          generateNavigation();
        } catch (e) {
          console.warn('[Wiki API] Błąd regeneracji nawigacji:', e);
        }

        return sendJson(200, {
          success: true,
          message: 'Status artykułu został pomyślnie zaktualizowany w rejestrze metadanych.',
          relPath: sanitizedRelPath,
          status: normStatus
        });
      } catch (err) {
        return sendJson(500, { error: 'Błąd podczas zapisu statusu: ' + err.message });
      }
    }

    if (normPath === '/api/save-page' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath, content, skipH1Rename } = body;

      if (!relPath || typeof content !== 'string') {
        return sendJson(400, { error: 'Wymagane parametry: relPath i content' });
      }

      let decodedPath = decodeURIComponent(relPath);
      let sanitizedRelPath = decodedPath.replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      sanitizedRelPath = sanitizedRelPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const targetPath = path.resolve(DOCS_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(targetPath)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku' });
      }

      const targetDir = path.dirname(targetPath);
      if (!fs.existsSync(targetDir)) {
        try {
          fs.mkdirSync(targetDir, { recursive: true });
        } catch (err) {
          if (err.code === 'EACCES') {
            console.error('[Wiki API] EACCES: sudo chown -R 1000:1000 docs data public/images && sudo chmod -R 775 docs data public/images');
            return sendJson(500, { error: 'Błąd uprawnień zapisu pliku. Sprawdź uprawnienia katalogów na serwerze.' });
          }
          throw err;
        }
      }

      // Archiwizacja dotychczasowej wersji przed nadpisaniem (lokalne wersjonowanie do 10 wersji)
      if (fs.existsSync(targetPath)) {
        try {
          const oldContent = fs.readFileSync(targetPath, 'utf8');
          if (oldContent !== content) {
            archiveDocumentVersion(sanitizedRelPath, oldContent);
          }
        } catch (histErr) {
          console.error('[Wiki API History]', histErr.message);
        }
      }

      setApiSaving(true);
      try {
        atomicWriteFile(targetPath, content, 'utf8');
      } catch (err) {
        setApiSaving(false);
        if (err.code === 'EACCES') {
          console.error('[Wiki API] EACCES writeFile: sudo chown -R 1000:1000 docs data public/images && sudo chmod -R 775 docs data public/images');
          return sendJson(500, { error: 'Błąd uprawnień zapisu pliku. Sprawdź uprawnienia katalogów na serwerze.' });
        }
        throw err;
      }
      console.log(`[Wiki API] Zapisano plik: ${sanitizedRelPath}`);

      if (!skipH1Rename) {
        try {
          const h1Title = extractFirstH1(content);
          if (h1Title) {
            const currentBase = path.basename(targetPath);
            const targetBase = computeTargetFilename(currentBase, h1Title);
            if (targetBase && targetBase.toLowerCase() !== currentBase.toLowerCase()) {
              const renamedFullPath = path.join(path.dirname(targetPath), targetBase);
              if (isPathInsideDocs(renamedFullPath) && !fs.existsSync(renamedFullPath)) {
                fs.renameSync(targetPath, renamedFullPath);
                const newRelPath = path.relative(DOCS_DIR, renamedFullPath).replace(/\\/g, '/');
                console.log(`[Wiki API] Zsynchronizowano nazwę pliku z H1: ${sanitizedRelPath} -> ${newRelPath}`);
                sanitizedRelPath = newRelPath;
              }
            }
          }
        } catch (renameErr) {
          console.warn('[Wiki API H1 Rename Warning]', renameErr.message);
        }
      }

      try {
        await rebuildWiki();
        rebuildSearchCache();
      } catch (err) {
        console.error('[Wiki API Rebuild Error]', err);
      } finally {
        setApiSaving(false);
      }

      return sendJson(200, {
        success: true,
        message: 'Strona została pomyślnie zapisana.',
        relPath: sanitizedRelPath,
        url: sanitizedRelPath.replace(/\.md$/, '.html')
      });
    }

    if (normPath === '/api/document-history' && req.method === 'GET') {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const rawRelPath = urlObj.searchParams.get('relPath');
      if (!rawRelPath) {
        return sendJson(400, { error: 'Wymagany parametr relPath' });
      }

      let decodedPath = decodeURIComponent(rawRelPath);
      let sanitizedRelPath = decodedPath.replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      sanitizedRelPath = sanitizedRelPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const docHistoryDir = path.resolve(HISTORY_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(docHistoryDir, HISTORY_DIR)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku' });
      }

      if (!fs.existsSync(docHistoryDir)) {
        return sendJson(200, { success: true, relPath: sanitizedRelPath, maxVersions: MAX_DOCUMENT_VERSIONS, versions: [] });
      }

      try {
        const files = fs.readdirSync(docHistoryDir)
          .filter(f => /^version_\d+\.md$/.test(f));

        const versions = [];
        for (const f of files) {
          const filePath = path.join(docHistoryDir, f);
          const stat = fs.statSync(filePath);
          const tsMatch = f.match(/^version_(\d+)\.md$/);
          const timestamp = tsMatch ? parseInt(tsMatch[1], 10) : stat.mtimeMs;
          const dateObj = new Date(timestamp);
          versions.push({
            id: f,
            timestamp,
            date: dateObj.toISOString(),
            formattedDate: dateObj.toLocaleString('pl-PL'),
            size: stat.size
          });
        }

        versions.sort((a, b) => b.timestamp - a.timestamp);

        return sendJson(200, {
          success: true,
          relPath: sanitizedRelPath,
          maxVersions: MAX_DOCUMENT_VERSIONS,
          versions
        });
      } catch (err) {
        return sendJson(500, { error: 'Błąd odczytu historii dokumentu: ' + err.message });
      }
    }

    if (normPath === '/api/document-version' && req.method === 'GET') {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const rawRelPath = urlObj.searchParams.get('relPath');
      const versionId = urlObj.searchParams.get('versionId');

      if (!rawRelPath || !versionId) {
        return sendJson(400, { error: 'Wymagane parametry relPath i versionId' });
      }

      if (!/^version_\d+\.md$/.test(versionId)) {
        return sendJson(400, { error: 'Nieprawidłowy identyfikator wersji' });
      }

      let decodedPath = decodeURIComponent(rawRelPath);
      let sanitizedRelPath = decodedPath.replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      sanitizedRelPath = sanitizedRelPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const docHistoryDir = path.resolve(HISTORY_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(docHistoryDir, HISTORY_DIR)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku' });
      }

      const versionFilePath = path.resolve(docHistoryDir, versionId);
      if (!isPathInsideDocs(versionFilePath, docHistoryDir) || !fs.existsSync(versionFilePath)) {
        return sendJson(404, { error: 'Wskazana wersja archiwalna nie istnieje' });
      }

      try {
        const content = fs.readFileSync(versionFilePath, 'utf8');
        const stat = fs.statSync(versionFilePath);
        const tsMatch = versionId.match(/^version_(\d+)\.md$/);
        const timestamp = tsMatch ? parseInt(tsMatch[1], 10) : stat.mtimeMs;

        return sendJson(200, {
          success: true,
          relPath: sanitizedRelPath,
          versionId,
          timestamp,
          formattedDate: new Date(timestamp).toLocaleString('pl-PL'),
          size: stat.size,
          content
        });
      } catch (err) {
        return sendJson(500, { error: 'Błąd odczytu wersji archiwalnej: ' + err.message });
      }
    }

    if (normPath === '/api/document-restore' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { relPath, versionId } = body;

      if (!relPath || !versionId) {
        return sendJson(400, { error: 'Wymagane parametry: relPath i versionId' });
      }

      if (!/^version_\d+\.md$/.test(versionId)) {
        return sendJson(400, { error: 'Nieprawidłowy identyfikator wersji' });
      }

      let decodedPath = decodeURIComponent(relPath);
      let sanitizedRelPath = decodedPath.replace(/^[\/\\]+/, '').replace(/\\/g, '/');
      sanitizedRelPath = sanitizedRelPath.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedRelPath = sanitizedRelPath.split('/').map(part => part === '..' ? '__' : part).join('/');
      if (!sanitizedRelPath.endsWith('.md')) sanitizedRelPath += '.md';

      const docHistoryDir = path.resolve(HISTORY_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(docHistoryDir, HISTORY_DIR)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku' });
      }

      const versionFilePath = path.resolve(docHistoryDir, versionId);
      if (!isPathInsideDocs(versionFilePath, docHistoryDir) || !fs.existsSync(versionFilePath)) {
        return sendJson(404, { error: 'Wskazana wersja archiwalna nie istnieje' });
      }

      const targetPath = path.resolve(DOCS_DIR, sanitizedRelPath);
      if (!isPathInsideDocs(targetPath)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka pliku docelowego' });
      }

      try {
        const restoredContent = fs.readFileSync(versionFilePath, 'utf8');

        // Archiwizuj bieżący stan przed przywróceniem
        if (fs.existsSync(targetPath)) {
          const currentContent = fs.readFileSync(targetPath, 'utf8');
          if (currentContent !== restoredContent) {
            archiveDocumentVersion(sanitizedRelPath, currentContent);
          }
        }

        setApiSaving(true);
        atomicWriteFile(targetPath, restoredContent, 'utf8');
        try {
          await rebuildWiki();
          rebuildSearchCache();
        } finally {
          setApiSaving(false);
        }

        return sendJson(200, {
          success: true,
          message: 'Pomyślnie przywrócono wybraną wersję dokumentu.',
          relPath: sanitizedRelPath,
          content: restoredContent
        });
      } catch (err) {
        setApiSaving(false);
        return sendJson(500, { error: 'Błąd przywracania wersji: ' + err.message });
      }
    }

    if (normPath === '/api/move-page' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { sourceRelPath, targetCategoryRel, targetFilename } = body;

      if (!sourceRelPath || !targetCategoryRel || !targetFilename) {
        return sendJson(400, { error: 'Wymagane parametry: sourceRelPath, targetCategoryRel i targetFilename' });
      }

      const decodedSource = decodeURIComponent(sourceRelPath);
      const sourcePath = path.resolve(DOCS_DIR, decodedSource);
      if (!isPathInsideDocs(sourcePath) || !fs.existsSync(sourcePath)) {
        return sendJson(404, { error: 'Plik źródłowy nie istnieje lub ścieżka jest nieprawidłowa' });
      }

      const decodedTargetCat = decodeURIComponent(targetCategoryRel);
      const decodedTargetFile = decodeURIComponent(targetFilename);

      let sanitizedFile = decodedTargetFile.trim().replace(/[<>:"|?*\x00]/g, '_');
      if (sanitizedFile === '..' || sanitizedFile === '.') sanitizedFile = 'file.md';
      if (!sanitizedFile.endsWith('.md')) sanitizedFile += '.md';

      let sanitizedCat = decodedTargetCat.replace(/\\/g, '/');
      sanitizedCat = sanitizedCat.replace(/[<>:"|?*\x00]/g, '_');
      sanitizedCat = sanitizedCat.split('/').map(part => part === '..' ? '__' : part).join('/');

      const targetPath = path.resolve(DOCS_DIR, sanitizedCat, sanitizedFile);
      if (!isPathInsideDocs(targetPath)) {
        return sendJson(400, { error: 'Nieprawidłowa ścieżka docelowa' });
      }

      if (sourcePath !== targetPath && fs.existsSync(targetPath)) {
        return sendJson(409, { error: 'Plik o podanej nazwie już istnieje w docelowej lokalizacji' });
      }

      const targetDir = path.dirname(targetPath);
      if (!fs.existsSync(targetDir)) {
        try {
          fs.mkdirSync(targetDir, { recursive: true });
        } catch (err) {
          if (err.code === 'EACCES') {
            console.error('[Wiki API] EACCES move-page: sudo chown -R 1000:1000 docs data public/images && sudo chmod -R 775 docs data public/images');
            return sendJson(500, { error: 'Błąd uprawnień zapisu pliku. Sprawdź uprawnienia katalogów na serwerze.' });
          }
          throw err;
        }
      }

      setApiSaving(true);
      fs.renameSync(sourcePath, targetPath);
      console.log(`[Wiki API] Przeniesiono plik z: ${sourceRelPath} do: ${path.relative(DOCS_DIR, targetPath)}`);

      const sourceDir = path.dirname(sourcePath);
      if (sourceDir !== DOCS_DIR && fs.existsSync(sourceDir)) {
        const remaining = fs.readdirSync(sourceDir);
        if (remaining.length === 0) {
          try {
            fs.rmdirSync(sourceDir);
            console.log(`[Wiki API] Usunięto pusty podkatalog źródłowy: ${sourceDir}`);
          } catch (e) {
            console.warn('Nie udało się usunąć pustego katalogu:', e.message);
          }
        }
      }

      const finalRelPath = path.relative(DOCS_DIR, targetPath).replace(/\\/g, '/');
      syncSidebarOrderOnChange({ oldRel: sourceRelPath, newRel: finalRelPath, isDirectory: false });

      const buildResult = await rebuildWiki();
      rebuildSearchCache();
      setTimeout(() => { setApiSaving(false); }, 1500);

      return sendJson(200, {
        success: true,
        message: 'Artykuł został pomyślnie przeniesiony.',
        relPath: finalRelPath
      });
    }

  return false;
}
