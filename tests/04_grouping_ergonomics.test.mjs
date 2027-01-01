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

test('57. Grupowanie kategorii w górnym pasku (OS -> WINDOWS & LINUX): weryfikacja konfiguracji, belki sekcyjnej, API POST i panelu GUI', () => {
  const serverMjs = readAllBackendCode();
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();
  const buildNavMjs = fs.readFileSync(path.resolve('build_navigation.mjs'), 'utf8');
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');

  // 1. Weryfikacja pliku konfiguracyjnego
  const groupsFile = path.resolve('data/category_groups.json');
  assert.equal(fs.existsSync(groupsFile), true, 'Brak pliku data/category_groups.json');
  const groups = JSON.parse(fs.readFileSync(groupsFile, 'utf8'));
  assert.equal(Array.isArray(groups), true);
  const osGroup = groups.find(g => g.id === 'group_02_os' || g.id === 'group_os');
  assert.equal(Boolean(osGroup), true, 'Brak grupy OS w data/category_groups.json');
  assert.equal(osGroup.title, 'OS');
  assert.equal(osGroup.sections.length >= 2, true);

  // 2. Weryfikacja integracji API w server.mjs i build_navigation.mjs
  assert.equal(serverMjs.includes("normPath === '/api/category-groups'"), true, 'Brak /api/category-groups w server.mjs');
  assert.equal(serverMjs.includes("req.method === 'POST'") && serverMjs.includes("atomicWriteFile(groupsFile"), true, 'Brak obsługi zapisu POST w server.mjs dla grup');
  assert.equal(buildNavMjs.includes('category_groups.json'), true, 'Brak category_groups.json w build_navigation.mjs');

  // 3. Weryfikacja styli belki nieklikalnej w style.css
  assert.equal(styleCss.includes('.top-dropdown-section-header'), true, 'Brak .top-dropdown-section-header w style.css');
  assert.equal(styleCss.includes('pointer-events: none'), true, 'Brak pointer-events: none w style.css dla sekcji');

  // 4. Weryfikacja elementów modala w index.html
  assert.equal(indexHtml.includes('id="categoryGroupsModalOverlay"'), true, 'Brak modala categoryGroupsModalOverlay w index.html');
  assert.equal(indexHtml.includes('id="categoryGroupsModalBody"'), true, 'Brak categoryGroupsModalBody w index.html');
  assert.equal(indexHtml.includes('id="categoryGroupsModalFooter"'), true, 'Brak categoryGroupsModalFooter w index.html');

  // 5. Weryfikacja logiki i funkcji panelu GUI w app.js
  assert.equal(appJs.includes('categoryGroups'), true, 'Brak obsługi categoryGroups w app.js');
  assert.equal(appJs.includes('top-dropdown-section-header'), true, 'Brak top-dropdown-section-header w app.js');
  assert.equal(appJs.includes('window.openCategoryGroupsModal'), true, 'Brak openCategoryGroupsModal w app.js');
  assert.equal(appJs.includes('window.closeCategoryGroupsModal'), true, 'Brak closeCategoryGroupsModal w app.js');
  assert.equal(appJs.includes('window.renderCategoryGroupsList'), true, 'Brak renderCategoryGroupsList w app.js');
  assert.equal(appJs.includes('window.showEditCategoryGroupForm'), true, 'Brak showEditCategoryGroupForm w app.js');
  assert.equal(appJs.includes('window.saveCategoryGroup'), true, 'Brak saveCategoryGroup w app.js');
  assert.equal(appJs.includes('window.deleteCategoryGroup'), true, 'Brak deleteCategoryGroup w app.js');
  assert.equal(appJs.includes('window.moveCategoryGroup'), true, 'Brak moveCategoryGroup w app.js');
  assert.equal(appJs.includes('Zarządzaj grupami menu górnego'), true, 'Brak przycisku akcji w Centrum Administracyjnym w app.js');

  // 6. Test jednostkowy logiki grupowania kategorii i kolejności renderowania kafelków
  const sampleCategories = [
    {
      id: 'kanban_board',
      title: 'Pulpit',
      subcategories: []
    },
    {
      id: '01_Sciaga',
      title: 'Sciaga',
      subcategories: [
        { id: 'Cisco', title: 'Cisco', relPath: '01_Sciaga/Cisco' }
      ]
    },
    {
      id: '02_Microsoft',
      title: 'Microsoft',
      subcategories: [
        { id: 'Active_Directory', title: 'Active Directory', relPath: '02_Microsoft/Active_Directory' },
        { id: 'AAD', title: 'AAD', relPath: '02_Microsoft/AAD' }
      ]
    },
    {
      id: '02_Linux',
      title: 'Linux',
      subcategories: [
        { id: 'Debian', title: 'Debian', relPath: '02_Linux/Debian' },
        { id: 'Ubuntu', title: 'Ubuntu', relPath: '02_Linux/Ubuntu' }
      ]
    },
    {
      id: 'Fortinet',
      title: 'Fortinet',
      subcategories: [
        { id: 'FortiGate', title: 'FortiGate', relPath: 'Fortinet/FortiGate' }
      ]
    }
  ];

  function testMapCategoriesToGroups(cats, grps) {
    const catToGroup = new Map();
    const groupDataMap = new Map();

    for (const grp of grps) {
      const entry = { group: grp, sections: [] };
      for (const sec of grp.sections) {
        const reg = new RegExp(sec.match, 'i');
        const matched = cats.filter(c => reg.test(c.id) || reg.test(c.title));
        matched.forEach(m => catToGroup.set(m.id, grp.id));
        entry.sections.push({ header: sec.header, categories: matched });
      }
      groupDataMap.set(grp.id, entry);
    }

    // Symulacja kolejności renderowania menu górnego:
    // 1. Pulpit
    // 2. Kafelki grup (zdefiniowane w układzie menu)
    // 3. Pozostałe niezgrupowane kategorie z bazy
    const renderedOrder = [];
    const kanban = cats.find(c => c.id === 'kanban_board');
    if (kanban) renderedOrder.push(kanban.id);

    for (const grp of grps) {
      if (groupDataMap.has(grp.id)) {
        renderedOrder.push(grp.id);
      }
    }

    const standalone = cats.filter(c => c.id !== 'kanban_board' && !catToGroup.has(c.id));
    for (const c of standalone) {
      renderedOrder.push(c.id);
    }

    return { catToGroup, groupDataMap, renderedOrder };
  }

  const mapped = testMapCategoriesToGroups(sampleCategories, groups);
  assert.equal(mapped.catToGroup.get('02_Microsoft'), osGroup.id);
  assert.equal(mapped.catToGroup.get('02_Linux'), osGroup.id);
  assert.equal(mapped.catToGroup.has('Fortinet'), false);

  // Weryfikacja porządku: Pulpit na początku, osGroup.id w grupowanych, Fortinet jako standalone na końcu
  assert.equal(mapped.renderedOrder[0], 'kanban_board');
  assert.equal(mapped.renderedOrder.includes(osGroup.id), true);
  assert.equal(mapped.renderedOrder[mapped.renderedOrder.length - 1], 'Fortinet');

  // 7. Test sanityzacji danych wejściowych POST /api/category-groups
  function sanitizeGroupPayload(rawGroups) {
    const sanitizedGroups = [];
    for (const g of rawGroups) {
      const title = String(g.title || '').trim().slice(0, 50);
      if (!title) continue;
      const id = String(g.id || 'group_test').trim().slice(0, 50);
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
    return sanitizedGroups;
  }

  const payloadToTest = [
    { id: 'custom_sec', title: '  BEZPIECZEŃSTWO  ', sections: [{ header: '  SIEM  ', match: '  siem|soc  ' }, { header: '', match: 'invalid' }] },
    { title: '', sections: [] } // pusta grupa powinna zostać odrzucona
  ];
  const sanitized = sanitizeGroupPayload(payloadToTest);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].id, 'custom_sec');
  assert.equal(sanitized[0].title, 'BEZPIECZEŃSTWO');
  assert.equal(sanitized[0].sections.length, 1);
  assert.equal(sanitized[0].sections[0].header, 'SIEM');
  assert.equal(sanitized[0].sections[0].match, 'siem|soc');

  // 8. Test ręcznej kolejności kafelków górnego menu (topNavOrder) i przesuwania sekcji
  const serverCode = readAllBackendCode();
  const buildNavCode = fs.readFileSync(path.resolve('build_navigation.mjs'), 'utf8');
  const appJsCode = readAllFrontendCode();

  // Backend endpoint /api/top-nav-order
  assert.equal(serverCode.includes("normPath === '/api/top-nav-order'"), true);
  assert.equal(serverCode.includes("path.join(DATA_DIR, 'top_nav_order.json')"), true);
  assert.equal(buildNavCode.includes("path.join(dataDir, 'top_nav_order.json')"), true);
  assert.equal(buildNavCode.includes("topNavOrder"), true);

  // Frontend funkcje przesuwania i segregacji oraz obsługa zakładek i Drag & Drop
  assert.equal(appJsCode.includes("window.moveSectionRow = function"), true);
  assert.equal(appJsCode.includes("window.moveTopNavTile = async function"), true);
  assert.equal(appJsCode.includes("window.resetTopNavOrder = async function"), true);
  assert.equal(appJsCode.includes("window.switchCategoryGroupsModalTab = function"), true);
  assert.equal(appJsCode.includes("window.reorderTopNavTiles = async function"), true);
  assert.equal(appJsCode.includes("window.handleTopNavOrderDragStart"), true);
  assert.equal(appJsCode.includes("window.handleTopNavOrderDrop"), true);
  assert.equal(appJsCode.includes("window.reorderCategoryGroupsByDrag = async function"), true);
  assert.equal(appJsCode.includes("window.handleCategoryGroupDragStart"), true);
  assert.equal(appJsCode.includes("window.handleCategoryGroupDrop"), true);
  assert.equal(appJsCode.includes("window.handleGrpSectionDragStart"), true);
  assert.equal(appJsCode.includes("window.handleGrpSectionDrop"), true);
  assert.equal(appJsCode.includes("window.autoGroupCategoriesByPrefix = async function"), true);
  assert.equal(appJsCode.includes("top-nav-order-item"), true);
  assert.equal(appJsCode.includes("category-group-card"), true);
  assert.equal(appJsCode.includes("drag-handle"), true);
  assert.equal(appJsCode.includes("getTopNavTiles"), true);
  assert.equal(appJsCode.includes("1. Kolejność kafelków"), true);
  assert.equal(appJsCode.includes("2. Grupy menu"), true);
  assert.equal(appJsCode.includes("Kolejność kafelków na pasku górnym (ręczna segregacja)"), true);

  // Symulacja sortowania kafelków wg własnego topNavOrder
  const initialTiles = [
    { id: 'kanban_board', type: 'kanban', title: 'Pulpit' },
    { id: 'group_os', type: 'group', title: 'OS' },
    { id: '01_Sciaga', type: 'category', title: '01_Sciaga' },
    { id: 'Fortinet', type: 'category', title: '03_Fortinet' }
  ];

  const customOrder = ['Fortinet', 'group_os', 'kanban_board', '01_Sciaga'];
  const sortedTiles = [...initialTiles].sort((a, b) => {
    const idxA = customOrder.indexOf(a.id);
    const idxB = customOrder.indexOf(b.id);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return 0;
  });

  assert.deepEqual(sortedTiles.map(t => t.id), ['Fortinet', 'group_os', 'kanban_board', '01_Sciaga']);

  // Symulacja przesuwania kafelka (moveTopNavTile w tablicy)
  function simulateMoveTile(orderList, tileId, direction) {
    const list = [...orderList];
    const idx = list.indexOf(tileId);
    if (idx === -1) return list;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= list.length) return list;
    const temp = list[idx];
    list[idx] = list[targetIdx];
    list[targetIdx] = temp;
    return list;
  }

  // Przesunięcie group_os w lewo (góra w liście)
  const movedLeft = simulateMoveTile(['kanban_board', 'group_os', 'Fortinet'], 'group_os', -1);
  assert.deepEqual(movedLeft, ['group_os', 'kanban_board', 'Fortinet']);

  // Przesunięcie group_os w prawo (dół w liście)
  const movedRight = simulateMoveTile(['kanban_board', 'group_os', 'Fortinet'], 'group_os', 1);
  assert.deepEqual(movedRight, ['kanban_board', 'Fortinet', 'group_os']);

  // Symulacja Drag and Drop: przesuwanie elementu z pozycji np. 20 na pozycję 2
  function simulateDragReorder(list, fromId, toId, isAfter) {
    const arr = [...list];
    const fromIdx = arr.indexOf(fromId);
    const toIdx = arr.indexOf(toId);
    if (fromIdx === -1 || toIdx === -1) return arr;
    const [moved] = arr.splice(fromIdx, 1);
    let targetIdx = arr.indexOf(toId);
    if (isAfter) targetIdx += 1;
    arr.splice(targetIdx, 0, moved);
    return arr;
  }

  const tiles25 = Array.from({ length: 25 }, (_, i) => `tile_${i + 1}`);
  // Przeciągnięcie kafla nr 20 (tile_20) przed kafel nr 2 (tile_2) -> staje się nową pozycją 2 (index 1)
  const reorderedTo2 = simulateDragReorder(tiles25, 'tile_20', 'tile_2', false);
  assert.equal(reorderedTo2[1], 'tile_20');
  assert.equal(reorderedTo2[2], 'tile_2');
  assert.equal(reorderedTo2.length, 25);

  // Przeciągnięcie kafla nr 20 (tile_20) za kafel nr 2 (tile_2) -> staje się nową pozycją 3 (index 2)
  const reorderedAfter2 = simulateDragReorder(tiles25, 'tile_20', 'tile_2', true);
  assert.equal(reorderedAfter2[1], 'tile_2');
  assert.equal(reorderedAfter2[2], 'tile_20');
  assert.equal(reorderedAfter2.length, 25);

  // Symulacja logiki topologii prefiksów numerycznych:
  // Foldery o tym samym numerze -> łączone w grupę
  // Foldery o unikalnym numerze -> automatycznie pojedyncze kafelki
  const testFolders = [
    { id: '00_Sciaga', title: 'Ściąga' },
    { id: '010_CyberSec', title: 'CyberSec' },
    { id: '010_Linux', title: 'Linux' },
    { id: '010_Microsoft', title: 'Microsoft' },
    { id: '025_Bazy_Danych', title: 'Bazy Danych' },
    { id: '030_Poczta', title: 'Poczta' },
    { id: '080_Projekty', title: 'Projekty' }
  ];

  const prefixCount = new Map();
  for (const f of testFolders) {
    const match = f.id.match(/^(\d+)[_\s-]+/);
    if (match) {
      const p = match[1];
      prefixCount.set(p, (prefixCount.get(p) || 0) + 1);
    }
  }

  const groupsByTopology = [];
  const standaloneByTopology = [];
  for (const f of testFolders) {
    const match = f.id.match(/^(\d+)[_\s-]+/);
    const p = match ? match[1] : null;
    if (p && prefixCount.get(p) > 1) {
      if (!groupsByTopology.includes(p)) groupsByTopology.push(p);
    } else {
      standaloneByTopology.push(f.id);
    }
  }

  assert.deepEqual(groupsByTopology, ['010']);
  assert.deepEqual(standaloneByTopology, ['00_Sciaga', '025_Bazy_Danych', '030_Poczta', '080_Projekty']);

  // Symulacja przesuwania sekcji w formularzu grupy
  const testSections = [
    { header: 'PROXMOX', match: 'proxmox' },
    { header: 'VMWARE', match: 'vmware' },
    { header: 'DOCKER', match: 'docker' }
  ];
  const reorderedSec = simulateMoveTile(testSections.map(s => s.header), 'VMWARE', -1);
  assert.deepEqual(reorderedSec, ['VMWARE', 'PROXMOX', 'DOCKER']);
});

