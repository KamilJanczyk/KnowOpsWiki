import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve('data');
const CVE_WATCHLIST_FILE = path.join(DATA_DIR, 'cve_watchlist.json');

export const CVE_CATEGORIES = {
  virtualization: {
    id: 'virtualization',
    name: 'Wirtualizacja',
    keywords: ['vmware', 'esxi', 'vcenter', 'vsphere', 'proxmox', 'hyper-v', 'xen', 'kvm', 'nutanix', 'qemu']
  },
  containers: {
    id: 'containers',
    name: 'Kontenery & K8s',
    keywords: ['docker', 'kubernetes', 'k8s', 'containerd', 'openshift', 'podman', 'rancher', 'helm', 'cri-o']
  },
  identity: {
    id: 'identity',
    name: 'Tożsamość & Active Directory',
    keywords: ['active directory', 'kerberos', 'ldap', 'samba', 'freeipa', 'keycloak', 'okta', 'activedirectory', 'domain controller', 'ntlm']
  },
  network_firewall: {
    id: 'network_firewall',
    name: 'Sieć & Firewall / VPN',
    keywords: ['fortinet', 'fortios', 'palo alto', 'pan-os', 'cisco', 'ios', 'ios xe', 'juniper', 'junos', 'mikrotik', 'routeros', 'pfsense', 'opnsense', 'wireguard', 'openvpn', 'check point', 'f5', 'big-ip', 'sonicwall', 'sophos']
  },
  databases: {
    id: 'databases',
    name: 'Bazy Danych',
    keywords: ['postgresql', 'postgres', 'mysql', 'mariadb', 'redis', 'mongodb', 'oracle', 'mssql', 'sql server', 'sqlite', 'elasticsearch']
  },
  web_services: {
    id: 'web_services',
    name: 'Usługi Sieciowe & Web',
    keywords: ['nginx', 'apache', 'openssh', 'ssh', 'bind', 'dns', 'haproxy', 'openssl', 'php', 'node.js', 'nodejs', 'tomcat', 'caddy', 'lighttpd']
  },
  os_linux: {
    id: 'os_linux',
    name: 'Linux OS & Kernel',
    keywords: ['linux', 'kernel', 'debian', 'ubuntu', 'red hat', 'rhel', 'centos', 'rocky', 'almalinux', 'suse', 'alpine', 'systemd', 'glibc', 'sudo', 'polkit']
  },
  os_windows: {
    id: 'os_windows',
    name: 'Windows Server',
    keywords: ['windows', 'microsoft', 'windows server', 'smb', 'rpc', 'spooler', 'powershell']
  },
  other: {
    id: 'other',
    name: 'Inne Technologie',
    keywords: []
  }
};

/**
 * Automatyczna kategoryzacja podatności na podstawie dostawcy, produktu i opisu
 */
export function categorizeVulnerability(vendor, product, description) {
  const combined = `${vendor || ''} ${product || ''} ${description || ''}`.toLowerCase();

  for (const [catKey, catDef] of Object.entries(CVE_CATEGORIES)) {
    if (catKey === 'other') continue;
    for (const kw of catDef.keywords) {
      // Weryfikacja słowa kluczowego z dopasowaniem granic słów
      const escaped = kw.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
      const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
      if (regex.test(combined)) {
        return catKey;
      }
    }
  }
  return 'other';
}

/**
 * Odczyt lub inicjalizacja konfiguracji obserwacji (Watchlist)
 */
export function getCveWatchlist() {
  if (fs.existsSync(CVE_WATCHLIST_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(CVE_WATCHLIST_FILE, 'utf8'));
      return {
        selectedCategories: Array.isArray(data.selectedCategories) ? data.selectedCategories : Object.keys(CVE_CATEGORIES),
        selectedVendors: Array.isArray(data.selectedVendors) ? data.selectedVendors : [],
        minScore: typeof data.minScore === 'number' ? data.minScore : 0,
        onlyKev: Boolean(data.onlyKev),
        audited: data.audited && typeof data.audited === 'object' ? data.audited : {}
      };
    } catch (e) {
      console.error('[CVE Engine] Błąd odczytu cve_watchlist.json:', e.message);
    }
  }

  const defaultWatchlist = {
    selectedCategories: ['virtualization', 'containers', 'os_linux', 'web_services', 'identity', 'network_firewall', 'databases'],
    selectedVendors: ['VMware', 'Docker', 'Linux', 'Nginx', 'Apache', 'Microsoft', 'Fortinet', 'Palo Alto', 'Cisco', 'OpenSSH'],
    minScore: 0,
    onlyKev: false,
    audited: {}
  };

  try {
    fs.writeFileSync(CVE_WATCHLIST_FILE, JSON.stringify(defaultWatchlist, null, 2), 'utf8');
  } catch (e) {}

  return defaultWatchlist;
}

/**
 * Zapis konfiguracji obserwacji (Watchlist)
 */
export function saveCveWatchlist(data) {
  const current = getCveWatchlist();
  const updated = {
    ...current,
    selectedCategories: Array.isArray(data.selectedCategories) ? data.selectedCategories : current.selectedCategories,
    selectedVendors: Array.isArray(data.selectedVendors) ? data.selectedVendors : current.selectedVendors,
    minScore: typeof data.minScore === 'number' ? data.minScore : current.minScore,
    onlyKev: typeof data.onlyKev === 'boolean' ? data.onlyKev : current.onlyKev,
    audited: data.audited && typeof data.audited === 'object' ? data.audited : current.audited
  };

  fs.writeFileSync(CVE_WATCHLIST_FILE, JSON.stringify(updated, null, 2), 'utf8');
  return updated;
}

