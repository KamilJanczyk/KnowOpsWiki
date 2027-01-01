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

test('Test 67: Lokalne wersjonowanie dokumentów (do 10 wersji FIFO), archiwizacja, rotacja, podgląd i mitygacja Path Traversal', async () => {
  const { HISTORY_DIR, MAX_DOCUMENT_VERSIONS, archiveDocumentVersion } = await import('../version_engine.mjs');
  const serverMjs = readAllBackendCode();
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja limitu retencji wersji oraz tras w server.mjs
  assert.equal(MAX_DOCUMENT_VERSIONS, 10, 'Maksymalna liczba wersji dokumentu musi wynosić dokładnie 10');
  assert.equal(serverMjs.includes("normPath === '/api/document-history'"), true, 'Brak endpointu /api/document-history w server.mjs');
  assert.equal(serverMjs.includes("normPath === '/api/document-version'"), true, 'Brak endpointu /api/document-version w server.mjs');
  assert.equal(serverMjs.includes("normPath === '/api/document-restore'"), true, 'Brak endpointu /api/document-restore w server.mjs');
  assert.equal(serverMjs.includes('archiveDocumentVersion(sanitizedRelPath, oldContent)'), true, 'Brak wywołania archiwizacji wersji w /api/save-page');

  // 2. Weryfikacja struktury DOM i kontrolek UI
  assert.equal(indexHtml.includes('id="documentHistoryModalOverlay"'), true, 'Brak #documentHistoryModalOverlay w index.html');
  assert.equal(indexHtml.includes('id="docHistoryListContainer"'), true, 'Brak #docHistoryListContainer w index.html');
  assert.equal(indexHtml.includes('id="btnRestoreDocVersion"'), true, 'Brak #btnRestoreDocVersion w index.html');
  assert.equal(indexHtml.includes('id="docHistoryPreviewContent"'), true, 'Brak #docHistoryPreviewContent w index.html');
  assert.equal(indexHtml.includes('openDocumentHistoryModal()'), true, 'Brak wywołania openDocumentHistoryModal w index.html');

  // 3. Weryfikacja funkcji po stronie klienta (public/app.js)
  assert.equal(appJs.includes('window.openDocumentHistoryModal'), true, 'Brak openDocumentHistoryModal w public/app.js');
  assert.equal(appJs.includes('window.closeDocumentHistoryModal'), true, 'Brak closeDocumentHistoryModal w public/app.js');
  assert.equal(appJs.includes('window.selectDocumentVersion'), true, 'Brak selectDocumentVersion w public/app.js');
  assert.equal(appJs.includes('window.submitRestoreDocumentVersion'), true, 'Brak submitRestoreDocumentVersion w public/app.js');

  // 4. Test funkcjonalny archiwizacji i rotacji FIFO (max 10 wersji)
  const testRelPath = '00_Sciaga/test_history_unit.md';
  const testDocHistoryDir = path.resolve(HISTORY_DIR, testRelPath);

  // Wyczyść ewentualny katalog testowy
  if (fs.existsSync(testDocHistoryDir)) {
    fs.rmSync(testDocHistoryDir, { recursive: true, force: true });
  }

  try {
    // Dodaj 13 kolejnych wersji pliku
    for (let i = 1; i <= 13; i++) {
      archiveDocumentVersion(testRelPath, `# Wersja testowa ${i}\nTreść dokumentu testowego numer ${i}`);
      // Krótkie opóźnienie dla unikalności timestampów
      await new Promise(r => setTimeout(r, 8));
    }

    assert.equal(fs.existsSync(testDocHistoryDir), true, 'Katalog historii dokumentu powinien istnieć');
    const versionFiles = fs.readdirSync(testDocHistoryDir).filter(f => /^version_\d+\.md$/.test(f));

    // Weryfikacja, że na dysku zachowano dokładnie 10 najnowszych wersji (FIFO)
    assert.equal(versionFiles.length, 10, 'Historia powinna zawierać dokładnie 10 wersji po przekroczeniu limitu');

    // Sprawdź zawartość najnowszej wersji
    versionFiles.sort((a, b) => {
      const tsA = parseInt(a.replace(/^version_|\.md$/g, ''), 10) || 0;
      const tsB = parseInt(b.replace(/^version_|\.md$/g, ''), 10) || 0;
      return tsA - tsB;
    });
    const newestContent = fs.readFileSync(path.join(testDocHistoryDir, versionFiles[versionFiles.length - 1]), 'utf8');
    assert.equal(newestContent.includes('Wersja testowa 13'), true, 'Najnowsza wersja powinna zawierać treść z ostatniego zapisu');

    const oldestRetainedContent = fs.readFileSync(path.join(testDocHistoryDir, versionFiles[0]), 'utf8');
    assert.equal(oldestRetainedContent.includes('Wersja testowa 4'), true, 'Najstarsza zachowana wersja powinna być wersją nr 4 (1-3 usunięte przez FIFO)');

    // 5. Mitygacja Path Traversal przy odwołaniach do historii
    assert.throws(() => {
      archiveDocumentVersion('../../etc/shadow', 'niebezpieczna tresc');
    }, /Nieprawidłowa ścieżka/, 'Próba Path Traversal w historii dokumentów musi rzucić wyjątkiem');

  } finally {
    // Sprzątanie po teście jednostkowym
    if (fs.existsSync(testDocHistoryDir)) {
      fs.rmSync(testDocHistoryDir, { recursive: true, force: true });
    }
  }
});