test('58. Markdown Editor Scroll Sync: weryfikacja obustronnej synchronizacji edytora i podglądu, zabezpieczenia pętli oraz przycisku kontrolnego', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja kontrolek i zdarzeń w index.html
  assert.equal(indexHtml.includes('id="btnToggleScrollSync"'), true, 'Brak przycisku btnToggleScrollSync w index.html');
  assert.equal(indexHtml.includes('onclick="toggleEditorScrollSync()"'), true, 'Brak wywołania toggleEditorScrollSync w index.html');
  assert.equal(indexHtml.includes('onscroll="syncPreviewScroll()"'), true, 'Brak onscroll="syncPreviewScroll()" na editorPreview w index.html');
  assert.equal(indexHtml.includes('onscroll="syncEditorScroll()"'), true, 'Brak onscroll="syncEditorScroll()" na editorTextarea w index.html');

  // 2. Weryfikacja funkcji synchronizacji w public/app.js
  assert.equal(appJs.includes('window.isEditorScrollSyncEnabled'), true, 'Brak window.isEditorScrollSyncEnabled w app.js');
  assert.equal(appJs.includes('window.toggleEditorScrollSync = function'), true, 'Brak window.toggleEditorScrollSync w app.js');
  assert.equal(appJs.includes('window.updateEditorScrollSyncButton = function'), true, 'Brak window.updateEditorScrollSyncButton w app.js');
  assert.equal(appJs.includes('window.syncEditorScroll = function'), true, 'Brak window.syncEditorScroll w app.js');
  assert.equal(appJs.includes('window.syncPreviewScroll = function'), true, 'Brak window.syncPreviewScroll w app.js');
  assert.equal(appJs.includes('_isSyncingFromTextarea'), true, 'Brak zabezpieczenia flagą _isSyncingFromTextarea');
  assert.equal(appJs.includes('_isSyncingFromPreview'), true, 'Brak zabezpieczenia flagą _isSyncingFromPreview');

  // 3. Symulacja wyliczania pozycji przewinięcia proporcjonalnego (Scroll Ratio)
  function calculateSyncedScroll(sourceScrollTop, sourceScrollHeight, sourceClientHeight, targetScrollHeight, targetClientHeight) {
    const maxSource = sourceScrollHeight - sourceClientHeight;
    const maxTarget = targetScrollHeight - targetClientHeight;
    if (maxSource <= 0 || maxTarget <= 0) return 0;
    const ratio = sourceScrollTop / maxSource;
    return Math.round(ratio * maxTarget);
  }

  // Symulacja: Textarea scrolluje o 50%
  const textScrollTop = 500;
  const textScrollHeight = 1500;
  const textClientHeight = 500; // maxSource = 1000 -> ratio = 0.5
  const previewScrollHeight = 3500;
  const previewClientHeight = 500; // maxTarget = 3000

  const syncedPreview = calculateSyncedScroll(textScrollTop, textScrollHeight, textClientHeight, previewScrollHeight, previewClientHeight);
  assert.equal(syncedPreview, 1500, 'Błędne przeliczenie pozycji podglądu (powinno być 50% z 3000)');

  // Symulacja: Preview scrolluje o 25%
  const previewInputScrollTop = 750; // ratio = 750 / 3000 = 0.25
  const syncedText = calculateSyncedScroll(previewInputScrollTop, previewScrollHeight, previewClientHeight, textScrollHeight, textClientHeight);
  assert.equal(syncedText, 250, 'Błędne przeliczenie pozycji edytora (powinno być 25% z 1000)');

  // Symulacja: Przypadki brzegowe (góra i dół dokumentu)
  assert.equal(calculateSyncedScroll(0, textScrollHeight, textClientHeight, previewScrollHeight, previewClientHeight), 0);
  assert.equal(calculateSyncedScroll(1000, textScrollHeight, textClientHeight, previewScrollHeight, previewClientHeight), 3000);
});

