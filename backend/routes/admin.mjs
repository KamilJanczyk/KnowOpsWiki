import fs from 'node:fs';
import path from 'node:path';
import { DOCS_DIR, TRASH_DIR } from '../core/config.mjs';
import { isPathInsideDocs, checkMutatingRateLimit } from '../core/security.mjs';
import { rebuildWiki, rebuildSearchCache } from '../core/wiki_state.mjs';
import { getTrashManifest, saveTrashManifest } from '../services/storage_service.mjs';
import { createWikiBackup, exportWikiZip, rotateBackups, BACKUPS_DIR } from '../../backup_wiki.mjs';
import { analyzeDocsFilenames, extractFirstH1, computeTargetFilename } from '../../scripts/sync_markdown_filenames.mjs';
import { getFilenameSyncSchedulerStatus, executeFilenameSyncJob } from '../../scripts/sync_filenames_scheduler.mjs';

export async function handleAdminRoutes(ctx) {
  const { req, res, reqUrl, normPath, sendJson, getBody } = ctx;
    if (normPath === '/api/create-backup' && req.method === 'POST') {
      const backupRes = executeBackupJob(true);
      if (backupRes && backupRes.success) {
        return sendJson(200, { success: true, message: `Utworzono kopię zapasową: ${backupRes.filename}`, backup: backupRes });
      } else {
        const errorMsg = backupRes?.error || 'Nie można utworzyć kopii zapasowej.';
        return sendJson(500, { success: false, error: errorMsg });
      }
    }

    if (normPath === '/api/export-wiki-zip' && req.method === 'GET') {
      try {
        const zipRes = exportWikiZip();
        if (!zipRes || !zipRes.success || !fs.existsSync(zipRes.path)) {
          return sendJson(500, { error: 'Nie udało się wygenerować archiwum kopii zapasowej ZIP.' });
        }
        const stat = fs.statSync(zipRes.path);
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${zipRes.filename}"`,
          'Content-Length': stat.size
        });
        const stream = fs.createReadStream(zipRes.path);
        stream.pipe(res);
        stream.on('close', () => {
          try { fs.unlinkSync(zipRes.path); } catch (e) {}
        });
        return;
      } catch (err) {
        console.error('[Wiki API] Błąd eksportu archiwum ZIP:', err);
        return sendJson(500, { error: `Błąd podczas eksportu archiwum ZIP: ${err.message}` });
      }
    }
    if (normPath === '/api/sync-filenames-preview' && req.method === 'GET') {
      try {
        const allItems = analyzeDocsFilenames(DOCS_DIR);
        const mismatches = allItems.filter(i => i.status === 'DO_ZMIANY' || i.status === 'KOLIZJA');
        return sendJson(200, {
          success: true,
          totalScanned: allItems.length,
          count: mismatches.length,
          items: mismatches
        });
      } catch (err) {
        console.error('[Wiki API] Błąd podczas audytu nazw plików:', err);
        return sendJson(500, { error: `Błąd audytu: ${err.message}` });
      }
    }

    if (normPath === '/api/sync-filenames-apply' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { items } = body;
      if (!Array.isArray(items) || items.length === 0) {
        return sendJson(400, { error: 'Wymagana tablica elementów do zsynchronizowania (items)' });
      }

      let renamedCount = 0;
      const errors = [];

      for (const item of items) {
        if (!item || typeof item.relPath !== 'string' || typeof item.targetName !== 'string') {
          continue;
        }
        const cleanRel = path.normalize(item.relPath.trim()).replace(/\\/g, '/').replace(/^\/+/, '');
        if (cleanRel.includes('..') || cleanRel.includes('\0')) {
          errors.push({ relPath: item.relPath, error: 'Nieprawidłowa ścieżka' });
          continue;
        }

        const sourcePath = path.resolve(DOCS_DIR, cleanRel);
        if (!isPathInsideDocs(sourcePath, DOCS_DIR) || !fs.existsSync(sourcePath)) {
          errors.push({ relPath: item.relPath, error: 'Plik źródłowy nie istnieje lub poza zakresem docs' });
          continue;
        }

        const rawTarget = typeof item.targetName === 'string' ? item.targetName.trim() : '';
        if (!rawTarget || rawTarget.includes('/') || rawTarget.includes('\\') || rawTarget.includes('..') || rawTarget.includes('\0')) {
          errors.push({ relPath: item.relPath, error: 'Nazwa docelowa nie może zawierać ścieżek ani separatorów katalogów' });
          continue;
        }

        const cleanTargetName = path.basename(rawTarget);
        if (!cleanTargetName.endsWith('.md')) {
          errors.push({ relPath: item.relPath, error: 'Nieprawidłowe rozszerzenie pliku docelowego (wymagane .md)' });
          continue;
        }

        const targetPath = path.join(path.dirname(sourcePath), cleanTargetName);
        if (!isPathInsideDocs(targetPath, DOCS_DIR)) {
          errors.push({ relPath: item.relPath, error: 'Próba wyjścia poza katalog docs' });
          continue;
        }

        if (fs.existsSync(targetPath) && sourcePath.toLowerCase() !== targetPath.toLowerCase()) {
          errors.push({ relPath: item.relPath, error: `Plik docelowy ${cleanTargetName} już istnieje (kolizja)` });
          continue;
        }

        try {
          fs.renameSync(sourcePath, targetPath);
          renamedCount++;
        } catch (renameErr) {
          console.error(`[Wiki API] Błąd zmiany nazwy ${sourcePath} -> ${targetPath}:`, renameErr);
          errors.push({ relPath: item.relPath, error: renameErr.message });
        }
      }

      if (renamedCount > 0) {
        try {
          generateNavigation();
        } catch (navErr) {
          console.error('[Wiki API] Błąd regeneracji nawigacji po synchronizacji nazw:', navErr);
        }
      }

      return sendJson(200, {
        success: true,
        message: `Pomyślnie zmieniono nazwy ${renamedCount} plików.`,
        renamedCount,
        errors
      });
    }

    if (normPath === '/api/sync-filenames-scheduler-status' && req.method === 'GET') {
      const status = getFilenameSyncSchedulerStatus();
      return sendJson(200, { success: true, scheduler: status });
    }

    if (normPath === '/api/sync-filenames-scheduler-run' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const result = executeFilenameSyncJob(DOCS_DIR, () => {
        rebuildWiki().then(() => rebuildSearchCache()).catch(e => console.error(e));
      });
      return sendJson(200, result);
    }

    if (normPath === '/api/trash-documents' && req.method === 'GET') {
      const rawManifest = getTrashManifest();
      const validItems = [];
      for (const item of rawManifest) {
        const itemPath = path.join(TRASH_DIR, item.trashFilename);
        if (fs.existsSync(itemPath)) {
          let size = 0;
          try {
            const stat = fs.statSync(itemPath);
            size = stat.size;
          } catch (e) {}
          validItems.push({
            ...item,
            size
          });
        }
      }
      return sendJson(200, { items: validItems });
    }

    if (normPath === '/api/restore-document' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { id } = body;
      if (!id) return sendJson(400, { error: 'Brak identyfikatora elementu (id)' });

      const manifest = getTrashManifest();
      const item = manifest.find(m => m.id === id);
      if (!item) return sendJson(404, { error: 'Element nie został odnaleziony w koszu' });

      const sourceTrashPath = path.join(TRASH_DIR, item.trashFilename);
      if (!fs.existsSync(sourceTrashPath)) {
        saveTrashManifest(manifest.filter(m => m.id !== id));
        return sendJson(404, { error: 'Fizyczny plik nie istnieje już w koszu' });
      }

      const cleanRel = (item.originalRelPath || item.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
      const targetDocsPath = path.resolve(DOCS_DIR, cleanRel);

      if (!isPathInsideDocs(targetDocsPath, DOCS_DIR) || targetDocsPath === path.resolve(DOCS_DIR) || isPathInsideDocs(targetDocsPath, TRASH_DIR)) {
        return sendJson(400, { error: 'Nieprawidłowa lub zablokowana ścieżka przywracania' });
      }

      if (fs.existsSync(targetDocsPath)) {
        return sendJson(409, { error: `Element o ścieżce "${cleanRel}" już istnieje w bazie wiedzy. Zmień jego nazwę przed przywróceniem.` });
      }

      const targetParent = path.dirname(targetDocsPath);
      if (!fs.existsSync(targetParent)) {
        fs.mkdirSync(targetParent, { recursive: true });
      }

      try {
        fs.renameSync(sourceTrashPath, targetDocsPath);
      } catch (renameErr) {
        if (item.type === 'directory') {
          fs.cpSync(sourceTrashPath, targetDocsPath, { recursive: true });
          fs.rmSync(sourceTrashPath, { recursive: true, force: true });
        } else {
          fs.copyFileSync(sourceTrashPath, targetDocsPath);
          fs.unlinkSync(sourceTrashPath);
        }
      }

      saveTrashManifest(manifest.filter(m => m.id !== id));
      await rebuildWiki();
      rebuildSearchCache();

      return sendJson(200, {
        success: true,
        message: `Pomyślnie przywrócono ${item.type === 'directory' ? 'katalog' : 'dokument'}: ${item.name}`,
        relPath: path.relative(DOCS_DIR, targetDocsPath).replace(/\\/g, '/')
      });
    }

    if (normPath === '/api/purge-trash' && req.method === 'POST') {
      if (!checkMutatingRateLimit(req, res)) return;
      const body = await getBody();
      const { id, all } = body;

      const manifest = getTrashManifest();

      if (all === true) {
        for (const item of manifest) {
          const itemPath = path.join(TRASH_DIR, item.trashFilename);
          try {
            if (fs.existsSync(itemPath)) {
              fs.rmSync(itemPath, { recursive: true, force: true });
            }
          } catch (e) {
            console.error(`[Trash Engine] Błąd trwałego usuwania ${item.trashFilename}:`, e);
          }
        }
        if (fs.existsSync(TRASH_DIR)) {
          const leftovers = fs.readdirSync(TRASH_DIR).filter(f => f !== 'trash_manifest.json');
          for (const lf of leftovers) {
            try {
              fs.rmSync(path.join(TRASH_DIR, lf), { recursive: true, force: true });
            } catch (e) {}
          }
        }
        saveTrashManifest([]);
        return sendJson(200, { success: true, message: 'Kosz bazy wiedzy został całkowicie opróżniony.' });
      }

      if (!id) return sendJson(400, { error: 'Wymagany parametr id lub flaga all: true' });

      const item = manifest.find(m => m.id === id);
      if (item) {
        const itemPath = path.join(TRASH_DIR, item.trashFilename);
        try {
          if (fs.existsSync(itemPath)) {
            fs.rmSync(itemPath, { recursive: true, force: true });
          }
        } catch (e) {
          console.error(`[Trash Engine] Błąd trwałego usuwania ${item.trashFilename}:`, e);
        }
        saveTrashManifest(manifest.filter(m => m.id !== id));
      }

      return sendJson(200, { success: true, message: 'Element został trwale usunięty z kosza.' });
    }

    if (normPath === '/api/backups-list' && req.method === 'GET') {
      const scheduler = getBackupSchedulerStatus();
      const list = rotateBackups(scheduler.keepCount || 7);
      return sendJson(200, { backups: list, scheduler });
    }

    if (normPath === '/api/backups-download' && req.method === 'GET') {
      const filename = reqUrl.searchParams.get('filename') || '';
      if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..') || filename.includes('\0')) {
        return sendJson(400, { error: 'Nieprawidłowa nazwa pliku kopii zapasowej' });
      }
      if (!filename.endsWith('.zip') && !filename.endsWith('.tar.gz')) {
        return sendJson(400, { error: 'Niedozwolony format archiwum' });
      }
      const targetPath = path.resolve(BACKUPS_DIR, filename);
      if (!isPathInsideDocs(targetPath, BACKUPS_DIR) || !fs.existsSync(targetPath)) {
        return sendJson(404, { error: 'Archiwum kopii zapasowej nie zostało odnalezione' });
      }
      const stat = fs.statSync(targetPath);
      const isZip = filename.endsWith('.zip');
      res.writeHead(200, {
        'Content-Type': isZip ? 'application/zip' : 'application/gzip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': stat.size
      });
      const stream = fs.createReadStream(targetPath);
      stream.pipe(res);
      return;
    }
  return false;
}