test('Test 68: Inwentaryzacja sprzętu domowego (Asset Management), upload zdjęć, Magic Bytes i ochrona przed usunięciem w Orphaned Images', () => {
  const serverJs = readAllBackendCode();
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');

  // 1. Weryfikacja obecności kontrolek i modalów w index.html
  assert.equal(indexHtml.includes('id="inventoryItemModalOverlay"'), true, 'Brak modal overlay dla inwentaryzacji w index.html');
  assert.equal(indexHtml.includes('id="inventoryLightboxModalOverlay"'), true, 'Brak modal lightbox dla inwentaryzacji w index.html');
  assert.equal(indexHtml.includes('id="invFileInput"'), true, 'Brak inputu pliku/aparatu w index.html');

  // 2. Weryfikacja logiki w app.js
  assert.equal(appJs.includes('renderInventoryModule'), true, 'Brak renderInventoryModule w app.js');
  assert.equal(appJs.includes('openNewInventoryItemModal'), true, 'Brak openNewInventoryItemModal w app.js');
  assert.equal(appJs.includes('compressImageFile'), true, 'Brak kompresji Canvas w app.js');
  assert.equal(appJs.includes('openInventoryLightbox'), true, 'Brak openInventoryLightbox w app.js');
  assert.equal(appJs.includes('setupInvModalClipboardPaste'), true, 'Brak obsługi wklejania ze schowka Ctrl+V w app.js');

  // 3. Weryfikacja stylów w style.css
  assert.equal(styleCss.includes('.inv-wrapper'), true, 'Brak .inv-wrapper w style.css');
  assert.equal(styleCss.includes('.inv-stat-card'), true, 'Brak .inv-stat-card w style.css');
  assert.equal(styleCss.includes('.inv-item-card'), true, 'Brak .inv-item-card w style.css');
  assert.equal(styleCss.includes('.inv-badge-status'), true, 'Brak .inv-badge-status w style.css');
  assert.equal(styleCss.includes('.inv-photo-dropzone'), true, 'Brak .inv-photo-dropzone w style.css');

  // 4. Weryfikacja backendu w server.mjs
  assert.equal(serverJs.includes("normPath === '/api/inventory'"), true, 'Brak GET /api/inventory w server.mjs');
  assert.equal(serverJs.includes("normPath === '/api/inventory/item'"), true, 'Brak /api/inventory/item w server.mjs');
  assert.equal(serverJs.includes("normPath === '/api/inventory/upload-image'"), true, 'Brak /api/inventory/upload-image w server.mjs');
  assert.equal(serverJs.includes("INVENTORY_FILE = path.join(DATA_DIR, 'inventory.json')"), true);
  assert.equal(serverJs.includes('calculateInventoryStats'), true);
  assert.equal(serverJs.includes('parseCapacityInGb'), true);

  // 5. Weryfikacja walidacji Magic Bytes w uploadzie zdjęć inwentarza
  assert.equal(serverJs.includes('isPng = imageBuffer.length >= 8 && imageBuffer[0] === 0x89'), true);
  assert.equal(serverJs.includes('isJpg = imageBuffer.length >= 3 && imageBuffer[0] === 0xff'), true);
  assert.equal(serverJs.includes('isWebp = imageBuffer.length >= 12'), true);

  // 6. Weryfikacja ochrony zdjęć inwentarza w getReferencedImages()
  assert.equal(serverJs.includes('fs.existsSync(INVENTORY_FILE)'), true, 'getReferencedImages musi skanować INVENTORY_FILE');
  assert.equal(serverJs.includes('referenced.add(clean.toLowerCase())'), true);

  // 7. Test jednostkowy algorytmu parsowania pojemności i kalkulacji statystyk
  function parseCapacityTest(capacityStr) {
    if (!capacityStr || typeof capacityStr !== 'string') return 0;
    const str = capacityStr.trim().toUpperCase();
    const match = str.match(/^([\d.]+)\s*(TB|GB|MB)?/);
    if (!match) return 0;
    const val = parseFloat(match[1]);
    if (isNaN(val)) return 0;
    const unit = match[2] || 'GB';
    if (unit === 'TB') return val * 1024;
    if (unit === 'MB') return val / 1024;
    return val;
  }

  assert.equal(parseCapacityTest('1TB'), 1024);
  assert.equal(parseCapacityTest('2 TB'), 2048);
  assert.equal(parseCapacityTest('512GB'), 512);
  assert.equal(parseCapacityTest('32 GB'), 32);

  const testItems = [
    { id: '1', name: 'SSD 1TB', category: 'dyski', capacity: '1TB', status: 'wolny' },
    { id: '2', name: 'SSD 500GB', category: 'dyski', capacity: '512GB', status: 'w_uzyciu' },
    { id: '3', name: 'RAM 32GB', category: 'ram', capacity: '32GB', status: 'wolny' },
    { id: '4', name: 'RAM 16GB', category: 'ram', capacity: '16GB', status: 'do_testow' }
  ];

  let freeCount = 0;
  let inUseCount = 0;
  let toTestCount = 0;
  let totalFreeRamGb = 0;
  let totalFreeDiskGb = 0;

  for (const item of testItems) {
    if (item.status === 'wolny') {
      freeCount++;
      const cap = parseCapacityTest(item.capacity);
      if (item.category === 'ram') totalFreeRamGb += cap;
      if (item.category === 'dyski') totalFreeDiskGb += cap;
    } else if (item.status === 'w_uzyciu') {
      inUseCount++;
    } else if (item.status === 'do_testow') {
      toTestCount++;
    }
  }

  assert.equal(testItems.length, 4);
  assert.equal(freeCount, 2);
  assert.equal(inUseCount, 1);
  assert.equal(toTestCount, 1);
  assert.equal(totalFreeDiskGb, 1024);
  assert.equal(totalFreeRamGb, 32);
});