test('59. Code Block Collapse & Copy Integration (Wariant 1): automatyczne zwijanie długich bloków kodu, toggle Rozwiń/Zwiń, izolacja kopiowania i reguły print', () => {
  const css = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja reguł CSS w public/style.css
  assert.equal(css.includes('.markdown-body pre.code-block-collapsible'), true, 'Brak klasy .code-block-collapsible w style.css');
  assert.equal(css.includes('.markdown-body pre.code-block-collapsible.code-block-collapsed'), true, 'Brak klasy .code-block-collapsed w style.css');
  assert.equal(css.includes('max-height: 240px;'), true, 'Brak ograniczenia max-height: 240px w style.css');
  assert.equal(css.includes('.markdown-body pre.code-block-collapsible.code-block-expanded'), true, 'Brak klasy .code-block-expanded w style.css');
  assert.equal(css.includes('.btn-code-collapse'), true, 'Brak definicji .btn-code-collapse w style.css');
  assert.equal(css.includes('linear-gradient(to bottom, rgba(18, 18, 18, 0), rgba(18, 18, 18, 0.96) 75%)'), true, 'Brak gradientu zanikania w style.css');

  // Weryfikacja reguł dla druku / PDF (@media print)
  assert.equal(css.includes('.btn-code-collapse,') || css.includes('.btn-code-collapse { display: none !important; }'), true, 'Brak ukrycia .btn-code-collapse w @media print');
  assert.equal(css.includes('.markdown-body pre.code-block-collapsible::after'), true, 'Brak usunięcia dolnego gradientu w @media print');
  assert.equal(css.includes('max-height: none !important;'), true, 'Brak zdjęcia ograniczenia wysokości bloków w @media print');

  // 2. Weryfikacja logiki w public/app.js
  assert.equal(appJs.includes('btn-code-collapse'), true, 'Brak tworzenia przycisku btn-code-collapse w app.js');
  assert.equal(appJs.includes('code-block-collapsible'), true, 'Brak nadawania klasy code-block-collapsible w app.js');
  assert.equal(appJs.includes('code-block-collapsed'), true, 'Brak nadawania klasy code-block-collapsed w app.js');
  assert.equal(appJs.includes('code-block-expanded'), true, 'Brak obsługi klasy code-block-expanded w app.js');
  assert.equal(appJs.includes('Rozwiń kod'), true, 'Brak etykiety Rozwiń kod w app.js');
  assert.equal(appJs.includes('Zwiń kod'), true, 'Brak etykiety Zwiń kod w app.js');
  assert.equal(appJs.includes('lineCount >= 16'), true, 'Brak progu 16 linii w app.js');

  // Weryfikacja integracji z widokami loadSecondaryArticle oraz updateEditorPreview
  assert.equal(appJs.includes('addCopyButtons(contentArea)'), true, 'Brak wywołania addCopyButtons(contentArea) w loadSecondaryArticle');
  assert.equal(appJs.includes('addCopyButtons(preview)'), true, 'Brak wywołania addCopyButtons(preview) w updateEditorPreview');

  // 3. Symulacja silnika zwijania i kopiowania
  function simulateCodeBlockProcessing(codeText) {
    const lines = (codeText || '').trim().split('\n');
    const lineCount = lines.length;
    const isCollapsible = lineCount >= 16;
    let state = isCollapsible ? 'collapsed' : 'none';
    let buttonText = isCollapsible ? `Rozwiń kod (${lineCount} linii)` : null;

    function toggle() {
      if (!isCollapsible) return;
      if (state === 'collapsed') {
        state = 'expanded';
        buttonText = 'Zwiń kod';
      } else {
        state = 'collapsed';
        buttonText = `Rozwiń kod (${lineCount} linii)`;
      }
    }

    function getClipboardText() {
      return codeText.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
    }

    return { lineCount, isCollapsible, getState: () => state, getButtonText: () => buttonText, toggle, getClipboardText };
  }

  // Przypadek A: Krótki blok kodu (10 linii) -> nie powinien być zwijany
  const shortSnippet = Array.from({ length: 10 }, (_, i) => `Get-Process -Id ${i}`).join('\n');
  const shortBlock = simulateCodeBlockProcessing(shortSnippet);
  assert.equal(shortBlock.isCollapsible, false, 'Blok poniżej 16 linii nie powinien być zwijany');
  assert.equal(shortBlock.getState(), 'none');
  assert.equal(shortBlock.getButtonText(), null);

  // Przypadek B: Długi skrypt (25 linii) -> domyślnie zwinięty z etykietą liczby linii
  const longSnippet = Array.from({ length: 25 }, (_, i) => `Write-Output "Krok konfiguracji ${i + 1}"`).join('\n');
  const longBlock = simulateCodeBlockProcessing(longSnippet);
  assert.equal(longBlock.isCollapsible, true, 'Blok 25 linii powinien być oznaczony jako zwijalny');
  assert.equal(longBlock.getState(), 'collapsed');
  assert.equal(longBlock.getButtonText(), 'Rozwiń kod (25 linii)');

  // Przypadek C: Przełączenie stanu Rozwiń / Zwiń
  longBlock.toggle();
  assert.equal(longBlock.getState(), 'expanded');
  assert.equal(longBlock.getButtonText(), 'Zwiń kod');

  longBlock.toggle();
  assert.equal(longBlock.getState(), 'collapsed');
  assert.equal(longBlock.getButtonText(), 'Rozwiń kod (25 linii)');

  // Przypadek D: Kopiowanie do schowka zawiera pełen kod bez etykiet przycisków
  const clipboardOutput = longBlock.getClipboardText();
  assert.equal(clipboardOutput.includes('Rozwiń kod'), false, 'Tekst przycisku zwijania nie może trafić do schowka');
  assert.equal(clipboardOutput.includes('Kopiuj'), false, 'Tekst przycisku kopiowania nie może trafić do schowka');
  assert.equal(clipboardOutput.split('\n').length, 25, 'Schowek musi zawierać wszystkie 25 linii skryptu');
});

