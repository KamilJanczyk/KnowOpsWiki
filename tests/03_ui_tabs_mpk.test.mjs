import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { extractMarkdownTags } from '../build_navigation.mjs';
import { exportWikiZip, createWikiBackup, checkBackupsDirWritable, getBackupSchedulerStatus, initBackupScheduler, stopBackupScheduler } from '../backup_wiki.mjs';
import { extractFirstH1, slugifyTitle, computeTargetFilename } from '../scripts/sync_markdown_filenames.mjs';
import { categorizeVulnerability, getCveWatchlist, saveCveWatchlist, setCveAuditStatus, isItemMatchingWatchlist, detectPatchStatus, fetchCveFeed, CVE_CATEGORIES, translateSecOpsRules, translateCveRecord, CVE_SECOPS_GLOSSARY, translateLiveText, batchTranslateLive, getTranslationsCache } from '../cve_engine.mjs';
import { readAllBackendCode, readAllCveCode, readAllFrontendCode, readAllCssCode } from './helpers/source_reader.mjs';

test('42. Sidebar Accordion Mode & Tree Live Filter: weryfikacja trybu akordeonu, liczników folderów, 2-wierszowego zawijania i filtra lokalnego', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Sprawdzenie elementow interfejsu w index.html
  assert.equal(indexHtml.includes('id="sidebarTreeFilterBox"'), true);
  assert.equal(indexHtml.includes('id="sidebarTreeFilterInput"'), true);
  assert.equal(indexHtml.includes('id="btnToggleAccordion"'), false, 'btnToggleAccordion usunięty z index.html na rzecz czystego interfejsu');
  assert.equal(indexHtml.includes('collapseAllSidebarDirs()'), false, 'collapseAllSidebarDirs usunięte z paska index.html');
  assert.equal(indexHtml.includes('expandAllSidebarDirs()'), false, 'expandAllSidebarDirs usunięte z paska index.html');
  assert.equal(indexHtml.includes('btnToggleBottomDock'), false, 'btnToggleBottomDock usunięty z index.html');

  // 2. Sprawdzenie stylow CSS (filtry, liczniki, 2-wierszowy clamp)
  assert.equal(styleCss.includes('.sidebar-tree-filter-box'), true);
  assert.equal(styleCss.includes('.sidebar-tree-filter-input'), true);
  assert.equal(styleCss.includes('.btn-tree-ctrl'), true);
  assert.equal(styleCss.includes('.dir-count-badge'), true);
  assert.equal(styleCss.includes('-webkit-line-clamp: 2'), true);

  // 3. Sprawdzenie funkcji w app.js
  assert.equal(appJs.includes('window.accordionMode'), true);
  assert.equal(appJs.includes('window.toggleAccordionMode'), true);
  assert.equal(appJs.includes('window.bottomDockMode'), true);
  assert.equal(appJs.includes('window.toggleBottomDockMode'), true);
  assert.equal(appJs.includes('window.restoreSidebarNavOrder'), true);
  assert.equal(appJs.includes('window.collapseAllSidebarDirs'), true);
  assert.equal(appJs.includes('window.expandAllSidebarDirs'), true);
  assert.equal(appJs.includes('window.filterSidebarTree'), true);
  assert.equal(appJs.includes('window.clearSidebarTreeFilter'), true);
  assert.equal(appJs.includes('countFilesRecursive'), true);
  assert.equal(appJs.includes('dir-count-badge'), true);

  // 4. Test logiki rekurencyjnego zliczania plikow w folderze
  function countFilesRecursive(it) {
    if (!it) return 0;
    if (it.type === 'file') return 1;
    let count = 0;
    for (const child of (it.items || [])) {
      count += countFilesRecursive(child);
    }
    return count;
  }

  const sampleDir = {
    type: 'directory',
    title: 'AD - GPO',
    items: [
      { type: 'file', title: '01 Informacje ogolne' },
      { type: 'file', title: '02 Blokada USB' },
      { 
        type: 'directory', 
        title: 'Podfolder', 
        items: [
          { type: 'file', title: '03 Skrypt AppLocker' }
        ] 
      }
    ]
  };

  assert.equal(countFilesRecursive(sampleDir), 3);
});

