import fs from 'node:fs';
import path from 'node:path';
import { DOCS_DIR, TRASH_DIR, IMAGES_DIR, GIFS_DIR } from '../core/config.mjs';
import { isPathInsideDocs, atomicWriteFile, checkMutatingRateLimit, validateExternalHttpUrl } from '../core/security.mjs';
import { convertHtmlToMarkdown } from '../core/markdown.mjs';
import { rebuildWiki, rebuildSearchCache } from '../core/wiki_state.mjs';
import { getOrphanedImagesList } from '../services/storage_service.mjs';

export async function handleImportMediaRoutes(ctx) {
  const { req, res, reqUrl, normPath, sendJson, getBody } = ctx;
    if (normPath === '/api/upload-image' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { filename, base64Data } = body;

      if (!filename || !base64Data) {
        return sendJson(400, { error: 'Wymagane parametry: filename i base64Data' });
      }

      const allowedExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
      const ext = (path.extname(filename) || '.png').toLowerCase();
      if (!allowedExts.includes(ext)) {
        return sendJson(400, { error: 'Niedozwolone rozszerzenie pliku obrazu. Dozwolone: png, jpg, jpeg, gif, webp' });
      }

      const pureBase64 = base64Data.replace(/^data:image\/[^;]+;base64,/, '').replace(/\s/g, '');
      const imageBuffer = Buffer.from(pureBase64, 'base64');

      if (imageBuffer.length > 5 * 1024 * 1024) {
        return sendJson(400, { error: 'Rozmiar pliku przekracza dopuszczalny limit 5MB' });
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

      const isGifFile = (ext === '.gif');
      const targetDir = isGifFile ? GIFS_DIR : IMAGES_DIR;
      const targetUrlPrefix = isGifFile ? '/public/gifs' : '/public/images';

      if (!fs.existsSync(targetDir)) {
        try {
          fs.mkdirSync(targetDir, { recursive: true });
        } catch (e) {}
      }

      const cleanName = path.basename(filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      const uniqueFilename = `${Date.now()}_${cleanName}${ext}`;
      const targetDocsPath = path.join(targetDir, uniqueFilename);

      try {
        fs.writeFileSync(targetDocsPath, imageBuffer);
      } catch (err) {
        if (err.code === 'EACCES') {
          console.error(`[Wiki API] EACCES upload: sudo chown -R 1000:1000 ${isGifFile ? 'public/gifs' : 'public/images'} && sudo chmod -R 775 ${isGifFile ? 'public/gifs' : 'public/images'}`);
          return sendJson(500, { error: 'Błąd uprawnień zapisu pliku. Sprawdź uprawnienia katalogu na serwerze.' });
        }
        console.error('[Wiki API] Błąd zapisu obrazu:', err);
        return sendJson(500, { error: 'Błąd zapisu pliku obrazu na serwerze.' });
      }

      console.log(`[Wiki API] Przesłano ${isGifFile ? 'GIF' : 'obrazek'}: ${uniqueFilename}`);

      const publicUrl = `${targetUrlPrefix}/${uniqueFilename}`;
      const markdownSnippet = `![${cleanName}](${publicUrl})`;

      return sendJson(200, {
        success: true,
        filename: uniqueFilename,
        url: publicUrl,
        imageUrl: publicUrl,
        markdown: markdownSnippet,
        isGif: isGifFile
      });
    }

    if (normPath === '/api/fetch-remote-media' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { url, customName } = body;

      if (!url || typeof url !== 'string') {
        return sendJson(400, { error: 'Wymagany parametr: url' });
      }

      const urlCheck = validateExternalHttpUrl(url);
      if (!urlCheck.ok) {
        return sendJson(400, { error: urlCheck.error });
      }
      const parsedUrl = urlCheck.parsed;

      try {
        const fetchRes = await fetch(parsedUrl.href, {
          redirect: 'error',
          headers: {
            'User-Agent': 'KnowOpsWiki-MediaDownloader/1.0 (compatible; internal doc engine)'
          },
          signal: AbortSignal.timeout(20000)
        });

        if (!fetchRes.ok) {
          return sendJson(400, { error: `Zdalny serwer zwrócił błąd HTTP ${fetchRes.status}: ${fetchRes.statusText}` });
        }

        const arrayBuffer = await fetchRes.arrayBuffer();
        const imageBuffer = Buffer.from(arrayBuffer);

        if (imageBuffer.length > 10 * 1024 * 1024) {
          return sendJson(400, { error: 'Pobrany plik przekracza dopuszczalny limit wielkości 10 MB.' });
        }

        const isPng = imageBuffer.length >= 8 && imageBuffer[0] === 0x89 && imageBuffer[1] === 0x50 && imageBuffer[2] === 0x4e && imageBuffer[3] === 0x47;
        const isJpg = imageBuffer.length >= 3 && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff;
        const isGif = imageBuffer.length >= 6 && imageBuffer[0] === 0x47 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x38;
        const isWebp = imageBuffer.length >= 12 && imageBuffer[0] === 0x52 && imageBuffer[1] === 0x49 && imageBuffer[2] === 0x46 && imageBuffer[3] === 0x46 && imageBuffer[8] === 0x57 && imageBuffer[9] === 0x45 && imageBuffer[10] === 0x42 && imageBuffer[11] === 0x50;

        let detectedExt = '';
        if (isGif) detectedExt = '.gif';
        else if (isPng) detectedExt = '.png';
        else if (isJpg) detectedExt = '.jpg';
        else if (isWebp) detectedExt = '.webp';
        else {
          return sendJson(400, { error: 'Pobrany zasób nie jest prawidłowym plikiem graficznym (niezgodna sygnatura binarna).' });
        }

        const isGifFile = (detectedExt === '.gif');
        const targetDir = isGifFile ? GIFS_DIR : IMAGES_DIR;
        const targetUrlPrefix = isGifFile ? '/public/gifs' : '/public/images';

        if (!fs.existsSync(targetDir)) {
          try {
            fs.mkdirSync(targetDir, { recursive: true });
          } catch (e) {}
        }

        let baseName = (customName && customName.trim()) || path.basename(parsedUrl.pathname, path.extname(parsedUrl.pathname)) || 'media';
        baseName = baseName.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 50);
        if (!baseName) baseName = 'downloaded_media';

        const uniqueFilename = `${Date.now()}_${baseName}${detectedExt}`;
        const targetPath = path.join(targetDir, uniqueFilename);

        fs.writeFileSync(targetPath, imageBuffer);

        const publicUrl = `${targetUrlPrefix}/${uniqueFilename}`;
        const markdownSnippet = `![${baseName}](${publicUrl})`;

        console.log(`[Wiki API] Pobrano i zapisano zdalny plik ${isGifFile ? 'GIF' : 'obraz'}: ${uniqueFilename} z ${parsedUrl.href}`);

        return sendJson(200, {
          success: true,
          filename: uniqueFilename,
          url: publicUrl,
          imageUrl: publicUrl,
          markdown: markdownSnippet,
          isGif: isGifFile,
          size: imageBuffer.length
        });
      } catch (err) {
        console.error('[Wiki API] Błąd pobierania zdalnego pliku:', err);
        return sendJson(500, { error: `Błąd podczas pobierania zdalnego pliku: ${err.message}` });
      }
    }

    const importSingleFileToDocs = (categoryRel, filename, content) => {
      let sanitizedFilename = String(filename || '').trim().replace(/\\/g, '/');
      sanitizedFilename = sanitizedFilename.replace(/[<>:"|?*\x00]/g, '_');
      const parts = sanitizedFilename.split('/').map(p => p.trim() === '..' ? '__' : p.trim()).filter(Boolean);
      const cleanFilename = parts.join('/');
      if (!cleanFilename) {
        throw Object.assign(new Error('Nieprawidłowa nazwa pliku.'), { statusCode: 400 });
      }

      const lower = cleanFilename.toLowerCase();
      const isHtml = lower.endsWith('.html') || lower.endsWith('.htm');
      const isTxt = lower.endsWith('.txt');

      let targetFilename = cleanFilename;
      if (isHtml) {
        targetFilename = cleanFilename.replace(/\.html?$/i, '') + '.md';
      } else if (isTxt) {
        targetFilename = cleanFilename.replace(/\.txt$/i, '') + '.md';
      } else if (!lower.endsWith('.md')) {
        targetFilename += '.md';
      }

      const fullFilePath = path.resolve(DOCS_DIR, String(categoryRel || ''), targetFilename);
      if (!isPathInsideDocs(fullFilePath) || isPathInsideDocs(fullFilePath, TRASH_DIR)) {
        throw Object.assign(new Error('Dostęp zabroniony: Zapis poza katalogiem docs'), { statusCode: 403 });
      }

      const targetDir = path.dirname(fullFilePath);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      const finalContent = isHtml ? convertHtmlToMarkdown(content) : content;
      atomicWriteFile(fullFilePath, finalContent, 'utf8');
      console.log(`[Wiki API] Zaimportowano plik: ${fullFilePath}`);
      return path.relative(DOCS_DIR, fullFilePath).replace(/\\/g, '/');
    };

    if (normPath === '/api/import-file' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { categoryRel, filename, content } = body;

      if (!categoryRel || !filename || content === undefined) {
        return sendJson(400, { error: 'Wymagane parametry: categoryRel, filename i content' });
      }

      try {
        const relPath = importSingleFileToDocs(categoryRel, filename, content);
        await rebuildWiki();
        try { rebuildSearchCache(); } catch (e) { console.error(e); }
        return sendJson(200, {
          success: true,
          message: 'Plik został pomyślnie zaimportowany.',
          relPath
        });
      } catch (err) {
        return sendJson(err.statusCode || 500, { error: err.message || 'Błąd importu pliku' });
      }
    }

    if (normPath === '/api/import-batch' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { categoryRel, files } = body;

      if (!categoryRel || !Array.isArray(files) || files.length === 0) {
        return sendJson(400, { error: 'Wymagane parametry: categoryRel oraz niepusta tablica files' });
      }
      if (files.length > 500) {
        return sendJson(400, { error: 'Jednorazowo można wysłać maksymalnie 500 plików w paczce.' });
      }

      const imported = [];
      const errors = [];
      for (const item of files) {
        if (!item || !item.filename || item.content === undefined) {
          errors.push({ filename: item?.filename || '(brak)', error: 'Brak nazwy pliku lub treści' });
          continue;
        }
        try {
          const relPath = importSingleFileToDocs(categoryRel, item.filename, item.content);
          imported.push(relPath);
        } catch (err) {
          errors.push({ filename: item.filename, error: err.message || 'Błąd zapisu' });
        }
      }

      if (imported.length > 0) {
        await rebuildWiki();
        try { rebuildSearchCache(); } catch (e) { console.error(e); }
      }

      return sendJson(imported.length > 0 ? 200 : 400, {
        success: imported.length > 0,
        importedCount: imported.length,
        imported,
        errors,
        error: imported.length === 0 ? (errors[0]?.error || 'Nie udało się zaimportować żadnego pliku.') : undefined
      });
    }

    if (normPath === '/api/scrape-url' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { url, categoryRel, filename } = body;

      if (!url || !categoryRel || !filename) {
        return sendJson(400, { error: 'Wymagane parametry: url, categoryRel, filename' });
      }

      try {
        const parsedUrl = new URL(url);
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
          return sendJson(400, { error: 'Niedozwolony protokół URL' });
        }
        const host = parsedUrl.hostname.toLowerCase();
        const ssrfBlocked = [
          host === 'localhost', host === '127.0.0.1', host === '0.0.0.0', host === '::1',
          host.startsWith('192.168.'), host.startsWith('10.'), host.startsWith('169.254.'),
          /^172\.(1[6-9]|2\d|3[01])\./.test(host),
          host.endsWith('.local')
        ];
        if (ssrfBlocked.some(Boolean)) {
          return sendJson(403, { error: 'Niedozwolony adres docelowy (ochrona SSRF)' });
        }
      } catch (e) {
        return sendJson(400, { error: 'Nieprawidłowy format adresu URL' });
      }

      let sanitizedFilename = filename.trim().replace(/\\/g, '/').replace(/[^a-zA-Z0-9_\-\.\/]/g, '_');
      if (!sanitizedFilename.endsWith('.md')) sanitizedFilename += '.md';

      const fullFilePath = path.resolve(DOCS_DIR, categoryRel, sanitizedFilename);
      if (!isPathInsideDocs(fullFilePath) || isPathInsideDocs(fullFilePath, TRASH_DIR)) {
        return sendJson(403, { error: 'Dostęp zabroniony' });
      }

      try {
        console.log(`[Wiki API] Rozpoczęto pobieranie URL: ${url}`);
        const response = await fetch(url, {
          redirect: 'error',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
          }
        });

        if (!response.ok) {
          return sendJson(500, { error: `Błąd pobierania strony (Kod HTTP: ${response.status})` });
        }

        const html = await response.text();

        // Podstawowy lekki podział w poszukiwaniu sekcji artykułu
        let mainContentHtml = '';
        const articleMatch = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
        const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
        const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

        if (articleMatch) {
          mainContentHtml = articleMatch[1];
        } else if (mainMatch) {
          mainContentHtml = mainMatch[1];
        } else if (bodyMatch) {
          mainContentHtml = bodyMatch[1];
        } else {
          mainContentHtml = html;
        }

        // Konwertuj HTML do Markdown
        let markdown = convertHtmlToMarkdown(mainContentHtml);

        // Zabezpieczenie przed importowaniem pustej treści
        if (!markdown || markdown.length < 10) {
          return sendJson(500, { error: 'Pobrana strona nie zawiera treści dających się zinterpretować jako tekst.' });
        }

        // Dodaj metadane o pochodzeniu
        const auditTrail = `<!-- WŹRÓDŁO: Zaimportowano z URL: ${url} w dniu ${new Date().toISOString().split('T')[0]} przez AI Scraper -->\n# Zaimportowano: ${filename.replace('.md', '').replace(/_/g, ' ')}\n\n*Źródło: [Link zewnętrzny](${url})*\n\n---\n\n`;
        markdown = auditTrail + markdown;

        const targetDir = path.dirname(fullFilePath);
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }

        isApiSaving = true;
        atomicWriteFile(fullFilePath, markdown, 'utf8');
        console.log(`[Wiki API] Pomyślnie zapisano plik z URL: ${fullFilePath}`);

        rebuildWiki().then(() => {
          rebuildSearchCache();
          isApiSaving = false;
        }).catch(e => {
          console.error(e);
          isApiSaving = false;
        });

        return sendJson(200, {
          success: true,
          message: 'Artykuł zaimportowany pomyślnie z URL!',
          relPath: path.relative(DOCS_DIR, fullFilePath)
        });

      } catch (err) {
        console.error('[Wiki API Scrape Error]', err);
        return sendJson(500, { error: 'Błąd połączenia z serwerem zewnętrznym.' });
      }
    }

    if (normPath === '/api/orphaned-images' && req.method === 'GET') {
      const data = getOrphanedImagesList();
      return sendJson(200, data);
    }

    if (normPath === '/api/delete-orphaned-images' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { filenames } = body;
      if (!Array.isArray(filenames) || filenames.length === 0) {
        return sendJson(400, { error: 'Wymagana tablica nazw/ścieżek plików do usunięcia (filenames)' });
      }

      const imagesTrashDir = path.join(IMAGES_DIR, '.trash');
      if (!fs.existsSync(imagesTrashDir)) {
        fs.mkdirSync(imagesTrashDir, { recursive: true });
      }
      const gifsTrashDir = path.join(GIFS_DIR, '.trash');
      if (!fs.existsSync(gifsTrashDir)) {
        fs.mkdirSync(gifsTrashDir, { recursive: true });
      }

      let deletedCount = 0;
      let freedBytes = 0;

      for (const rawName of filenames) {
        if (typeof rawName !== 'string') continue;
        const normalized = path.normalize(rawName.trim()).replace(/\\/g, '/');
        const sanitizedRel = normalized.replace(/^(\.\.[\/])+/g, '').replace(/^\/+/g, '');
        if (!sanitizedRel || sanitizedRel === '.' || sanitizedRel === '..' || sanitizedRel.includes('\0')) continue;

        let baseDir = IMAGES_DIR;
        let trashDir = imagesTrashDir;
        let fileRel = sanitizedRel;

        if (sanitizedRel.startsWith('gifs/')) {
          baseDir = GIFS_DIR;
          trashDir = gifsTrashDir;
          fileRel = sanitizedRel.replace(/^gifs\//, '');
        } else if (sanitizedRel.startsWith('images/')) {
          baseDir = IMAGES_DIR;
          trashDir = imagesTrashDir;
          fileRel = sanitizedRel.replace(/^images\//, '');
        } else {
          const testImg = path.resolve(IMAGES_DIR, sanitizedRel);
          if (!fs.existsSync(testImg)) {
            const testGif = path.resolve(GIFS_DIR, sanitizedRel);
            if (fs.existsSync(testGif)) {
              baseDir = GIFS_DIR;
              trashDir = gifsTrashDir;
              fileRel = sanitizedRel;
            }
          }
        }

        const filePath = path.resolve(baseDir, fileRel);
        if (!isPathInsideDocs(filePath, baseDir) || !fs.existsSync(filePath)) continue;
        if (isPathInsideDocs(filePath, trashDir)) continue;

        const stat = fs.statSync(filePath);
        freedBytes += stat.size;

        const trashDest = path.join(trashDir, fileRel);
        const trashSubdir = path.dirname(trashDest);
        if (!fs.existsSync(trashSubdir)) {
          fs.mkdirSync(trashSubdir, { recursive: true });
        }

        let finalTrashDest = trashDest;
        if (fs.existsSync(finalTrashDest)) {
          const ext = path.extname(fileRel);
          const baseNoExt = path.basename(fileRel, ext);
          finalTrashDest = path.join(trashSubdir, `${baseNoExt}_${Date.now()}${ext}`);
        }

        try {
          fs.renameSync(filePath, finalTrashDest);
          deletedCount++;
        } catch (err) {
          try {
            fs.cpSync(filePath, finalTrashDest);
            fs.unlinkSync(filePath);
            deletedCount++;
          } catch (e) {
            console.error('[Wiki API] Błąd zabezpieczania osieroconego pliku w koszu:', e);
          }
        }
      }

      return sendJson(200, {
        success: true,
        message: `Przeniesiono do kosza (.trash) ${deletedCount} plików (odzyskane: ${(freedBytes / 1024 / 1024).toFixed(2)} MB).`,
        deletedCount,
        freedBytes
      });
    }
  return false;
}