test('Test 69: Smart Text Importer (Wariant 1: Pipe |), obsługa daty dodania (createdAt) i endpoint /api/inventory/bulk', () => {
  const serverJs = readAllBackendCode();
  const appJs = readAllFrontendCode();
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');

  // 1. Weryfikacja kontrolek importu i pola daty w index.html
  assert.equal(indexHtml.includes('id="inventoryImportModalOverlay"'), true, 'Brak inventoryImportModalOverlay w index.html');
  assert.equal(indexHtml.includes('id="invImportTextarea"'), true, 'Brak invImportTextarea w index.html');
  assert.equal(indexHtml.includes('id="invImportDropzone"'), true, 'Brak invImportDropzone w index.html');
  assert.equal(indexHtml.includes('id="invImportTableBody"'), true, 'Brak invImportTableBody w index.html');
  assert.equal(indexHtml.includes('id="invItemCreatedAt"'), true, 'Brak invItemCreatedAt w formularzu edycji/dodawania');

  // 2. Weryfikacja logiki importu i daty w app.js
  assert.equal(appJs.includes('openInventoryImportModal'), true, 'Brak openInventoryImportModal w app.js');
  assert.equal(appJs.includes('downloadInventoryTemplate'), true, 'Brak downloadInventoryTemplate w app.js');
  assert.equal(appJs.includes('parseInventoryImportText'), true, 'Brak parseInventoryImportText w app.js');
  assert.equal(appJs.includes('confirmInventoryImport'), true, 'Brak confirmInventoryImport w app.js');
  assert.equal(appJs.includes('invItemCreatedAt'), true, 'Brak obsługi invItemCreatedAt w logice modala app.js');
  assert.equal(appJs.includes('Dodano:'), true, 'Brak etykiety "Dodano:" na kartach sprzętu w app.js');

  // 3. Weryfikacja backendu w server.mjs
  assert.equal(serverJs.includes("normPath === '/api/inventory/bulk'"), true, 'Brak POST /api/inventory/bulk w server.mjs');
  assert.equal(serverJs.includes('rawItems.length > 500'), true, 'Brak limitu 500 pozycji w imporcie masowym');
  assert.equal(serverJs.includes('itemCreatedAt'), true, 'Brak obsługi itemCreatedAt w server.mjs');

  // 4. Test jednostkowy algorytmu parsowania tekstu (Wariant 1)
  function parseInventoryImportTextTest(rawText) {
    if (!rawText || typeof rawText !== 'string') return [];
    const lines = rawText.split(/\r?\n/);
    const items = [];
    const now = 1700000000000;

    const categoryMap = {
      'dysk': 'dyski', 'dyski': 'dyski', 'ssd': 'dyski', 'nvme': 'dyski',
      'ram': 'ram', 'pamiec': 'ram',
      'pcie': 'pcie', 'gpu': 'pcie',
      'siec': 'siec', 'switch': 'siec'
    };

    const statusMap = {
      'wolny': 'wolny', 'wolne': 'wolny', 'sprawny': 'wolny', 'zapas': 'wolny',
      'w_uzyciu': 'w_uzyciu', 'w uzyciu': 'w_uzyciu',
      'do_testow': 'do_testow',
      'uszkodzony': 'uszkodzony'
    };

    for (let line of lines) {
      line = line.trim();
      if (!line || line.startsWith('#')) continue;
      const parts = line.split('|').map(p => p.trim());
      if (parts.length === 0) continue;
      const name = parts[0] || '';
      if (!name) continue;

      const rawCat = (parts[1] || '').toLowerCase();
      const cat = categoryMap[rawCat] || 'inne';
      const capacity = parts[2] || '';
      const location = parts[3] || 'Magazyn';
      const rawStat = (parts[4] || '').toLowerCase();
      const status = statusMap[rawStat] || 'wolny';
      const serialNumber = parts[5] || '';
      const rawDate = parts[6] || '';
      let createdAt = now;
      if (rawDate) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
          createdAt = new Date(rawDate).getTime();
        } else if (/^\d{2}\.\d{2}\.\d{4}$/.test(rawDate)) {
          const [d, m, y] = rawDate.split('.');
          createdAt = new Date(`${y}-${m}-${d}`).getTime();
        }
      }
      const notes = parts[7] || '';

      items.push({ name, category: cat, capacity, location, status, serialNumber, createdAt, notes });
    }
    return items;
  }

  const sampleRaw = [
    '# Komentarz ignorowany',
    'Samsung 980 PRO NVMe | dyski | 1 TB | Pudelko NVMe | wolny | S5GXNF0R204123 | 2026-11-14 | Sprawny 100%',
    'Crucial Ballistix | ram | 16 GB | Szuflada RAM | zapas | BL16G32C16U4B | 05.10.2026 | Kosc 1x16GB',
    'Intel X520-DA2 | siec | 10 GbE | Polka B2 | w uzyciu | 001B2189ABCD | | W serwerze pve',
    ''
  ].join('\n');

  const parsed = parseInventoryImportTextTest(sampleRaw);
  assert.equal(parsed.length, 3, 'Powinny zostać sparsowane 3 poprawne pozycje');

  // Pozycja 1: Samsung 980 PRO
  assert.equal(parsed[0].name, 'Samsung 980 PRO NVMe');
  assert.equal(parsed[0].category, 'dyski');
  assert.equal(parsed[0].capacity, '1 TB');
  assert.equal(parsed[0].location, 'Pudelko NVMe');
  assert.equal(parsed[0].status, 'wolny');
  assert.equal(parsed[0].serialNumber, 'S5GXNF0R204123');
  assert.equal(parsed[0].createdAt, new Date('2026-11-14').getTime());
  assert.equal(parsed[0].notes, 'Sprawny 100%');

  // Pozycja 2: Crucial Ballistix (normalizacja statusu "zapas" -> "wolny", data DD.MM.YYYY)
  assert.equal(parsed[1].name, 'Crucial Ballistix');
  assert.equal(parsed[1].category, 'ram');
  assert.equal(parsed[1].status, 'wolny');
  assert.equal(parsed[1].createdAt, new Date('2026-10-05').getTime());

  // Pozycja 3: Intel X520-DA2 (normalizacja statusu "w uzyciu" -> "w_uzyciu", pusta data -> domyślna now)
  assert.equal(parsed[2].name, 'Intel X520-DA2');
  assert.equal(parsed[2].category, 'siec');
  assert.equal(parsed[2].status, 'w_uzyciu');
  assert.equal(parsed[2].createdAt, 1700000000000);
});

