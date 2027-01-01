function renderPassphraseGenerator() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Hasłomat SecOps';

  contentArea.innerHTML = `<div class="passgen-box" style="max-width:700px; background:#111; border:1px solid #333; padding:20px; border-radius:6px;">
    <h2 style="color:var(--sw-gold); margin-bottom:6px;">HASŁOMAT SECOPS (SŁOWNIKOWY GENERATOR HASEŁ)</h2>
    <p style="font-size:0.75rem; color:#aaa; margin-bottom:16px;">Generowanie odpornych haseł słownikowych (Diceware) z estymacją entropii Shannona w bitach.</p>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:16px;">
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Liczba słów:</label>
        <select id="passWordsCount" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px;">
          <option value="4">4 słowa (~51 bitów entropii)</option>
          <option value="5" selected>5 słów (~64 bity entropii - zalecane)</option>
          <option value="6">6 słów (~77 bitów entropii)</option>
        </select>
      </div>
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Separator:</label>
        <select id="passSeparator" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px;">
          <option value="-">Myślnik (-)</option>
          <option value=".">Kropka (.)</option>
          <option value="_">Podkreślenie (_)</option>
          <option value=" ">Spacja ( )</option>
        </select>
      </div>
    </div>

    <button class="btn-action" onclick="generatePassphraseNow()" style="margin-bottom:16px;">Wygeneruj Bezpieczne Hasło</button>

    <div id="passphraseResult" style="display:none; background:#18181b; border:1px solid #333; padding:14px; border-radius:4px;">
      <div style="font-size:0.75rem; color:#888; margin-bottom:4px;">Wygenerowane Hasło:</div>
      <div id="generatedPassphraseText" style="font-family:monospace; font-size:1.1rem; color:var(--sw-gold); font-weight:700; word-break:break-all; margin-bottom:8px;"></div>
      <div id="entropyInfo" style="font-size:0.7rem; color:#34d399;"></div>
    </div>
  </div>`;
}

function generatePassphraseNow() {
  const wordList = ['alfa', 'brawo', 'cyfra', 'delta', 'ekran', 'fizyka', 'granit', 'haslo', 'impuls', 'jantar', 'kabel', 'laser', 'marta', 'numer', 'optyka', 'piston', 'radar', 'serwer', 'twardy', 'wirus', 'ziemia', 'wektor', 'baza', 'skrypt', 'pamięć'];
  const count = parseInt(document.getElementById('passWordsCount').value, 10);
  const sep = document.getElementById('passSeparator').value;

  let chosen = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(Math.random() * wordList.length);
    chosen.push(wordList[r]);
  }

  const pass = chosen.join(sep);
  const entropy = Math.round(count * Math.log2(wordList.length));

  document.getElementById('generatedPassphraseText').innerText = pass;
  document.getElementById('entropyInfo').innerText = `Estymowana entropia: ~${entropy} bitów.`;
  document.getElementById('passphraseResult').style.display = 'block';
}

function renderCidrCalculator() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Kalkulator CIDR';

  contentArea.innerHTML = `<div class="cidr-box" style="max-width:700px; background:#111; border:1px solid #333; padding:20px; border-radius:6px;">
    <h2 style="color:var(--sw-gold); margin-bottom:6px;">KALKULATOR SIECI IP I MASKI CIDR</h2>
    <p style="font-size:0.75rem; color:#aaa; margin-bottom:16px;">Przeliczanie podsieci IPv4, maski podsieci, liczby adresów, zakresu użytkowego oraz podgląd binarny.</p>

    <div style="display:grid; grid-template-columns:2fr 1fr; gap:12px; margin-bottom:16px;">
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Adres IP i Maska (CIDR):</label>
        <input type="text" id="cidrInput" value="192.168.1.135/24" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px;" placeholder="np. 10.0.0.0/16">
      </div>
      <div style="display:flex; align-items:flex-end;">
        <button class="btn-action" onclick="calculateCidrNow()" style="width:100%;">Przelicz Podsieć</button>
      </div>
    </div>

    <div id="cidrResult" style="display:none; background:#18181b; border:1px solid #333; padding:14px; border-radius:4px; font-size:0.8rem;">
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:14px;">
        <div><strong>Adres Sieci:</strong> <span id="resNetIp" style="color:var(--sw-gold);"></span></div>
        <div><strong>Maska Podsieci:</strong> <span id="resSubnetMask" style="color:var(--sw-gold);"></span></div>
        <div><strong>Pierwszy Host:</strong> <span id="resFirstIp"></span></div>
        <div><strong>Ostatni Host:</strong> <span id="resLastIp"></span></div>
        <div><strong>Adres Rozgłoszeniowy:</strong> <span id="resBcastIp"></span></div>
        <div><strong>Liczba Hostów:</strong> <span id="resHostsCount" style="color:#34d399;"></span></div>
      </div>
      
      <div style="margin-top:14px; padding-top:12px; border-top:1px dashed #333; font-family:monospace; font-size:0.82rem; color:#ffffff; line-height:1.5; letter-spacing:0.5px;">
        <div>IP (Binarnie):    <span id="binIp" style="color:var(--sw-gold); font-weight:700;"></span></div>
        <div>Maska (Binarnie): <span id="binMask" style="color:#ffffff; font-weight:700;"></span></div>
        <div>Sieć (Binarnie):  <span id="binNet" style="color:#ffffff; font-weight:700;"></span></div>
      </div>

      <div id="subnetSplitterBox" style="margin-top: 18px; padding-top: 14px; border-top: 1px solid #333;">
        <h3 style="color:#fff; font-size:0.85rem; margin-bottom:8px;">PODZIAŁ NA PODSIECI (SUBNETTING)</h3>
        <div style="display:grid; grid-template-columns:2fr 1fr; gap:12px; margin-bottom:12px;">
          <div>
            <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.7rem;">Wybierz liczbę podsieci:</label>
            <select id="splitCountSelect" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.75rem;">
              <option value="2">2 podsieci (+1 bit maski)</option>
              <option value="4">4 podsieci (+2 bity maski)</option>
              <option value="8">8 podsieci (+3 bity maski)</option>
              <option value="16">16 podsieci (+4 bity maski)</option>
              <option value="32">32 podsieci (+5 bitów maski)</option>
              <option value="64">64 podsieci (+6 bitów maski)</option>
            </select>
          </div>
          <div style="display:flex; align-items:flex-end;">
            <button class="btn-action" onclick="splitSubnetNow()" style="width:100%; font-size:0.75rem; padding:6px 0;">Podziel Sieć</button>
          </div>
        </div>
        
        <div id="splitResultsTableContainer" style="display:none; max-height: 250px; overflow-y: auto; border: 1px solid #222; border-radius: 4px; margin-top: 10px;">
          <table style="width:100%; border-collapse:collapse; font-size:0.72rem; text-align:left; color:#ccc;">
            <thead>
              <tr style="background:#18181b; border-bottom:1px solid #333;">
                <th style="padding:6px; color:var(--sw-gold);">#</th>
                <th style="padding:6px; color:var(--sw-gold);">Podsieć (CIDR)</th>
                <th style="padding:6px; color:var(--sw-gold);">Zakres Hostów</th>
                <th style="padding:6px; color:var(--sw-gold);">Rozgłoszeniowy (Broadcast)</th>
              </tr>
            </thead>
            <tbody id="splitResultsTableBody"></tbody>
          </table>
        </div>
      </div>
    </div>
  </div>`;
}

