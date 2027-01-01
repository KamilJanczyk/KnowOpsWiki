import fs from 'node:fs';
import path from 'node:path';
import { categorizeVulnerability, isItemMatchingWatchlist, detectPatchStatus, getCveWatchlist } from './watchlist.mjs';

const DATA_DIR = path.resolve('data');
const CVE_CACHE_FILE = path.join(DATA_DIR, 'cve_cache.json');
export const CVE_EXTERNAL_CACHE_FILE = path.join(DATA_DIR, 'cve_external_cache.json');
const CISA_KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const CACHE_TTL_MS = 2 * 60 * 60 * 1000;

export function getExternalCveItems() {
  if (fs.existsSync(CVE_EXTERNAL_CACHE_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(CVE_EXTERNAL_CACHE_FILE, 'utf8'));
      if (Array.isArray(data)) return data;
      if (data && Array.isArray(data.items)) return data.items;
    } catch (e) {
      console.error('[CVE Engine] Błąd odczytu cve_external_cache.json:', e.message);
    }
  }
  return [];
}

/**
 * Zapis nowej lub zaktualizowanej zewnętrznej podatności do cve_external_cache.json
 */
export function saveExternalCveItem(item) {
  if (!item || !item.id) return null;
  const items = getExternalCveItems();
  const cleanId = String(item.id).toUpperCase();
  const existingIdx = items.findIndex(i => i.id.toUpperCase() === cleanId);
  if (existingIdx >= 0) {
    items[existingIdx] = { ...items[existingIdx], ...item, updatedAt: new Date().toISOString() };
  } else {
    items.unshift({ ...item, createdAt: new Date().toISOString() });
  }
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CVE_EXTERNAL_CACHE_FILE, JSON.stringify(items, null, 2), 'utf8');
  } catch (e) {
    console.error('[CVE Engine] Błąd zapisu cve_external_cache.json:', e.message);
  }
  return item;
}

/**
 * Wyszukiwanie pojedynczej podatności w globalnych rejestrach (CVE.org MITRE v5 API oraz OSV.dev)
 */
