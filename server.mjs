import http from 'node:http';
import { PORT, ADMIN_PASSWORD, DOCS_DIR } from './backend/core/config.mjs';
import { verifyAuth } from './backend/core/security.mjs';
import { sendJson, getBody } from './backend/core/http.mjs';
import { rebuildWiki, rebuildSearchCache, stopWikiWatcher } from './backend/core/wiki_state.mjs';
import { BACKUPS_DIR, initBackupScheduler, checkBackupsDirWritable } from './backup_wiki.mjs';
import { initFilenameSyncScheduler, stopFilenameSyncScheduler } from './scripts/sync_filenames_scheduler.mjs';

import { handleAuthRoutes } from './backend/routes/auth.mjs';
import { handleWorkspaceRoutes } from './backend/routes/workspace.mjs';
import { handleFolderRoutes } from './backend/routes/folders.mjs';
import { handlePageRoutes } from './backend/routes/pages.mjs';
import { handleImportMediaRoutes } from './backend/routes/import_media.mjs';
import { handleOpsToolsRoutes } from './backend/routes/ops_tools.mjs';
import { handleAdminRoutes } from './backend/routes/admin.mjs';

export { validateExternalHttpUrl } from './backend/core/security.mjs';
export { DOCS_TRASH_MANIFEST_FILE, HISTORY_DIR, MAX_DOCUMENT_VERSIONS, INVENTORY_FILE, INVENTORY_IMAGES_DIR, GIFS_DIR } from './backend/core/config.mjs';
export {
  getTrashManifest, saveTrashManifest, archiveDocumentVersion, listDocumentVersions,
  getDocumentVersionContent, getArticleStatuses, saveArticleStatuses,
  getOvertimeData, saveOvertimeData, calculateOvertimeStats,
  getMpkData, saveMpkData, calculateMpkStats,
  getInventoryData, saveInventoryData, parseCapacityInGb, calculateInventoryStats,
  getReferencedImages, getOrphanedImagesList
} from './backend/services/storage_service.mjs';

process.on('uncaughtException', (err) => {
  console.error('[Wiki API Exception Handler] Wykryto nieobsłużony błąd (zamykanie procesu):', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Wiki API Exception Handler] Wykryto nieobsłużoną obietnicę:', reason);
});

const server = http.createServer(async (req, res) => {
  const requestHost = req.headers['host'] || 'localhost';
  res.setHeader('Access-Control-Allow-Origin', `http://${requestHost}`);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = reqUrl.pathname.replace(/\/$/, '');
  while (pathname.startsWith('/api/api')) {
    pathname = pathname.replace('/api/api', '/api');
  }
  if (!pathname.startsWith('/api')) {
    pathname = '/api' + (pathname.startsWith('/') ? pathname : '/' + pathname);
  }

  const ctx = {
    req,
    res,
    reqUrl,
    normPath: pathname,
    sendJson: (status, data) => sendJson(res, status, data),
    getBody: () => getBody(req, res)
  };

  try {
    if (await handleAuthRoutes(ctx)) return;

    if (ADMIN_PASSWORD && !verifyAuth(req)) {
      return sendJson(res, 401, { error: 'Wymagana autoryzacja panelu. Wprowadź hasło dostępu.', authenticated: false });
    }

    const handlers = [
      handleWorkspaceRoutes,
      handleFolderRoutes,
      handlePageRoutes,
      handleImportMediaRoutes,
      handleOpsToolsRoutes,
      handleAdminRoutes
    ];
    for (const handler of handlers) {
      if (await handler(ctx)) return;
    }

    sendJson(res, 404, { error: 'Endpoint nie istnieje' });
  } catch (err) {
    if (err.message === 'REQUEST_TOO_LARGE') return;
    console.error('[Wiki API Exception]', err);
    sendJson(res, 500, { error: 'Wystąpił błąd serwera. Szczegóły w logach.' });
  }
});

if (process.argv[1] && (process.argv[1].endsWith('server.mjs') || process.argv[1].endsWith('server'))) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server API KnowOps nasłuchuje na porcie ${PORT} (0.0.0.0)`);
    rebuildWiki()
      .then(() => rebuildSearchCache())
      .catch(e => console.error('[Wiki API Startup Build] Błąd:', e.message));

    try {
      const perm = checkBackupsDirWritable(BACKUPS_DIR);
      if (!perm.writable) {
        console.warn(`[Wiki API Security Warning] ${perm.error}`);
      }
      initBackupScheduler();
    } catch (err) {
      console.error('[Backup Scheduler Init] Błąd:', err.message);
    }

    try {
      initFilenameSyncScheduler({}, DOCS_DIR, () => {
        rebuildWiki().then(() => rebuildSearchCache()).catch(e => console.error('[Wiki API Rebuild Error]', e));
      });
    } catch (err) {
      console.error('[Filename Sync Scheduler Init] Błąd:', err.message);
    }
  });
}

const gracefulShutdown = (signal) => {
  console.log(`[Wiki API] Otrzymano sygnał ${signal}. Bezpieczne zamykanie serwera...`);
  stopFilenameSyncScheduler();
  stopWikiWatcher();
  process.exit(0);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