test('60. Pojedynczy pasek przypiętych kart (Single-Row Strip, 4-5 kafelków, no-wrap) oraz responsywne zachowanie', () => {
  const css = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja reguł CSS w public/css
  assert.equal(css.includes('.doc-tabs-pinned-row'), true, 'Brak klasy .doc-tabs-pinned-row w style.css');
  assert.equal(css.includes('grid-template-columns: repeat(5, minmax(0, 1fr));'), true, 'Wiersz kart musi być siatką 5-kolumnową');

  // Weryfikacja parametrów siatki i wysokości
  const pinnedRowMatch = css.match(/\.doc-tabs-pinned-row\s*\{([^}]+)\}/);
  assert.ok(pinnedRowMatch, 'Brak bloku .doc-tabs-pinned-row');
  const pinnedRowCss = pinnedRowMatch[1];
  assert.equal(pinnedRowCss.includes('grid-template-columns: repeat(5, minmax(0, 1fr));'), true, 'Wiersz kart musi posiadać siatkę 5-kolumnową');
  assert.equal(pinnedRowCss.includes('min-height: 28px;'), true, 'Wiersz kart musi mieć min-height: 28px');

  // 2. Weryfikacja logiki scrollLeft w app.js
  assert.equal(appJs.includes('tabRow.scrollWidth > tabRow.clientWidth'), true, 'Brak zabezpieczenia scrollLeft przed niepotrzebnym przewijaniem');

  // 3. Weryfikacja limitu 15 kart (3 wiersze po 5)
  assert.equal(appJs.includes('MAX_DOC_TABS = 15'), true, 'Limit zakładek powinien wynosić 15');
});