export async function lookupCveGlobal(cveId) {
  if (!cveId || typeof cveId !== 'string') {
    return { success: false, error: 'Brak identyfikatora CVE' };
  }
  const cleanId = cveId.trim().toUpperCase();
  if (!/^CVE-\d{4}-\d{4,}$/i.test(cleanId)) {
    return { success: false, error: 'Nieprawidłowy format identyfikatora CVE (oczekiwany np. CVE-2026-119618)' };
  }

  // 1. Sprawdzenie, czy podatność znajduje się w głównym katalogu CISA KEV
  if (fs.existsSync(CVE_CACHE_FILE)) {
    try {
      const cache = JSON.parse(fs.readFileSync(CVE_CACHE_FILE, 'utf8'));
      if (cache && Array.isArray(cache.items)) {
        const found = cache.items.find(i => i.id.toUpperCase() === cleanId);
        if (found) {
          return { success: true, item: found, source: 'cisa_kev' };
        }
      }
    } catch (e) {}
  }

  // 2. Sprawdzenie, czy podatność znajduje się już w cve_external_cache.json
  const extItems = getExternalCveItems();
  const cachedExt = extItems.find(i => i.id.toUpperCase() === cleanId);
  if (cachedExt) {
    return { success: true, item: cachedExt, source: 'external_cache' };
  }

  // 3. Pobranie z oficjalnego globalnego API CVE.org (MITRE v5)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const mitreUrl = `https://cveawg.mitre.org/api/cve/${encodeURIComponent(cleanId)}`;
    const res = await fetch(mitreUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'KnowOps-SecOps-Radar/1.0', 'Accept': 'application/json' }
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const cna = data?.containers?.cna || {};
      const meta = data?.cveMetadata || {};

      const vendor = String(cna?.affected?.[0]?.vendor || meta?.assignerShortName || 'Nieokreślony').trim();
      const product = String(cna?.affected?.[0]?.product || 'Nieokreślony').trim();
      const descObj = Array.isArray(cna?.descriptions) ? (cna.descriptions.find(d => d.lang === 'en') || cna.descriptions[0]) : null;
      const description = String(descObj?.value || '').trim();
      const title = String(cna?.title || `${vendor} ${product} Vulnerability`).trim();
      const datePublished = String(meta?.datePublished || meta?.dateUpdated || new Date().toISOString()).slice(0, 10);

      // Kategoryzacja SecOps
      const category = categorizeVulnerability(vendor, product, `${title} ${description}`);

      // CVSS punktacja
      let score = 8.5;
      let severity = 'HIGH';

      if (Array.isArray(cna?.metrics)) {
        for (const m of cna.metrics) {
          const cvss31 = m.cvssV3_1 || m.cvssV3_0;
          if (cvss31 && typeof cvss31.baseScore === 'number') {
            score = cvss31.baseScore;
            severity = cvss31.baseSeverity || (score >= 9.0 ? 'CRITICAL' : (score >= 7.0 ? 'HIGH' : 'MEDIUM'));
            break;
          }
          if (m.other?.content?.text) {
            const txt = String(m.other.content.text).toLowerCase();
            if (txt.includes('critical')) { score = 9.8; severity = 'CRITICAL'; break; }
            if (txt.includes('high') || txt.includes('important')) { score = 8.4; severity = 'HIGH'; break; }
            if (txt.includes('moderate') || txt.includes('medium')) { score = 6.5; severity = 'MEDIUM'; break; }
          }
        }
      }

      if (score === 8.5) {
        const est = estimateSeverity({ vulnerabilityName: title, shortDescription: description });
        score = est.score;
        severity = est.severity;
      }

      const requiredAction = 'Zastosować oficjalną aktualizację producenta lub wdrożyć reguły mitygujące w konfiguracji.';

      const newItem = {
        id: cleanId,
        vendor,
        product,
        title,
        description,
        dateAdded: datePublished,
        dueDate: '',
        requiredAction,
        patchStatus: detectPatchStatus(requiredAction),
        ransomware: false,
        isKev: false,
        isExternal: true,
        source: 'global_cve',
        sourceLabel: 'GLOBALNA BAZA CVE (Pre-KEV / CVE.org)',
        category,
        categoryName: CVE_CATEGORIES[category] ? CVE_CATEGORIES[category].name : 'Inne',
        score,
        severity,
        nvdUrl: `https://nvd.nist.gov/vuln/detail/${cleanId}`,
        cveOrgUrl: `https://www.cve.org/CVERecord?id=${cleanId}`
      };

      saveExternalCveItem(newItem);
      return { success: true, item: newItem, source: 'global_cve' };
    }
  } catch (netErr) {
    console.warn(`[CVE Engine] Błąd odpytywania CVE.org dla ${cleanId}:`, netErr.message);
  }

  // 4. Fallback do OSV.dev
  try {
    const osvRes = await fetch(`https://api.osv.dev/v1/vulns/${encodeURIComponent(cleanId)}`, {
      headers: { 'User-Agent': 'KnowOps-SecOps-Radar/1.0' }
    });
    if (osvRes.ok) {
      const osvData = await osvRes.json();
      const desc = osvData.details || osvData.summary || '';
      const title = osvData.summary || cleanId;
      const datePublished = String(osvData.published || osvData.modified || new Date().toISOString()).slice(0, 10);
      const category = categorizeVulnerability('', '', `${title} ${desc}`);
      const est = estimateSeverity({ vulnerabilityName: title, shortDescription: desc });

      const newItem = {
        id: cleanId,
        vendor: 'Open Source',
        product: osvData.affected?.[0]?.package?.name || 'Komponent',
        title,
        description: desc,
        dateAdded: datePublished,
        dueDate: '',
        requiredAction: 'Zastosować najnowszą wersję pakietu.',
        patchStatus: detectPatchStatus('apply patch'),
        ransomware: false,
        isKev: false,
        isExternal: true,
        source: 'global_cve',
        sourceLabel: 'GLOBALNA BAZA CVE (Pre-KEV / OSV.dev)',
        category,
        categoryName: CVE_CATEGORIES[category] ? CVE_CATEGORIES[category].name : 'Inne',
        score: est.score,
        severity: est.severity,
        nvdUrl: `https://nvd.nist.gov/vuln/detail/${cleanId}`,
        cveOrgUrl: `https://www.cve.org/CVERecord?id=${cleanId}`
      };

      saveExternalCveItem(newItem);
      return { success: true, item: newItem, source: 'global_cve' };
    }
  } catch (osvErr) {}

  return { success: false, error: `Nie znaleziono rekordu podatności ${cleanId} w oficjalnych rejestrach globalnych.` };
}


function estimateSeverity(item) {
  const text = `${item.vulnerabilityName || ''} ${item.shortDescription || ''}`.toLowerCase();
  const isRansomware = (item.knownRansomwareCampaignUse || '').toLowerCase() === 'known';

  if (isRansomware || text.includes('remote code execution') || text.includes('command injection') || text.includes('pre-authentication') || text.includes('unauthenticated')) {
    return { score: 9.8, severity: 'CRITICAL' };
  }
  if (text.includes('privilege escalation') || text.includes('authentication bypass') || text.includes('arbitrary file') || text.includes('memory corruption')) {
    return { score: 8.4, severity: 'HIGH' };
  }
  if (text.includes('denial of service') || text.includes('information disclosure') || text.includes('cross-site scripting')) {
    return { score: 6.5, severity: 'MEDIUM' };
  }
  return { score: 7.5, severity: 'HIGH' };
}