function calculateCidrNow() {
  const val = document.getElementById('cidrInput').value.trim();
  const parts = val.split('/');
  if (parts.length !== 2) {
    alert('Wprowadź poprawny format CIDR np. 192.168.1.0/24');
    return;
  }

  const ipStr = parts[0];
  const maskBits = parseInt(parts[1], 10);

  const ipRegex = /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
  if (!ipRegex.test(ipStr)) {
    alert('Wprowadź poprawny adres IPv4 (np. 192.168.1.135)');
    return;
  }

  if (isNaN(maskBits) || maskBits < 0 || maskBits > 32) {
    alert('Maska CIDR musi być z zakresu 0 - 32');
    return;
  }

  function ipToLong(ip) {
    return ip.split('.').reduce((acc, octet) => (acc << 8) + parseInt(octet, 10), 0) >>> 0;
  }

  function longToIp(long) {
    return [
      (long >>> 24) & 255,
      (long >>> 16) & 255,
      (long >>> 8) & 255,
      long & 255
    ].join('.');
  }

  function ipToBinaryString(long) {
    const binary = (long >>> 0).toString(2).padStart(32, '0');
    return [
      binary.substring(0, 8),
      binary.substring(8, 16),
      binary.substring(16, 24),
      binary.substring(24, 32)
    ].join('.');
  }

  const ipLong = ipToLong(ipStr);
  const maskLong = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  const netLong = (ipLong & maskLong) >>> 0;
  const bcastLong = (netLong | ~maskLong) >>> 0;

  let firstHostStr = '';
  let lastHostStr = '';
  let usableHosts = 0;
  const totalHosts = Math.pow(2, 32 - maskBits);

  if (maskBits <= 30) {
    firstHostStr = longToIp(netLong + 1);
    lastHostStr = longToIp(bcastLong - 1);
    usableHosts = totalHosts - 2;
  } else if (maskBits === 31) {
    firstHostStr = longToIp(netLong);
    lastHostStr = longToIp(bcastLong);
    usableHosts = 2;
  } else if (maskBits === 32) {
    firstHostStr = longToIp(netLong);
    lastHostStr = longToIp(netLong);
    usableHosts = 1;
  }

  document.getElementById('resNetIp').innerText = longToIp(netLong);
  document.getElementById('resSubnetMask').innerText = `${longToIp(maskLong)} (/${maskBits})`;
  document.getElementById('resFirstIp').innerText = firstHostStr;
  document.getElementById('resLastIp').innerText = lastHostStr;
  document.getElementById('resBcastIp').innerText = longToIp(bcastLong);
  document.getElementById('resHostsCount').innerText = `${usableHosts} (ogółem: ${totalHosts})`;

  document.getElementById('binIp').innerText = ipToBinaryString(ipLong);
  document.getElementById('binMask').innerText = ipToBinaryString(maskLong);
  document.getElementById('binNet').innerText = ipToBinaryString(netLong);

  // Ukryj stare wyniki podziału
  document.getElementById('splitResultsTableContainer').style.display = 'none';

  document.getElementById('cidrResult').style.display = 'block';
}

window.splitSubnetNow = function() {
  const val = document.getElementById('cidrInput').value.trim();
  const parts = val.split('/');
  if (parts.length !== 2) return;

  const ipStr = parts[0];
  const maskBits = parseInt(parts[1], 10);
  const borrowBits = parseInt(document.getElementById('splitCountSelect').value, 10);
  const newMaskBits = maskBits + Math.log2(borrowBits);

  if (newMaskBits > 32) {
    alert(`Nie można podzielić sieci /${maskBits} na ${borrowBits} podsieci, ponieważ maska przekroczyłaby /32.`);
    return;
  }

  function ipToLong(ip) {
    return ip.split('.').reduce((acc, octet) => (acc << 8) + parseInt(octet, 10), 0) >>> 0;
  }

  function longToIp(long) {
    return [
      (long >>> 24) & 255,
      (long >>> 16) & 255,
      (long >>> 8) & 255,
      long & 255
    ].join('.');
  }

  const ipLong = ipToLong(ipStr);
  const maskLong = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  const netLong = (ipLong & maskLong) >>> 0;

  const newSubnetSize = Math.pow(2, 32 - newMaskBits);
  const tbody = document.getElementById('splitResultsTableBody');
  tbody.innerHTML = '';

  for (let i = 0; i < borrowBits; i++) {
    const subNetLong = (netLong + i * newSubnetSize) >>> 0;
    const subBcastLong = (subNetLong + newSubnetSize - 1) >>> 0;

    let hostRangeStr = '';
    if (newMaskBits <= 30) {
      hostRangeStr = `${longToIp(subNetLong + 1)} - ${longToIp(subBcastLong - 1)}`;
    } else if (newMaskBits === 31) {
      hostRangeStr = `${longToIp(subNetLong)} - ${longToIp(subBcastLong)}`;
    } else {
      hostRangeStr = `${longToIp(subNetLong)}`;
    }

    const tr = document.createElement('tr');
    tr.style.borderBottom = '1px solid #222';
    tr.style.background = i % 2 === 0 ? '#111' : '#0c0c0c';
    tr.innerHTML = `
      <td style="padding:6px; color:#888;">#${i + 1}</td>
      <td style="padding:6px; font-weight:bold; color:var(--sw-gold);">${longToIp(subNetLong)}/${newMaskBits}</td>
      <td style="padding:6px;">${hostRangeStr}</td>
      <td style="padding:6px; color:#aaa;">${longToIp(subBcastLong)}</td>
    `;
    tbody.appendChild(tr);
  }

  document.getElementById('splitResultsTableContainer').style.display = 'block';
}