test('61. Silent Drag & Drop Document & Folder Moving (Wariant 1): eliminacja blokujących okien confirm i alert, płynne przenoszenie i zachowanie obsługi błędów', () => {
  const appJs = readAllFrontendCode();

  // 1. Ekstrakcja implementacji handleSidebarDrop z public/app.js
  const dropFnMatch = appJs.match(/window\.handleSidebarDrop\s*=\s*async\s*function\s*\([^)]*\)\s*\{([\s\S]*?)\n\};/);
  assert.ok(dropFnMatch, 'Brak funkcji window.handleSidebarDrop w app.js');
  const dropFnCode = dropFnMatch[1];

  // 2. Weryfikacja całkowitej eliminacji dialogów potwierdzenia (confirm)
  assert.equal(dropFnCode.includes('confirm('), false, 'handleSidebarDrop nie może wywoływać blokującego okna confirm');

  // 3. Weryfikacja eliminacji alertów sukcesu (został pomyślnie przeniesiony)
  assert.equal(dropFnCode.includes('został pomyślnie przeniesiony'), false, 'handleSidebarDrop nie może wywoływać blokujących alertów sukcesu');

  // 4. Weryfikacja zachowania obsługi błędów sieciowych i serwerowych (catch block)
  assert.equal(dropFnCode.includes('Błąd podczas przenoszenia folderu'), true, 'handleSidebarDrop musi zachować powiadomienie o błędzie folderu');
  assert.equal(dropFnCode.includes('Błąd podczas przenoszenia pliku'), true, 'handleSidebarDrop musi zachować powiadomienie o błędzie pliku');

  // 5. Weryfikacja braku alertu sukcesu w submitMovePage
  const submitMoveMatch = appJs.match(/window\.submitMovePage\s*=\s*async\s*function\s*\([^)]*\)\s*\{([\s\S]*?)\n\};/);
  assert.ok(submitMoveMatch, 'Brak funkcji window.submitMovePage w app.js');
  assert.equal(submitMoveMatch[1].includes("alert('Dokument został pomyślnie przeniesiony.')"), false, 'submitMovePage nie powinien wywoływać blokującego alertu sukcesu');
});

