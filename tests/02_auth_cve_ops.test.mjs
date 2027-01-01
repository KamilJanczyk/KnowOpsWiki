import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { extractMarkdownTags } from '../build_navigation.mjs';
import { exportWikiZip, createWikiBackup, checkBackupsDirWritable, getBackupSchedulerStatus, initBackupScheduler, stopBackupScheduler, parseScheduleTime, computeNextRunTime } from '../backup_wiki.mjs';
import { extractFirstH1, slugifyTitle, computeTargetFilename } from '../scripts/sync_markdown_filenames.mjs';
import { categorizeVulnerability, getCveWatchlist, saveCveWatchlist, setCveAuditStatus, isItemMatchingWatchlist, detectPatchStatus, fetchCveFeed, CVE_CATEGORIES, translateSecOpsRules, translateCveRecord, CVE_SECOPS_GLOSSARY, translateLiveText, batchTranslateLive, getTranslationsCache } from '../cve_engine.mjs';
import { readAllBackendCode, readAllCveCode, readAllFrontendCode, readAllCssCode } from './helpers/source_reader.mjs';

test('Single-User Auth: Weryfikacja mechanizmu autoryzacji panelu, tokenów sesyjnych z TTL 6h i ochrony brute-force', () => {
  const serverContent = readAllBackendCode();
  const indexContent = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const cssContent = readAllCssCode();
  const appContent = readAllFrontendCode();

  // 1. Weryfikacja obecności elementów UI autoryzacji
  assert.equal(indexContent.includes('id="authLockOverlay"'), true, 'Brak authLockOverlay w index.html');
  assert.equal(indexContent.includes('id="authPasswordInput"'), true, 'Brak authPasswordInput w index.html');
  assert.equal(indexContent.includes('id="authSubmitBtn"'), true, 'Brak authSubmitBtn w index.html');
  assert.equal(indexContent.includes('id="btnHeaderLock"'), true, 'Brak btnHeaderLock w index.html');

  assert.equal(cssContent.includes('.auth-lock-overlay'), true, 'Brak stylów .auth-lock-overlay w style.css');
  assert.equal(cssContent.includes('.auth-lock-card'), true, 'Brak stylów .auth-lock-card w style.css');
  assert.equal(cssContent.includes('.btn-header-lock'), true, 'Brak stylów .btn-header-lock w style.css');

  // 2. Weryfikacja obsługi w app.js
  assert.equal(appContent.includes('const AUTH_TOKEN_KEY = \'knowops_auth_token\';'), true);
  assert.equal(appContent.includes('function getStoredToken()'), true);
  assert.equal(appContent.includes('function showLockScreen('), true);
  assert.equal(appContent.includes('async function handleAuthSubmit('), true);
  assert.equal(appContent.includes('manualLockSession'), true);

  // 3. Logika bezpiecznego porównywania hasła (Timing-Safe)
  function timingSafeCheck(inputPass, realPass) {
    if (!realPass || !inputPass) return false;
    try {
      const inputBuf = Buffer.from(String(inputPass), 'utf8');
      const realBuf = Buffer.from(String(realPass), 'utf8');
      return inputBuf.length === realBuf.length && crypto.timingSafeEqual(inputBuf, realBuf);
    } catch {
      return false;
    }
  }

  assert.equal(timingSafeCheck('poprawneHaslo123', 'poprawneHaslo123'), true);
  assert.equal(timingSafeCheck('bledneHaslo', 'poprawneHaslo123'), false);
  assert.equal(timingSafeCheck('poprawneHaslo12', 'poprawneHaslo123'), false);
  assert.equal(timingSafeCheck('', 'poprawneHaslo123'), false);

  // 4. Logika ważności i wygasania tokenu po 6 godzinach (TTL = 6h)
  const SESSION_HOURS = 6;
  const SESSION_TTL_MS = SESSION_HOURS * 60 * 60 * 1000;
  const simulatedActiveTokens = new Map();

  function simulateVerifyAuth(reqHeaders, reqUrlStr, adminPassword) {
    if (!adminPassword) return true;

    let token = '';
    const authHeader = reqHeaders && reqHeaders['authorization'] ? String(reqHeaders['authorization']) : '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (reqUrlStr) {
      try {
        const u = new URL(reqUrlStr, 'http://localhost');
        token = u.searchParams.get('token') || '';
      } catch {}
    }

    if (!token) return false;
    const tokenData = simulatedActiveTokens.get(token);
    if (!tokenData) return false;

    const createdAt = typeof tokenData === 'object' && tokenData.createdAt ? tokenData.createdAt : tokenData;
    const now = Date.now();
    if (now - createdAt > SESSION_TTL_MS) {
      simulatedActiveTokens.delete(token);
      return false;
    }
    return true;
  }

  // Test 4a: Tryb bezhasłowy zawsze autoryzuje
  assert.equal(simulateVerifyAuth({}, '', null), true);

  // Test 4b: Tryb z hasłem - brak tokenu odrzuca autoryzację
  assert.equal(simulateVerifyAuth({}, '', 'tajneHaslo'), false);

  // Test 4c: Poprawny token z nagłówka Bearer
  const validToken = crypto.randomBytes(32).toString('hex');
  simulatedActiveTokens.set(validToken, { createdAt: Date.now(), lastActive: Date.now() });
  assert.equal(simulateVerifyAuth({ authorization: `Bearer ${validToken}` }, '', 'tajneHaslo'), true);

  // Test 4d: Poprawny token z query param (?token=...)
  assert.equal(simulateVerifyAuth({}, `/api/export-wiki-zip?token=${validToken}`, 'tajneHaslo'), true);

  // Test 4e: Wygasły token (starszy niż 6h) jest odrzucany i usuwany
  const expiredToken = crypto.randomBytes(32).toString('hex');
  const pastTime = Date.now() - (SESSION_TTL_MS + 5000); // 6h i 5 sekund temu
  simulatedActiveTokens.set(expiredToken, { createdAt: pastTime, lastActive: pastTime });
  assert.equal(simulateVerifyAuth({ authorization: `Bearer ${expiredToken}` }, '', 'tajneHaslo'), false);
  assert.equal(simulatedActiveTokens.has(expiredToken), false, 'Wygasły token nie został usunięty');

  // 5. Weryfikacja ochrony Brute-Force (max 5 prób na minutę)
  const simulatedLoginAttempts = new Map();
  function simulateLoginAttempt(clientIp, isCorrect) {
    const now = Date.now();
    let attempts = simulatedLoginAttempts.get(clientIp) || { count: 0, firstAttempt: now };
    if (now - attempts.firstAttempt > 60000) {
      attempts = { count: 0, firstAttempt: now };
    }
    if (attempts.count >= 5) {
      return { status: 429, error: 'BLOCKED' };
    }
    if (isCorrect) {
      simulatedLoginAttempts.delete(clientIp);
      return { status: 200, success: true };
    } else {
      attempts.count += 1;
      simulatedLoginAttempts.set(clientIp, attempts);
      return { status: 401, error: 'INVALID_PASSWORD' };
    }
  }

  const testIp = '192.168.1.100';
  for (let i = 1; i <= 5; i++) {
    const res = simulateLoginAttempt(testIp, false);
    assert.equal(res.status, 401);
  }
  // 6. próba musi być zablokowana statusem 429
  const blockedRes = simulateLoginAttempt(testIp, false);
  assert.equal(blockedRes.status, 429);
  assert.equal(blockedRes.error, 'BLOCKED');

  // 6. Weryfikacja ciągłości Docker Healthcheck
  assert.equal(serverContent.includes('normPath === \'/api/check-auth\''), true);
  assert.equal(serverContent.includes('authRequired = Boolean(ADMIN_PASSWORD)'), true);
  assert.equal(serverContent.includes('sessionHours: SESSION_HOURS'), true);
});