function renderRaidCalculator() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Kalkulator RAID &amp; ZFS';

  contentArea.innerHTML = `<div class="raid-box" style="max-width:700px; background:#111; border:1px solid #333; padding:20px; border-radius:6px; line-height:1.5;">
    <h2 style="color:var(--sw-gold); margin-bottom:6px;">KALKULATOR POJEMNOŚCI I WYDAJNOŚCI RAID / ZFS</h2>
    <p style="font-size:0.75rem; color:#aaa; margin-bottom:16px;">Szybkie planowanie i szacowanie przestrzeni dyskowej oraz wydajności I/O macierzy standardowych oraz systemów plików ZFS.</p>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:12px;">
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Typ macierzy (RAID/ZFS):</label>
        <select id="raidType" onchange="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
          <option value="raid0">RAID 0 (Striping - wydajność)</option>
          <option value="raid1">RAID 1 (Mirroring - bezpieczeństwo)</option>
          <option value="raid5">RAID 5 / ZFS RAIDZ1 (Pojedyncza parzystość)</option>
          <option value="raid6">RAID 6 / ZFS RAIDZ2 (Podwójna parzystość)</option>
          <option value="raidz3">ZFS RAIDZ3 (Potrójna parzystość)</option>
          <option value="raid10" selected>RAID 10 / ZFS Mirror Stripe (Przeplatany mirror)</option>
        </select>
      </div>
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Typ i szybkość dysku bazowego:</label>
        <select id="raidDriveType" onchange="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
          <option value="hdd">HDD 7.2k RPM (~150 MB/s)</option>
          <option value="sata_ssd" selected>SATA SSD (~500 MB/s)</option>
          <option value="nvme_ssd">NVMe SSD (~3000 MB/s)</option>
        </select>
      </div>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:12px; margin-bottom:12px;">
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Liczba dysków:</label>
        <input type="number" id="raidDriveCount" value="4" min="2" max="32" oninput="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
      </div>
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Pojemność jednego dysku:</label>
        <input type="number" id="raidDriveSize" value="2" min="1" step="any" oninput="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
      </div>
      <div>
        <label style="display:block; margin-bottom:4px; color:#ccc; font-size:0.75rem;">Jednostka:</label>
        <select id="raidDriveUnit" onchange="calculateRaidNow()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.78rem;">
          <option value="TB" selected>TB (Terabajty)</option>
          <option value="GB">GB (Gigabajty)</option>
        </select>
      </div>
    </div>

    <div id="raidValidationError" style="color:#ef4444; font-size:0.75rem; font-weight:bold; margin-top:8px; display:none; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); padding:8px; border-radius:4px;"></div>

    <div id="raidResultBox" style="margin-top:16px; background:#18181b; border:1px solid #333; padding:14px; border-radius:4px; font-size:0.8rem; display:none;">
      <div style="margin-bottom:8px;"><strong>Pojemność użyteczna (Netto):</strong> <span id="raidUsableSpace" style="color:var(--sw-gold); font-weight:bold; font-size:0.95rem;"></span></div>
      <div style="margin-bottom:8px;"><strong>Narzut nadmiarowości (Parity/Mirror):</strong> <span id="raidOverheadSpace" style="color:#ffffff;"></span></div>
      <div style="margin-bottom:8px;"><strong>Odporność na awarie:</strong> <span id="raidFaultTolerance" style="color:#ffffff; font-weight:bold;"></span></div>
      <div style="margin-bottom:8px;"><strong>Szacowana wydajność odczytu:</strong> <span id="raidReadSpeed" style="color:#ffffff;"></span></div>
      <div style="margin-bottom:8px;"><strong>Szacowana wydajność zapisu:</strong> <span id="raidWriteSpeed" style="color:#ffffff;"></span></div>
    </div>
  </div>`;

  calculateRaidNow();
}

window.calculateRaidNow = function() {
  const type = document.getElementById('raidType').value;
  const n = parseInt(document.getElementById('raidDriveCount').value, 10);
  const size = parseFloat(document.getElementById('raidDriveSize').value);
  const unit = document.getElementById('raidDriveUnit').value;
  const driveType = document.getElementById('raidDriveType').value;
  const errorDiv = document.getElementById('raidValidationError');
  const resultBox = document.getElementById('raidResultBox');

  if (!errorDiv || !resultBox) return;

  if (isNaN(n) || n < 2) {
    errorDiv.innerText = 'Liczba dysków musi wynosić co najmniej 2.';
    errorDiv.style.display = 'block';
    resultBox.style.display = 'none';
    return;
  }
  if (isNaN(size) || size <= 0) {
    errorDiv.innerText = 'Pojemność dysku musi być większa od 0.';
    errorDiv.style.display = 'block';
    resultBox.style.display = 'none';
    return;
  }

  let isError = false;

  if (type === 'raid5' && n < 3) {
    errorDiv.innerText = 'RAID 5 / ZFS RAIDZ1 wymaga minimum 3 dysków.';
    isError = true;
  } else if (type === 'raid6' && n < 4) {
    errorDiv.innerText = 'RAID 6 / ZFS RAIDZ2 wymaga minimum 4 dysków.';
    isError = true;
  } else if (type === 'raidz3' && n < 5) {
    errorDiv.innerText = 'ZFS RAIDZ3 wymaga minimum 5 dysków.';
    isError = true;
  } else if (type === 'raid10') {
    if (n < 4) {
      errorDiv.innerText = 'RAID 10 wymaga minimum 4 dysków.';
      isError = true;
    } else if (n % 2 !== 0) {
      errorDiv.innerText = 'RAID 10 wymaga parzystej liczby dysków.';
      isError = true;
    }
  }

  if (isError) {
    errorDiv.style.display = 'block';
    resultBox.style.display = 'none';
    return;
  }

  errorDiv.style.display = 'none';
  resultBox.style.display = 'block';

  let dSpeedRead = 150;
  let dSpeedWrite = 150;
  if (driveType === 'sata_ssd') {
    dSpeedRead = 500;
    dSpeedWrite = 480;
  } else if (driveType === 'nvme_ssd') {
    dSpeedRead = 3000;
    dSpeedWrite = 2500;
  }

  let usable = 0;
  let tolerance = '';
  let readSpeed = 0;
  let writeSpeed = 0;

  switch(type) {
    case 'raid0':
      usable = n * size;
      tolerance = '0 dysków (awaria dowolnego dysku niszczy macierz)';
      readSpeed = n * dSpeedRead;
      writeSpeed = n * dSpeedWrite;
      break;
    case 'raid1':
      usable = size;
      tolerance = `${n - 1} dysków (wymaga przetrwania co najmniej 1 dysku)`;
      readSpeed = n * dSpeedRead;
      writeSpeed = dSpeedWrite;
      break;
    case 'raid5':
      usable = (n - 1) * size;
      tolerance = '1 dysk';
      readSpeed = (n - 1) * dSpeedRead;
      writeSpeed = (n / 4) * dSpeedWrite; // szacunek write penalty
      break;
    case 'raid6':
      usable = (n - 2) * size;
      tolerance = '2 dyski';
      readSpeed = (n - 2) * dSpeedRead;
      writeSpeed = (n / 6) * dSpeedWrite; // szacunek write penalty
      break;
    case 'raidz3':
      usable = (n - 3) * size;
      tolerance = '3 dyski';
      readSpeed = (n - 3) * dSpeedRead;
      writeSpeed = (n / 8) * dSpeedWrite;
      break;
    case 'raid10':
      usable = (n / 2) * size;
      tolerance = 'od 1 do ' + (n / 2) + ' dysków (maks. 1 dysk na parę mirror)';
      readSpeed = n * dSpeedRead;
      writeSpeed = (n / 2) * dSpeedWrite;
      break;
  }

  const overhead = (n * size) - usable;

  document.getElementById('raidUsableSpace').innerText = `${usable.toFixed(2)} ${unit}`;
  document.getElementById('raidOverheadSpace').innerText = `${overhead.toFixed(2)} ${unit} (${((overhead / (n * size)) * 100).toFixed(0)}%)`;
  document.getElementById('raidFaultTolerance').innerText = tolerance;
  document.getElementById('raidReadSpeed').innerText = `~${readSpeed.toFixed(0)} MB/s (${(readSpeed / dSpeedRead).toFixed(1)}x prędkości pojedynczego dysku)`;
  document.getElementById('raidWriteSpeed').innerText = `~${writeSpeed.toFixed(0)} MB/s (${(writeSpeed / dSpeedWrite).toFixed(1)}x prędkości pojedynczego dysku)`;
};