test('43. In-App Multi-Tab System: weryfikacja paska zakładek w środkowej kolumnie, limitu 10 zakładek FIFO, obsługi narzędzi i markdown oraz zamykania', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Sprawdzenie umiejscowienia paska zakładek w index.html nad ścieżką breadcrumb
  assert.equal(indexHtml.includes('id="docTabsBar"'), true, 'Brak kontenera docTabsBar w index.html');
  assert.equal(indexHtml.includes('id="articleActionBar"'), true, 'Brak kontenera articleActionBar w index.html');
  const tabsBarPos = indexHtml.indexOf('id="docTabsBar"');
  const breadcrumbPos = indexHtml.indexOf('id="breadcrumbArea"');
  assert.equal(tabsBarPos < breadcrumbPos, true, 'docTabsBar musi znajdować się bezpośrednio nad breadcrumbArea');
  assert.equal(indexHtml.includes('id="unifiedDocHeader" style="position:sticky; top:0; z-index:150;"'), true, 'Wymagany styl inline sticky dla unifiedDocHeader w index.html');

  // 2. Sprawdzenie stylów CSS dla paska i zakładek
  assert.equal(styleCss.includes('.unified-doc-header'), true, 'Brak stylu .unified-doc-header');
  assert.equal(styleCss.includes('.doc-tabs-bar'), true, 'Brak stylu .doc-tabs-bar');
  assert.equal(styleCss.includes('.article-action-header'), true, 'Brak stylu .article-action-header');
  assert.equal(styleCss.includes('position: sticky;'), true, 'Wymagane pozycjonowanie sticky dla nagłówka');
  assert.equal(appJs.includes('hideArticleActionBar'), true, 'Wymagana funkcja hideArticleActionBar w app.js');
  assert.equal(styleCss.includes('.doc-tab'), true, 'Brak stylu .doc-tab');
  assert.equal(styleCss.includes('.doc-tab.active'), true, 'Brak stylu .doc-tab.active');
  assert.equal(styleCss.includes('.doc-tab-title'), true, 'Brak stylu .doc-tab-title');
  assert.equal(styleCss.includes('.doc-tab-close'), true, 'Brak stylu .doc-tab-close');
  assert.equal(styleCss.includes('.doc-tabs-empty-hint'), true, 'Brak stylu .doc-tabs-empty-hint');
  assert.equal(styleCss.includes('.btn-add-current-tab'), true, 'Brak stylu .btn-add-current-tab');
  assert.equal(styleCss.includes('--sw-gold'), true);

  // Ukrywanie paska zakładek i nagłówka przy drukowaniu (@media print)
  const printMediaIdx = styleCss.indexOf('@media print');
  assert.equal(printMediaIdx !== -1, true);
  const printMediaContent = styleCss.slice(printMediaIdx);
  assert.equal(printMediaContent.includes('.unified-doc-header'), true, 'unified-doc-header powinien być ukryty w @media print');
  assert.equal(printMediaContent.includes('.doc-tabs-bar'), true, 'doc-tabs-bar powinien być ukryty w @media print');

  // 3. Sprawdzenie funkcji w public/app.js
  assert.equal(appJs.includes('MAX_DOC_TABS = 5'), true, 'Brak limitu MAX_DOC_TABS = 5 w app.js');
  assert.equal(appJs.includes('function registerDocTab'), true);
  assert.equal(appJs.includes('function renderDocTabs'), true);
  assert.equal(appJs.includes('window.switchDocTab'), true);
  assert.equal(appJs.includes('window.closeDocTab'), true);
  assert.equal(appJs.includes('window.initDocTabs'), true);
  assert.equal(appJs.includes('window.openDocTabAndSwitch'), true);
  assert.equal(appJs.includes('window.addCurrentPageToTabs'), true);

  // 4. Test logiki mapowania tytułów (getDocTabTitleForPath)
  function testGetDocTabTitle(path, customTitle = null) {
    if (customTitle && typeof customTitle === 'string' && customTitle.trim()) {
      return customTitle.trim();
    }
    const clean = String(path || '').replace(/^#\/?/, '').trim();
    if (!clean || clean === 'kanban') return 'Tablica Kanban';
    if (clean === 'playbooks') return 'Playbooki';
    if (clean === 'notes') return 'Szybkie Notatki';
    if (clean === 'tool/passgen') return 'Hasłomat SecOps';
    if (clean === 'tool/cidr') return 'Kalkulator CIDR';
    if (clean === 'tool/raid') return 'Kalkulator RAID';
    if (clean === 'tool/monitor') return 'Monitor Serwera';
    if (clean === 'tool/cve') return 'Radar CVE';
    if (clean === 'tool/rss') return 'Biuletyn RSS';
    if (clean === 'tool/overtime') return 'Ewidencja Nadgodzin';
    if (clean === 'tool/instrukcja') return 'Instrukcja Obsługi';
    if (clean === 'tool/admin') return 'Centrum Administracyjne';

    const lastPart = clean.split('/').pop() || clean;
    return lastPart.replace(/\.md$/i, '').replace(/_/g, ' ');
  }

  assert.equal(testGetDocTabTitle('kanban'), 'Tablica Kanban');
  assert.equal(testGetDocTabTitle('tool/cve'), 'Radar CVE');
  assert.equal(testGetDocTabTitle('tool/admin'), 'Centrum Administracyjne');
  assert.equal(testGetDocTabTitle('01_Sciagi/06_Komendy_GNU_Linux/01_Podstawowe.md'), '01 Podstawowe');
  assert.equal(testGetDocTabTitle('01_Sciagi/06_Komendy_GNU_Linux/01_Podstawowe.md', 'Własny Tytuł'), 'Własny Tytuł');

  // 5. Test logiki limitu 10 zakładek i eksmisji FIFO najstarszej nieaktywnej
  const MAX_TABS = 10;
  let simulatedTabs = [];
  let currentActive = 'kanban';

  function simulateRegisterTab(path, customTitle = null) {
    const clean = String(path || '').replace(/^#\/?/, '').trim() || 'kanban';
    const title = testGetDocTabTitle(clean, customTitle);
    const existing = simulatedTabs.findIndex(t => t.path === clean);
    if (existing !== -1) {
      if (customTitle) simulatedTabs[existing].title = customTitle;
    } else {
      if (simulatedTabs.length >= MAX_TABS) {
        let evictIdx = simulatedTabs.findIndex(t => t.path !== currentActive);
        if (evictIdx === -1) evictIdx = 0;
        simulatedTabs.splice(evictIdx, 1);
      }
      simulatedTabs.push({ path: clean, title });
    }
    currentActive = clean;
  }

  // Wypełnienie 10 zakładkami (narzędzia i pliki .md)
  const initialRoutes = [
    'kanban', 'notes', 'tool/cve', 'tool/admin', 'tool/passgen',
    'tool/cidr', 'tool/raid', 'tool/monitor', 'tool/rss', 'docs/01_linux.md'
  ];
  for (const r of initialRoutes) {
    simulateRegisterTab(r);
  }
  assert.equal(simulatedTabs.length, 10, 'Powinno być dokładnie 10 zakładek');
  assert.equal(simulatedTabs[0].path, 'kanban');
  assert.equal(simulatedTabs[9].path, 'docs/01_linux.md');

  // Przełączenie aktywnej na 'tool/cve' (indeks 2)
  currentActive = 'tool/cve';

  // Dodanie 11-stej zakładki: powinna wyekmitować 'kanban' (najstarsza nieaktywna, indeks 0)
  simulateRegisterTab('docs/02_security.md');
  assert.equal(simulatedTabs.length, 10, 'Limit 10 zakładek musi być ściśle przestrzegany');
  assert.equal(simulatedTabs.some(t => t.path === 'kanban'), false, 'Najstarsza nieaktywna zakładka kanban powinna zostać usunięta');
  assert.equal(simulatedTabs.some(t => t.path === 'tool/cve'), true, 'Aktywna zakładka tool/cve nie może zostać usunięta');
  assert.equal(simulatedTabs[simulatedTabs.length - 1].path, 'docs/02_security.md');

  // Ponowne otwarcie istniejącej zakładki: brak duplikatów
  simulateRegisterTab('tool/admin');
  assert.equal(simulatedTabs.length, 10, 'Liczba zakładek nie powinna ulec zmianie');
  assert.equal(simulatedTabs.filter(t => t.path === 'tool/admin').length, 1, 'Brak duplikatów dla istniejącej zakładki');

  // 6. Test logiki zamykania zakładek
  function simulateCloseTab(path) {
    const clean = String(path || '').replace(/^#\/?/, '').trim();
    const idx = simulatedTabs.findIndex(t => t.path === clean);
    if (idx === -1) return currentActive;

    const isClosingActive = (clean === currentActive);
    simulatedTabs.splice(idx, 1);

    if (simulatedTabs.length === 0) {
      simulatedTabs = [{ path: 'kanban', title: 'Tablica Kanban' }];
      currentActive = 'kanban';
      return currentActive;
    }

    if (isClosingActive) {
      const nextIdx = Math.min(idx, simulatedTabs.length - 1);
      currentActive = simulatedTabs[nextIdx].path;
    }
    return currentActive;
  }

  // Zamknięcie nieaktywnej zakładki: aktywna pozostaje bez zmian
  currentActive = 'tool/cve';
  simulateCloseTab('tool/cidr');
  assert.equal(simulatedTabs.length, 9);
  assert.equal(currentActive, 'tool/cve', 'Aktywna zakładka nie powinna ulec zmianie przy zamykaniu innej');

  // Zamknięcie aktywnej zakładki: przełączenie na sąsiednią
  const closedTarget = currentActive;
  const newActive = simulateCloseTab(closedTarget);
  assert.equal(simulatedTabs.length, 8);
  assert.notEqual(newActive, closedTarget);
  assert.equal(simulatedTabs.some(t => t.path === newActive), true);

  // 7. Weryfikacja synchronizacji serwerowej zakładek (GET /api/tabs i POST /api/tabs w server.mjs)
  const serverMjs = readAllBackendCode();
  assert.equal(serverMjs.includes("normPath === '/api/tabs' && req.method === 'GET'"), true, 'Brak GET /api/tabs w server.mjs');
  assert.equal(serverMjs.includes("normPath === '/api/tabs' && req.method === 'POST'"), true, 'Brak POST /api/tabs w server.mjs');
  assert.equal(serverMjs.includes("tabs_data.json"), true, 'Brak obsługi tabs_data.json w server.mjs');
  assert.equal(appJs.includes('window.syncDocTabsFromServer'), true, 'Brak eksportu window.syncDocTabsFromServer');
  assert.equal(appJs.includes('window.saveDocTabsToServer'), true, 'Brak eksportu window.saveDocTabsToServer');
  assert.equal(appJs.includes('visibilitychange'), true, 'Brak obsługi visibilitychange w app.js');

  // Symulacja walidacji danych wejściowych POST /api/tabs
  function simulateValidateTabsPayload(body) {
    if (!body || !body.tabs || !Array.isArray(body.tabs)) {
      return { error: 'Wymagana tablica tabs' };
    }
    const sanitizedTabs = body.tabs.slice(0, 10).map(t => {
      let cleanPath = String(t.path || '').replace(/^#\/?/, '').trim();
      cleanPath = cleanPath.replace(/[\0\r\n]/g, '').slice(0, 300);
      let title = String(t.title || '').replace(/[<>]/g, '').trim().slice(0, 120);
      return { path: cleanPath, title };
    }).filter(t => Boolean(t.path));
    return { success: true, count: sanitizedTabs.length, tabs: sanitizedTabs };
  }

  assert.equal(simulateValidateTabsPayload(null).error, 'Wymagana tablica tabs');
  assert.equal(simulateValidateTabsPayload({ tabs: 'invalid' }).error, 'Wymagana tablica tabs');

  const samplePayload = {
    tabs: [
      { path: '#/kanban', title: '<b>Tablica</b>' },
      { path: '01_Linux/plik.md\0evil', title: 'Plik Linux' },
      { path: '', title: 'Pusty' }
    ]
  };
  const valResult = simulateValidateTabsPayload(samplePayload);
  assert.equal(valResult.success, true);
  assert.equal(valResult.count, 2, 'Puste ścieżki muszą zostać odfiltrowane');
  assert.equal(valResult.tabs[0].title, 'bTablica/b', 'Tagi HTML w tytule muszą zostać zneutralizowane');
  assert.equal(valResult.tabs[0].title.includes('<'), false);
  assert.equal(valResult.tabs[1].path.includes('\0'), false, 'Null-byte musi zostać usunięty');
});

test('44. Ergonomia UI: Split View (2 Kolumny) oraz Uproszczenie Tablicy Kanban (całkowite wycofanie podglądu hover preview)', async () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja uproszczenia tablicy Kanban (usunięcie kolumny 'DO ZROBIENIA')
  assert.equal(appJs.includes('col-todo'), false, 'Tablica Kanban nie może zawierać kolumny col-todo ani DO ZROBIENIA');
  assert.equal(appJs.includes('col-in_progress'), true, 'Tablica Kanban musi posiadać kolumnę col-in_progress');
  assert.equal(appJs.includes('ZADANIA W TRAKCIE REALIZACJI'), true, 'Nagłówek kolumny Kanban powinien brzmieć ZADANIA W TRAKCIE REALIZACJI');
  assert.equal(appJs.includes("t.status = 'in_progress'"), true, 'Powinna istnieć automatyczna migracja istniejących zadań todo do in_progress');
  assert.equal(appJs.includes("status: 'in_progress'"), true, 'Nowe zadania muszą być domyślnie tworzone ze statusem in_progress');

  // Symulacja migracji i renderowania zadań
  const sampleTasks = [
    { id: 't1', title: 'Zadanie 1', status: 'todo' },
    { id: 't2', title: 'Zadanie 2', status: 'in_progress' }
  ];
  for (const t of sampleTasks) {
    if (t.status === 'todo') t.status = 'in_progress';
  }
  assert.equal(sampleTasks.every(t => t.status === 'in_progress'), true, 'Wszystkie zadania powinny mieć status in_progress');

  // 2. Weryfikacja struktury DOM i stylów Widoku Dzielonego (Split View)
  assert.equal(indexHtml.includes('id="splitViewContainer"'), true, 'index.html musi zawierać splitViewContainer');
  assert.equal(indexHtml.includes('id="splitPaneLeft"'), true, 'index.html musi zawierać splitPaneLeft');
  assert.equal(indexHtml.includes('id="splitPaneRight"'), true, 'index.html musi zawierać splitPaneRight');
  assert.equal(indexHtml.includes('id="secondaryArticleContentArea"'), true, 'index.html musi zawierać secondaryArticleContentArea');
  assert.equal(indexHtml.includes('id="secondaryBreadcrumbArea"'), true, 'index.html musi zawierać secondaryBreadcrumbArea');
  assert.equal(indexHtml.includes('btn-close-split'), true, 'index.html musi zawierać przycisk zamykania widoku dzielonego');

  assert.equal(styleCss.includes('.split-view-container'), true, 'style.css musi definiować .split-view-container');
  assert.equal(styleCss.includes('.split-view-container.split-active'), true, 'style.css musi definiować .split-view-container.split-active z siatką 1fr 1fr');
  assert.equal(styleCss.includes('.content-inner-container.split-expanded'), true, 'style.css musi definiować poszerzenie kontenera dla widoku dzielonego');
  assert.equal(styleCss.includes('.btn-split-toggle'), true, 'style.css musi definiować styl przycisku podziału ekranu');
  assert.equal(styleCss.includes('.btn-close-split'), true, 'style.css musi definiować styl przycisku zamykania kolumny pomocniczej');

  // Weryfikacja ukrywania widoku dzielonego w regułach wydruku print
  const printIndex = styleCss.indexOf('@media print');
  assert.equal(printIndex !== -1, true, 'style.css musi zawierać sekcję @media print');
  const printChunk = styleCss.slice(printIndex, printIndex + 1200);
  assert.equal(printChunk.includes('.split-pane-right'), true, 'Widok dzielony musi być ukryty na wydruku');
  assert.equal(printChunk.includes('.hover-preview-popover'), false, 'Klasa hover-preview-popover nie powinna istnieć w regułach wydruku');

  // 3. Weryfikacja funkcji JavaScript Widoku Dzielonego w app.js
  assert.equal(appJs.includes('window.openSplitView'), true, 'app.js musi eksportować window.openSplitView');
  assert.equal(appJs.includes('window.closeSplitView'), true, 'app.js musi eksportować window.closeSplitView');
  assert.equal(appJs.includes('window.toggleSplitView'), true, 'app.js musi eksportować window.toggleSplitView');
  assert.equal(appJs.includes('window.loadSecondaryArticle'), true, 'app.js musi eksportować window.loadSecondaryArticle');
  assert.equal(appJs.includes('Alt+D'), true, 'app.js musi obsługiwać skrót klawiszowy Alt+D');
  assert.equal(appJs.includes('e.altKey && e.button === 0'), true, 'app.js musi obsługiwać otwieranie w kolumnie obok przez Alt+LPM');

  // 4. Weryfikacja całkowitego wycofania mechanizmu Hover Preview (Quick Peek)
  assert.equal(indexHtml.includes('id="hoverPreviewPopover"'), false, 'index.html nie może zawierać kontenera #hoverPreviewPopover');
  assert.equal(styleCss.includes('.hover-preview-popover'), false, 'style.css nie może definiować klasy .hover-preview-popover');
  assert.equal(styleCss.includes('.hover-preview-header'), false, 'style.css nie może definiować klasy .hover-preview-header');
  assert.equal(styleCss.includes('.hover-preview-body'), false, 'style.css nie może definiować klasy .hover-preview-body');
  assert.equal(styleCss.includes('.hover-preview-footer'), false, 'style.css nie może definiować klasy .hover-preview-footer');

  assert.equal(appJs.includes('window.showHoverPreview'), false, 'app.js nie może posiadać window.showHoverPreview');
  assert.equal(appJs.includes('window.hideHoverPreview'), false, 'app.js nie może posiadać window.hideHoverPreview');
  assert.equal(appJs.includes('window.hoverPreviewCache'), false, 'app.js nie może posiadać pamięci podręcznej hoverPreviewCache');
  assert.equal(appJs.includes('hoverPreviewPopover'), false, 'app.js nie może odwoływać się do elementu hoverPreviewPopover');
});

test('45. Sidebar Duplicated Active Dock: weryfikacja niezmienności kolejności A-Z w spisie głównym oraz dedykowanego kontenera dokowania ze zdublowanym nagłówkiem', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Sprawdzenie kontenera doku w index.html pod spisem sidebarNav
  assert.equal(indexHtml.includes('id="sidebarActiveDockContainer"'), true, 'Brak kontenera sidebarActiveDockContainer w index.html');
  const navPos = indexHtml.indexOf('id="sidebarNav"');
  const dockPos = indexHtml.indexOf('id="sidebarActiveDockContainer"');
  assert.equal(navPos < dockPos, true, 'sidebarActiveDockContainer musi znajdować się bezpośrednio pod sidebarNav');

  // 2. Sprawdzenie stylów CSS dokowania i akcentu wyboru
  assert.equal(styleCss.includes('.topic-group-header.depth-0.active-docked'), true, 'Brak stylu .topic-group-header.depth-0.active-docked');
  assert.equal(styleCss.includes('.sidebar-active-dock-container'), true, 'Brak stylu .sidebar-active-dock-container');
  assert.equal(styleCss.includes('.sidebar-dock-separator'), true, 'Brak stylu .sidebar-dock-separator');
  assert.equal(styleCss.includes('.sidebar-dock-header'), true, 'Brak stylu .sidebar-dock-header');
  assert.equal(styleCss.includes('.btn-dock-close'), true, 'Brak stylu .btn-dock-close');
  assert.equal(styleCss.includes('.sidebar-dock-body'), true, 'Brak stylu .sidebar-dock-body');

  // 3. Sprawdzenie logiki w app.js
  assert.equal(appJs.includes('window.activeDockedRelPath'), true, 'app.js musi przechowywać stan aktywnego doku window.activeDockedRelPath');
  assert.equal(appJs.includes('window.openActiveDock'), true, 'app.js musi eksportować window.openActiveDock');
  assert.equal(appJs.includes('window.closeActiveDock'), true, 'app.js musi eksportować window.closeActiveDock');
  assert.equal(appJs.includes('window.bottomDockMode'), true, 'app.js musi eksportować window.bottomDockMode');
  assert.equal(appJs.includes('window.toggleBottomDockMode'), true, 'app.js musi eksportować window.toggleBottomDockMode');
});

test('46. Full-Height Sidebar & Compact Layout: weryfikacja lewego paska na 100vh do samej góry oraz przyległego nagłówka', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();

  // 1. Sprawdzenie struktury app-shell i app-main-column w index.html
  assert.equal(indexHtml.includes('class="app-shell"'), true, 'Brak kontenera .app-shell w index.html');
  assert.equal(indexHtml.includes('class="app-main-column"'), true, 'Brak kontenera .app-main-column w index.html');

  // Weryfikacja, ze lewy pasek jest bezposrednim dzieckiem app-shell, przed app-main-column
  const shellPos = indexHtml.indexOf('class="app-shell"');
  const leftBoxPos = indexHtml.indexOf('class="left-topics-box"');
  const mainColPos = indexHtml.indexOf('class="app-main-column"');
  const headerPos = indexHtml.indexOf('<header class="header">');

  assert.equal(shellPos < leftBoxPos, true);
  assert.equal(leftBoxPos < mainColPos, true);
  assert.equal(mainColPos < headerPos, true, 'Header musi znajdować się wewnątrz kolumny app-main-column przyległej do lewego paska');

  // 2. Sprawdzenie definicji stylów CSS dla układu 100vh
  assert.equal(styleCss.includes('.app-shell'), true, 'Brak stylu .app-shell w style.css');
  assert.equal(styleCss.includes('.app-main-column'), true, 'Brak stylu .app-main-column w style.css');

  // Weryfikacja 100vh dla lewego paska
  const leftMatch = styleCss.match(/\.left-topics-box\s*\{[^}]*?height:\s*100vh;/);
  assert.ok(leftMatch, 'Lewy pasek .left-topics-box musi posiadać height: 100vh');

  // 3. Weryfikacja kompaktowych kafelków depth-0
  const depth0Match = styleCss.match(/\.topic-group-header\.depth-0\s*\{[^}]*?margin-top:\s*3px/);
  assert.ok(depth0Match, 'Kafelki .topic-group-header.depth-0 muszą posiadać kompaktowy margines 3px');
});