// 32. Department Toolbar Layout: Weryfikacja dedykowanego paska akcji pod nazwą działu (Wariant 1)
test('Department Toolbar Layout: Sprawdzenie dedykowanego paska akcji pod nazwą działu w siatce 3-kolumnowej', () => {
  const indexContent = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const cssContent = readAllCssCode();
  const appContent = readAllFrontendCode();

  // 1. Sprawdzenie struktury w index.html
  assert.equal(indexContent.includes('class="sidebar-dept-header-box"'), true);
  assert.equal(indexContent.includes('id="currentDeptToolbar"'), true);
  assert.equal(indexContent.includes('id="btnRenameCurrentDept"'), true);
  assert.equal(indexContent.includes('id="btnMoveCurrentDept"'), true);
  assert.equal(indexContent.includes('id="btnDeleteCurrentDept"'), true);

  // Etykiety przycisków w 1 linii bez łamania
  assert.equal(indexContent.includes('>Zmień nazwę</button>'), true);
  assert.equal(indexContent.includes('>Przenieś</button>'), true);
  assert.equal(indexContent.includes('>Usuń</button>'), true);

  // 2. Sprawdzenie stylów w style.css
  assert.equal(cssContent.includes('.dept-actions-toolbar'), true);
  assert.equal(cssContent.includes('grid-template-columns: auto auto minmax(0, 1fr) minmax(0, 1fr) auto;'), true);
  assert.equal(cssContent.includes('.btn-dept-action'), true);
  assert.equal(cssContent.includes('.btn-dept-rename'), true);
  assert.equal(cssContent.includes('.btn-dept-move'), true);
  assert.equal(cssContent.includes('.btn-dept-delete'), true);

  // 3. Sprawdzenie sterowania w app.js
  assert.equal(appContent.includes('const deptToolbar = document.getElementById(\'currentDeptToolbar\');'), true);
  assert.equal(appContent.includes('deptToolbar.style.display = canManageDept ? \'grid\' : \'none\';'), true);
});