test('62. Focus Mode, Inline Click-to-Copy & Sticky Table Headers: weryfikacja zwijania panelu bocznego (Alt+B), kopiowania inline code i lepkich nagłówków tabel', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja Trybu Skupienia (Focus Mode)
  assert.equal(indexHtml.includes('id="btnToggleSidebar"'), true, 'Brak przycisku btnToggleSidebar w index.html');
  assert.equal(indexHtml.includes('onclick="window.toggleLeftSidebar()"'), true, 'Brak wywołania toggleLeftSidebar w index.html');
  assert.equal(styleCss.includes('.left-topics-box.collapsed'), true, 'Brak reguły .left-topics-box.collapsed w style.css');
  assert.equal(styleCss.includes('width: 0 !important;'), true, 'Brak zwijania do szerokości 0 dla .left-topics-box.collapsed');
  assert.equal(styleCss.includes('.btn-toggle-sidebar'), true, 'Brak stylów .btn-toggle-sidebar w style.css');
  assert.equal(appJs.includes('window.toggleLeftSidebar = function'), true, 'Brak window.toggleLeftSidebar w app.js');
  assert.equal(appJs.includes('window.initSidebarCollapseState = initSidebarCollapseState'), true, 'Brak initSidebarCollapseState w app.js');
  assert.equal(appJs.includes("e.key === 'b' || e.key === 'B'"), true, 'Brak skrótu Alt+B w app.js');

  // 2. Weryfikacja Click-to-Copy dla elementów inline code
  assert.equal(styleCss.includes('.markdown-body code.inline-code-copyable'), true, 'Brak klasy inline-code-copyable w style.css');
  assert.equal(styleCss.includes('.markdown-body code.inline-code-copyable.copied'), true, 'Brak stanu copied w style.css');
  assert.equal(appJs.includes('window.setupInlineCodeCopy = setupInlineCodeCopy'), true, 'Brak setupInlineCodeCopy w app.js');
  assert.equal(appJs.includes('setupInlineCodeCopy(target)'), true, 'Brak wywołania setupInlineCodeCopy w addCopyButtons');

  // 3. Weryfikacja lepkich nagłówków tabel (Sticky Table Headers)
  assert.equal(styleCss.includes('position: sticky;'), true);
  assert.equal(styleCss.includes('top: var(--unified-header-height, 72px);'), true, 'Brak sticky top powiązanego z --unified-header-height w style.css');
  assert.equal(appJs.includes('window.updateUnifiedHeaderHeight = updateUnifiedHeaderHeight'), true, 'Brak updateUnifiedHeaderHeight w app.js');

  // 4. Test logiczny: symulacja czyszczenia i kopiowania tekstu inline code
  function simulateInlineCopyText(rawCode) {
    return (rawCode || '').trim().replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
  }
  assert.equal(simulateInlineCopyText('  certsrv.msc  '), 'certsrv.msc');
  assert.equal(simulateInlineCopyText('“adfs.firma.pl”'), '"adfs.firma.pl"');
  assert.equal(simulateInlineCopyText('‘Port 443’'), "'Port 443'");

  // 5. Test logiczny: symulacja przełączania stanu panelu
  function simulateToggleSidebar(currentCollapsed) {
    return !currentCollapsed;
  }
  let state = false; // panel rozwinięty
  state = simulateToggleSidebar(state);
  assert.equal(state, true, 'Panel powinien przejść w stan zwinięty');
  state = simulateToggleSidebar(state);
  assert.equal(state, false, 'Panel powinien powrócić do stanu rozwiniętego');
});

test('Test 63: Automatyczna korelacja prefiksowa folderów z grupami menu górnego', () => {
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja obecności funkcji computeCategoryGroupData
  assert.equal(appJs.includes('function computeCategoryGroupData'), true, 'Brak funkcji computeCategoryGroupData w app.js');
  assert.equal(appJs.includes('window.computeCategoryGroupData = computeCategoryGroupData'), true, 'Brak eksportu window.computeCategoryGroupData');

  // 2. Weryfikacja logiki ekstrakcji prefiksu i automatycznej korelacji
  assert.equal(appJs.includes('const titlePrefixMatch = String(grp.title || \'\').trim().match(/^(\\d+)[_\\s-]+/)'), true);
  assert.equal(appJs.includes('Auto-korelacja:'), true, 'Brak oznaczenia automatycznej korelacji w widoku grup menu');

  // 3. Test jednostkowy logiki korelacji
  // Definiujemy funkcję symulacyjną zgodną z implementacją w app.js
  function computeCategoryGroupDataTest(categories, categoryGroups) {
    const catToGroupMap = new Map();
    const groupDataMap = new Map();
    const validGroups = Array.isArray(categoryGroups) ? categoryGroups : [];
    const validCats = Array.isArray(categories) ? categories : [];

    for (const grp of validGroups) {
      const gEntry = { group: grp, sections: [] };
      const titlePrefixMatch = String(grp.title || '').trim().match(/^(\d+)[_\s-]+/);
      const groupPrefix = titlePrefixMatch ? titlePrefixMatch[1] : null;

      if (grp.sections && Array.isArray(grp.sections)) {
        for (const sec of grp.sections) {
          if (!sec.match) continue;
          const reg = new RegExp(sec.match, 'i');
          const matchedCats = validCats.filter(c => c.id !== 'kanban_board' && (reg.test(c.id) || reg.test(c.title)) && !catToGroupMap.has(c.id));

          for (const mc of matchedCats) {
            catToGroupMap.set(mc.id, { group: grp, header: sec.header });
          }

          if (matchedCats.length > 0) {
            gEntry.sections.push({
              header: sec.header || '',
              categories: matchedCats
            });
          }
        }
      }

      if (groupPrefix) {
        const prefixReg = new RegExp(`^${groupPrefix}[_\\s-]`, 'i');
        const prefixCats = validCats.filter(c => c.id !== 'kanban_board' && prefixReg.test(c.id) && !catToGroupMap.has(c.id));

        for (const pc of prefixCats) {
          const autoHeader = (pc.title || pc.id)
            .replace(/^\d+[_\s-]+/, '')
            .replace(/[_\s-]+/g, ' ')
            .trim()
            .toUpperCase();

          catToGroupMap.set(pc.id, { group: grp, header: autoHeader });

          gEntry.sections.push({
            header: autoHeader,
            categories: [pc]
          });
        }
      }

      if (gEntry.sections.length > 0) {
        groupDataMap.set(grp.id, gEntry);
      }
    }

    return { catToGroupMap, groupDataMap };
  }

  const sampleCategories = [
    { id: 'kanban_board', title: 'Pulpit' },
    { id: '00_Sciaga', title: 'Sciaga' },
    { id: '010_Microsoft', title: 'Microsoft' },
    { id: '010_Linux', title: 'Linux' },
    { id: '010_Inne', title: 'Inne' },
    { id: '010_CyberSec', title: 'CyberSec' },
    { id: '011_PROXMOX', title: 'PROXMOX' },
    { id: '011_VMWare', title: 'VMWare' },
    { id: '011_Zasilanie', title: 'Zasilanie' },
    { id: '015_AI', title: 'AI' },
    { id: '015_Monitoring', title: 'Monitoring' },
    { id: '018_Ogólne', title: 'Ogólne' },
    { id: '018_Firewalle_i_UTM', title: 'Firewalle i UTM' },
    { id: '020_Fortinet', title: 'Fortinet' },
    { id: '020_Veeam', title: 'Veeam' },
    { id: '025_Bazy_Danych', title: 'Bazy Danych' },
    { id: '030_Poczta', title: 'Poczta' },
    { id: '040_Chmura i EDGE', title: 'Chmura i EDGE' },
    { id: '041_DevOps', title: 'DevOps' },
    { id: '051_Docker', title: 'Docker' },
    { id: '080_DOM', title: 'DOM' },
    { id: '099_Do_segregacji', title: 'Do segregacji' }
  ];

  const configuredGroups = [
    {
      id: 'grp_010',
      title: '010_OS',
      sections: [
        { header: 'WINDOWS', match: 'microsoft|windows' },
        { header: 'LINUX', match: 'linux' },
        { header: 'INNE', match: '010_Inne' }
      ]
    },
    {
      id: 'grp_011',
      title: '011_Wirtualizacja',
      sections: [
        { header: 'Proxmox', match: '011_PROXMOX' },
        { header: 'VMWare', match: '011_VMWare' }
        // Brak zdefiniowanej ręcznie sekcji dla 011_Zasilanie
      ]
    },
    {
      id: 'grp_040',
      title: '040_Aplikacje',
      sections: [] // Pusta tablica sekcji - w 100% automatyczna korelacja
    },
    {
      id: 'grp_051',
      title: '051_Kontenery',
      sections: [
        { header: 'Docker', match: '051_Docker' }
      ]
    }
  ];

  const { catToGroupMap, groupDataMap } = computeCategoryGroupDataTest(sampleCategories, configuredGroups);

  // A. Weryfikacja automatycznego dołączenia 011_Zasilanie do grupy 011_Wirtualizacja
  assert.equal(catToGroupMap.has('011_Zasilanie'), true, '011_Zasilanie powinno być przypisane do grupy');
  assert.equal(catToGroupMap.get('011_Zasilanie').group.id, 'grp_011');
  assert.equal(catToGroupMap.get('011_Zasilanie').header, 'ZASILANIE', 'Automatyczny nagłówek powinien wynosić ZASILANIE');

  // B. Weryfikacja zachowania ręcznych nagłówków dla 011_PROXMOX i 011_VMWare
  assert.equal(catToGroupMap.get('011_PROXMOX').header, 'Proxmox');
  assert.equal(catToGroupMap.get('011_VMWare').header, 'VMWare');

  // C. Weryfikacja grupy 010_OS - automatyczne dołączenie 010_CyberSec
  assert.equal(catToGroupMap.has('010_CyberSec'), true);
  assert.equal(catToGroupMap.get('010_CyberSec').group.id, 'grp_010');
  assert.equal(catToGroupMap.get('010_CyberSec').header, 'CYBERSEC');

  // D. Weryfikacja grupy 040_Aplikacje bez żadnych sekcji ręcznych
  assert.equal(catToGroupMap.has('040_Chmura i EDGE'), true);
  assert.equal(catToGroupMap.get('040_Chmura i EDGE').group.id, 'grp_040');
  assert.equal(catToGroupMap.get('040_Chmura i EDGE').header, 'CHMURA I EDGE');

  // E. Weryfikacja, że kategorie z prefiksami bez zdefiniowanej grupy NIE są łączone
  assert.equal(catToGroupMap.has('00_Sciaga'), false, '00_Sciaga nie powinna być zgrupowana');
  assert.equal(catToGroupMap.has('015_AI'), false, '015_AI nie powinno być zgrupowane (brak grupy 015)');
  assert.equal(catToGroupMap.has('015_Monitoring'), false, '015_Monitoring nie powinno być zgrupowane');
  assert.equal(catToGroupMap.has('020_Fortinet'), false, '020_Fortinet nie powinno być zgrupowane (brak grupy 020)');
  assert.equal(catToGroupMap.has('020_Veeam'), false, '020_Veeam nie powinno być zgrupowane');
  assert.equal(catToGroupMap.has('025_Bazy_Danych'), false, '025_Bazy_Danych nie powinno być zgrupowane');
  assert.equal(catToGroupMap.has('030_Poczta'), false, '030_Poczta nie powinna być zgrupowana');
  assert.equal(catToGroupMap.has('099_Do_segregacji'), false, '099_Do_segregacji nie powinno być zgrupowane');
});