function renderServerMonitor() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Monitor Serwera';

  contentArea.innerHTML = `<div class="monitor-box" style="max-width:800px; background:#111; border:1px solid #333; padding:20px; border-radius:6px; line-height:1.5;">
    <h2 style="color:var(--sw-gold); margin-bottom:4px;">MONITOR ZASOBÓW SERWERA</h2>
    <p style="font-size:0.75rem; color:#aaa; margin-bottom:20px;">Dane o obciążeniu podzespołów systemowych pobierane na żywo z serwera w odstępie 3-sekundowym.</p>

    <div id="monitorErrorMsg" style="color:#ef4444; font-size:0.75rem; font-weight:bold; margin-bottom:12px; display:none; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); padding:8px; border-radius:4px;"></div>

    <div style="display:grid; grid-template-columns:1fr; gap:16px; margin-bottom:20px;">
      <!-- CPU CARD -->
      <div style="background:#18181b; border:1px solid #333; padding:14px; border-radius:4px;">
        <div style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:0.78rem;">
          <span style="font-weight:bold; color:#fff;">PROCESOR (CPU)</span>
          <span id="cpuUsageVal" style="color:var(--sw-gold); font-weight:bold;">0.0%</span>
        </div>
        <div style="background:#222; border-radius:4px; height:10px; overflow:hidden; width:100%;">
          <div id="cpuUsageBar" style="background:#10b981; height:100%; width:0%; transition:width 0.4s ease, background-color 0.4s ease;"></div>
        </div>
      </div>

      <!-- RAM CARD -->
      <div style="background:#18181b; border:1px solid #333; padding:14px; border-radius:4px;">
        <div style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:0.78rem;">
          <span style="font-weight:bold; color:#fff;">PAMIĘĆ RAM</span>
          <span id="ramUsageVal" style="color:var(--sw-gold); font-weight:bold;">0 / 0 MB (0%)</span>
        </div>
        <div style="background:#222; border-radius:4px; height:10px; overflow:hidden; width:100%;">
          <div id="ramUsageBar" style="background:#10b981; height:100%; width:0%; transition:width 0.4s ease, background-color 0.4s ease;"></div>
        </div>
      </div>

      <!-- DISK CARD -->
      <div style="background:#18181b; border:1px solid #333; padding:14px; border-radius:4px;">
        <div style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:0.78rem;">
          <span style="font-weight:bold; color:#fff;">ZASOBY DYSKOWE (/)</span>
          <span id="diskUsageVal" style="color:var(--sw-gold); font-weight:bold;">0 / 0 GB (0%)</span>
        </div>
        <div style="background:#222; border-radius:4px; height:10px; overflow:hidden; width:100%;">
          <div id="diskUsageBar" style="background:#10b981; height:100%; width:0%; transition:width 0.4s ease, background-color 0.4s ease;"></div>
        </div>
      </div>
    </div>

    <!-- SYSTEM SYSTEM INFO -->
    <div style="background:#18181b; border:1px solid #333; padding:14px; border-radius:4px; font-size:0.78rem;">
      <h3 style="color:var(--sw-gold); font-size:0.82rem; margin-top:0; margin-bottom:10px; border-bottom:1px solid #222; padding-bottom:6px;">INFORMACJE O SYSTEMIE OPERACYJNYM</h3>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
        <div><strong>Serwer (Hostname):</strong> <span id="sysHostname" style="color:#ccc;">-</span></div>
        <div><strong>System (Platform):</strong> <span id="sysPlatform" style="color:#ccc;">-</span></div>
        <div><strong>Model procesora:</strong> <span id="sysCpuModel" style="color:#ccc;">-</span></div>
        <div><strong>Rdzenie logiczne:</strong> <span id="sysCpuCores" style="color:#ccc;">-</span></div>
        <div><strong>Czas działania (Uptime):</strong> <span id="sysUptime" style="color:#ccc;">-</span></div>
        <div><strong>Wersja jądra (Kernel):</strong> <span id="sysKernel" style="color:#ccc;">-</span></div>
      </div>
    </div>
  </div>`;

  async function updateMonitor() {
    try {
      const res = await fetch('/api/server-stats');
      if (!res.ok) throw new Error('Błąd komunikacji z serwerem statystyk');
      const data = await res.json();

      const errorDiv = document.getElementById('monitorErrorMsg');
      if (errorDiv) errorDiv.style.display = 'none';

      // Update CPU
      const cpuUsage = data.cpu.usage;
      const cpuValSpan = document.getElementById('cpuUsageVal');
      const cpuBar = document.getElementById('cpuUsageBar');
      if (cpuValSpan) cpuValSpan.innerText = `${cpuUsage.toFixed(1)}%`;
      if (cpuBar) {
        cpuBar.style.width = `${cpuUsage}%`;
        cpuBar.style.backgroundColor = cpuUsage > 85 ? '#ef4444' : (cpuUsage > 70 ? '#f59e0b' : '#10b981');
      }

      // Update RAM
      const ram = data.ram;
      const ramValSpan = document.getElementById('ramUsageVal');
      const ramBar = document.getElementById('ramUsageBar');
      const ramUsedMb = ram.used / (1024 * 1024);
      const ramTotalMb = ram.total / (1024 * 1024);
      if (ramValSpan) ramValSpan.innerText = `${ramUsedMb.toFixed(0)} / ${ramTotalMb.toFixed(0)} MB (${ram.percent.toFixed(0)}%)`;
      if (ramBar) {
        ramBar.style.width = `${ram.percent}%`;
        ramBar.style.backgroundColor = ram.percent > 85 ? '#ef4444' : (ram.percent > 70 ? '#f59e0b' : '#10b981');
      }

      // Update Disk
      const disk = data.disk;
      const diskValSpan = document.getElementById('diskUsageVal');
      const diskBar = document.getElementById('diskUsageBar');
      const diskUsedGb = disk.used / (1024 * 1024 * 1024);
      const diskTotalGb = disk.total / (1024 * 1024 * 1024);
      if (diskValSpan) diskValSpan.innerText = `${diskUsedGb.toFixed(1)} / ${diskTotalGb.toFixed(1)} GB (${disk.percent.toFixed(0)}%)`;
      if (diskBar) {
        diskBar.style.width = `${disk.percent}%`;
        diskBar.style.backgroundColor = disk.percent > 90 ? '#ef4444' : (disk.percent > 75 ? '#f59e0b' : '#10b981');
      }

      // Update System Info
      const os = data.os;
      const hostnameSpan = document.getElementById('sysHostname');
      const platformSpan = document.getElementById('sysPlatform');
      const cpuModelSpan = document.getElementById('sysCpuModel');
      const cpuCoresSpan = document.getElementById('sysCpuCores');
      const uptimeSpan = document.getElementById('sysUptime');
      const kernelSpan = document.getElementById('sysKernel');

      if (hostnameSpan) hostnameSpan.innerText = os.hostname;
      if (platformSpan) platformSpan.innerText = `${os.platform} (${os.type})`;
      if (cpuModelSpan) cpuModelSpan.innerText = os.cpuModel;
      if (cpuCoresSpan) cpuCoresSpan.innerText = `${os.cpuCores} vCPU`;
      if (kernelSpan) kernelSpan.innerText = os.release;

      if (uptimeSpan) {
        const u = os.uptime;
        const days = Math.floor(u / 86400);
        const hours = Math.floor((u % 86400) / 3600);
        const mins = Math.floor((u % 3600) / 60);
        let uptimeStr = '';
        if (days > 0) uptimeStr += `${days} d, `;
        if (hours > 0 || days > 0) uptimeStr += `${hours} h, `;
        uptimeStr += `${mins} m`;
        uptimeSpan.innerText = uptimeStr;
      }

    } catch (e) {
      const errorDiv = document.getElementById('monitorErrorMsg');
      if (errorDiv) {
        errorDiv.innerText = e.message;
        errorDiv.style.display = 'block';
      }
    }
  }

  updateMonitor();
  monitorIntervalId = setInterval(updateMonitor, 3000);
}