/**
 * Pobieranie i synchronizacja feedu podatności z CISA KEV oraz buforowanie w cve_cache.json
 */
export async function fetchCveFeed(forceRefresh = false) {
  // 1. Sprawdzenie istniejącego cache w data/cve_cache.json
  if (!forceRefresh && fs.existsSync(CVE_CACHE_FILE)) {
    try {
      const stat = fs.statSync(CVE_CACHE_FILE);
      const ageMs = Date.now() - stat.mtimeMs;
      if (ageMs < CACHE_TTL_MS) {
        const cachedContent = JSON.parse(fs.readFileSync(CVE_CACHE_FILE, 'utf8'));
        if (cachedContent && Array.isArray(cachedContent.items) && cachedContent.items.length > 0) {
          const extItems = getExternalCveItems();
          const existingIds = new Set(cachedContent.items.map(i => i.id));
          for (const ext of extItems) {
            if (!existingIds.has(ext.id)) {
              cachedContent.items.push(ext);
              existingIds.add(ext.id);
            }
          }
          cachedContent.totalCount = cachedContent.items.length;
          return cachedContent;
        }
      }
    } catch (e) {
      console.warn('[CVE Engine] Nie można odczytać cache, próba pobrania online:', e.message);
    }
  }

  // 2. Pobranie danych online ze źródła CISA KEV
  console.log('[CVE Engine] Pobieranie aktualnego katalogu podatności CISA KEV...');
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const response = await fetch(CISA_KEV_URL, {
      signal: controller.signal,
      headers: { 'User-Agent': 'KnowOpsWiki-SecOps/1.0' }
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`Serwer CISA KEV zwrócił kod HTTP ${response.status}`);
    }

    const data = await response.json();
    const vulnerabilities = Array.isArray(data.vulnerabilities) ? data.vulnerabilities : [];

    // Transformacja i kategoryzacja rekordów
    const items = vulnerabilities.map(v => {
      const cveId = String(v.cveID || '').trim();
      const vendor = String(v.vendorProject || '').trim();
      const product = String(v.product || '').trim();
      const name = String(v.vulnerabilityName || '').trim();
      const desc = String(v.shortDescription || '').trim();
      const dateAdded = v.dateAdded || '';
      const dueDate = v.dueDate || '';
      const action = v.requiredAction || '';
      const ransomware = (v.knownRansomwareCampaignUse || '').toLowerCase() === 'known';
      const category = categorizeVulnerability(vendor, product, `${name} ${desc}`);
      const { score, severity } = estimateSeverity(v);

      return {
        id: cveId,
        vendor,
        product,
        title: name || cveId,
        description: desc,
        dateAdded,
        dueDate,
        requiredAction: action,
        patchStatus: detectPatchStatus(action),
        ransomware,
        isKev: true,
        category,
        categoryName: CVE_CATEGORIES[category] ? CVE_CATEGORIES[category].name : 'Inne',
        score,
        severity,
        nvdUrl: `https://nvd.nist.gov/vuln/detail/${cveId}`,
        cveOrgUrl: `https://www.cve.org/CVERecord?id=${cveId}`
      };
    });

    // Dołącz elementy z bufora zewnętrznego (Pre-KEV)
    const extItems = getExternalCveItems();
    const existingIds = new Set(items.map(i => i.id));
    for (const ext of extItems) {
      if (!existingIds.has(ext.id)) {
        items.push(ext);
        existingIds.add(ext.id);
      }
    }

    // Sortowanie od najnowszych
    items.sort((a, b) => new Date(b.dateAdded || 0) - new Date(a.dateAdded || 0));

    const result = {
      lastUpdated: new Date().toISOString(),
      totalCount: items.length,
      kevCount: items.filter(i => i.isKev).length,
      categories: CVE_CATEGORIES,
      items
    };

    // Zapis do cache
    try {
      fs.writeFileSync(CVE_CACHE_FILE, JSON.stringify(result, null, 2), 'utf8');
      console.log(`[CVE Engine] Pomyślnie zbuforowano ${items.length} rekordów CVE w cve_cache.json`);
    } catch (writeErr) {
      console.error('[CVE Engine] Błąd zapisu cve_cache.json:', writeErr.message);
    }

    return result;
  } catch (err) {
    console.error('[CVE Engine Error] Błąd podczas pobierania CISA KEV:', err.message);

    // Fallback: jeśli istnieje jakikolwiek wcześniejszy cache, zwróć go
    if (fs.existsSync(CVE_CACHE_FILE)) {
      try {
        console.log('[CVE Engine] Użycie poprzedniego bufora CVE po błędzie sieci.');
        return JSON.parse(fs.readFileSync(CVE_CACHE_FILE, 'utf8'));
      } catch (cacheErr) {}
    }

    // Ostateczny fallback: zestaw bazowy podatności infrastrukturalnych
    return getFallbackSeedDataset(err.message);
  }
}