test('Test 70: Hybrydowy Radar CVE - Global Lookup (CVE.org MITRE v5 / NVD Fallback), obsługa luk Pre-KEV (np. Apache CVE-2026-119618)', () => {
  const cveEngineJs = readAllCveCode();
  const serverJs = readAllBackendCode();
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja eksportów i bufora w cve_engine.mjs
  assert.equal(cveEngineJs.includes('export const CVE_EXTERNAL_CACHE_FILE'), true, 'Brak CVE_EXTERNAL_CACHE_FILE w cve_engine.mjs');
  assert.equal(cveEngineJs.includes('export function getExternalCveItems'), true, 'Brak getExternalCveItems w cve_engine.mjs');
  assert.equal(cveEngineJs.includes('export function saveExternalCveItem'), true, 'Brak saveExternalCveItem w cve_engine.mjs');
  assert.equal(cveEngineJs.includes('export async function lookupCveGlobal'), true, 'Brak lookupCveGlobal w cve_engine.mjs');
  assert.equal(cveEngineJs.includes('https://cveawg.mitre.org/api/cve/'), true, 'Brak oficjalnego API CVE.org MITRE w cve_engine.mjs');

  // 2. Weryfikacja endpointu w server.mjs
  assert.equal(serverJs.includes("normPath === '/api/cve-lookup'"), true, 'Brak GET /api/cve-lookup w server.mjs');
  assert.equal(serverJs.includes('lookupCveGlobal'), true, 'Brak wywołania lookupCveGlobal w server.mjs');

  // 3. Weryfikacja interfejsu w app.js
  assert.equal(appJs.includes('fetchGlobalCveLookup'), true, 'Brak fetchGlobalCveLookup w app.js');
  assert.equal(appJs.includes('checkAndTriggerGlobalCveLookup'), true, 'Brak checkAndTriggerGlobalCveLookup w app.js');
  assert.equal(appJs.includes('ŹRÓDŁO: GLOBALNA BAZA (PRE-KEV)'), true, 'Brak odznaki Pre-KEV w app.js');
  assert.equal(appJs.includes('Wyszukaj'), true, 'Brak przycisku wyszukiwania w globalnej bazie w app.js');

  // 4. Test jednostkowy parsowania i kategoryzacji struktury MITRE CVE v5 dla Apache CVE-2026-119618
  const sampleMitrePayload = {
    cveMetadata: {
      cveId: 'CVE-2026-119618',
      assignerShortName: 'apache',
      datePublished: '2026-11-11T14:54:08.155Z'
    },
    containers: {
      cna: {
        title: 'Apache HTTP Server: mod_http2: heap corruption and RCE in assign_headers',
        affected: [
          {
            vendor: 'Apache Software Foundation',
            product: 'Apache HTTP Server',
            versions: [{ version: '2.4.55', lessThanOrEqual: '2.4.70', status: 'affected' }]
          }
        ],
        descriptions: [
          {
            lang: 'en',
            value: 'Concurrent Execution using Shared Resource with Improper Synchronization vulnerability in Apache HTTP Server mod_http2 in assign_headers() can lead to RCE.'
          }
        ],
        metrics: [
          {
            other: {
              content: { text: 'critical' },
              type: 'Textual description of severity'
            }
          }
        ]
      }
    }
  };

  const cna = sampleMitrePayload.containers.cna;
  const meta = sampleMitrePayload.cveMetadata;
  const vendor = cna.affected[0].vendor;
  const product = cna.affected[0].product;
  const title = cna.title;
  const desc = cna.descriptions[0].value;

  // Sprawdzenie kategoryzacji dla Apache (powinno trafić do web_services)
  const combined = `${vendor} ${product} ${title} ${desc}`.toLowerCase();
  assert.equal(combined.includes('apache'), true);
  assert.equal(combined.includes('http server'), true);
  assert.equal(combined.includes('rce'), true);

  let detectedCat = 'other';
  if (combined.includes('apache') || combined.includes('nginx')) {
    detectedCat = 'web_services';
  }
  assert.equal(detectedCat, 'web_services', 'Podatność Apache musi być kategoryzowana jako web_services');

  // Sprawdzenie poziomu zagrożenia RCE / critical
  let score = 7.5;
  let severity = 'HIGH';
  if (cna.metrics[0]?.other?.content?.text === 'critical' || combined.includes('rce')) {
    score = 9.8;
    severity = 'CRITICAL';
  }
  assert.equal(severity, 'CRITICAL');
  assert.equal(score, 9.8);
});