// RSS Reader Module [dodane]
let rssFeeds = [];
let selectedRssFeedId = 'all';
let currentRssVisibleArticles = [];

async function renderRssReader() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Biuletyn RSS SecOps';

  contentArea.innerHTML = `
    <div class="rss-wrapper" style="width:100%; line-height:1.5;">
      <h2 style="color:var(--sw-gold); margin-bottom:6px; text-transform:uppercase;">Biuletyny Bezpieczeństwa RSS</h2>
      <p style="font-size:0.75rem; color:#aaa; margin-bottom:16px;">Skanowanie najnowszych podatności, ostrzeżeń oraz biuletynów bezpieczeństwa z zdefiniowanych źródeł.</p>

      <div style="display:grid; grid-template-columns:1fr 2fr; gap:20px; margin-top:14px; align-items:start;">
        <!-- Panel boczny: Źródła RSS -->
        <div style="background:#111; border:1px solid #333; padding:16px; border-radius:6px;">
          <h3 style="color:#fff; font-size:0.85rem; margin-top:0; margin-bottom:10px; border-bottom:1px solid #222; padding-bottom:6px;">ŹRÓDŁA FEEDÓW</h3>
          
          <div id="rssFeedsList" style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">
            <p style="font-size:0.72rem; color:#666;">Ładowanie kanałów...</p>
          </div>

          <div style="border-top:1px solid #222; padding-top:12px; margin-top:12px;">
            <h4 style="color:var(--sw-gold); font-size:0.75rem; margin-top:0; margin-bottom:8px;">DODAJ NOWY KANAŁ</h4>
            <div style="display:flex; flex-direction:column; gap:8px;">
              <input type="text" id="newRssName" placeholder="Nazwa kanału..." style="background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.72rem;">
              <input type="text" id="newRssUrl" placeholder="Adres URL feeda..." style="background:#18181b; border:1px solid #333; color:#fff; padding:6px; border-radius:4px; font-size:0.72rem;">
              <button class="btn-action" onclick="addNewRssFeed()" style="font-size:0.72rem; padding:6px;">Dodaj kanał</button>
            </div>
          </div>
        </div>

        <!-- Panel główny: Artykuły -->
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div style="background:#111; border:1px solid #333; padding:12px 16px; border-radius:6px; display:flex; justify-content:space-between; align-items:center;">
            <div>
              <label style="color:#ccc; font-size:0.75rem; margin-right:8px;">Filtruj źródło:</label>
              <select id="rssFeedFilterSelect" onchange="changeRssFeedFilter(this.value)" style="background:#18181b; border:1px solid #333; color:#fff; padding:6px 10px; border-radius:4px; font-size:0.75rem; outline:none;">
                <option value="all">Wszystkie aktywne</option>
              </select>
            </div>
            <div style="display:flex; gap:10px; align-items:center;">
              <button class="btn-action" onclick="markAllCurrentRssAsRead()" style="font-size:0.75rem; padding:6px 12px; background:#1e3a8a; border:1px solid #3b82f6; color:#fff;" title="Oznacz wpisy z zaznaczonych źródeł jako przeczytane">Oznacz zaznaczone jako przeczytane</button>
              <div id="rssRestoreBtnContainer"></div>
              <button class="btn-action" onclick="refreshRssArticles()" style="font-size:0.75rem; padding:6px 12px;">Odśwież wpisy</button>
            </div>
          </div>

          <div id="rssArticlesContainer">
            <p style="font-size:0.8rem; color:#888;">Ładowanie artykułów...</p>
          </div>
        </div>
      </div>
    </div>
  `;

  await loadRssFeeds();
}

async function loadRssFeeds() {
  try {
    const res = await fetch('/api/rss-feeds?t=' + Date.now());
    const data = await res.json();
    rssFeeds = data.feeds || [];
    
    renderRssFeedsList();
    populateRssFilterSelect();
    await refreshRssArticles();
  } catch (err) {
    const feedsList = document.getElementById('rssFeedsList');
    if (feedsList) feedsList.innerHTML = `<p style="color:#ef4444; font-size:0.72rem;">Błąd ładowania: ${err.message}</p>`;
  }
}

function renderRssFeedsList() {
  const container = document.getElementById('rssFeedsList');
  if (!container) return;

  if (rssFeeds.length === 0) {
    container.innerHTML = '<p style="font-size:0.72rem; color:#888;">Brak zdefiniowanych kanałów.</p>';
    return;
  }

  let html = '';
  for (const feed of rssFeeds) {
    html += `
      <div style="display:flex; justify-content:space-between; align-items:center; background:#18181b; border:1px solid #27272a; padding:6px 8px; border-radius:4px; gap:6px;">
        <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:0.75rem; color:#e4e4e7; flex:1; min-width:0; text-overflow:ellipsis; overflow:hidden; white-space:nowrap;">
          <input type="checkbox" ${feed.enabled ? 'checked' : ''} onchange="toggleRssFeedEnabled('${feed.id}', this.checked)" style="cursor:pointer;">
          <span title="${feed.name} (${feed.url})">${feed.name}</span>
        </label>
        <button onclick="deleteRssFeed('${feed.id}')" style="background:none; border:none; color:#ef4444; cursor:pointer; font-size:0.72rem; padding:2px 4px;" title="Usuń źródło">Usuń</button>
      </div>
    `;
  }
  container.innerHTML = html;
}

function populateRssFilterSelect() {
  const select = document.getElementById('rssFeedFilterSelect');
  if (!select) return;

  let html = '<option value="all">Wszystkie aktywne</option>';
  for (const feed of rssFeeds) {
    html += `<option value="${feed.id}" ${selectedRssFeedId === feed.id ? 'selected' : ''}>${feed.name}</option>`;
  }
  select.innerHTML = html;
}

async function changeRssFeedFilter(val) {
  selectedRssFeedId = val;
  await refreshRssArticles();
}