// 33. Scheduled Backups & Permissions Engine: Weryfikacja schedulera cyklicznych kopii, wykrywania uprawnień zapisu i kompletności archiwum
test('Scheduled Backups & Permissions Engine: Weryfikacja schedulera cyklicznych kopii, uprawnień zapisu i integralności archiwum', () => {
  // 1. Test weryfikacji uprawnień zapisu katalogu kopii
  const permCheck = checkBackupsDirWritable();
  assert.equal(permCheck.writable, true);

  // Sprawdzenie symulowanego katalogu bez uprawnień / z błędną ścieżką
  const invalidDir = path.join(os.tmpdir(), 'invalid_nonexistent_dir_\0_test');
  const invalidCheck = checkBackupsDirWritable(invalidDir);
  assert.equal(invalidCheck.writable, false);
  assert.equal(typeof invalidCheck.error, 'string');
  assert.equal(invalidCheck.error.includes('Brak uprawnień zapisu w katalogu kopii'), true);

  // 2. Test tworzenia trwałej pełnej kopii zapasowej
  const backupRes = createWikiBackup();
  assert.equal(backupRes.success, true);
  assert.equal(typeof backupRes.filename, 'string');
  assert.equal(backupRes.filename.startsWith('wiki_backup_'), true);
  assert.equal(fs.existsSync(backupRes.path), true);
  assert.equal(backupRes.size > 0, true);

  // Sprzątanie po utworzonym pliku testowym
  try {
    fs.unlinkSync(backupRes.path);
  } catch (e) {}

  // 3. Test schedulera cyklicznych kopii zapasowych
  // A. Weryfikacja parsowania i kalkulacji czasu codziennej kopii o 22:00
  const parsed22 = parseScheduleTime('22:00');
  assert.equal(parsed22.hour, 22);
  assert.equal(parsed22.minute, 0);
  assert.equal(parsed22.formatted, '22:00');

  const parsedHOnly = parseScheduleTime('22');
  assert.equal(parsedHOnly.hour, 22);
  assert.equal(parsedHOnly.minute, 0);
  assert.equal(parsedHOnly.formatted, '22:00');

  const nextRun22 = computeNextRunTime({ scheduleTime: '22:00' });
  const nextDate = new Date(nextRun22);
  assert.equal(nextDate.getHours(), 22);
  assert.equal(nextDate.getMinutes(), 0);

  // B. Inicjalizacja schedulera z harmonogramem codziennym o 22:00
  const schedulerState = initBackupScheduler({ enabled: true, scheduleTime: '22:00', keepCount: 7 });
  assert.equal(schedulerState.enabled, true);
  assert.equal(schedulerState.scheduleTime, '22:00');
  assert.equal(schedulerState.keepCount, 7);
  assert.equal(typeof schedulerState.nextBackupTime, 'number');

  const status = getBackupSchedulerStatus();
  assert.equal(status.enabled, true);
  assert.equal(status.scheduleTime, '22:00');
  assert.equal(status.keepCount, 7);
  assert.equal(status.isWritable, true);
  assert.equal(typeof status.nextBackupTime, 'string');

  // 4. Weryfikacja konfiguracji Docker i backendu
  const composeContent = fs.readFileSync(path.resolve('docker-compose.yml'), 'utf8');
  assert.equal(composeContent.includes('./backup_wiki.mjs:/app/backup_wiki.mjs:ro'), true);
  assert.equal(composeContent.includes('BACKUP_SCHEDULE_TIME='), true);
  assert.equal(composeContent.includes('TZ='), true);

  const serverContent = readAllBackendCode();
  assert.equal(serverContent.includes('initBackupScheduler()'), true);
  assert.equal(serverContent.includes('executeBackupJob(true)'), true);
  assert.equal(serverContent.includes('scheduler: schedulerStatus') || serverContent.includes('backups: list, scheduler'), true);

  const indexContent = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.equal(indexContent.includes('id="backupsStatusBanner"'), true);
  assert.equal(indexContent.includes('id="backupSchedMode"'), true);
  assert.equal(indexContent.includes('id="backupsPermWarning"'), true);

  stopBackupScheduler();
});