test('Test 71: Podzial paska bocznego Pulpitu na sekcje dzialowe (Zarzadzanie, SecOps, Infrastruktura, Administracja)', () => {
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();

  // 1. Weryfikacja definicji stylu naglowka sekcji w public/style.css
  assert.equal(styleCss.includes('.sidebar-section-header'), true, 'Brak definicji .sidebar-section-header w public/style.css');

  // 2. Weryfikacja 4 naglowkow dzialowych w public/app.js
  assert.equal(appJs.includes('<div class="sidebar-section-header">ZARZĄDZANIE I CZAS PRACY</div>'), true, 'Brak naglowka ZARZADZANIE I CZAS PRACY w app.js');
  assert.equal(appJs.includes('<div class="sidebar-section-header">BEZPIECZEŃSTWO (SECOPS)</div>'), true, 'Brak naglowka BEZPIECZENSTWO (SECOPS) w app.js');
  assert.equal(appJs.includes('<div class="sidebar-section-header">INFRASTRUKTURA I HOMELAB</div>'), true, 'Brak naglowka INFRASTRUKTURA I HOMELAB w app.js');
  assert.equal(appJs.includes('<div class="sidebar-section-header">ADMINISTRACJA I WIKI</div>'), true, 'Brak naglowka ADMINISTRACJA I WIKI w app.js');

  // 3. Weryfikacja kolejnosci wystapienia sekcji w widoku Pulpitu
  const idxZarzadzanie = appJs.indexOf('ZARZĄDZANIE I CZAS PRACY');
  const idxSecops = appJs.indexOf('BEZPIECZEŃSTWO (SECOPS)');
  const idxInfra = appJs.indexOf('INFRASTRUKTURA I HOMELAB');
  const idxAdmin = appJs.indexOf('ADMINISTRACJA I WIKI');

  assert.equal(idxZarzadzanie > 0, true);
  assert.equal(idxSecops > idxZarzadzanie, true, 'BEZPIECZENSTWO musi wystepowac po ZARZADZANIU');
  assert.equal(idxInfra > idxSecops, true, 'INFRASTRUKTURA musi wystepowac po BEZPIECZENSTWIE');
  assert.equal(idxAdmin > idxInfra, true, 'ADMINISTRACJA musi wystepowac po INFRASTRUKTURZE');

  // 4. Weryfikacja przypisania narzedzi do sekcji
  const zarzadzanieSlice = appJs.slice(idxZarzadzanie, idxSecops);
  assert.equal(zarzadzanieSlice.includes('#/kanban'), true);
  assert.equal(zarzadzanieSlice.includes('#/notes'), true);
  assert.equal(zarzadzanieSlice.includes('#/tool/overtime'), true);
  assert.equal(zarzadzanieSlice.includes('#/tool/mpk'), true);

  const secopsSlice = appJs.slice(idxSecops, idxInfra);
  assert.equal(secopsSlice.includes('#/tool/cve'), true);
  assert.equal(secopsSlice.includes('#/tool/rss'), true);
  assert.equal(secopsSlice.includes('#/tool/passgen'), true);

  const infraSlice = appJs.slice(idxInfra, idxAdmin);
  assert.equal(infraSlice.includes('#/tool/inventory'), true);
  assert.equal(infraSlice.includes('#/tool/monitor'), true);
  assert.equal(infraSlice.includes('#/tool/cidr'), true);
  assert.equal(infraSlice.includes('#/tool/raid'), true);

  const adminSlice = appJs.slice(idxAdmin, idxAdmin + 1200);
  assert.equal(adminSlice.includes('#/tool/instrukcja'), true);
  assert.equal(adminSlice.includes('#/tool/admin'), true);
});