async function refreshRssArticles() {
  const container = document.getElementById('rssArticlesContainer');
  if (!container) return;

  container.innerHTML = '<p style="font-size:0.8rem; color:#888;">Pobieranie i analizowanie artykułów...</p>';

  try {
    const res = await fetch(`/api/rss-articles?feedId=${selectedRssFeedId}&t=` + Date.now());
    if (!res.ok) {
      const errData = await res.json();
      throw new Error(errData.error || 'Nieznany błąd serwera');
    }
    const data = await res.json();
    const articles = data.articles || [];

    // Zarządzanie ukrytymi artykułami (LocalStorage)
    const hiddenArticles = JSON.parse(localStorage.getItem('knowops_wiki_hidden_rss') || '[]');
    
    const restoreContainer = document.getElementById('rssRestoreBtnContainer');
    if (restoreContainer) {
      if (hiddenArticles.length > 0) {
        restoreContainer.innerHTML = `<button class="btn-action" onclick="restoreHiddenRssArticles()" style="font-size:0.75rem; padding:6px 12px; background:#27272a; color:#ccc; border:1px solid #3f3f46;">Przywróć ukryte wpisy (${hiddenArticles.length})</button>`;
      } else {
        restoreContainer.innerHTML = '';
      }
    }

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const visibleArticles = articles.filter(art => {
      const isHidden = hiddenArticles.includes(art.link);
      if (isHidden) return false;

      if (art.pubDate) {
        const artDate = new Date(art.pubDate).getTime();
        if (!isNaN(artDate)) {
          return artDate >= sevenDaysAgo;
        }
      }
      return true;
    });

    if (visibleArticles.length === 0) {
      currentRssVisibleArticles = [];
      container.innerHTML = '<p style="font-size:0.8rem; color:#888; background:#111; border:1px solid #333; padding:16px; border-radius:6px;">Brak artykułów w tym kanale lub wszystkie zostały ukryte.</p>';
      return;
    }

    currentRssVisibleArticles = visibleArticles;
    // Sortowanie artykułów po dacie (od najświeższych)
    visibleArticles.sort((a, b) => {
      const dA = a.pubDate ? new Date(a.pubDate) : 0;
      const dB = b.pubDate ? new Date(b.pubDate) : 0;
      return dB - dA;
    });

    let html = '';
    for (const art of visibleArticles) {
      const pubDateFormatted = art.pubDate ? new Date(art.pubDate).toLocaleString('pl-PL') : 'Brak daty';
      const safeTitle = escapeHtml(art.title || 'Brak tytułu');
      const safeDesc = escapeHtml(art.description || 'Brak opisu.');
      const safeFeedName = escapeHtml(art.feedName || 'Źródło');

      let safeLink = '#';
      try {
        const u = new URL((art.link || '').trim());
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          safeLink = u.href;
        }
      } catch (e) {}
      const safeLinkAttr = escapeHtml(safeLink);

      html += `
        <div class="rss-card" style="background:#111; border:1px solid #333; padding:16px; border-radius:6px; margin-bottom:12px; transition:border-color 0.2s;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
            <span style="background:#1e293b; color:#94a3b8; font-size:0.65rem; font-weight:bold; padding:2px 6px; border-radius:4px; border:1px solid #334155;">
              ${safeFeedName}
            </span>
            <span style="font-size:0.68rem; color:#666;">
              ${escapeHtml(pubDateFormatted)}
            </span>
          </div>
          <h3 style="margin-top:4px; margin-bottom:8px; font-size:0.95rem; line-height:1.3;">
            <a href="${safeLinkAttr}" target="_blank" rel="noopener noreferrer" style="color:var(--sw-gold); text-decoration:none; font-weight:bold;">
              ${safeTitle}
            </a>
          </h3>
          <p style="font-size:0.78rem; color:#ccc; margin-bottom:10px; line-height:1.4;">
            ${safeDesc}
          </p>
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <button class="rss-hide-entry-btn" data-link="${safeLinkAttr}" style="background:none; border:none; color:#a1a1aa; cursor:pointer; font-size:0.72rem; padding:4px 0; text-decoration:underline;">
              Ukryj wpis
            </button>
            <a href="${safeLinkAttr}" target="_blank" rel="noopener noreferrer" style="font-size:0.72rem; color:#3b82f6; text-decoration:none; font-weight:bold;">
              Przejdź do artykułu &gt;
            </a>
          </div>
        </div>
      `;
    }
    container.innerHTML = html;

    container.querySelectorAll('.rss-hide-entry-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const link = btn.getAttribute('data-link');
        if (link && typeof hideRssArticle === 'function') {
          hideRssArticle(link);
        }
      });
    });

  } catch (err) {
    container.innerHTML = `
      <div style="background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); padding:16px; border-radius:6px; color:#ef4444; font-size:0.8rem;">
        Błąd pobierania biuletynów: ${err.message}
      </div>
    `;
  }
}


window.markAllCurrentRssAsRead = function() {
  if (!currentRssVisibleArticles || currentRssVisibleArticles.length === 0) {
    showToast('Brak widocznych artykułów do oznaczenia jako przeczytane.', 'warning');
    return;
  }
  const hiddenArticles = JSON.parse(localStorage.getItem('knowops_wiki_hidden_rss') || '[]');
  for (const art of currentRssVisibleArticles) {
    if (art.link && !hiddenArticles.includes(art.link)) {
      hiddenArticles.push(art.link);
    }
  }
  localStorage.setItem('knowops_wiki_hidden_rss', JSON.stringify(hiddenArticles));
  refreshRssArticles();
  showToast('Wszystkie widoczne wpisy oznaczono jako przeczytane.', 'info');
};

window.hideRssArticle = function(link) {
  const hiddenArticles = JSON.parse(localStorage.getItem('knowops_wiki_hidden_rss') || '[]');
  if (!hiddenArticles.includes(link)) {
    hiddenArticles.push(link);
    localStorage.setItem('knowops_wiki_hidden_rss', JSON.stringify(hiddenArticles));
  }
  refreshRssArticles();
};

window.restoreHiddenRssArticles = function() {
  localStorage.removeItem('knowops_wiki_hidden_rss');
  refreshRssArticles();
  showToast('Przywrócono ukryte wpisy RSS.', 'info');
};


async function toggleRssFeedEnabled(id, enabled) {
  const feed = rssFeeds.find(f => f.id === id);
  if (feed) {
    feed.enabled = enabled;
    await saveRssFeedsToServer();
  }
}

async function deleteRssFeed(id) {
  rssFeeds = rssFeeds.filter(f => f.id !== id);
  await saveRssFeedsToServer();
  renderRssFeedsList();
  populateRssFilterSelect();
  if (selectedRssFeedId === id) {
    selectedRssFeedId = 'all';
    const select = document.getElementById('rssFeedFilterSelect');
    if (select) select.value = 'all';
  }
  await refreshRssArticles();
  showToast('Źródło RSS zostało pomyślnie usunięte.', 'info');
}

async function addNewRssFeed() {
  const nameInput = document.getElementById('newRssName');
  const urlInput = document.getElementById('newRssUrl');
  if (!nameInput || !urlInput) return;

  const name = nameInput.value.trim();
  const url = urlInput.value.trim();

  if (!name || !url) {
    alert('Oba pola są wymagane.');
    return;
  }

  const newFeed = {
    id: 'rss_' + Date.now(),
    name,
    url,
    enabled: true
  };

  rssFeeds.push(newFeed);
  await saveRssFeedsToServer();

  nameInput.value = '';
  urlInput.value = '';
  
  renderRssFeedsList();
  populateRssFilterSelect();
  await refreshRssArticles();
}

async function saveRssFeedsToServer() {
  try {
    const res = await fetch('/api/rss-feeds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feeds: rssFeeds })
    });
    if (!res.ok) {
      throw new Error('Błąd serwera podczas zapisu');
    }
  } catch (err) {
    alert('Nie udało się zapisać zmian źródeł: ' + err.message);
  }
}