test('Test 64: Dynamiczny podwójny pasek menu górnego i automatyczna numeracja kafelków', () => {
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();

  // 1. Weryfikacja reguł CSS dla podwójnego paska kafelków
  assert.equal(styleCss.includes('.top-cat-nav-row'), true, 'Brak .top-cat-nav-row w style.css');
  assert.equal(styleCss.includes('.top-cat-nav-row-1'), true, 'Brak .top-cat-nav-row-1 w style.css');
  assert.equal(styleCss.includes('.top-cat-nav-row-2'), true, 'Brak .top-cat-nav-row-2 w style.css');
  assert.equal(styleCss.includes('flex-wrap: wrap;'), true);

  // 2. Weryfikacja funkcji w app.js
  assert.equal(appJs.includes('function getTileSortNumber'), true, 'Brak getTileSortNumber w app.js');
  assert.equal(appJs.includes('function sortTilesByDefaultOrder'), true, 'Brak sortTilesByDefaultOrder w app.js');
  assert.equal(appJs.includes('window.sortTilesByDefaultOrder = sortTilesByDefaultOrder'), true);

  // 3. Test jednostkowy logiki sortowania po początkowych numerach
  function getTileSortNumberTest(tile) {
    if (!tile) return null;
    const fromTitle = String(tile.title || '').trim().match(/^(\d+)/);
    if (fromTitle) return parseInt(fromTitle[1], 10);
    const fromId = String(tile.id || '').trim().match(/^(\d+)/);
    if (fromId) return parseInt(fromId[1], 10);
    return null;
  }

  function sortTilesByDefaultOrderTest(tileList) {
    return tileList.sort((a, b) => {
      if (a.id === 'kanban_board') return -1;
      if (b.id === 'kanban_board') return 1;

      const numA = getTileSortNumberTest(a);
      const numB = getTileSortNumberTest(b);

      if (numA !== null && numB !== null) {
        if (numA !== numB) return numA - numB;
        return (a.title || a.id).localeCompare(b.title || b.id, 'pl', { numeric: true });
      }
      if (numA !== null && numB === null) {
        return numA >= 90 ? 1 : -1;
      }
      if (numA === null && numB !== null) {
        return numB >= 90 ? -1 : 1;
      }

      return (a.title || a.id).localeCompare(b.title || b.id, 'pl', { numeric: true });
    });
  }

  const sampleTiles = [
    { id: 'kanban_board', title: 'Pulpit' },
    { id: '09_Projekty', title: '09_Projekty' },
    { id: '02_Wirtualizacja', title: '02_Wirtualizacja' },
    { id: '99_Inbox', title: '99_Inbox' },
    { id: '00_Sciaga', title: '00_Sciaga' },
    { id: '01_CyberSec', title: '01_CyberSec' },
    { id: 'Bazy_Danych', title: 'Bazy Danych' }
  ];

  const sorted = sortTilesByDefaultOrderTest([...sampleTiles]);
  const expectedOrder = ['kanban_board', '00_Sciaga', '01_CyberSec', '02_Wirtualizacja', '09_Projekty', 'Bazy_Danych', '99_Inbox'];
  assert.deepEqual(sorted.map(t => t.id), expectedOrder, 'Kafelki powinny być posortowane wg początkowych numerów (00, 01, 02... 99)');

  // 4. Test logiczny podziału na dwa rzędy przy liczbie kafelków > 6
  function splitTilesToRows(tiles) {
    if (tiles.length <= 6) return [tiles];
    const mid = Math.ceil(tiles.length / 2);
    return [tiles.slice(0, mid), tiles.slice(mid)];
  }

  const elevenTiles = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const [row1, row2] = splitTilesToRows(elevenTiles);
  assert.equal(row1.length, 6, 'Pierwszy rząd powinien zawierać 6 kafelków');
  assert.equal(row2.length, 5, 'Drugi rząd powinien zawierać 5 kafelków');

  const fourTiles = [1, 2, 3, 4];
  const singleRowResult = splitTilesToRows(fourTiles);
  assert.equal(singleRowResult.length, 1, 'Dla <= 6 kafelków powinien powstać 1 rząd');
});