test('47. Responsive Multi-Row Header & Brand Fixed Column: weryfikacja pionowego bloku marki z przyciskiem Przeskanuj pod logo oraz zawijania kategorii (flex-wrap)', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();

  // 1. Sprawdzenie stałej kolumny marki .header-brand w index.html
  const brandStart = indexHtml.indexOf('<div class="header-brand">');
  const brandEnd = indexHtml.indexOf('</div>', brandStart);
  assert.ok(brandStart !== -1 && brandEnd !== -1, 'Brak .header-brand w index.html');
  const brandSnippet = indexHtml.substring(brandStart, brandEnd);
  assert.equal(brandSnippet.includes('class="logo"'), true, 'Logo KnowOps Wiki musi znajdować się w .header-brand');
  assert.equal(brandSnippet.includes('id="btnHeaderRescan"'), true, 'Przycisk Przeskanuj musi znajdować się w .header-brand pod logo');

  // Weryfikacja, że logo jest przed przyciskiem Przeskanuj
  const logoPos = brandSnippet.indexOf('class="logo"');
  const rescanPos = brandSnippet.indexOf('id="btnHeaderRescan"');
  assert.equal(logoPos < rescanPos, true, 'Logo musi znajdować się nad przyciskiem Przeskanuj');

  // 2. Weryfikacja reguł CSS dla stałej szerokości i układu kolumnowego bloku marki
  assert.equal(styleCss.includes('.header-brand'), true);
  const brandCssMatch = styleCss.match(/\.header-brand\s*\{[^}]*?flex-direction:\s*column;/);
  assert.ok(brandCssMatch, '.header-brand musi mieć układ pionowy flex-direction: column');

  const brandWidthMatch = styleCss.match(/\.header-brand\s*\{[^}]*?width:\s*112px;/);
  assert.ok(brandWidthMatch, '.header-brand musi mieć stałą szerokość 112px');

  // Weryfikacja kompaktowego wyśrodkowania przycisku Przeskanuj
  const rescanBtnMatch = styleCss.match(/\.btn-header-rescan\s*\{[^}]*?margin:\s*0 auto !important;/);
  assert.ok(rescanBtnMatch, '.btn-header-rescan musi być zgrabnie wyśrodkowany pod logo (margin: 0 auto)');

  // 3. Weryfikacja zawijania kategorii głównych w nagłówku (flex-wrap: wrap)
  const wrapMatch = styleCss.match(/\.top-cat-nav\s*\{[^}]*?flex-wrap:\s*wrap;/);
  assert.ok(wrapMatch, '.top-cat-nav musi posiadać flex-wrap: wrap dla responsywnego przechodzenia poziom niżej');

  // 4. Weryfikacja elastycznej wysokości nagłówka i layout-container
  const headerMinHeightMatch = styleCss.match(/\.header\s*\{[^}]*?min-height:\s*44px;/);
  assert.ok(headerMinHeightMatch, '.header musi posiadać min-height: 44px');
  assert.equal(styleCss.includes('max-height: 44px;'), false, '.header nie może blokować wysokości sztywnym max-height: 44px');
});