/**
 * Aktualizacja statusu audytu dla konkretnego CVE
 */
export function setCveAuditStatus(cveId, status, notes = '') {
  if (!cveId) throw new Error('Brak wymaganego identyfikatora CVE');
  const validStatuses = ['unreviewed', 'mitigated', 'in_progress', 'not_applicable'];
  if (!validStatuses.includes(status)) {
    throw new Error(`Nieprawidłowy status audytu: ${status}`);
  }

  const watchlist = getCveWatchlist();
  if (status === 'unreviewed') {
    delete watchlist.audited[cveId];
  } else {
    watchlist.audited[cveId] = {
      status,
      notes: String(notes || '').slice(0, 500),
      updatedAt: new Date().toISOString()
    };
  }

  saveCveWatchlist(watchlist);
  return watchlist.audited[cveId] || { status: 'unreviewed' };
}

/**
 * Weryfikuje, czy rekord podatności CVE odpowiada kryteriom obserwowanego stosu (Watchlist)
 * Zapewnia ścisłą koniunkcję (AND) pomiędzy wybranymi kategoriami a obserwowanymi dostawcami/produktami,
 * jak również sprawdzenie minimalnego progu krytyczności bazowej CVSS.
 */
export function isItemMatchingWatchlist(item, watchlist) {
  if (!watchlist || typeof watchlist !== 'object') return true;

  // 1. Weryfikacja minimalnego progu punktowego CVSS
  const minScore = typeof watchlist.minScore === 'number' ? watchlist.minScore : 0;
  if (minScore > 0) {
    const itemScore = typeof item.score === 'number' ? item.score : 0;
    if (itemScore < minScore) {
      return false;
    }
  }

  const categories = Array.isArray(watchlist.selectedCategories) ? watchlist.selectedCategories : [];
  const vendors = Array.isArray(watchlist.selectedVendors) ? watchlist.selectedVendors.map(v => String(v || '').toLowerCase().trim()).filter(Boolean) : [];

  // 2. Jeśli zdefiniowano kategorie, podatność musi należeć do jednej z zaznaczonych kategorii
  if (categories.length > 0 && !categories.includes(item.category)) {
    return false;
  }

  // 3. Jeśli zdefiniowano listę obserwowanych dostawców i produktów, podatność musi pasować do jednego z nich
  if (vendors.length > 0) {
    const itemVendor = String(item.vendor || '').toLowerCase();
    const itemProduct = String(item.product || '').toLowerCase();
    const itemTitle = String(item.title || '').toLowerCase();

    const vendorMatch = vendors.some(vNorm =>
      itemVendor.includes(vNorm) || itemProduct.includes(vNorm) || itemTitle.includes(vNorm)
    );

    if (!vendorMatch) {
      return false;
    }
  }

  // Jeśli użytkownik odznaczył wszystkie kategorie i wyczyścił listę dostawców, brak dopasowania
  if (categories.length === 0 && vendors.length === 0) {
    return false;
  }

  return true;
}

/**
 * Określa status dostępności łatki/aktualizacji na podstawie wytycznych remediacyjnych CISA KEV
 * Zwraca znormalizowany obiekt ze statusem:
 * - 'available': oficjalna łatka / aktualizacja dostępna od producenta
 * - 'workaround': brak bezpośredniej łaty, wymagane obejście / mitygacja / reguły sieciowe
 * - 'eol': produkt wycofany ze wsparcia (EOL/EOS), brak łatki, zalecane odłączenie/wycofanie
 */
export function detectPatchStatus(requiredAction = '') {
  const act = String(requiredAction || '').toLowerCase();

  // 1. Produkt wycofany ze wsparcia (EOL / EOS)
  if (act.includes('end-of-life') || act.includes('end-of-service') || act.includes('eol') || act.includes('eos') || act.includes('legacy') || act.includes('disconnected if still in use')) {
    return {
      status: 'eol',
      label: 'BRAK ŁATKI (PRODUKT EOL - WYCOFAJ)',
      badgeLabel: 'ŁATKA: BRAK (PRODUKT EOL)'
    };
  }

  // 2. Oficjalna aktualizacja lub łatka producenta dostępna
  if (act.includes('apply update') || act.includes('apply patch') || act.includes('upgrade to') || act.includes('zaktualizować') || act.includes('zastosować aktualizacj')) {
    return {
      status: 'available',
      label: 'ŁATKA DOSTĘPNA (AKTUALIZACJA PRODUCENTA)',
      badgeLabel: 'ŁATKA: DOSTĘPNA'
    };
  }

  // 3. Brak bezpośredniej łatki - wymagane obejście / mitygacja
  return {
    status: 'workaround',
    label: 'TYLKO OBEJŚCIE / MITYGACJA (BRAK ŁATKI)',
    badgeLabel: 'ŁATKA: TYLKO OBEJŚCIE'
  };
}

/**
 * Szacowanie poziomu krytyczności na podstawie opisu luki (jeśli brak oficjalnego CVSS w KEV)
 */