function renderWikiInstruction() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Instrukcja obsługi';

  contentArea.innerHTML = `<div class="instruction-box" style="max-width:880px; background:#111113; border:1px solid #27272a; padding:24px; border-radius:8px; line-height:1.6;">
    <h2 style="color:var(--sw-gold); font-size:1.15rem; margin-bottom:8px; letter-spacing:0.5px;">Instrukcja obsługi portalu KnowOps Wiki</h2>
    <p style="font-size:0.84rem; color:#a1a1aa; margin-bottom:18px;">Kompleksowy podręcznik inżynierski opisujący architekturę, nawigację, zarządzanie dokumentacją, system tagów, mechanizmy kopii zapasowych oraz wbudowane narzędzia administracyjne SecOps.</p>
    
    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">1. Główne moduły systemu</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Pulpit (tablica Kanban):</strong> wizualne zarządzanie zadaniami technicznymi w 4 kolumnach (Do zrobienia, W trakcie, Zrobione, Archiwum). Każde zadanie obsługuje podzadania (checklisty), 3 poziomy priorytetów (Wysoki, Średni, Niski) oraz szablony procedur. Inteligentne sortowanie pozycjonuje zadania z aktywnymi podzadaniami na górze kolumny, natomiast zadania w 100% ukończone opadają na spód. W prawym pasku zadań zakończone podzadania są automatycznie ukrywane dla zachowania czytelności.</li>
      <li><strong>Szybkie notatki (Quick Notes):</strong> podręczny notatnik inżynierski z natychmiastowym filtrowaniem kafelków w czasie rzeczywistym i synchronizacją w tle (plik <code>data/quick_notes.json</code>).</li>
      <li><strong>Wieloetapowe procedury operacyjne (Playbooks SOP):</strong> interaktywne procedury krok po kroku z checklistami, opisem technicznym i automatycznym zapisem stanu wykonania (plik <code>data/playbooks_data.json</code>).</li>
      <li><strong>Biuletyn RSS SecOps:</strong> automatyczny agregator podatności i biuletynów bezpieczeństwa (CERT Polska, CISA, The Hacker News) z możliwością włączania lub wyłączania źródeł, dodawania własnych kanałów RSS i oznaczania wpisów jako przeczytane.</li>
      <li><strong>Narzędzia inżynierskie:</strong> generator haseł SecOps (losowe hasła Diceware o wysokiej entropii), kalkulator CIDR (podział podsieci IPv4), kalkulator macierzy RAID i ZFS (obliczanie pojemności netto i odporności na awarie dysków) oraz monitor zasobów serwera (statystyki CPU, RAM, dysku i czasu pracy hosta).</li>
    </ul>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">2. Zarządzanie strukturą dokumentacji i folderów</h3>
    <p style="font-size:0.82rem; color:#d4d4d8; margin-bottom:12px;">Baza wiedzy opiera się na fizycznej strukturze katalogów w <code>docs/</code> z pełnym wsparciem dla wielopoziomowych podkatalogów (dowolny poziom zagnieżdżenia):</p>
    
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:16px;">
      <div style="background:#18181b; padding:12px; border:1px solid #27272a; border-radius:6px;">
        <h4 style="color:var(--sw-gold); font-size:0.8rem; margin-bottom:6px;">Dwuetapowe sortowanie i hierarchia kolorów</h4>
        <p style="font-size:0.75rem; color:#a1a1aa; line-height:1.4;">
          Kolejność w menu opiera się na prefiksach numerycznych (<code>01_</code>, <code>02_</code>). Pliki Markdown wyświetlane są zawsze przed podkatalogami. Drzewo nawigacji stosuje naprzemienne kolorowanie poziomów zagłębienia (złoty dla folderu głównego, błękitny dla podfolderu, powrót do złotego dla kolejnego poziomu), co ułatwia orientację w rozbudowanych strukturach.
        </p>
      </div>
      <div style="background:#18181b; padding:12px; border:1px solid #27272a; border-radius:6px;">
        <h4 style="color:var(--sw-gold); font-size:0.8rem; margin-bottom:6px;">Menedżer kosza bazy wiedzy (Kosz Wiki)</h4>
        <p style="font-size:0.75rem; color:#a1a1aa; line-height:1.4;">
          Usuwane artykuły i katalogi trafiają do <code>docs/.trash/</code> i są rejestrowane w pliku <code>trash_manifest.json</code>. Okno modalne <strong>Kosz Wiki</strong> pozwala na podgląd usuniętych elementów, weryfikację ich pierwotnej ścieżki i rozmiaru oraz przywrócenie ich do bazy jednym kliknięciem z automatycznym odtworzeniem brakujących folderów nadrzędnych.
        </p>
      </div>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:16px;">
      <div style="background:#18181b; padding:12px; border:1px solid #27272a; border-radius:6px;">
        <h4 style="color:var(--sw-gold); font-size:0.8rem; margin-bottom:6px;">Bezpieczne przenoszenie folderów (GUI oraz Drag and Drop)</h4>
        <p style="font-size:0.75rem; color:#a1a1aa; line-height:1.4;">
          Foldery można przenosić przyciskiem <strong>[P]</strong> w drzewie lub przeciągając myszą na docelowy folder. Okno modalne zawiera wyszukiwarkę lokalizacji w czasie rzeczywistym. Mechanizm blokuje cykle (przeniesienie folderu do samego siebie lub podkatalogu) oraz kolizje nazw (kod 409 Conflict).
        </p>
      </div>
      <div style="background:#18181b; padding:12px; border:1px solid #27272a; border-radius:6px;">
        <h4 style="color:var(--sw-gold); font-size:0.8rem; margin-bottom:6px;">Przenoszenie dokumentów i nowe strony</h4>
        <p style="font-size:0.75rem; color:#a1a1aa; line-height:1.4;">
          Dokumenty można przenosić przeciągając myszą w menu lub klikając przycisk <strong>„Przenieś dokument”</strong> na stałym pasku artykułu. Nowe strony dodaje się przyciskiem <strong>„+ Dodaj stronę / dział”</strong> w menu lub <strong>„+ Dodaj stronę w tym folderze”</strong> na belce artykułu.
        </p>
      </div>
    </div>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">3. Edytor dokumentów, pasek narzędziowy i wyróżnienia callout</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Ramki wyróżnień typu callout (admonitions GitHub i Obsidian):</strong> pełne wsparcie dla bloków wyróżnień w składni Markdown z automatycznym kolorowaniem lewej krawędzi i nagłówkiem:
        <br><code>&gt; [!NOTE]</code> – informacja techniczna (kolor błękitny),
        <br><code>&gt; [!TIP]</code> – praktyczna wskazówka (kolor szmaragdowy/zielony),
        <br><code>&gt; [!IMPORTANT]</code> – istotny warunek operacyjny (kolor fioletowy),
        <br><code>&gt; [!WARNING]</code> – ostrzeżenie przed błędem (kolor bursztynowy),
        <br><code>&gt; [!CAUTION]</code> – ryzyko awarii lub utraty danych (kolor czerwony).
        <br>Obsługiwane są również własne tytuły w pierwszej linii, np. <code>&gt; [!WARNING] Zanim zrestartujesz klaster</code>.
      </li>
      <li><strong>Pasek narzędziowy i szablony kodu:</strong> błyskawiczne wstawianie pogrubienia (<strong>B</strong>), kursywy (<em>I</em>), nagłówków (<strong>H1</strong>, <strong>H2</strong>), bloków kodu (<strong>Kod</strong>) z selektorem języków (Bash, PowerShell, YAML, JSON, Python, SQL, Dockerfile, Nginx), tabel Markdown (<strong>Tabela</strong>) oraz schematów <strong>Diagram Mermaid</strong>. Wstawienie kodu z paska automatycznie zaznacza ciało polecenia, co pozwala na natychmiastowe nadpisanie go nową zawartością lub wklejenie ze schowka (Ctrl + V). Zaznaczenie tekstu przed kliknięciem automatycznie otacza go blokiem wybranego języka.</li>
      <li><strong>Wyróżnianie składni w nakładce edytora:</strong> bloki kodu wieloliniowego (<code>&#96;&#96;&#96;język ... &#96;&#96;&#96;</code>) oraz jednoliniowego (<code>&#96;polecenie&#96;</code>) posiadają wyraźne wyróżnienie kolorystyczne (szmaragdowe tło, bursztynowy identyfikator interpretera, przyciemnione grawisy) analogicznie do grafik (błękitny akcent). Zapewnia to natychmiastową lokalizację poleceń i parametrów konfiguracyjnych w edytowanym tekście z zachowaniem pełnej synchronizacji pozycji kursora.</li>
      <li><strong>Przycisk „Tagi” w edytorze:</strong> umożliwia wstawienie lub edycję metadanych tagów YAML Frontmatter na samej górze pliku za pomocą jednego kliknięcia. Kursor automatycznie zaznacza sekcję tagów, co pozwala na natychmiastowe wpisanie słów kluczowych.</li>
      <li><strong>Wklejanie grafik ze schowka (Ctrl + V) oraz Drag & Drop:</strong> zrzuty ekranu ze schowka systemowego oraz pliki przeciągnięte na pole edytora są automatycznie przesyłane na serwer i wklejane w formacie <code>![opis](/public/images/...)</code>. Wbudowany walidator Magic Bytes dopuszcza formaty PNG, JPEG, GIF, WebP (do 5 MB).</li>
      <li><strong>Stały pasek akcji artykułu (sticky action header):</strong> podczas czytania dokumentu górna belka pozostaje stale zakotwiczona, wyświetlając czas modyfikacji oraz przyciski: <strong>„Eksportuj offline”</strong>, <strong>„+ Dodaj stronę w tym folderze”</strong>, <strong>„Przenieś dokument”</strong> oraz <strong>„Edytuj ten dokument”</strong>.</li>
      <li><strong>Autozapis (auto-save):</strong> zmiany wprowadzone w edytorze są automatycznie zapisywane na serwerze po 1.5 sekundy od zakończenia wprowadzania tekstu.</li>
    </ul>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">4. System tagów i wyszukiwanie pełnotekstowe</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Format YAML Frontmatter:</strong> tagi definiuje się na samym początku pliku Markdown w nagłówku ograniczonym potrójnymi myślnikami <code>---</code>, np. <code>tags: [cybersec, linux, nginx]</code>, jako pionową listę YAML (<code>- tag</code>) lub ciąg wartości rozdzielonych przecinkami. Do ich szybkiego wstawiania służy przycisk <strong>„Tagi”</strong> w edytorze.</li>
      <li><strong>Pigułki tagów pod artykułem:</strong> w nagłówku każdego artykułu wyświetlane są etykiety <code>#tag</code>. Kliknięcie dowolnej etykiety automatycznie uruchamia wyszukiwanie wszystkich artykułów powiązanych z tym znacznikiem.</li>
      <li><strong>Chmura tagów w menu bocznym:</strong> pod wyszukiwarką w lewym panelu znajduje się chmura najpopularniejszych tagów z licznikiem powiązanych artykułów.</li>
      <li><strong>Precyzyjne wyszukiwanie po tagach:</strong> wpisanie frazy rozpoczynającej się od znaku hash (np. <code>#soc</code> lub <code>#proxmox</code>) w globalnej wyszukiwarce wykonuje natychmiastowe filtrowanie wyłącznie po indeksie metadanych tagów.</li>
    </ul>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">5. Kopie zapasowe, retencja i czyszczenie grafik</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Automatyczny harmonogram rotacyjny (kopie auto 7):</strong> serwer w tle co 24 godziny wykonuje pełną kopię bazy wiedzy. Silnik retencji utrzymuje 7 najnowszych archiwów, automatycznie usuwając starsze pliki. W oknie <strong>Kopie Auto (7)</strong> administrator może sprawdzić listę archiwów, wygenerować kopię na żądanie lub pobrać dowolne archiwum na dysk. Dzięki montowaniu wolumenu <code>./backups</code> kopie są trwale zachowywane na maszynie hosta.</li>
      <li><strong>Szybka kopia ZIP w locie:</strong> przycisk <strong>„Kopia ZIP”</strong> generuje i natychmiast przesyła strumieniowo do przeglądarki pełne archiwum bazy wiedzy (katalogi <code>docs/</code>, <code>data/</code>, <code>public/images/</code>) z automatycznym wykluczeniem kosza systemowego.</li>
      <li><strong>Menedżer osieroconych grafik:</strong> przycisk <strong>„Oczyść grafiki”</strong> uruchamia rekurencyjny skan wszystkich podfolderów <code>public/images/</code> w poszukiwaniu nieużywanych plików. Nieużywane obrazy są bezpiecznie przenoszone do <code>public/images/.trash/</code> z odtworzeniem struktury podfolderów (bez ryzyka bezpowrotnego skasowania).</li>
    </ul>

    <h3 style="color:#ffffff; font-size:0.92rem; margin-top:20px; margin-bottom:10px; border-bottom:1px solid #27272a; padding-bottom:4px;">6. Eksport offline i narzędzia CLI</h3>
    <ul style="font-size:0.82rem; color:#d4d4d8; margin-left:20px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
      <li><strong>Autonomiczny eksport offline (HTML z Base64):</strong> przycisk <strong>„Eksportuj offline”</strong> na pasku artykułu konwertuje procedurę do pojedynczego, w pełni samowystarczalnego pliku HTML. Wszystkie obrazy są automatycznie przekształcane do formatu Base64 Data URI, a w nagłówku osadzany jest kompletny arkusz stylów. Plik można bezpiecznie przenieść i otworzyć w dowolnej przeglądarce na odciętej od sieci stacji roboczej.</li>
      <li><strong>Synchronizacja nazw plików z nagłówkiem H1 (GUI oraz CLI):</strong> narzędzie dostępne w Centrum Administracyjnym pod przyciskiem <strong>„Uporządkuj nazwy z H1”</strong> oraz w konsoli (<code>./sync_markdown_filenames.sh</code>). Porównuje fizyczne nazwy plików w <code>docs/</code> z pierwszym nagłówkiem <code># Tytuł</code>, zachowuje prefiksy numeryczne i transliteruje polskie znaki diakrytyczne. Okno modalne prezentuje podgląd różnic z wykrywaniem kolizji i pozwala na selektywne zatwierdzenie zmian jednym kliknięciem bez dotykania terminala.</li>
      <li><strong>Podręczny brudnopis (scratchpad – skrót Alt+N):</strong> wciśnięcie skrótu <code>Alt + N</code> wysuwa panel roboczy z autozapisem, edytorem monospaced, szybką checklistą i przyciskiem przekształcenia notatki w nowy dokument Wiki.</li>
      <li><strong>Import z adresu URL (web scraper):</strong> przycisk <strong>„Importuj plik (MD / HTML)”</strong> w lewym panelu umożliwia pobranie artykułu z zewnętrznego adresu URL i automatyczną konwersję do Markdown z filtrowaniem treści głównej i ochroną anty-SSRF.</li>
      <li><strong>Zoptymalizowany druk i eksport do PDF:</strong> przycisk <strong>„Drukuj / PDF”</strong> (lub skrót Ctrl+P) aktywuje arkusz stylów formatu A4 portrait z marginesami 12x15mm, zapewniając dopasowanie tabel i bloków kodu bez obcinania zawartości.</li>
    </ul>
  </div>`;
}