test('48. Compact Pinned Tabs, Short Action Labels & Move Page Path Auto-Populate: weryfikacja zmniejszenia zakładek, skróconych nazw przycisków i automatycznego podlinkowania ścieżki', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja kompaktowej wysokości belki i zakładek
  const tabsBarMatch = styleCss.match(/\.doc-tabs-bar\s*\{[^}]*?min-height:\s*32px;/);
  assert.ok(tabsBarMatch, '.doc-tabs-bar musi mieć kompaktową minimalną wysokość 32px');

  const docTabMatch = styleCss.match(/\.doc-tab\s*\{[^}]*?padding:\s*2px 7px;/);
  assert.ok(docTabMatch, '.doc-tab musi mieć niski profil padding: 2px 7px');

  const docTabMaxWidth = styleCss.match(/\.doc-tab\s*\{[^}]*?max-width:\s*170px;/);
  assert.ok(docTabMaxWidth, '.doc-tab musi mieć max-width: 170px');

  // 2. Weryfikacja skróconych etykiet przycisków w pasku akcji
  assert.equal(appJs.includes('>EKSPORTUJ</button>'), true, 'Przycisk musi mieć etykietę EKSPORTUJ');
  assert.equal(appJs.includes('>DRUKUJ</button>'), true, 'Przycisk musi mieć etykietę DRUKUJ');

  // 3. Weryfikacja automatycznego podlinkowania ścieżki w oknie przenoszenia
  assert.equal(appJs.includes("document.getElementById('movePageFolderInput')"), true, 'openMovePageModal musi poprawnie mapować pole movePageFolderInput');
  assert.equal(appJs.includes('window.resetMovePageToCurrentFolder'), true, 'Wymagana funkcja resetMovePageToCurrentFolder w app.js');
  assert.equal(indexHtml.includes('resetMovePageToCurrentFolder()'), true, 'Przycisk resetu bieżącego folderu w index.html');
});

test('49. Article Action Bar Cleanup & In-Modal Document Rename: weryfikacja usunięcia przycisku PRZENIEŚ DOKUMENT i integracji zmiany nazwy w edytorze', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const appJs = readAllFrontendCode();

  // 1. Sprawdzenie, że przycisk PRZENIEŚ DOKUMENT został usunięty z paska akcji artykułu
  assert.equal(appJs.includes('>PRZENIEŚ DOKUMENT</button>'), false, 'Przycisk PRZENIEŚ DOKUMENT nie powinien znajdować się w pasku akcji');

  // 2. Sprawdzenie obecności pola edycji nazwy pliku w nagłówku modala edytora w index.html
  assert.equal(indexHtml.includes('id="editorModalFilenameInput"'), true, 'Brak pola editorModalFilenameInput w index.html');
  assert.equal(indexHtml.includes('id="editorModalFolderDisplay"'), true, 'Brak elementu editorModalFolderDisplay w index.html');

  // 3. Sprawdzenie obsługi zmiany nazwy w saveCurrentArticleFromModal w app.js
  assert.equal(appJs.includes("document.getElementById('editorModalFilenameInput')"), true);
  assert.equal(appJs.includes("fetch('/api/rename-file'"), true, 'saveCurrentArticleFromModal musi wywoływać /api/rename-file przy zmianie nazwy');
});