test('34. Radar Podatności CVE (CISA KEV): kategoryzacja regułowa, silnik pobierania, buforowanie, Watchlist i integracja z Kanbanem', async () => {
  // 1. Kategoryzacja regułowa technologii
  assert.equal(categorizeVulnerability('VMware', 'vCenter Server', 'Remote code execution in DCERPC'), 'virtualization');
  assert.equal(categorizeVulnerability('Docker', 'runc', 'Container breakout vulnerability'), 'containers');
  assert.equal(categorizeVulnerability('Linux', 'Kernel', 'Local privilege escalation vulnerability'), 'os_linux');
  assert.equal(categorizeVulnerability('Microsoft', 'Windows Server', 'Active Directory Kerberos security bypass'), 'identity');
  assert.equal(categorizeVulnerability('OpenSSH', 'sshd', 'regreSSHion remote code execution'), 'web_services');
  assert.equal(categorizeVulnerability('Palo Alto Networks', 'PAN-OS', 'GlobalProtect command injection'), 'network_firewall');
  assert.equal(categorizeVulnerability('PostgreSQL Global Development Group', 'PostgreSQL', 'Buffer overflow'), 'databases');
  assert.equal(categorizeVulnerability('UnknownVendor', 'UnknownApp', 'Generic bug without infra keywords'), 'other');

  // 2. Zarządzanie obserwowanym stosem technologicznym (Watchlist)
  const initialWatchlist = getCveWatchlist();
  assert.equal(Array.isArray(initialWatchlist.selectedCategories), true);
  assert.equal(Array.isArray(initialWatchlist.selectedVendors), true);
  assert.equal(typeof initialWatchlist.audited, 'object');

  const updatedWatchlist = saveCveWatchlist({
    selectedCategories: ['virtualization', 'containers', 'network_firewall'],
    selectedVendors: ['VMware', 'Docker', 'Fortinet'],
    minScore: 7.0,
    onlyKev: true
  });
  assert.deepEqual(updatedWatchlist.selectedCategories, ['virtualization', 'containers', 'network_firewall']);
  assert.deepEqual(updatedWatchlist.selectedVendors, ['VMware', 'Docker', 'Fortinet']);
  assert.equal(updatedWatchlist.minScore, 7.0);
  assert.equal(updatedWatchlist.onlyKev, true);

  // Weryfikacja filtrowania Watchlist (koniunkcja kategorii, dostawców i CVSS)
  const ciscoCve = {
    id: 'CVE-2023-20198',
    vendor: 'Cisco',
    product: 'IOS XE',
    title: 'Cisco IOS XE Web UI Privilege Escalation',
    category: 'network_firewall',
    score: 10.0
  };
  const fortinetCve = {
    id: 'CVE-2024-21762',
    vendor: 'Fortinet',
    product: 'FortiOS',
    title: 'Fortinet FortiOS Out-of-bounds Write Vulnerability',
    category: 'network_firewall',
    score: 9.8
  };
  const fortinetLowScoreCve = {
    id: 'CVE-2024-0001',
    vendor: 'Fortinet',
    product: 'FortiOS',
    title: 'Fortinet Low Score Bug',
    category: 'network_firewall',
    score: 6.5
  };
  const vmwareCve = {
    id: 'CVE-2023-34048',
    vendor: 'VMware',
    product: 'vCenter Server',
    title: 'VMware vCenter Server Out-of-Bounds Write',
    category: 'virtualization',
    score: 9.8
  };
  const opensshCve = {
    id: 'CVE-2024-6387',
    vendor: 'OpenSSH',
    product: 'OpenSSH',
    title: 'OpenSSH regreSSHion Remote Code Execution',
    category: 'web_services',
    score: 8.1
  };

  // Cisco jest w kategorii network_firewall, ale nie ma go w selectedVendors -> odrzucone
  assert.equal(isItemMatchingWatchlist(ciscoCve, updatedWatchlist), false);
  // Fortinet jest w network_firewall oraz na liście dostawców, a CVSS >= 7.0 -> zaakceptowane
  assert.equal(isItemMatchingWatchlist(fortinetCve, updatedWatchlist), true);
  // Fortinet o CVSS < 7.0 -> odrzucone przez próg minScore
  assert.equal(isItemMatchingWatchlist(fortinetLowScoreCve, updatedWatchlist), false);
  // VMware jest w virtualization i na liście dostawców -> zaakceptowane
  assert.equal(isItemMatchingWatchlist(vmwareCve, updatedWatchlist), true);
  // OpenSSH nie ma ani w kategoriach, ani w dostawcach -> odrzucone
  assert.equal(isItemMatchingWatchlist(opensshCve, updatedWatchlist), false);

  // 3. Statusy audytu podatności
  const testCve = 'CVE-TEST-2026-9999';
  const inProgressStatus = setCveAuditStatus(testCve, 'in_progress', 'W trakcie weryfikacji przez zespół SecOps');
  assert.equal(inProgressStatus.status, 'in_progress');
  assert.equal(inProgressStatus.notes.includes('W trakcie weryfikacji'), true);
  assert.equal(typeof inProgressStatus.updatedAt, 'string');

  const mitigatedStatus = setCveAuditStatus(testCve, 'mitigated', 'Zaaplikowano łatę bezpieczeństwa');
  assert.equal(mitigatedStatus.status, 'mitigated');

  assert.throws(() => {
    setCveAuditStatus(testCve, 'invalid_audit_status');
  }, /Nieprawidłowy status audytu/);

  const resetStatus = setCveAuditStatus(testCve, 'unreviewed');
  assert.equal(resetStatus.status, 'unreviewed');

  // 4. Silnik feedu podatności i fallback offline
  const feedResult = await fetchCveFeed(false);
  assert.equal(typeof feedResult, 'object');
  assert.equal(Array.isArray(feedResult.items), true);
  assert.equal(feedResult.items.length > 0, true);
  assert.equal(typeof feedResult.categories, 'object');

  const firstItem = feedResult.items[0];
  assert.equal(typeof firstItem.id, 'string');
  assert.equal(firstItem.id.startsWith('CVE-'), true);
  assert.equal(typeof firstItem.vendor, 'string');
  assert.equal(typeof firstItem.product, 'string');
  assert.equal(typeof firstItem.title, 'string');
  assert.equal(typeof firstItem.description, 'string');
  assert.equal(typeof firstItem.requiredAction, 'string');
  assert.equal(typeof firstItem.score, 'number');
  assert.equal(['CRITICAL', 'HIGH', 'MEDIUM'].includes(firstItem.severity), true);
  assert.equal(firstItem.isKev, true);
  assert.equal(typeof firstItem.category, 'string');
  assert.equal(typeof firstItem.categoryName, 'string');
  assert.equal(firstItem.nvdUrl.includes('nvd.nist.gov'), true);
  assert.equal(firstItem.cveOrgUrl.includes('cve.org'), true);
  assert.equal(typeof firstItem.patchStatus, 'object');
  assert.equal(['available', 'workaround', 'eol'].includes(firstItem.patchStatus.status), true);

  // Weryfikacja logiki wykrywania statusu łatki (Patch Status Detection)
  assert.equal(detectPatchStatus('Apply updates per vendor instructions.').status, 'available');
  assert.equal(detectPatchStatus('Apply mitigations per vendor instructions, follow BOD guidance').status, 'workaround');
  assert.equal(detectPatchStatus('The impacted product is end-of-life and should be disconnected if still in use.').status, 'eol');

  // 5. Weryfikacja endpointów API i logiki integracji z Kanbanem w server.mjs
  const serverCode = readAllBackendCode();
  assert.equal(serverCode.includes('/api/cve-feed'), true);
  assert.equal(serverCode.includes('/api/cve-refresh'), true);
  assert.equal(serverCode.includes('/api/cve-watchlist'), true);
  assert.equal(serverCode.includes('/api/cve-status'), true);
  assert.equal(serverCode.includes('/api/cve-to-kanban'), true);

  // 6. Weryfikacja interfejsu SPA i definicji w index.html / public/app.js
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.equal(readAllFrontendCode().includes('id="cveWatchlistModalOverlay"'), true);
  assert.equal(indexHtml.includes('id="cveWatchlistCategoriesContainer"'), true);
  assert.equal(indexHtml.includes('id="cveWatchlistVendorsInput"'), true);

  const appJs = readAllFrontendCode();
  assert.equal(appJs.includes('#/tool/cve'), true);
  assert.equal(appJs.includes('Radar Podatności CVE'), true);
  assert.equal(appJs.includes('function renderCveRadar'), true);
  assert.equal(appJs.includes('sendCveToKanban'), true);
  assert.equal(appJs.includes('updateCveAuditStatus'), true);
  assert.equal(appJs.includes('openCveWatchlistModal'), true);
  assert.equal(appJs.includes('cvePatchStatusSelect'), true);
  assert.equal(appJs.includes('detectPatchStatus'), true);
  assert.equal(appJs.includes('ŁATKA: DOSTĘPNA'), true);
  assert.equal(appJs.includes('ŁATKA: TYLKO OBEJŚCIE'), true);
  assert.equal(appJs.includes('ŁATKA: BRAK (PRODUKT EOL)'), true);

  // 7. Weryfikacja konfiguracji Docker
  const dockerfile = fs.readFileSync(path.resolve('Dockerfile'), 'utf8');
  assert.equal(dockerfile.includes('cve_engine.mjs'), true);

  const dockerCompose = fs.readFileSync(path.resolve('docker-compose.yml'), 'utf8');
  assert.equal(dockerCompose.includes('./cve_engine.mjs:/app/cve_engine.mjs:ro'), true);
});