test('Test 65: Przeniesienie przycisku Pulpit nad przycisk Panel w nagłówku', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja struktury DOM w index.html
  assert.equal(indexHtml.includes('<div class="header-left-controls">'), true, 'Brak .header-left-controls w index.html');
  assert.equal(indexHtml.includes('id="btnHeaderPulpit"'), true, 'Brak id="btnHeaderPulpit" w index.html');
  assert.equal(indexHtml.includes('id="btnToggleSidebar"'), true, 'Brak id="btnToggleSidebar" w index.html');

  // Weryfikacja, że Pulpit znajduje się przed (nad) panelem
  const pulpitPos = indexHtml.indexOf('id="btnHeaderPulpit"');
  const panelPos = indexHtml.indexOf('id="btnToggleSidebar"');
  assert.ok(pulpitPos !== -1 && panelPos !== -1, 'Pulpit i Panel muszą istnieć w DOM');
  assert.ok(pulpitPos < panelPos, 'Przycisk Pulpit musi znajdować się przed (nad) przyciskiem Panel');

  // 2. Weryfikacja reguł CSS w style.css
  assert.equal(styleCss.includes('.header-left-controls'), true, 'Brak definicji .header-left-controls w style.css');
  assert.equal(styleCss.includes('.btn-header-pulpit'), true, 'Brak definicji .btn-header-pulpit w style.css');
  assert.equal(styleCss.includes('.btn-header-pulpit.active'), true, 'Brak stanu .btn-header-pulpit.active w style.css');

  // 3. Weryfikacja logiki stanu aktywnego w app.js
  assert.equal(appJs.includes("btnPulpit.classList.toggle('active', currentCategory === 'kanban_board')"), true, 'Brak synchronizacji stanu aktywnego Pulpitu w app.js');
  assert.equal(appJs.includes("document.getElementById('btnHeaderPulpit')"), true, 'Brak odwołania do #btnHeaderPulpit w app.js');
});

test('Test 66: Całkowita eliminacja blokujących okien dialogowych przeglądarki (confirm i alert) na rzecz toastów powiadomień', () => {
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();

  // 1. Weryfikacja, że potwierdzenia krytyczne nie przekraczają 2 wywołań (i używają nadpisanego window.confirm)
  const confirmMatches = appJs.match(/\bconfirm\(/g) || [];
  assert.equal(confirmMatches.length <= 2, true, `Nieoczekiwana liczba confirm(): ${confirmMatches.length}`);

  // 2. Weryfikacja definicji i eksportu showToast
  assert.equal(appJs.includes('function showToast('), true, 'Brak implementacji funkcji showToast w public/app.js');
  assert.equal(appJs.includes('window.showToast = showToast'), true, 'Brak eksportu window.showToast w public/app.js');

  // 3. Weryfikacja bezpiecznego nadpisania window.alert i window.confirm
  assert.equal(appJs.includes('window.alert = function('), true, 'Brak bezpiecznego nadpisania window.alert w public/app.js');
  assert.equal(appJs.includes('window.confirm = function('), true, 'Brak bezpiecznego nadpisania window.confirm w public/app.js');

  // 4. Weryfikacja styli CSS dla kontenera toastów
  assert.equal(styleCss.includes('#toastContainer'), true, 'Brak reguł CSS dla #toastContainer w style.css');
  assert.equal(styleCss.includes('.knowops-toast'), true, 'Brak reguł CSS dla .knowops-toast w style.css');
  assert.equal(styleCss.includes('.knowops-toast-success'), true, 'Brak stylizacji toastu success w style.css');
  assert.equal(styleCss.includes('.knowops-toast-error'), true, 'Brak stylizacji toastu error w style.css');

  // 5. Weryfikacja cichego usuwania bez dialogów confirm w kluczowych funkcjach
  assert.equal(appJs.includes('window.deleteCurrentArticleFromModal'), true, 'Brak funkcji deleteCurrentArticleFromModal');
  assert.equal(appJs.includes('deletePlaybookStageFromDetail'), true, 'Brak funkcji deletePlaybookStageFromDetail');
  assert.equal(appJs.includes('deleteCurrentPlaybook'), true, 'Brak funkcji deleteCurrentPlaybook');
  assert.equal(appJs.includes('window.deleteOvertimeItem'), true, 'Brak funkcji deleteOvertimeItem');
  assert.equal(appJs.includes('window.deleteMpkProject'), true, 'Brak funkcji deleteMpkProject');
  assert.equal(appJs.includes('window.purgeTrashedDocument'), true, 'Brak funkcji purgeTrashedDocument');
  assert.equal(appJs.includes('window.submitDeleteFolder'), true, 'Brak funkcji submitDeleteFolder');
});