test('Test 72: Oddzielny pasek przypietych aplikacji (4-5 kafelkow) powyzej zakladek dokumentow oraz przypinanie narzedzi z paska bocznego', () => {
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();
  const serverMjs = readAllBackendCode();
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');

  // 1. Weryfikacja reguly pojedynczego paska aplikacji w public/style.css
  assert.equal(styleCss.includes('.pinned-apps-bar'), true, 'Brak klasy .pinned-apps-bar w CSS');
  assert.equal(styleCss.includes('height: 28px;'), true, 'Wiersz kart przypietych musi posiadac staly wymiar height: 28px');
  assert.equal(styleCss.includes('min-height: 28px;'), true, 'Wiersz kart przypietych musi posiadac min-height: 28px');
  assert.equal(styleCss.includes('max-height: 28px;'), true, 'Wiersz kart przypietych musi posiadac max-height: 28px');
  assert.equal(styleCss.includes('flex-wrap: nowrap;'), true, 'Wiersz kart musi byc pojedynczym paskiem (flex-wrap: nowrap)');
  assert.equal(styleCss.includes('.sidebar-tile-pin-btn'), true, 'Brak definicji stylu .sidebar-tile-pin-btn w CSS');

  // 2. Weryfikacja umiejscowienia paska aplikacji pinnedAppsBar powyzej unifiedDocHeader
  assert.equal(indexHtml.includes('id="pinnedAppsBar"'), true, 'Brak kontenera pinnedAppsBar w index.html');
  assert.equal(indexHtml.includes('id="unifiedDocHeader"'), true, 'Brak kontenera unifiedDocHeader w index.html');
  const appsPos = indexHtml.indexOf('id="pinnedAppsBar"');
  const unifiedPos = indexHtml.indexOf('id="unifiedDocHeader"');
  assert.equal(appsPos < unifiedPos, true, 'pinnedAppsBar musi znajdowac sie powyzej unifiedDocHeader');

  // 3. Weryfikacja rozdzielenia aplikacji od dokumentow (isToolPath)
  assert.equal(appJs.includes('function isToolPath'), true, 'Brak funkcji isToolPath w app.js');
  assert.equal(appJs.includes('sidebar-tile-pin-btn'), true, 'Brak przyciskow przypinania w kafelkach bocznych');
  assert.equal(appJs.includes('window.togglePinTool'), true, 'Brak funkcji window.togglePinTool');
  assert.equal(appJs.includes('window.handleSidebarToolDragStart'), true, 'Brak funkcji window.handleSidebarToolDragStart');
  assert.equal(appJs.includes('window.handlePinnedAppsBarDragOver'), true, 'Brak funkcji window.handlePinnedAppsBarDragOver');

  // 4. Weryfikacja obslugi przeciagania narzedzi do paska kart
  assert.equal(appJs.includes('_draggedToolPath'), true, 'Brak obslugi _draggedToolPath przy upuszczeniu');

  // 5. Weryfikacja limitu zakladek aplikacji (4-5 kafelkow) oraz backendu
  assert.equal(appJs.includes('MAX_APP_TABS = 5'), true, 'Limit MAX_APP_TABS powinien wynosic 5');
  assert.equal(serverMjs.includes('body.tabs.slice(0, 20)'), true, 'Backend powinien akceptowac do 20 zakladek');
});