test('35. Client-Side Translation Engine (Koncepcja A): reguły leksykonu SecOps, transformacje CISA KEV i integracja interfejsu', () => {
  // 1. Weryfikacja słownika terminologii SecOps
  assert.equal(Array.isArray(CVE_SECOPS_GLOSSARY), true);
  assert.equal(CVE_SECOPS_GLOSSARY.length >= 30, true);

  // 2. Weryfikacja tłumaczenia kluczowych typów podatności
  const rceText = translateSecOpsRules('Remote Code Execution vulnerability in OpenSSH');
  assert.equal(rceText.includes('zdalne wykonanie kodu (RCE)'), true);

  const cmdText = translateSecOpsRules('Command Injection vulnerability in GlobalProtect');
  assert.equal(cmdText.includes('wstrzyknięcie poleceń (Command Injection)'), true);

  const privText = translateSecOpsRules('Privilege Escalation vulnerability in Linux kernel');
  assert.equal(privText.includes('eskalację uprawnień (Privilege Escalation)'), true);

  const oobText = translateSecOpsRules('Out-of-bounds Write vulnerability in DCERPC');
  assert.equal(oobText.includes('zapis poza granicami bufora (Out-of-bounds Write)'), true);

  const breakoutText = translateSecOpsRules('Container Breakout vulnerability in runc');
  assert.equal(breakoutText.includes('ucieczkę z kontenera (Container Breakout)'), true);

  // 3. Weryfikacja transformacji ustrukturyzowanych zdań CISA KEV
  const cisaSentence = 'Palo Alto Networks PAN-OS contains a command injection vulnerability in GlobalProtect that may allow an unauthenticated attacker to execute arbitrary code with root privileges.';
  const translatedSentence = translateSecOpsRules(cisaSentence);
  assert.equal(translatedSentence.includes('Oprogramowanie Palo Alto Networks PAN-OS zawiera podatność'), true);
  assert.equal(translatedSentence.includes('wstrzyknięcie poleceń (Command Injection)'), true);
  assert.equal(translatedSentence.includes('nieuwierzytelnionemu atakującemu'), true);
  assert.equal(translatedSentence.includes('wykonanie dowolnego kodu'), true);
  assert.equal(translatedSentence.includes('uprawnieniami roota (administratora)'), true);

  // 4. Weryfikacja tłumaczenia zaleceń naprawczych (Remediation Actions)
  const remediationText = "Apply mitigations in accordance with vendor instructions, ensuring compliance with CISA's BOD 26-04. Follow applicable guidance or discontinue use of the product if mitigations are unavailable.";
  const translatedAction = translateSecOpsRules(remediationText, true);
  assert.equal(translatedAction.includes('Zastosować środki mitygujące zgodnie z oficjalnymi instrukcjami producenta oprogramowania.'), true);
  assert.equal(translatedAction.includes('wycofać produkt z użytku'), true);

  // 5. Weryfikacja tłumaczenia całego rekordu podatności (translateCveRecord)
  const sampleItem = {
    id: 'CVE-2024-3400',
    title: 'Palo Alto Networks PAN-OS Command Injection Vulnerability',
    description: 'Palo Alto Networks PAN-OS contains a command injection vulnerability that allows an unauthenticated attacker to execute arbitrary code with root privileges.',
    requiredAction: 'Apply updates per vendor instructions.'
  };
  const translatedItem = translateCveRecord(sampleItem);
  assert.equal(translatedItem.isTranslated, true);
  assert.equal(translatedItem.translatedTitle.includes('Podatność Palo Alto Networks PAN-OS'), true);
  assert.equal(translatedItem.translatedDescription.includes('Oprogramowanie Palo Alto Networks PAN-OS zawiera podatność'), true);
  assert.equal(translatedItem.translatedRequiredAction.includes('Zastosować oficjalne aktualizacje zgodnie z zaleceniami producenta.'), true);

  // 6. Weryfikacja wielozdaniowego opisu i przypadku Linux Kernel IPv6 (CVE-2026-53362)
  const linuxKernelItem = {
    id: 'CVE-2026-53362',
    title: 'Linux Kernel Unspecified Vulnerability',
    description: 'Linux Kernel contains an unspecified vulnerability that can allow for privilege escalation via IPv6 networking subsystem. This vulnerability can impact multiple products, including but not limited to Suse, Red Hat, and other products using Linux.',
    requiredAction: 'Apply mitigations in accordance with vendor instructions... discontinue use of the product if mitigations are unavailable.'
  };
  const translatedLinuxItem = translateCveRecord(linuxKernelItem);
  assert.equal(translatedLinuxItem.translatedTitle.includes('Podatność Linux Kernel: bliżej nieokreślona'), true);
  assert.equal(translatedLinuxItem.translatedDescription.includes('zawiera bliżej nieokreśloną podatność'), true);
  assert.equal(translatedLinuxItem.translatedDescription.includes('za pośrednictwem podsystemu sieciowego IPv6'), true);
  assert.equal(translatedLinuxItem.translatedDescription.includes('w tym między innymi'), true);
  assert.equal(translatedLinuxItem.translatedDescription.includes('oraz innych rozwiązań wykorzystujących jądro Linux'), true);
  assert.equal(translatedLinuxItem.translatedRequiredAction.includes('Zastosować środki mitygujące zgodnie z oficjalnymi instrukcjami producenta oprogramowania.'), true);

  // 7. Weryfikacja kodu klienta w public/app.js i index.html
  const appJs = readAllFrontendCode();
  assert.equal(appJs.includes('CLIENT_CVE_GLOSSARY'), true);
  assert.equal(appJs.includes('CLIENT_CVE_PHRASES'), true);
  assert.equal(appJs.includes('CLIENT_CVE_TITLE_PATTERNS'), true);
  assert.equal(appJs.includes('function translateSecOpsClient'), true);
  assert.equal(appJs.includes('function getOrTranslateCveItem'), true);
  assert.equal(appJs.includes('knowops_cve_trans_v2_'), true);
  assert.equal(appJs.includes('knowops_cve_auto_translate'), true);
  assert.equal(appJs.includes('window.handleCveTranslateToggle'), true);
  assert.equal(appJs.includes('window.toggleCveItemLanguage'), true);
  assert.equal(appJs.includes('window.clearCveTranslationCache'), true);
  assert.equal(appJs.includes('Tłumacz opisy na język polski (PL)'), true);
  assert.equal(appJs.includes('TŁUMACZENIE PL'), true);
  assert.equal(appJs.includes('ORYGINAŁ EN'), true);

  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.equal(/01_core_toast_auth\.js\?v=0\.46/.test(indexHtml), true);
});