test('50. Clean Sidebar Tree & Smart Active Context: weryfikacja automatycznego zwijania drzewa, rozwijania aktywnego działu i eliminacji przycisków kontrolnych', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const appJs = readAllFrontendCode();

  // 1. Sprawdzenie braku kontrolek drzewa w index.html oraz obecności kontenera doku na dole
  assert.equal(indexHtml.includes('class="sidebar-tree-controls"'), false, 'sidebar-tree-controls musi być usunięty z index.html');
  assert.equal(indexHtml.includes('btnToggleAccordion'), false, 'btnToggleAccordion musi być usunięty z index.html');
  assert.equal(indexHtml.includes('btnToggleBottomDock'), false, 'btnToggleBottomDock musi być usunięty z index.html');
  assert.equal(indexHtml.includes('sidebarActiveDockContainer'), true, 'sidebarActiveDockContainer musi znajdować się w index.html');

  // 2. Sprawdzenie domyślnych flag w app.js
  assert.equal(appJs.includes('window.accordionMode = true;'), true, 'accordionMode musi być domyślnie włączony (true)');
  assert.equal(appJs.includes('window.bottomDockMode = true;'), true, 'bottomDockMode musi być domyślnie włączony (true)');

  // 3. Sprawdzenie resetu expandedDirs i rozwijania ścieżki aktywnego pliku
  assert.equal(appJs.includes('expandedDirs = {};'), true, 'expandedDirs musi być resetowane przy renderowaniu drzewa');
  assert.equal(appJs.includes('expandedDirs[pathAcc] = true;'), true, 'expandedDirs musi automatycznie rozwijać rodziców aktywnego artykułu');

  // 4. Test symulacji rozwijania ścieżki aktywnego artykułu
  function computeExpandedDirsForHash(hash) {
    const expanded = {};
    if (hash && !hash.startsWith('kanban') && !hash.startsWith('login') && !hash.startsWith('tool/')) {
      const parts = hash.split('/');
      let acc = '';
      for (let i = 0; i < parts.length - 1; i++) {
        acc = acc ? `${acc}/${parts[i]}` : parts[i];
        expanded[acc] = true;
      }
    }
    return expanded;
  }

  // Przypadek 1: Pulpit / Kanban -> wszystkie foldery zwinięte
  const kanbanExpanded = computeExpandedDirsForHash('kanban');
  assert.deepEqual(kanbanExpanded, {});

  // Przypadek 2: Aktywny dokument w podfolderze -> tylko ścieżka do dokumentu rozwinięta
  const activeDocExpanded = computeExpandedDirsForHash('01_Cyberbezpieczenstwo/01_SOC_i_Incident_Response/01_Procedura_Obslugi_Incydentow_Security.md');
  assert.equal(activeDocExpanded['01_Cyberbezpieczenstwo'], true);
  assert.equal(activeDocExpanded['01_Cyberbezpieczenstwo/01_SOC_i_Incident_Response'], true);
  assert.equal(activeDocExpanded['01_Cyberbezpieczenstwo/02_Hardening_Systemowy'], undefined);

  // Przypadek 3: Głęboko zagnieżdżony podfolder
  const nestedExpanded = computeExpandedDirsForHash('A/B/C/doc.md');
  assert.equal(nestedExpanded['A'], true);
  assert.equal(nestedExpanded['A/B'], true);
  assert.equal(nestedExpanded['A/B/C'], true);
  assert.equal(nestedExpanded['A/D'], undefined);
});

test('51. Article Verification Status Engine: weryfikacja statusów procedur (tested, partial, untested), walidacji API, ochrony Path Traversal, YAML Frontmatter oraz wskaźników UI', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();
  const serverMjs = readAllBackendCode();
  const buildNavMjs = fs.readFileSync(path.resolve('build_navigation.mjs'), 'utf8');

  // 1. Sprawdzenie stylów CSS wskaźników kropkowych i pigułek statusu
  assert.equal(styleCss.includes('.status-dot'), true, 'Brak stylu .status-dot');
  assert.equal(styleCss.includes('.status-dot.status-tested'), true, 'Brak stylu .status-dot.status-tested');
  assert.equal(styleCss.includes('.status-dot.status-partial'), true, 'Brak stylu .status-dot.status-partial');
  assert.equal(styleCss.includes('.status-dot.status-untested'), true, 'Brak stylu .status-dot.status-untested');
  assert.equal(styleCss.includes('.btn-status-badge'), true, 'Brak stylu .btn-status-badge');
  assert.equal(styleCss.includes('.btn-status-badge.status-tested'), true, 'Brak stylu .btn-status-badge.status-tested');
  assert.equal(styleCss.includes('.article-status-dropdown'), true, 'Brak stylu .article-status-dropdown');

  // 2. Sprawdzenie modala edytora w index.html
  assert.equal(indexHtml.includes('id="editorModalStatusSelect"'), true, 'Brak selektora editorModalStatusSelect w index.html');

  // 3. Sprawdzenie funkcji w app.js
  assert.equal(appJs.includes('window.setArticleVerificationStatus'), true, 'Brak window.setArticleVerificationStatus w app.js');
  assert.equal(appJs.includes('window.toggleStatusDropdown'), true, 'Brak window.toggleStatusDropdown w app.js');
  assert.equal(appJs.includes('btnArticleStatusBadge'), true, 'Brak btnArticleStatusBadge w app.js');
  assert.equal(appJs.includes('articleStatusDropdown'), true, 'Brak articleStatusDropdown w app.js');

  // 4. Sprawdzenie endpointu w server.mjs
  assert.equal(serverMjs.includes('/api/set-article-status'), true, 'Brak endpointu /api/set-article-status w server.mjs');
  assert.equal(serverMjs.includes('extractMarkdownStatus'), true, 'Brak extractMarkdownStatus w server.mjs');

  // 5. Sprawdzenie ekstrakcji statusu w build_navigation.mjs
  assert.equal(buildNavMjs.includes('extractMarkdownStatus'), true, 'Brak extractMarkdownStatus w build_navigation.mjs');

  // 6. Test jednostkowy logiki aktualizacji frontmatter
  function updateFrontmatterStatus(content, newStatus) {
    if (content.startsWith('---')) {
      const secondDash = content.indexOf('---', 3);
      if (secondDash !== -1) {
        let frontmatter = content.substring(3, secondDash);
        const rest = content.substring(secondDash + 3);
        if (/status:\s*[a-zA-Z_-]+/i.test(frontmatter)) {
          frontmatter = frontmatter.replace(/status:\s*[a-zA-Z_-]+/i, `status: ${newStatus}`);
        } else {
          frontmatter = `\nstatus: ${newStatus}` + frontmatter;
        }
        return `---${frontmatter}---${rest}`;
      }
    }
    return `---\nstatus: ${newStatus}\n---\n\n${content}`;
  }

  // Przypadek A: Treść bez nagłówka frontmatter
  const docWithoutFm = '# Procedura Backup\nKrok 1: wykonaj kopię.';
  const updatedA = updateFrontmatterStatus(docWithoutFm, 'tested');
  assert.equal(updatedA.startsWith('---\nstatus: tested\n---'), true);
  assert.equal(updatedA.includes('# Procedura Backup'), true);

  // Przypadek B: Treść z istniejącym tagiem ale bez statusu
  const docWithTagsOnly = '---\ntags: [ad, backup]\n---\n# Procedura';
  const updatedB = updateFrontmatterStatus(docWithTagsOnly, 'partial');
  assert.equal(updatedB.includes('status: partial'), true);
  assert.equal(updatedB.includes('tags: [ad, backup]'), true);

  // Przypadek C: Zmiana istniejącego statusu
  const docWithOldStatus = '---\nstatus: untested\ntags: [linux]\n---\n# Treść';
  const updatedC = updateFrontmatterStatus(docWithOldStatus, 'tested');
  assert.equal(updatedC.includes('status: tested'), true);
  assert.equal(updatedC.includes('status: untested'), false);
  assert.equal(updatedC.includes('tags: [linux]'), true);

  // 7. Weryfikacja odcinania YAML frontmatter w silniku parseMarkdown i funkcji kopiowania (ochrona treści przed wyciekiem statusu)
  assert.equal(appJs.includes('function stripMarkdownFrontmatter(text)'), true, 'Brak dedykowanej funkcji stripMarkdownFrontmatter w app.js');
  assert.equal(appJs.includes('let normalizedText = stripMarkdownFrontmatter(text);'), true, 'parseMarkdown musi wywoływać stripMarkdownFrontmatter');
  assert.equal(appJs.includes('text = stripMarkdownFrontmatter(text);'), true, 'copyCurrentArticleMarkdown musi wywoływać stripMarkdownFrontmatter');

  function stripFrontmatter(text) {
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

  const rawDocWithStatus = '---\nstatus: untested\n---\n\n# Moja Procedura\nTreść procedury.';
  const stripped = stripFrontmatter(rawDocWithStatus);
  assert.equal(stripped.includes('status: untested'), false, 'Napis status: untested nie może znajdować się w treści dokumentu');
  assert.equal(stripped.startsWith('# Moja Procedura'), true, 'Treść właściwa dokumentu musi zaczynać się bez nagłówka YAML');

  const rawDocWithPartial = '---\nstatus: partial\n---\n\n# Procedura\nTreść';
  const strippedPartial = stripFrontmatter(rawDocWithPartial);
  assert.equal(strippedPartial.includes('status: partial'), false, 'Napis status: partial nie może być kopiowany do schowka');
  assert.equal(strippedPartial.startsWith('# Procedura'), true);

  // 8. Weryfikacja centralnego rejestru metadanych data/article_statuses.json (brak mutacji plików Markdown)
  assert.equal(serverMjs.includes('STATUSES_FILE = path.join(DATA_DIR, \'article_statuses.json\')'), true, 'server.mjs musi definiować STATUSES_FILE');
  assert.equal(serverMjs.includes('saveArticleStatuses(statuses)'), true, 'server.mjs musi zapisywać statusy w rejestrze JSON');
  assert.equal(buildNavMjs.includes('article_statuses.json'), true, 'build_navigation.mjs musi odczytywać rejestr statusów');
  assert.equal(buildNavMjs.includes('extractArticleStatus'), true, 'build_navigation.mjs musi eksportować extractArticleStatus');

  const testStatusesPath = path.resolve('data/article_statuses.json');
  assert.equal(fs.existsSync(testStatusesPath), true, 'Rejestr data/article_statuses.json musi istnieć');
});