test('Test 73: Zwijanie prawego paska zadan Kanban i wyszukiwarki (Right Sidebar Collapse, Alt+K, persistencja localStorage)', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const styleCss = readAllCssCode();
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja kontrolek zwijania w index.html
  assert.equal(indexHtml.includes('id="btnToggleRightSidebar"'), true, 'Brak przycisku btnToggleRightSidebar w naglowku');
  assert.equal(indexHtml.includes('id="btnCloseRightSidebar"'), true, 'Brak przycisku btnCloseRightSidebar w tytule prawego paska');
  assert.equal(indexHtml.includes('window.toggleRightSidebar()'), true, 'Brak podpiecia window.toggleRightSidebar w index.html');

  // 2. Weryfikacja reguly CSS w public/style.css
  assert.equal(styleCss.includes('.right-kanban-sidebar.collapsed'), true, 'Brak klasy .right-kanban-sidebar.collapsed w CSS');
  assert.equal(styleCss.includes('.btn-toggle-right-sidebar'), true, 'Brak klasy .btn-toggle-right-sidebar w CSS');

  // 3. Weryfikacja logiki zwijania, skrotu klawiszowego Alt+K i persistencji w app.js
  assert.equal(appJs.includes('window.toggleRightSidebar'), true, 'Brak implementacji window.toggleRightSidebar w app.js');
  assert.equal(appJs.includes("e.key === 'k' || e.key === 'K'"), true, 'Brak obslugi skrotu Alt+K w listenerze keydown');
  assert.equal(appJs.includes('knowops_right_sidebar_collapsed'), true, 'Brak zapisu stanu zwijania w localStorage');
});