/**
 * Zapasowy zestaw podatności (Seed Dataset) gwarantujący działanie modułu w środowiskach izolowanych
 */
function getFallbackSeedDataset(errorMessage = '') {
  const seedItems = [
    {
      id: 'CVE-2024-3400',
      vendor: 'Palo Alto Networks',
      product: 'PAN-OS',
      title: 'Palo Alto Networks PAN-OS OS Command Injection Vulnerability',
      description: 'Podatność command injection w GlobalProtect umożliwiająca nieuwierzytelnionemu atakującemu wykonanie dowolnego kodu z uprawnieniami roota.',
      dateAdded: '2024-04-12',
      dueDate: '2024-04-19',
      requiredAction: 'Zastosować poprawki producenta lub wyłączyć telemetry data collection.',
      ransomware: true,
      isKev: true,
      category: 'network_firewall',
      categoryName: 'Sieć & Firewall / VPN',
      score: 10.0,
      severity: 'CRITICAL',
      nvdUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2024-3400',
      cveOrgUrl: 'https://www.cve.org/CVERecord?id=CVE-2024-3400'
    },
    {
      id: 'CVE-2024-6387',
      vendor: 'OpenSSH',
      product: 'OpenSSH',
      title: 'OpenSSH regreSSHion Remote Code Execution Vulnerability',
      description: 'Luka typu race-condition w serwerze sshd na systemach Linux opartych na glibc umożliwiająca nieuwierzytelnione wykonanie kodu z prawami root.',
      dateAdded: '2024-07-01',
      dueDate: '2024-07-22',
      requiredAction: 'Zaktualizować OpenSSH do wersji >= 9.8p1 lub ustawić LoginGraceTime 0 w sshd_config.',
      ransomware: false,
      isKev: true,
      category: 'web_services',
      categoryName: 'Usługi Sieciowe & Web',
      score: 8.1,
      severity: 'HIGH',
      nvdUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2024-6387',
      cveOrgUrl: 'https://www.cve.org/CVERecord?id=CVE-2024-6387'
    },
    {
      id: 'CVE-2023-34048',
      vendor: 'VMware',
      product: 'vCenter Server',
      title: 'VMware vCenter Server Out-of-Bounds Write Vulnerability',
      description: 'Przepełnienie bufora w protokole DCERPC vCenter Server umożliwiające zdalne wykonanie kodu przez sieć.',
      dateAdded: '2024-01-22',
      dueDate: '2024-02-12',
      requiredAction: 'Zastosować biuletyn VMSA-2023-0023 wydany przez VMware.',
      ransomware: true,
      isKev: true,
      category: 'virtualization',
      categoryName: 'Wirtualizacja',
      score: 9.8,
      severity: 'CRITICAL',
      nvdUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2023-34048',
      cveOrgUrl: 'https://www.cve.org/CVERecord?id=CVE-2023-34048'
    },
    {
      id: 'CVE-2024-21626',
      vendor: 'Docker',
      product: 'runc',
      title: 'runc Leaky File Descriptor Container Breakout Vulnerability',
      description: 'Luka w mechanizmie runc umożliwiająca ucieczkę z kontenera do systemu plików hosta poprzez deskryptor pliku cwd.',
      dateAdded: '2024-02-09',
      dueDate: '2024-03-01',
      requiredAction: 'Zaktualizować środowisko Docker / containerd oraz runc do wersji >= 1.1.12.',
      ransomware: false,
      isKev: true,
      category: 'containers',
      categoryName: 'Kontenery & K8s',
      score: 8.6,
      severity: 'HIGH',
      nvdUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2024-21626',
      cveOrgUrl: 'https://www.cve.org/CVERecord?id=CVE-2024-21626'
    }
  ];

  const enrichedSeedItems = seedItems.map(it => ({
    ...it,
    patchStatus: detectPatchStatus(it.requiredAction)
  }));

  return {
    lastUpdated: new Date().toISOString(),
    totalCount: enrichedSeedItems.length,
    kevCount: enrichedSeedItems.length,
    categories: CVE_CATEGORIES,
    isOfflineFallback: true,
    fallbackError: errorMessage,
    items: enrichedSeedItems
  };
}