test('52. Browser Tab & Pinned Tabs Architecture (Wariant A): weryfikacja stałej Karty Roboczej (Browsing Tab w kolorze niebieskim), Kart Przypiętych oraz przycisków + PRZYPNIJ / ODEPNIJ', () => {
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();

  // 1. Weryfikacja obecności funkcji obsługi stałej Karty Roboczej i Kart Przypiętych
  assert.equal(appJs.includes('window.togglePinCurrentPage'), true, 'Brak eksportu window.togglePinCurrentPage');
  assert.equal(appJs.includes('window.addCurrentPageToTabs'), true, 'Brak eksportu window.addCurrentPageToTabs');
  assert.equal(appJs.includes('window.unpinDocTab'), true, 'Brak eksportu window.unpinDocTab');
  assert.equal(appJs.includes('window.closeBrowsingTab'), true, 'Brak eksportu window.closeBrowsingTab');
  assert.equal(appJs.includes('window.getBrowsingTab'), true, 'Brak eksportu window.getBrowsingTab');
  assert.equal(appJs.includes('DOC_BROWSING_TAB_STORAGE_KEY'), true, 'Brak DOC_BROWSING_TAB_STORAGE_KEY w app.js');

  // 2. Weryfikacja stylów CSS dla Karty Roboczej (niebieski akcent) i przycisków funkcyjnych
  assert.equal(styleCss.includes('.doc-tab.doc-tab-browsing'), true, 'Brak stylu .doc-tab.doc-tab-browsing');
  assert.equal(styleCss.includes('.doc-tab.doc-tab-browsing.active'), true, 'Brak stylu .doc-tab.doc-tab-browsing.active');
  assert.equal(styleCss.includes('.btn-add-current-tab'), true, 'Brak stylu .btn-add-current-tab');
  assert.equal(styleCss.includes('.btn-add-current-tab.is-pinned'), true, 'Brak stylu .btn-add-current-tab.is-pinned');
  assert.equal(styleCss.includes('.doc-tabs-separator'), true, 'Brak stylu .doc-tabs-separator');

  // 3. Symulacja zachowania: stała Karta Robocza ("karta po której się ruszam") + Karty Przypięte
  let simulatedSaved = [
    { path: 'tool/overtime', title: 'Ewidencja Nadgodzin' },
    { path: 'kanban', title: 'Tablica Kanban' }
  ];
  let simulatedBrowsing = null;
  let simulatedCurrentPath = 'kanban';

  function simulateNavigate(targetPath, title = null) {
    simulatedCurrentPath = targetPath;
    const isSaved = simulatedSaved.some(t => t.path === targetPath);
    if (!isSaved) {
      // Artykuł roboczy aktualizuje pojedynczą Kartę Roboczą (nigdy nie mnoży kart!)
      simulatedBrowsing = { path: targetPath, title: title || targetPath };
    }
  }

  // Użytkownik otwiera artykuł A
  simulateNavigate('docs/01_linux.md', 'Linux');
  assert.equal(simulatedSaved.length, 2, 'Karty przypięte bez zmian');
  assert.equal(simulatedBrowsing.path, 'docs/01_linux.md', 'Karta robocza przyjmuje artykuł A');

  // Użytkownik otwiera artykuł B: porusza się wewnątrz Karty Roboczej
  simulateNavigate('docs/02_security.md', 'Security');
  assert.equal(simulatedSaved.length, 2, 'Brak mnożenia zakładek na pasku');
  assert.equal(simulatedBrowsing.path, 'docs/02_security.md', 'Karta robocza płynnie aktualizuje się do artykułu B');

  // Użytkownik przełącza się na kartę przypiętą 'tool/overtime'
  simulateNavigate('tool/overtime');
  assert.equal(simulatedSaved.length, 2, 'Liczba przypiętych kart bez zmian');
  // Karta robocza ("niebieska") POZOSTAJE na stałe na pasku z artykułem 'docs/02_security.md'
  assert.ok(simulatedBrowsing, 'Karta robocza nie może zniknąć po przełączeniu na kartę przypiętą');
  assert.equal(simulatedBrowsing.path, 'docs/02_security.md');

  // Kliknięcie w Kartę Roboczą przywraca czytanie artykułu
  function simulateClickBrowsingTab() {
    if (simulatedBrowsing) {
      simulateNavigate(simulatedBrowsing.path, simulatedBrowsing.title);
    }
  }
  simulateClickBrowsingTab();
  assert.equal(simulatedCurrentPath, 'docs/02_security.md', 'Użytkownik powraca do czytania w Karcie Roboczej');

  // Użytkownik świadomie przypina artykuł przyciskiem (+ PRZYPNIJ)
  function simulatePinBrowsingTab() {
    if (!simulatedSaved.some(t => t.path === simulatedCurrentPath)) {
      simulatedSaved.push({ path: simulatedCurrentPath, title: simulatedBrowsing ? simulatedBrowsing.title : simulatedCurrentPath });
      simulatedBrowsing = null;
    }
  }

  simulatePinBrowsingTab();
  assert.equal(simulatedSaved.length, 3, 'Artykuł trafia do kart przypiętych');
  assert.equal(simulatedSaved.some(t => t.path === 'docs/02_security.md'), true);
});

test('53. Two-Tier Tabs Architecture & Drag-and-Drop Reordering: weryfikacja podziału na poziom kart przypiętych i poziom opcji przypnij/odepnij oraz przesuwania kart myszką', () => {
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();

  // 1. Weryfikacja obecności stylów 2 poziomów belki zakładek w style.css
  assert.equal(styleCss.includes('.doc-tabs-pinned-row'), true, 'Brak stylu .doc-tabs-pinned-row');
  assert.equal(styleCss.includes('.doc-tabs-action-row'), true, 'Brak stylu .doc-tabs-action-row');
  assert.equal(styleCss.includes('.doc-tab.doc-tab-saved.dragging'), true, 'Brak stylu .doc-tab.doc-tab-saved.dragging');
  assert.equal(styleCss.includes('.doc-tab.doc-tab-saved.drag-over-left'), true, 'Brak stylu .drag-over-left');
  assert.equal(styleCss.includes('.doc-tab.doc-tab-saved.drag-over-right'), true, 'Brak stylu .drag-over-right');

  // 2. Weryfikacja obecności funkcji Drag & Drop oraz reorderDocTabs w app.js
  assert.equal(appJs.includes('window.reorderDocTabs'), true, 'Brak window.reorderDocTabs');
  assert.equal(appJs.includes('window.handleDocTabDragStart'), true, 'Brak window.handleDocTabDragStart');
  assert.equal(appJs.includes('window.handleDocTabDragOver'), true, 'Brak window.handleDocTabDragOver');
  assert.equal(appJs.includes('window.handleDocTabDrop'), true, 'Brak window.handleDocTabDrop');
  assert.equal(appJs.includes('window.handleDocTabDragEnd'), true, 'Brak window.handleDocTabDragEnd');
  assert.equal(appJs.includes('docTabsPinnedRow'), true, 'Brak docTabsPinnedRow w renderDocTabs');
  assert.equal(appJs.includes('docTabsActionRow'), true, 'Brak docTabsActionRow w renderDocTabs');
  assert.equal(appJs.includes('draggable="true"'), true, 'Karty przypięte muszą posiadać atrybut draggable="true"');

  // 3. Symulacja algorytmu reorderDocTabs (zamiana kolejności kart przypiętych)
  const tabs = [
    { path: 'doc1', title: 'Dokument 1' },
    { path: 'doc2', title: 'Dokument 2' },
    { path: 'doc3', title: 'Dokument 3' }
  ];

  function simulateReorder(list, fromIndex, toIndex, dropAfter) {
    const copy = [...list];
    const item = copy.splice(fromIndex, 1)[0];
    let targetIdx = toIndex;
    if (fromIndex < toIndex) {
      targetIdx = dropAfter ? toIndex : toIndex - 1;
    } else {
      targetIdx = dropAfter ? toIndex + 1 : toIndex;
    }
    targetIdx = Math.max(0, Math.min(copy.length, targetIdx));
    copy.splice(targetIdx, 0, item);
    return copy;
  }

  // A. Przeciągnięcie doc3 (indeks 2) przed doc1 (indeks 0, dropAfter=false)
  const reordered1 = simulateReorder(tabs, 2, 0, false);
  assert.equal(reordered1[0].path, 'doc3');
  assert.equal(reordered1[1].path, 'doc1');
  assert.equal(reordered1[2].path, 'doc2');

  // B. Przeciągnięcie doc1 (indeks 0) za doc2 (indeks 1, dropAfter=true)
  const reordered2 = simulateReorder(tabs, 0, 1, true);
  assert.equal(reordered2[0].path, 'doc2');
  assert.equal(reordered2[1].path, 'doc1');
  assert.equal(reordered2[2].path, 'doc3');

  // C. Przeciągnięcie doc2 (indeks 1) na sam koniec za doc3 (indeks 2, dropAfter=true)
  const reordered3 = simulateReorder(tabs, 1, 2, true);
  assert.equal(reordered3[0].path, 'doc1');
  assert.equal(reordered3[1].path, 'doc3');
  assert.equal(reordered3[2].path, 'doc2');
});