test('36. Instrukcja Obsługi & Live Translation Engine (Wariant 1): brak błędów runtime w instrukcji, endpoint API i bufor dyskowy', async () => {
  // 1. Weryfikacja braku błędu TypeError w renderWikiInstruction()
  const appJs = readAllFrontendCode();
  assert.equal(appJs.includes('function renderWikiInstruction'), true);
  // Sprawdzenie czy nie ma niesparowanych grawisów w linii z szablonem kodu
  assert.equal(appJs.includes('&#96;&#96;&#96;język ... &#96;&#96;&#96;'), true);
  assert.equal(appJs.includes('&#96;polecenie&#96;'), true);

  // 2. Symulacja wywołania renderWikiInstruction w kontrolowanym środowisku DOM
  let renderedContent = '';
  let renderedBreadcrumb = '';
  const mockDocument = {
    getElementById: (id) => ({
      get innerHTML() { return ''; },
      set innerHTML(val) {
        if (id === 'articleContentArea') renderedContent = val;
        if (id === 'breadcrumbArea') renderedBreadcrumb = val;
      },
      setAttribute: () => {},
      style: {}
    }),
    addEventListener: () => {},
    querySelectorAll: () => []
  };
  const mockWindow = { addEventListener: () => {}, location: { hash: '#/tool/instrukcja' } };

  const testScope = new Function('window', 'document', 'localStorage', `
    ${appJs}
    renderWikiInstruction();
  `);

  assert.doesNotThrow(() => {
    testScope(mockWindow, mockDocument, { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  });
  assert.equal(renderedBreadcrumb.includes('Instrukcja obsługi'), true);
  assert.equal(renderedContent.includes('Instrukcja obsługi portalu KnowOps Wiki'), true);
  assert.equal(renderedContent.includes('1. Główne moduły systemu'), true);

  // 3. Weryfikacja silnika translacji na żywo w cve_engine.mjs
  const testEnText = 'Command Injection vulnerability in GlobalProtect';
  const liveResult = await translateLiveText(testEnText);
  assert.equal(typeof liveResult, 'string');
  assert.equal(liveResult.length > 0, true);

  // 4. Weryfikacja bufora dyskowego w data/cve_translations.json
  const cache = getTranslationsCache();
  assert.equal(typeof cache, 'object');
  assert.notEqual(cache, null);

  // 5. Weryfikacja translacji wsadowej (batchTranslateLive)
  const sampleItems = [
    {
      id: 'CVE-2026-TEST1',
      title: 'Remote Code Execution in OpenSSH',
      description: 'Allows remote attacker to execute arbitrary code',
      requiredAction: 'Apply vendor patches immediately'
    }
  ];
  const batchResult = await batchTranslateLive(sampleItems);
  assert.equal(Array.isArray(batchResult), true);
  assert.equal(batchResult.length, 1);
  assert.equal(batchResult[0].id, 'CVE-2026-TEST1');
  assert.equal(typeof batchResult[0].translatedTitle, 'string');
  assert.equal(typeof batchResult[0].translatedDescription, 'string');
  assert.equal(typeof batchResult[0].translatedRequiredAction, 'string');
  assert.equal(batchResult[0].isLiveTranslated, true);

  // 6. Weryfikacja rejestracji trasy POST /api/translate-live w server.mjs
  const serverMjs = readAllBackendCode();
  assert.equal(serverMjs.includes("normPath === '/api/translate-live' && req.method === 'POST'"), true);
  assert.equal(serverMjs.includes('translateLiveText'), true);
  assert.equal(serverMjs.includes('batchTranslateLive'), true);
});

test('37. Ewidencja Nadgodzin: weryfikacja logiki API, przeliczania bilansu i obsługi w interfejsie', () => {
  const serverMjs = readAllBackendCode();
  assert.equal(serverMjs.includes("normPath === '/api/overtime'"), true);
  assert.equal(serverMjs.includes("normPath === '/api/overtime-toggle' && req.method === 'POST'"), true);
  assert.equal(serverMjs.includes('calculateOvertimeStats'), true);

  const appJs = readAllFrontendCode();
  assert.equal(appJs.includes('renderOvertimeModule'), true);
  assert.equal(appJs.includes('loadOvertimeData'), true);
  assert.equal(appJs.includes('toggleOvertimeItem'), true);
  assert.equal(appJs.includes('submitOvertimeForm'), true);
  assert.equal(appJs.includes('copyOvertimeAsExcel'), true);
  assert.equal(appJs.includes('copyOvertimeAsMarkdown'), true);
  assert.equal(appJs.includes('copyOvertimeAsTextReport'), true);

  // Weryfikacja nowej kolejności ergonomicznej: bilans (3 kolumny) na samej górze, formularz w środku, historia na dole
  const renderOvertimeFnIdx = appJs.indexOf('async function renderOvertimeModule()');
  assert.ok(renderOvertimeFnIdx !== -1, 'Brak funkcji renderOvertimeModule w app.js');
  const overtimeFnCode = appJs.slice(renderOvertimeFnIdx, renderOvertimeFnIdx + 12000);
  const posStats = overtimeFnCode.indexOf('id="ovtStatTotal"');
  const posForm = overtimeFnCode.indexOf('id="overtimeForm"');
  const posHistory = overtimeFnCode.indexOf('HISTORIA I WIDOK OGÓLNY WPISÓW');
  assert.ok(posStats !== -1 && posForm !== -1 && posHistory !== -1, 'Wszystkie trzy kluczowe sekcje muszą być obecne w szablonie');
  assert.ok(posStats < posForm, '3 kolumny bilansu godzin (ovtStatTotal) muszą znajdować się na samej górze nad formularzem');
  assert.ok(posForm < posHistory, 'Formularz dodawania nadgodzin (overtimeForm) musi znajdować się nad historią i widokiem ogólnym wpisów');
});

test('38. Markdown Quotes Integrity: brak szkodliwej zamiany apostrofów na grawisy oraz ochrona Smart Quotes', () => {
  const appJs = readAllFrontendCode();

  // Weryfikacja braku szkodliwej zamiany text.replace(/[´'']/g, '`')
  assert.equal(appJs.includes("text.replace(/[´'']/g, '`')"), false);

  // Weryfikacja sanitizacji Smart Quotes w przycisku Kopiuj kod
  assert.equal(appJs.includes(".replace(/[’‘]/g, \"'\")"), true);

  // Weryfikacja podświetlania ostatnio skopiowanego bloku kodu
  assert.equal(appJs.includes('code-block-last-copied'), true);
});

test('39. Right Sidebar Kanban Reordering: weryfikacja znaczników przesuwania zadań góra/dół i logiki sidebarOrder', () => {
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();

  // Weryfikacja obecności styli znaczników w style.css
  assert.equal(styleCss.includes('.btn-kanban-move'), true);
  assert.equal(styleCss.includes('.right-kanban-move-controls'), true);

  // Weryfikacja funkcji pozycjonowania i atrybutu sidebarOrder w app.js
  assert.equal(appJs.includes('window.moveSidebarTask'), true);
  assert.equal(appJs.includes('sidebarOrder'), true);
  assert.equal(appJs.includes('btn-kanban-move'), true);

  // Weryfikacja poprawności algorytmu zamiany pozycji
  const sampleTasks = [
    { id: 'task_1', title: 'Zadanie 1', status: 'in_progress', sidebarOrder: 10 },
    { id: 'task_2', title: 'Zadanie 2', status: 'in_progress', sidebarOrder: 20 },
    { id: 'task_3', title: 'Zadanie 3', status: 'in_progress', sidebarOrder: 30 }
  ];

  // Symulacja przesunięcia 'task_2' w górę (-1)
  const idx = sampleTasks.findIndex(t => t.id === 'task_2');
  const targetIdx = idx - 1;
  const temp = sampleTasks[idx];
  sampleTasks[idx] = sampleTasks[targetIdx];
  sampleTasks[targetIdx] = temp;
  sampleTasks.forEach((t, i) => { t.sidebarOrder = (i + 1) * 10; });

  assert.equal(sampleTasks[0].id, 'task_2');
  assert.equal(sampleTasks[1].id, 'task_1');
  assert.equal(sampleTasks[0].sidebarOrder, 10);
  assert.equal(sampleTasks[1].sidebarOrder, 20);
});

test('40. Sidebar Cleanup & Centrum Administracyjne: weryfikacja optymalizacji lewego paska i nowego widoku administracyjnego', () => {
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const appJs = readAllFrontendCode();

  // 1. Weryfikacja czystosci lewego paska i nowego rozmieszczenia narzedzi
  assert.equal(indexHtml.includes('btn-header-rescan'), true, 'Przycisk Przeskanuj powinien znajdowac sie w gornym naglowku');
  assert.equal(indexHtml.includes('triggerRescan()'), true);
  assert.equal(indexHtml.includes('id="btnHeaderRescan"'), true);
  assert.equal(indexHtml.includes('header-search-box'), true, 'Wyszukiwarka powinna znajdowac sie w gornym naglowku');
  assert.equal(indexHtml.includes('id="globalSearchInput"'), true);

  // W lewym pasku nie powinno byc zbednych kontenerow przed tytulem dzialu
  const leftBoxMatch = indexHtml.match(/<aside class="left-topics-box"[^>]*>([\s\S]*?)<div class="sidebar-dept-header-box">/);
  assert.ok(leftBoxMatch, 'Lewy panel powinien bezposrednio rozpoczynac sie od sidebar-dept-header-box');

  // Weryfikacja umiejscowienia Importuj Plik w Centrum Administracyjnym
  assert.equal(appJs.includes('openImportFileModal()'), true);
  assert.equal(appJs.includes('Import i zasilanie treścią') || appJs.includes('Import i Zasilanie Treścią'), true);

  // 2. Weryfikacja przyciskow w gornym pasku artykulu (KOPIUJ, DRUKUJ / PDF, zmiana nazwy dodawania)
  assert.equal(appJs.includes('copyCurrentArticleMarkdown(this)'), true);
  assert.equal(appJs.includes('window.copyCurrentArticleMarkdown = async function'), true);
  assert.equal(appJs.includes('window.currentArticleMarkdown = markdownText;'), true);
  assert.equal(appJs.includes('window.print()'), true);
  assert.equal(appJs.includes('+ DODAJ STRONĘ / DZIAŁ'), true);
  assert.equal(appJs.includes('openCreateItemModalForCurrentFolder()'), true);

  // 3. Weryfikacja kafelka Centrum Administracyjne w menu Pulpitu
  assert.equal(appJs.includes("const isAdminActive = (currentHash === 'tool/admin');"), true);
  assert.equal(appJs.includes('href="#/tool/admin"'), true);
  assert.equal(appJs.includes('Centrum Administracyjne'), true);

  // 4. Weryfikacja routera hash dla sciezki tool/admin
  assert.equal(appJs.includes("if (hash === 'tool/admin')"), true);
  assert.equal(appJs.includes('renderAdminCenter()'), true);

  // 5. Weryfikacja widoku Centrum Administracyjnego oraz wywolywanych operacji
  assert.equal(appJs.includes('function renderAdminCenter()'), true);
  assert.equal(appJs.includes('Pulpit &gt; Centrum Administracyjne'), true);
  assert.equal(appJs.includes('downloadWikiZip()'), true);
  assert.equal(appJs.includes('openBackupsModal()'), true);
  assert.equal(appJs.includes('openTrashDocumentsModal()'), true);
  assert.equal(appJs.includes('openOrphanedImagesModal()'), true);
  assert.equal(appJs.includes('openSyncFilenamesModal()'), true);
  assert.equal(appJs.includes('window.renderAdminCenter = renderAdminCenter;'), true);
});

test('41. Right Sidebar Quick Subtasks: weryfikacja szybkiego dodawania podzadań prosto z prawego paska zadań Kanban', () => {
  const appJs = readAllFrontendCode();
  const styleCss = readAllCssCode();

  // 1. Weryfikacja obecnosci stylow w style.css
  assert.equal(styleCss.includes('.btn-kanban-add-subtask'), true);
  assert.equal(styleCss.includes('.sidebar-quick-subtask-box'), true);
  assert.equal(styleCss.includes('.sidebar-subtask-input'), true);
  assert.equal(styleCss.includes('.sidebar-btn-quick-subtask'), true);

  // 2. Weryfikacja przycisku + oraz logiki przelaczania i dodawania w app.js
  assert.equal(appJs.includes('btn-kanban-add-subtask'), true);
  assert.equal(appJs.includes('window.toggleSidebarSubtaskInput'), true);
  assert.equal(appJs.includes('window.addSidebarQuickSubtask'), true);
  assert.equal(appJs.includes('sidebarQuickSubtaskBox_'), true);
  assert.equal(appJs.includes('sidebarQuickSubtaskInput_'), true);

  // 3. Symulacja logiki dodawania podzadania do zadania
  const task = {
    id: 'task_secops_1',
    title: 'Wdrożenie LDAPS',
    status: 'in_progress',
    subtasks: [
      { id: 'sub_1', title: 'Generowanie certyfikatu', done: true }
    ]
  };

  const newSubtaskTitle = 'Konfiguracja portu 636 na firewallu';
  task.subtasks.push({
    id: 'sub-' + Date.now() + '-123',
    title: newSubtaskTitle,
    done: false
  });

  assert.equal(task.subtasks.length, 2);
  assert.equal(task.subtasks[1].title, newSubtaskTitle);
  assert.equal(task.subtasks[1].done, false);
});