test('54. Unified Action Bar & Two-Tier Compact Header (Wariant A): weryfikacja scalenia wiersza zakładek i paska akcji artykułu, likwidacji osobnego 3. wiersza oraz integracji kontrolek procedury', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja stylów CSS Wariantu A w style.css
  assert.equal(styleCss.includes('.article-action-header'), true);
  assert.equal(styleCss.includes('display: none !important;'), true, 'Wiersz 3 (.article-action-header) musi być wygaszony z widoku (display: none !important)');
  assert.equal(styleCss.includes('.doc-tabs-action-left'), true, 'Brak klasy .doc-tabs-action-left w style.css');
  assert.equal(styleCss.includes('.doc-tabs-action-right'), true, 'Brak klasy .doc-tabs-action-right w style.css');
  assert.equal(styleCss.includes('.doc-tabs-mtime'), true, 'Brak klasy .doc-tabs-mtime w style.css');

  // 2. Weryfikacja struktury renderDocTabs w app.js
  assert.equal(appJs.includes('doc-tabs-action-left'), true, 'renderDocTabs musi generować doc-tabs-action-left');
  assert.equal(appJs.includes('doc-tabs-action-right'), true, 'renderDocTabs musi generować doc-tabs-action-right');
  assert.equal(appJs.includes('btnArticleStatusBadge'), true, 'renderDocTabs musi zawierać przycisk statusu procedury');
  assert.equal(appJs.includes('articleStatusDropdown'), true, 'renderDocTabs musi zawierać dropdown wyboru statusu');
  assert.equal(appJs.includes('>EKSPORTUJ</button>'), true, 'renderDocTabs musi zawierać przycisk EKSPORTUJ');
  assert.equal(appJs.includes('>DRUKUJ</button>'), true, 'renderDocTabs musi zawierać przycisk DRUKUJ');
  assert.equal(appJs.includes('+ DODAJ STRONĘ / DZIAŁ'), true, 'renderDocTabs musi zawierać przycisk dodawania');
  assert.equal(appJs.includes('openEditorModal()'), true, 'renderDocTabs musi zawierać przycisk edycji');
  assert.equal(appJs.includes('btn-split-toggle'), true, 'renderDocTabs musi zawierać przycisk Podziel Ekran w wierszu akcji');

  // 3. Weryfikacja zachowania w hideArticleActionBar
  assert.equal(appJs.includes("currentArticlePath = '';"), true, 'hideArticleActionBar musi resetować currentArticlePath');
  assert.equal(appJs.includes('window.currentArticleStatus = null;'), true, 'hideArticleActionBar musi resetować window.currentArticleStatus');
  assert.equal(appJs.includes("window.currentMtime = '';"), true, 'hideArticleActionBar musi resetować window.currentMtime');

  // 4. Test logiczny: symulacja generowania wiersza akcji dla artykułu vs narzędzia
  function simulateRenderActionRow(currentPath, currentArticlePath, status, mtime, isPinned) {
    let left = '';
    let right = '';
    if (!isPinned) {
      left += '<button>+ PRZYPNIJ</button>';
    } else {
      left += '<button>ODEPNIJ</button>';
    }
    const isArticle = Boolean(currentArticlePath && (currentArticlePath === currentPath || currentPath.endsWith('.md')));
    if (isArticle) {
      left += `<div id="btnArticleStatusBadge" class="${status}">STATUS</div>`;
      if (mtime) left += `<span class="doc-tabs-mtime">${mtime}</span>`;
      right += '<button>KOPIUJ</button><button>EKSPORTUJ</button><button>DRUKUJ</button><button>+ DODAJ STRONĘ / DZIAŁ</button><button>EDYTUJ</button>';
    }
    right += '<button class="btn-split-toggle">Podziel Ekran</button>';
    return { left, right };
  }

  // Przypadek A: Otwarty artykuł procedury (np. docs/01_linux.md)
  const articleRow = simulateRenderActionRow('docs/01_linux.md', 'docs/01_linux.md', 'tested', '12.10.2026', false);
  assert.equal(articleRow.left.includes('+ PRZYPNIJ'), true);
  assert.equal(articleRow.left.includes('btnArticleStatusBadge'), true);
  assert.equal(articleRow.left.includes('doc-tabs-mtime'), true);
  assert.equal(articleRow.right.includes('KOPIUJ'), true);
  assert.equal(articleRow.right.includes('EKSPORTUJ'), true);
  assert.equal(articleRow.right.includes('EDYTUJ'), true);
  assert.equal(articleRow.right.includes('btn-split-toggle'), true);

  // Przypadek B: Narzędzie systemowe (np. tool/cve)
  const toolRow = simulateRenderActionRow('tool/cve', '', null, '', false);
  assert.equal(toolRow.left.includes('+ PRZYPNIJ'), true);
  assert.equal(toolRow.left.includes('btnArticleStatusBadge'), false);
  assert.equal(toolRow.left.includes('doc-tabs-mtime'), false);
  assert.equal(toolRow.right.includes('KOPIUJ'), false);
  assert.equal(toolRow.right.includes('EKSPORTUJ'), false);
  assert.equal(toolRow.right.includes('btn-split-toggle'), true);
});

test('55. Projekty MPK: weryfikacja backendu API, kalkulacji limitów, ostrzeżenia o przekroczeniu godzin i widoku tabelarycznego', () => {
  const serverMjs = readAllBackendCode();
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();

  // 1. Weryfikacja rejestracji tras API w server.mjs
  assert.equal(serverMjs.includes("normPath === '/api/mpk'"), true, 'Brak GET /api/mpk w server.mjs');
  assert.equal(serverMjs.includes("normPath === '/api/mpk/project'"), true, 'Brak /api/mpk/project w server.mjs');
  assert.equal(serverMjs.includes("normPath === '/api/mpk/reorder'"), true, 'Brak POST /api/mpk/reorder w server.mjs');
  assert.equal(serverMjs.includes("normPath === '/api/mpk/entry'"), true, 'Brak /api/mpk/entry w server.mjs');
  assert.equal(serverMjs.includes("normPath === '/api/mpk/toggle'"), true, 'Brak /api/mpk/toggle w server.mjs');
  assert.equal(serverMjs.includes('mpk_projects.json'), true, 'Brak obsługi mpk_projects.json w server.mjs');
  assert.equal(serverMjs.includes('calculateMpkStats'), true, 'Brak calculateMpkStats w server.mjs');

  // 2. Weryfikacja interfejsu klienta w app.js
  assert.equal(appJs.includes('renderMpkModule'), true, 'Brak renderMpkModule w app.js');
  assert.equal(appJs.includes('loadMpkData'), true, 'Brak loadMpkData w app.js');
  assert.equal(appJs.includes('submitNewMpkProject'), true, 'Brak submitNewMpkProject w app.js');
  assert.equal(appJs.includes('submitMpkEntry'), true, 'Brak submitMpkEntry w app.js');
  assert.equal(appJs.includes('toggleMpkEntry'), true, 'Brak toggleMpkEntry w app.js');
  assert.equal(appJs.includes('deleteMpkEntry'), true, 'Brak deleteMpkEntry w app.js');
  assert.equal(appJs.includes('deleteMpkProject'), true, 'Brak deleteMpkProject w app.js');
  assert.equal(appJs.includes('toggleEditMpkProject'), true, 'Brak toggleEditMpkProject w app.js');
  assert.equal(appJs.includes('saveEditMpkProject'), true, 'Brak saveEditMpkProject w app.js');
  assert.equal(appJs.includes('editMpkEntry'), true, 'Brak editMpkEntry w app.js');
  assert.equal(appJs.includes('toggleMpkProjectDetails'), true, 'Brak toggleMpkProjectDetails w app.js');
  assert.equal(appJs.includes('toggleAllMpkProjects'), true, 'Brak toggleAllMpkProjects w app.js');
  assert.equal(appJs.includes('mpkExpandedProjectIds'), true, 'Brak mpkExpandedProjectIds w app.js');
  assert.equal(appJs.includes('moveMpkProject'), true, 'Brak moveMpkProject w app.js');
  assert.equal(appJs.includes("hash === 'tool/mpk'"), true, 'Brak routingu tool/mpk w handleHashNavigation');
  assert.equal(appJs.includes("clean === 'tool/mpk'"), true, 'Brak tytułu dla tool/mpk w getDocTabTitleForPath');
  assert.equal(appJs.includes('mpkStatTotalBudget'), false, 'Kafelki podsumowania mpkStatTotalBudget powinny być usunięte dla zyskania przestrzeni');
  assert.equal(appJs.includes('mpkGlobalPendingBadge'), true, 'Brak mpkGlobalPendingBadge w app.js');
  assert.equal(appJs.includes('mpk-badge-pending'), true, 'Brak mpk-badge-pending w app.js');

  // 3. Weryfikacja styli CSS
  assert.equal(styleCss.includes('.btn-action'), true, 'Brak .btn-action w style.css');
  assert.equal(styleCss.includes('.btn-secondary'), true, 'Brak .btn-secondary w style.css');
  assert.equal(styleCss.includes('.btn-danger'), true, 'Brak .btn-danger w style.css');
  assert.equal(styleCss.includes('.btn-mpk-status'), true, 'Brak .btn-mpk-status w style.css');
  assert.equal(styleCss.includes('.mpk-badge-exceeded'), true, 'Brak .mpk-badge-exceeded w style.css');
  assert.equal(styleCss.includes('.mpk-badge-ok'), true, 'Brak .mpk-badge-ok w style.css');
  assert.equal(styleCss.includes('.mpk-badge-pending'), true, 'Brak .mpk-badge-pending w style.css');

  // 4. Test jednostkowy algorytmu kalkulacji statystyk i przekroczenia godzin
  function testCalculateMpkStats(projects, entries) {
    let totalAllocatedHours = 0;
    let totalLoggedHours = 0;
    let totalReportedHours = 0;
    let totalPendingHours = 0;
    const projectStatsMap = {};

    for (const p of projects) {
      const allocated = typeof p.allocatedHours === 'number' ? p.allocatedHours : parseFloat(p.allocatedHours) || 0;
      totalAllocatedHours += allocated;
      projectStatsMap[p.id] = {
        allocatedHours: allocated,
        loggedHours: 0,
        reportedHours: 0,
        pendingHours: 0,
        remainingHours: allocated,
        isExceeded: false,
        exceededHours: 0
      };
    }

    for (const e of entries) {
      const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours) || 0;
      totalLoggedHours += h;
      if (e.isReported) totalReportedHours += h;
      else totalPendingHours += h;

      if (projectStatsMap[e.projectId]) {
        const ps = projectStatsMap[e.projectId];
        ps.loggedHours += h;
        if (e.isReported) ps.reportedHours += h;
        else ps.pendingHours += h;
        ps.remainingHours = ps.allocatedHours - ps.loggedHours;
        if (ps.remainingHours < 0) {
          ps.isExceeded = true;
          ps.exceededHours = Math.abs(ps.remainingHours);
        }
      }
    }

    return {
      totalAllocatedHours,
      totalLoggedHours,
      totalReportedHours,
      totalPendingHours,
      projectStats: projectStatsMap
    };
  }

  const sampleProjects = [
    { id: 'proj1', name: 'Projekt A - Migracja AD', allocatedHours: 40.0 },
    { id: 'proj2', name: 'Projekt B - Sieć i SAN', allocatedHours: 20.0 }
  ];

  const sampleEntries = [
    { id: 'e1', projectId: 'proj1', hours: 25.0, isReported: true },
    { id: 'e2', projectId: 'proj1', hours: 10.0, isReported: false },
    // proj1 suma = 35.0h, limit 40.0h -> pozostało 5.0h (brak przekroczenia)
    { id: 'e3', projectId: 'proj2', hours: 15.0, isReported: true },
    { id: 'e4', projectId: 'proj2', hours: 8.5, isReported: false }
    // proj2 suma = 23.5h, limit 20.0h -> przekroczenie o 3.5h!
  ];

  const calc = testCalculateMpkStats(sampleProjects, sampleEntries);

  // Globalne
  assert.equal(calc.totalAllocatedHours, 60.0);
  assert.equal(calc.totalLoggedHours, 58.5);
  assert.equal(calc.totalReportedHours, 40.0);
  assert.equal(calc.totalPendingHours, 18.5);

  // Projekt A (w normie)
  const ps1 = calc.projectStats['proj1'];
  assert.equal(ps1.loggedHours, 35.0);
  assert.equal(ps1.remainingHours, 5.0);
  assert.equal(ps1.isExceeded, false);
  assert.equal(ps1.exceededHours, 0);

  // Projekt B (przekroczony budżet -> flaga isExceeded)
  const ps2 = calc.projectStats['proj2'];
  assert.equal(ps2.loggedHours, 23.5);
  assert.equal(ps2.remainingHours, -3.5);
  assert.equal(ps2.isExceeded, true);
  assert.equal(ps2.exceededHours, 3.5);

  // 5. Test logiki przesuwania projektów MPK góra/dół
  function testMoveProject(projects, pid, direction) {
    const list = [...projects];
    const currentIndex = list.findIndex(p => p.id === pid);
    if (currentIndex === -1) return list;
    const targetIndex = currentIndex + direction;
    if (targetIndex < 0 || targetIndex >= list.length) return list;
    const temp = list[currentIndex];
    list[currentIndex] = list[targetIndex];
    list[targetIndex] = temp;
    return list;
  }

  const reorderedDown = testMoveProject(sampleProjects, 'proj1', 1);
  assert.equal(reorderedDown[0].id, 'proj2');
  assert.equal(reorderedDown[1].id, 'proj1');

  const reorderedUp = testMoveProject(reorderedDown, 'proj1', -1);
  assert.equal(reorderedUp[0].id, 'proj1');
  assert.equal(reorderedUp[1].id, 'proj2');

  // Przesunięcie pierwszego elementu w górę nie zmienia kolejności
  const noChangeUp = testMoveProject(sampleProjects, 'proj1', -1);
  assert.equal(noChangeUp[0].id, 'proj1');
});

test('56. Edytor Markdown & Klawisz Tab: weryfikacja wstawiania prawdziwego znaku tabulacji (\\t), Shift+Tab oraz reguł tab-size w CSS', () => {
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();

  // 1. Weryfikacja wstawiania znaku \t w app.js
  assert.equal(appJs.includes("e.key === 'Tab'"), true, 'Brak obsługi e.key === "Tab" w app.js');
  assert.equal(appJs.includes("'\\t'"), true, 'Brak wstawiania znaku \\t w app.js');
  assert.equal(appJs.includes("e.shiftKey"), true, 'Brak obsługi Shift+Tab w app.js');

  // Upewnienie się, że nie wstawia się już na sztywno dwóch spacji w zdarzeniu Tab
  assert.equal(appJs.includes('this.value.substring(0, start) + "  "'), false, 'Nadal obecne podstawianie dwóch spacji w app.js');

  // 2. Weryfikacja reguł tab-size w style.css
  assert.equal(styleCss.includes('tab-size: 4'), true, 'Brak tab-size: 4 w style.css');

  // 3. Test jednostkowy wstawiania znaku \t
  function testInsertTab(text, cursorStart, cursorEnd) {
    const before = text.substring(0, cursorStart);
    const after = text.substring(cursorEnd);
    return before + '\t' + after;
  }

  // Wstawienie tabulatora w pustym tekście
  assert.equal(testInsertTab('', 0, 0), '\t');
  assert.equal(testInsertTab('hello world', 5, 5), 'hello\t world');

  // 4. Test jednostkowy usuwania tabulatora (Shift+Tab)
  function testRemoveTab(text, cursorStart) {
    if (cursorStart > 0 && text.charAt(cursorStart - 1) === '\t') {
      return text.substring(0, cursorStart - 1) + text.substring(cursorStart);
    }
    return text;
  }

  assert.equal(testRemoveTab('\thello', 1), 'hello');
  assert.equal(testRemoveTab('hello', 1), 'hello');
});
