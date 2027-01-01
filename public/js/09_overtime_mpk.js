// ================= EWIDENCJA NADGODZIN ================= //

let overtimeData = {
  entries: [],
  stats: { totalHours: 0, takenHours: 0, remainingHours: 0 }
};

let overtimeFilterMonth = 'all';

async function renderOvertimeModule() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Ewidencja Nadgodzin';

  const todayStr = new Date().toISOString().split('T')[0];

  let timeOptionsStart = '<option value="">-- Wybierz (lub wpisz h) --</option>';
  let timeOptionsEnd = '<option value="">-- Wybierz (lub wpisz h) --</option>';
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 30) {
      const hh = String(h).padStart(2, '0');
      const mm = String(m).padStart(2, '0');
      const timeVal = `${hh}:${mm}`;
      timeOptionsStart += `<option value="${timeVal}">${timeVal}</option>`;
      timeOptionsEnd += `<option value="${timeVal}">${timeVal}</option>`;
    }
  }

  contentArea.innerHTML = `
    <div class="overtime-wrapper" style="width:100%; line-height:1.5;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:14px; border-bottom:1px solid #27272a; padding-bottom:14px;">
        <div>
          <h2 style="color:var(--sw-gold); margin:0 0 6px 0; text-transform:uppercase; font-size:1.3rem; letter-spacing:0.5px;">EWIDENCJA NADGODZIN</h2>
          <p style="font-size:0.78rem; color:#aaa; margin:0;">
            Szybka rejestracja wypracowanych nadgodzin, automatyczne wyliczanie czasu oraz bilans godzin odebranych.
          </p>
        </div>
        <div>
          <button class="btn-action" onclick="window.loadOvertimeData()" style="font-size:0.75rem; padding:6px 14px;">
            Odśwież Listę
          </button>
        </div>
      </div>

      <!-- 1. Pasek Bilansu (3 Kolumny z Wyświetlaniem Godzin na Samej Górze) -->
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:20px;">
        <div style="background:#111; border:1px solid #333; border-radius:6px; padding:12px 16px;">
          <div style="font-size:0.7rem; color:#888; text-transform:uppercase; font-weight:600;">1. Przepracowane Nadgodziny (Łącznie)</div>
          <div id="ovtStatTotal" style="font-size:1.5rem; font-weight:700; color:var(--sw-gold); margin-top:4px;">0.0 h</div>
        </div>

        <div style="background:#111; border:1px solid #166534; border-radius:6px; padding:12px 16px;">
          <div style="font-size:0.7rem; color:#86efac; text-transform:uppercase; font-weight:600;">2. Odebrane / Rozliczone (Wolne)</div>
          <div id="ovtStatTaken" style="font-size:1.5rem; font-weight:700; color:#4ade80; margin-top:4px;">0.0 h</div>
        </div>

        <div style="background:#111; border:1px solid #1e3a8a; border-radius:6px; padding:12px 16px;">
          <div style="font-size:0.7rem; color:#93c5fd; text-transform:uppercase; font-weight:600;">3. Pozostały Bilans Netto (Do Odebrania)</div>
          <div id="ovtStatRemaining" style="font-size:1.5rem; font-weight:700; color:#38bdf8; margin-top:4px;">0.0 h</div>
        </div>
      </div>

      <!-- 2. Formularz Dodawania Nadgodzin (Nad Historią, Poniżej Bilansu) -->
      <div style="background:#111; border:1px solid #27272a; border-radius:6px; padding:16px; margin-bottom:20px;">
        <h3 style="color:#fff; font-size:0.85rem; margin:0 0 12px 0; text-transform:uppercase; letter-spacing:0.4px;">Szybki Formularz: Dodaj Nadgodziny</h3>

        <form id="overtimeForm" onsubmit="window.submitOvertimeForm(event)" style="display:flex; flex-direction:column; gap:12px;">
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px;">
            <div>
              <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">1. DATA (ROK-MIESIĄC-DZIEŃ):</label>
              <input type="date" id="ovtDateInput" value="${todayStr}" required style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
            </div>

            <div>
              <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">2. GODZINA ROZPOCZĘCIA:</label>
              <select id="ovtStartTimeSelect" onchange="window.handleOvertimeTimeChange()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
                ${timeOptionsStart}
              </select>
            </div>

            <div>
              <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">3. GODZINA ZAKOŃCZENIA:</label>
              <select id="ovtEndTimeSelect" onchange="window.handleOvertimeTimeChange()" style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
                ${timeOptionsEnd}
              </select>
            </div>

            <div>
              <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">4. ILOŚĆ GODZIN (H):</label>
              <input type="number" id="ovtHoursInput" step="0.5" min="0.5" max="24" placeholder="np. 2.5" required style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
            </div>
          </div>

          <!-- Szybki wybór popularnych wartości -->
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; background:#18181b; padding:8px 12px; border-radius:4px; border:1px solid #27272a;">
            <span style="font-size:0.7rem; color:#888; font-weight:600;">Szybki wybór:</span>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(0.5)" style="font-size:0.7rem; padding:3px 8px;">0.5h (30m)</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(1.0)" style="font-size:0.7rem; padding:3px 8px;">1h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(1.5)" style="font-size:0.7rem; padding:3px 8px;">1.5h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(2.0)" style="font-size:0.7rem; padding:3px 8px;">2h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(2.5)" style="font-size:0.7rem; padding:3px 8px;">2.5h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(3.0)" style="font-size:0.7rem; padding:3px 8px;">3h</button>
            <button type="button" class="btn-secondary" onclick="window.setQuickOvertimeHours(4.0)" style="font-size:0.7rem; padding:3px 8px;">4h</button>
          </div>

          <div>
            <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">5. OPIS / PRZYCZYNA NADGODZIN:</label>
            <input type="text" id="ovtDescInput" placeholder="np. Awaria sieci po godzinach, wdrożenie produkcyjne SAN..." required style="width:100%; background:#18181b; border:1px solid #333; color:#fff; padding:8px 12px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
          </div>

          <div style="display:flex; justify-content:flex-end;">
            <button type="submit" class="btn-action" style="padding:8px 20px; font-size:0.8rem; font-weight:bold;">
              + Zapisz Nadgodziny
            </button>
          </div>
        </form>
      </div>

      <!-- 3. Historia i Tabela Wpisów (Na Samym Dole) -->
      <div style="background:#111; border:1px solid #27272a; border-radius:6px; padding:16px; margin-bottom:30px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px; border-bottom:1px solid #222; padding-bottom:10px;">
          <h3 style="color:var(--sw-gold); font-size:0.88rem; margin:0; text-transform:uppercase;">HISTORIA I WIDOK OGÓLNY WPISÓW</h3>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <label style="font-size:0.72rem; color:#aaa;">Filtruj miesiąc:</label>
            <select id="ovtMonthFilterSelect" onchange="window.handleOvertimeMonthFilter(this.value)" style="background:#18181b; border:1px solid #333; color:#fff; padding:4px 8px; border-radius:4px; font-size:0.75rem;">
              <option value="all">Wszystkie wpisy</option>
            </select>
            <button class="btn-secondary" onclick="window.copyOvertimeAsExcel()" style="font-size:0.72rem; padding:4px 10px;" title="Kopiuj dane w formacie TSV gotowym do wklejenia w Excel / Google Sheets">
              Kopiuj do Excela
            </button>
            <button class="btn-secondary" onclick="window.copyOvertimeAsMarkdown()" style="font-size:0.72rem; padding:4px 10px;" title="Kopiuj jako tabelę w formacie Markdown">
              Kopiuj Tabela Markdown
            </button>
            <button class="btn-secondary" onclick="window.copyOvertimeAsTextReport()" style="font-size:0.72rem; padding:4px 10px;" title="Kopiuj jako sformatowany raport tekstowy">
              Kopiuj Raport Tekstowy
            </button>
          </div>
        </div>

        <div id="overtimeListContainer">
          <div style="text-align:center; padding:20px; color:#888; font-size:0.8rem;">Pobieranie ewidencji nadgodzin...</div>
        </div>
      </div>
    </div>
  `;

  await loadOvertimeData();
}

window.handleOvertimeTimeChange = function() {
  const startEl = document.getElementById('ovtStartTimeSelect');
  const endEl = document.getElementById('ovtEndTimeSelect');
  const hoursEl = document.getElementById('ovtHoursInput');
  if (!startEl || !endEl || !hoursEl) return;

  const startVal = startEl.value;
  const endVal = endEl.value;
  if (!startVal || !endVal) return;

  const [sH, sM] = startVal.split(':').map(Number);
  const [eH, eM] = endVal.split(':').map(Number);

  let startMins = sH * 60 + sM;
  let endMins = eH * 60 + eM;

  if (endMins <= startMins) {
    endMins += 24 * 60;
  }

  const diffMins = endMins - startMins;
  const diffHours = Math.round((diffMins / 60) * 10) / 10;
  if (diffHours > 0) {
    hoursEl.value = String(diffHours);
  }
};

window.setQuickOvertimeHours = function(val) {
  const hoursEl = document.getElementById('ovtHoursInput');
  if (hoursEl) hoursEl.value = String(val);
};

window.loadOvertimeData = async function() {
  try {
    const res = await fetch('/api/overtime?t=' + Date.now());
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd pobierania danych nadgodzin');
    }

    overtimeData.entries = data.entries || [];
    overtimeData.stats = data.stats || { totalHours: 0, takenHours: 0, remainingHours: 0 };

    populateOvertimeMonthFilterSelect();
    renderOvertimeTableAndStats();
  } catch (err) {
    const container = document.getElementById('overtimeListContainer');
    if (container) {
      container.innerHTML = `
        <div style="background:#271010; border:1px solid #7f1d1d; color:#fca5a5; padding:14px; border-radius:4px; font-size:0.8rem;">
          Błąd pobierania ewidencji nadgodzin: ${escapeHtml(err.message)}
        </div>
      `;
    }
  }
};

function populateOvertimeMonthFilterSelect() {
  const select = document.getElementById('ovtMonthFilterSelect');
  if (!select) return;

  const monthsSet = new Set();
  for (const entry of overtimeData.entries) {
    if (entry.date && entry.date.length >= 7) {
      monthsSet.add(entry.date.slice(0, 7));
    }
  }

  const sortedMonths = Array.from(monthsSet).sort().reverse();
  let html = '<option value="all">Wszystkie wpisy</option>';
  for (const ym of sortedMonths) {
    html += `<option value="${escapeHtml(ym)}" ${overtimeFilterMonth === ym ? 'selected' : ''}>${escapeHtml(ym)}</option>`;
  }
  select.innerHTML = html;
  select.value = overtimeFilterMonth;
}

window.handleOvertimeMonthFilter = function(val) {
  overtimeFilterMonth = val;
  renderOvertimeTableAndStats();
};

function renderOvertimeTableAndStats() {
  const container = document.getElementById('overtimeListContainer');
  if (!container) return;

  const entries = overtimeData.entries || [];

  const filtered = entries.filter(e => {
    if (overtimeFilterMonth !== 'all' && e.date && !e.date.startsWith(overtimeFilterMonth)) {
      return false;
    }
    return true;
  });

  let totalHours = 0;
  let takenHours = 0;
  for (const e of filtered) {
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours) || 0;
    totalHours += h;
    if (e.isTaken) takenHours += h;
  }
  const remainingHours = totalHours - takenHours;

  const statTotal = document.getElementById('ovtStatTotal');
  const statTaken = document.getElementById('ovtStatTaken');
  const statRemaining = document.getElementById('ovtStatRemaining');

  if (statTotal) statTotal.textContent = (Math.round(totalHours * 100) / 100).toFixed(1) + ' h';
  if (statTaken) statTaken.textContent = (Math.round(takenHours * 100) / 100).toFixed(1) + ' h';
  if (statRemaining) statRemaining.textContent = (Math.round(remainingHours * 100) / 100).toFixed(1) + ' h';

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="background:#18181b; border:1px solid #27272a; padding:24px; text-align:center; color:#888; border-radius:4px; font-size:0.8rem;">
        Brak zarejestrowanych nadgodzin w wybranym okresie.
      </div>
    `;
    return;
  }

  let tableHtml = `
    <div style="overflow-x:auto;">
      <table style="width:100%; border-collapse:collapse; font-size:0.78rem; text-align:left;">
        <thead>
          <tr style="background:#18181b; border-bottom:1px solid #333; color:#a1a1aa; font-size:0.7rem; text-transform:uppercase;">
            <th style="padding:8px 10px; width:110px;">Data</th>
            <th style="padding:8px 10px; width:160px;">Godziny / Czas</th>
            <th style="padding:8px 10px;">Opis / Przyczyna Nadgodzin</th>
            <th style="padding:8px 10px; width:140px; text-align:center;">Odebrane</th>
            <th style="padding:8px 10px; width:90px; text-align:right;">Akcje</th>
          </tr>
        </thead>
        <tbody>
  `;

  for (const e of filtered) {
    const id = escapeHtml(e.id);
    const date = escapeHtml(e.date || '-');
    const hours = typeof e.hours === 'number' ? e.hours.toFixed(1) : parseFloat(e.hours || 0).toFixed(1);
    const startT = escapeHtml(e.startTime || '');
    const endT = escapeHtml(e.endTime || '');
    const timeDisplay = (startT && endT) ? `${startT} - ${endT} (${hours}h)` : `${hours}h`;
    const desc = escapeHtml(e.description || '-');
    const isTaken = Boolean(e.isTaken);

    const rowBg = isTaken ? 'background:#052e16; opacity:0.8;' : 'background:#111;';
    const statusText = isTaken
      ? '<span style="color:#86efac; font-weight:600; font-size:0.7rem;">ODEBRANE</span>'
      : '<span style="color:#aaa; font-size:0.7rem;">DO ODEBRANIA</span>';

    tableHtml += `
      <tr style="${rowBg} border-bottom:1px solid #222;">
        <td style="padding:10px; font-family:monospace; font-weight:bold; color:var(--sw-gold);">${date}</td>
        <td style="padding:10px; color:#fff; font-weight:600;">${timeDisplay}</td>
        <td style="padding:10px; color:#d4d4d8;">${desc}</td>
        <td style="padding:10px; text-align:center;">
          <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;">
            <input type="checkbox" ${isTaken ? 'checked' : ''} onchange="window.toggleOvertimeItem('${id}', this.checked)" style="cursor:pointer; width:15px; height:15px;">
            ${statusText}
          </label>
        </td>
        <td style="padding:10px; text-align:right;">
          <button class="btn-secondary" onclick="window.deleteOvertimeItem('${id}')" style="font-size:0.68rem; padding:3px 8px; border-color:#7f1d1d; color:#fca5a5;" title="Usuń wpis nadgodzin">
            Usuń
          </button>
        </td>
      </tr>
    `;
  }

  tableHtml += `
        </tbody>
      </table>
    </div>
  `;

  container.innerHTML = tableHtml;
}

window.submitOvertimeForm = async function(e) {
  if (e) e.preventDefault();
  const dateInput = document.getElementById('ovtDateInput');
  const startSelect = document.getElementById('ovtStartTimeSelect');
  const endSelect = document.getElementById('ovtEndTimeSelect');
  const hoursInput = document.getElementById('ovtHoursInput');
  const descInput = document.getElementById('ovtDescInput');

  if (!dateInput || !hoursInput || !descInput) return;

  const date = dateInput.value;
  const startTime = startSelect ? startSelect.value : '';
  const endTime = endSelect ? endSelect.value : '';
  const hours = parseFloat(hoursInput.value) || 0;
  const description = descInput.value.trim();

  if (hours <= 0) {
    alert('Podaj prawidłową ilość godzin (większą od 0).');
    return;
  }
  if (!description) {
    alert('Podaj opis lub przyczynę nadgodzin.');
    return;
  }

  try {
    const res = await fetch('/api/overtime', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, startTime, endTime, hours, description })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu nadgodzin');
    }

    overtimeData.entries = data.entries || [];
    overtimeData.stats = data.stats || { totalHours: 0, takenHours: 0, remainingHours: 0 };

    descInput.value = '';
    if (startSelect) startSelect.value = '';
    if (endSelect) endSelect.value = '';

    populateOvertimeMonthFilterSelect();
    renderOvertimeTableAndStats();
  } catch (err) {
    alert('Błąd dodawania nadgodzin: ' + err.message);
  }
};

window.toggleOvertimeItem = async function(id, isTaken) {
  try {
    const res = await fetch('/api/overtime-toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, isTaken })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd aktualizacji stanu');
    }

    overtimeData.entries = data.entries || [];
    overtimeData.stats = data.stats || { totalHours: 0, takenHours: 0, remainingHours: 0 };

    renderOvertimeTableAndStats();
  } catch (err) {
    alert('Błąd aktualizacji stanu nadgodzin: ' + err.message);
    await loadOvertimeData();
  }
};

window.deleteOvertimeItem = async function(id) {
  try {
    const res = await fetch('/api/overtime', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd usuwania wpisu');
    }

    overtimeData.entries = data.entries || [];
    overtimeData.stats = data.stats || { totalHours: 0, takenHours: 0, remainingHours: 0 };

    populateOvertimeMonthFilterSelect();
    renderOvertimeTableAndStats();
    showToast('Wpis nadgodzin został pomyślnie usunięty.', 'info');
  } catch (err) {
    showToast('Błąd usuwania wpisu nadgodzin: ' + err.message, 'error');
  }
};

function getFilteredOvertimeEntries() {
  const entries = overtimeData.entries || [];
  return entries.filter(e => {
    if (overtimeFilterMonth !== 'all' && e.date && !e.date.startsWith(overtimeFilterMonth)) {
      return false;
    }
    return true;
  });
}

window.copyOvertimeAsExcel = function() {
  const filtered = getFilteredOvertimeEntries();
  if (filtered.length === 0) {
    alert('Brak wpisów nadgodzin do skopiowania w wybranym okresie.');
    return;
  }

  let tsv = 'Data\tGodziny\tZakres czasu\tOpis / Przyczyna\tStatus\n';
  let totalH = 0;
  let takenH = 0;

  for (const e of filtered) {
    const d = e.date || '';
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours || 0);
    totalH += h;
    if (e.isTaken) takenH += h;

    const startT = e.startTime || '';
    const endT = e.endTime || '';
    const range = (startT && endT) ? `${startT} - ${endT}` : '-';
    const desc = (e.description || '').replace(/[\t\r\n]/g, ' ');
    const status = e.isTaken ? 'ODEBRANE' : 'DO ODEBRANIA';

    tsv += `${d}\t${h.toFixed(1)}\t${range}\t${desc}\t${status}\n`;
  }

  const remH = totalH - takenH;
  tsv += `PODSUMOWANIE\tSuma: ${totalH.toFixed(1)}h\tOdebrane: ${takenH.toFixed(1)}h\tPozostało: ${remH.toFixed(1)}h\t-\n`;

  navigator.clipboard.writeText(tsv).then(() => {
    alert('Tabela (format Excel / TSV) została skopiowana do schowka.');
  }).catch(err => {
    alert('Nie udało się skopiować tabeli: ' + err.message);
  });
};

window.copyOvertimeAsMarkdown = function() {
  const filtered = getFilteredOvertimeEntries();
  if (filtered.length === 0) {
    alert('Brak wpisów nadgodzin do skopiowania w wybranym okresie.');
    return;
  }

  let md = '| Data | Godziny | Zakres czasu | Opis / Przyczyna | Status |\n';
  md += '| --- | --- | --- | --- | --- |\n';
  let totalH = 0;
  let takenH = 0;

  for (const e of filtered) {
    const d = e.date || '';
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours || 0);
    totalH += h;
    if (e.isTaken) takenH += h;

    const startT = e.startTime || '';
    const endT = e.endTime || '';
    const range = (startT && endT) ? `${startT} - ${endT}` : '-';
    const desc = (e.description || '').replace(/\|/g, '\\|');
    const status = e.isTaken ? 'ODEBRANE' : 'DO ODEBRANIA';

    md += `| ${d} | ${h.toFixed(1)}h | ${range} | ${desc} | ${status} |\n`;
  }

  const remH = totalH - takenH;
  md += `\n**Podsumowanie:** Suma: **${totalH.toFixed(1)}h** | Odebrane: **${takenH.toFixed(1)}h** | Pozostało: **${remH.toFixed(1)}h**\n`;

  navigator.clipboard.writeText(md).then(() => {
    alert('Tabela w formacie Markdown została skopiowana do schowka.');
  }).catch(err => {
    alert('Nie udało się skopiować tabeli: ' + err.message);
  });
};

window.copyOvertimeAsTextReport = function() {
  const filtered = getFilteredOvertimeEntries();
  if (filtered.length === 0) {
    alert('Brak wpisów nadgodzin do skopiowania w wybranym okresie.');
    return;
  }

  const monthLabel = overtimeFilterMonth === 'all' ? 'Wszystkie okresy' : `Okres: ${overtimeFilterMonth}`;
  let txt = `RAPORT EWIDENCJI NADGODZIN (${monthLabel})\n`;
  txt += `Data wygenerowania: ${new Date().toISOString().split('T')[0]}\n`;
  txt += `==================================================\n\n`;

  let totalH = 0;
  let takenH = 0;

  for (const e of filtered) {
    const d = e.date || '';
    const h = typeof e.hours === 'number' ? e.hours : parseFloat(e.hours || 0);
    totalH += h;
    if (e.isTaken) takenH += h;

    const startT = e.startTime || '';
    const endT = e.endTime || '';
    const range = (startT && endT) ? ` (${startT} - ${endT})` : '';
    const desc = e.description || '-';
    const status = e.isTaken ? '[ODEBRANE]' : '[DO ODEBRANIA]';

    txt += `- ${d}: ${h.toFixed(1)}h${range} - ${desc} ${status}\n`;
  }

  const remH = totalH - takenH;
  txt += `\n--------------------------------------------------\n`;
  txt += `BILANS GODZIN:\n`;
  txt += `  * Łącznie wypracowane: ${totalH.toFixed(1)} h\n`;
  txt += `  * Odebrane / wolne:    ${takenH.toFixed(1)} h\n`;
  txt += `  * Pozostało netto:     ${remH.toFixed(1)} h\n`;

  navigator.clipboard.writeText(txt).then(() => {
    alert('Raport tekstowy został skopiowany do schowka.');
  }).catch(err => {
    alert('Nie udało się skopiować raportu: ' + err.message);
  });
};

// ================= ROZLICZANIE PROJEKTÓW MPK ================= //

let mpkState = {
  projects: [],
  entries: [],
  stats: {
    totalAllocatedHours: 0,
    totalLoggedHours: 0,
    totalReportedHours: 0,
    totalPendingHours: 0,
    projectStats: {}
  }
};
let isNewProjectFormOpen = false;
const mpkExpandedProjectIds = new Set();

async function renderMpkModule() {
  const contentArea = document.getElementById('articleContentArea');
  const breadcrumbArea = document.getElementById('breadcrumbArea');
  if (breadcrumbArea) breadcrumbArea.innerHTML = 'Pulpit &gt; Projekty MPK';
  if (!contentArea) return;

  contentArea.innerHTML = `
    <div class="mpk-wrapper" style="width:100%; line-height:1.5;">
      <!-- Pasek tytułowy modułu -->
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:14px; border-bottom:1px solid #27272a; padding-bottom:14px;">
        <div>
          <h2 style="color:var(--sw-gold); margin:0 0 6px 0; text-transform:uppercase; font-size:1.3rem; letter-spacing:0.5px;">ROZLICZANIE PROJEKTÓW MPK</h2>
          <p style="font-size:0.78rem; color:#aaa; margin:0;">
            Płaska ewidencja godzin w projektach z kontrolą limitów budżetowych i statusem zaraportowania do kalendarza pracy.
          </p>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <span id="mpkGlobalPendingBadge" class="mpk-badge-pending zero" style="height:28px; padding:0 12px; font-size:0.74rem;" title="Łączna suma wszystkich nieodznaczonych godzin we wszystkich projektach">
            Do wpisania: 0.0 h
          </span>
          <button type="button" class="btn-action" onclick="window.toggleNewMpkProjectForm()" style="font-size:0.75rem; padding:6px 14px;">
            + Nowy Projekt MPK
          </button>
          <button type="button" class="btn-secondary" onclick="window.toggleAllMpkProjects(true)" style="font-size:0.75rem; padding:6px 12px;">
            Rozwiń Wszystkie
          </button>
          <button type="button" class="btn-secondary" onclick="window.toggleAllMpkProjects(false)" style="font-size:0.75rem; padding:6px 12px;">
            Zwiń Wszystkie
          </button>
          <button type="button" class="btn-secondary" onclick="window.loadMpkData()" style="font-size:0.75rem; padding:6px 12px;">
            Odśwież
          </button>
        </div>
      </div>

      <!-- Formularz Nowego Projektu (zwijany/rozwijany) -->
      <div id="mpkNewProjectContainer" style="display:none; background:#18181b; border:1px solid #3f3f46; border-radius:6px; padding:16px; margin-bottom:20px;">
        <h3 style="color:var(--sw-gold); font-size:0.85rem; margin:0 0 12px 0; text-transform:uppercase;">Utwórz Nowy Projekt MPK</h3>
        <form onsubmit="window.submitNewMpkProject(event)" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; align-items:flex-end;">
          <div>
            <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">Nazwa Projektu:</label>
            <input type="text" id="mpkNewProjName" placeholder="np. Migracja Domeny Active Directory" required style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
          </div>
          <div>
            <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">Kod / Numer MPK (opcjonalnie):</label>
            <input type="text" id="mpkNewProjCode" placeholder="np. MPK-1042" style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
          </div>
          <div>
            <label style="display:block; font-size:0.72rem; color:#a1a1aa; margin-bottom:4px; font-weight:600;">Zakres / Pula Godzin (h):</label>
            <input type="number" id="mpkNewProjHours" step="0.5" min="0.5" max="10000" placeholder="np. 40.0" required style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:7px 10px; border-radius:4px; font-size:0.8rem; box-sizing:border-box;">
          </div>
          <div style="display:flex; gap:8px;">
            <button type="submit" class="btn-action" style="padding:7px 16px; font-size:0.78rem;">
              Zapisz Projekt
            </button>
            <button type="button" class="btn-secondary" onclick="window.toggleNewMpkProjectForm(false)" style="padding:7px 12px; font-size:0.78rem;">
              Anuluj
            </button>
          </div>
        </form>
      </div>

      <!-- 2. Lista Projektów jeden pod drugim (Widok Tabelaryczny Excel-like) -->
      <div id="mpkProjectsListContainer">
        <div style="text-align:center; padding:30px; color:#888; font-size:0.8rem;">Pobieranie projektów MPK...</div>
      </div>
    </div>
  `;

  await loadMpkData();
}

window.toggleNewMpkProjectForm = function(forceOpen) {
  const container = document.getElementById('mpkNewProjectContainer');
  if (!container) return;
  if (typeof forceOpen === 'boolean') {
    isNewProjectFormOpen = forceOpen;
  } else {
    isNewProjectFormOpen = (container.style.display === 'none');
  }
  container.style.display = isNewProjectFormOpen ? 'block' : 'none';
  if (isNewProjectFormOpen) {
    const nameInput = document.getElementById('mpkNewProjName');
    if (nameInput) nameInput.focus();
  }
};

window.loadMpkData = async function() {
  try {
    const res = await fetch('/api/mpk?t=' + Date.now());
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd pobierania projektów MPK');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || { totalAllocatedHours: 0, totalLoggedHours: 0, totalPendingHours: 0, projectStats: {} };

    renderMpkProjectsAndStats();
  } catch (err) {
    const container = document.getElementById('mpkProjectsListContainer');
    if (container) {
      container.innerHTML = `
        <div style="background:#271010; border:1px solid #7f1d1d; color:#fca5a5; padding:14px; border-radius:4px; font-size:0.8rem;">
          Błąd pobierania projektów MPK: ${escapeHtml(err.message)}
        </div>
      `;
    }
  }
};

function renderMpkProjectsAndStats() {
  const stats = mpkState.stats || {};
  const container = document.getElementById('mpkProjectsListContainer');
  if (!container) return;

  const globalPendingEl = document.getElementById('mpkGlobalPendingBadge');
  if (globalPendingEl) {
    const totalPending = (mpkState.entries || [])
      .filter(e => !e.isReported)
      .reduce((acc, e) => acc + (typeof e.hours === 'number' ? e.hours : parseFloat(e.hours) || 0), 0);
    globalPendingEl.innerHTML = `Do wpisania: <strong>${totalPending.toFixed(1)} h</strong>`;
    globalPendingEl.className = totalPending > 0 ? 'mpk-badge-pending' : 'mpk-badge-pending zero';
  }

  if (mpkState.projects.length === 0) {
    container.innerHTML = `
      <div style="background:#18181b; border:1px solid #27272a; padding:32px; text-align:center; color:#888; border-radius:6px; font-size:0.85rem;">
        Brak zdefiniowanych projektów MPK.<br>
        <button type="button" class="btn-action" onclick="window.toggleNewMpkProjectForm(true)" style="margin-top:12px; font-size:0.75rem; padding:6px 14px; background:#166534; border:1px solid #22c55e;">
          + Utwórz Pierwszy Projekt
        </button>
      </div>
    `;
    return;
  }

  const todayStr = new Date().toISOString().split('T')[0];
  let html = '';

  for (let i = 0; i < mpkState.projects.length; i++) {
    const proj = mpkState.projects[i];
    const pid = proj.id;
    const isFirst = (i === 0);
    const isLast = (i === mpkState.projects.length - 1);
    const pStats = (stats.projectStats && stats.projectStats[pid]) || {
      allocatedHours: proj.allocatedHours || 0,
      loggedHours: 0,
      reportedHours: 0,
      pendingHours: 0,
      remainingHours: proj.allocatedHours || 0,
      isExceeded: false,
      exceededHours: 0
    };

    const isExceeded = pStats.isExceeded;
    const projEntries = mpkState.entries.filter(e => e.projectId === pid);

    // Suma godzin oczekujących na przepisanie do kalendarza (status: DO WPISANIA)
    const pendingHours = projEntries
      .filter(e => !e.isReported)
      .reduce((acc, e) => acc + (typeof e.hours === 'number' ? e.hours : parseFloat(e.hours) || 0), 0);

    const pendingBadgeHtml = (pendingHours > 0)
      ? `<span class="mpk-badge-pending" title="Godziny oczekujące na wpisanie do kalendarza (status: DO WPISANIA)">Do wpisania: ${pendingHours.toFixed(1)} h</span>`
      : `<span class="mpk-badge-pending zero" title="Wszystkie zarejestrowane godziny zostały już zaraportowane w kalendarzu">Do wpisania: 0.0 h</span>`;

    // Nagłówek statusu pozostało / przekroczenie
    let balanceBadgeHtml = '';
    if (isExceeded) {
      balanceBadgeHtml = `
        <span class="mpk-badge-exceeded" title="Zalogowano więcej godzin niż zakładał budżet projektu">
          PRZEKROCZENIE: -${pStats.exceededHours.toFixed(1)} h (zalogowano: ${pStats.loggedHours.toFixed(1)}h / limit: ${pStats.allocatedHours.toFixed(1)}h)
        </span>
      `;
    } else {
      balanceBadgeHtml = `
        <span class="mpk-badge-ok" title="Dostępny budżet w projekcie">
          Pozostało: ${pStats.remainingHours.toFixed(1)} h / ${pStats.allocatedHours.toFixed(1)} h
        </span>
      `;
    }

    // Tabela wpisów projektu
    let entriesTableHtml = '';
    if (projEntries.length === 0) {
      entriesTableHtml = `
        <div style="padding:14px; text-align:center; color:#666; font-size:0.75rem; font-style:italic;">
          Brak zarejestrowanych godzin w tym projekcie. Dodaj pierwszy wpis powyżej.
        </div>
      `;
    } else {
      let rowsHtml = '';
      for (const e of projEntries) {
        const eid = escapeHtml(e.id);
        const date = escapeHtml(e.date || '-');
        const hours = typeof e.hours === 'number' ? e.hours.toFixed(1) : parseFloat(e.hours || 0).toFixed(1);
        const desc = escapeHtml(e.description || '-');
        const isReported = Boolean(e.isReported);

        const rowBg = isReported ? 'background:#052e16; opacity:0.85;' : 'background:#111;';
        const statusBtn = isReported
          ? `<button type="button" class="btn-mpk-status reported" onclick="window.toggleMpkEntry('${eid}', false)" title="Zaraportowano w kalendarzu. Kliknij, aby cofnąć.">ZARAPORTOWANE</button>`
          : `<button type="button" class="btn-mpk-status pending" onclick="window.toggleMpkEntry('${eid}', true)" title="Wpis oczekuje na przepisanie do kalendarza w pracy. Kliknij, aby odznaczyć jako zaraportowane.">DO WPISANIA</button>`;

        rowsHtml += `
          <tr style="${rowBg} border-bottom:1px solid #222;">
            <td style="padding:7px 10px; font-weight:600; color:#e4e4e7; font-family:monospace;">${date}</td>
            <td style="padding:7px 10px; font-weight:700; color:var(--sw-gold); font-family:monospace;">${hours} h</td>
            <td style="padding:7px 10px; color:#d4d4d8;">${desc}</td>
            <td style="padding:7px 10px; text-align:center;">${statusBtn}</td>
            <td style="padding:7px 10px; text-align:right; white-space:nowrap;">
              <button type="button" class="btn-secondary" onclick="window.editMpkEntry('${eid}')" style="font-size:0.68rem; padding:2px 7px; margin-right:4px;" title="Edytuj ten wpis">Edytuj</button>
              <button type="button" class="btn-danger" onclick="window.deleteMpkEntry('${eid}')" style="font-size:0.68rem; padding:2px 7px;" title="Usuń ten wpis">Usuń</button>
            </td>
          </tr>
        `;
      }

      entriesTableHtml = `
        <div style="overflow-x:auto;">
          <table style="width:100%; border-collapse:collapse; font-size:0.78rem; text-align:left;">
            <thead>
              <tr style="background:#18181b; border-bottom:1px solid #333; color:#a1a1aa; font-size:0.7rem; text-transform:uppercase;">
                <th style="padding:7px 10px; width:110px;">Data</th>
                <th style="padding:7px 10px; width:90px;">Godziny</th>
                <th style="padding:7px 10px;">Opis Zrealizowanego Zadania</th>
                <th style="padding:7px 10px; width:140px; text-align:center;">W Kalendarzu</th>
                <th style="padding:7px 10px; width:110px; text-align:right;">Akcje</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      `;
    }

    const isExpanded = mpkExpandedProjectIds.has(pid);

    html += `
      <div class="mpk-project-card" style="background:#111; border:1px solid #27272a; border-radius:6px; margin-bottom:14px; overflow:hidden;">
        <!-- Pasek Nagłówkowy Projektu (Zwijanie / Rozwijanie) -->
        <div class="mpk-project-header" onclick="window.toggleMpkProjectDetails('${pid}')" style="background:#18181b; padding:10px 16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; cursor:pointer; user-select:none;">
          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
            <span id="mpkCollapseInd_${pid}" style="font-size:0.7rem; color:var(--sw-gold); font-weight:700; font-family:monospace; background:#27272a; border:1px solid #3f3f46; padding:2px 7px; border-radius:3px;">${isExpanded ? '[-] ZWIŃ' : '[+] ROZWIŃ'}</span>
            ${proj.code ? `<span style="background:#27272a; border:1px solid var(--sw-gold); color:var(--sw-gold); font-size:0.68rem; font-weight:700; padding:2px 6px; border-radius:3px; font-family:monospace;">${escapeHtml(proj.code)}</span>` : ''}
            <span style="font-size:0.92rem; font-weight:700; color:#ffffff;">${escapeHtml(proj.name)}</span>
          </div>
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;" onclick="event.stopPropagation()">
            ${balanceBadgeHtml}
            ${pendingBadgeHtml}
            <button type="button" class="btn-secondary" onclick="window.moveMpkProject('${pid}', -1)" style="font-size:0.7rem; padding:3px 8px;" title="Przesuń projekt w górę" ${isFirst ? 'disabled style="opacity:0.35; cursor:not-allowed;"' : ''}>GÓRA</button>
            <button type="button" class="btn-secondary" onclick="window.moveMpkProject('${pid}', 1)" style="font-size:0.7rem; padding:3px 8px;" title="Przesuń projekt w dół" ${isLast ? 'disabled style="opacity:0.35; cursor:not-allowed;"' : ''}>DÓŁ</button>
            <button type="button" class="btn-secondary" onclick="window.toggleEditMpkProject('${pid}')" style="font-size:0.7rem; padding:3px 10px;" title="Edytuj nazwę, kod lub pulę godzin projektu">
              Edytuj Projekt
            </button>
            <button type="button" class="btn-danger" onclick="window.deleteMpkProject('${pid}', '${escapeHtml(proj.name)}')" style="font-size:0.7rem; padding:3px 10px;" title="Usuń ten projekt i wszystkie jego wpisy">
              Usuń Projekt
            </button>
          </div>
        </div>

        <!-- Ciało Projektu (domyślnie zwinięte: widoczny tylko górny pasek) -->
        <div id="mpkProjectBody_${pid}" style="display:${isExpanded ? 'block' : 'none'}; border-top:1px solid #222;">
          <!-- Formularz Edycji Projektu (zwijany/rozwijany) -->
          <div id="mpkEditPanel_${pid}" style="display:none; background:#18181b; border-bottom:1px solid #3f3f46; padding:12px 16px;">
            <form onsubmit="window.saveEditMpkProject(event, '${pid}')" style="display:flex; align-items:flex-end; gap:10px; flex-wrap:wrap;">
              <div style="flex:2; min-width:180px;">
                <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:3px; font-weight:600;">Nazwa Projektu:</label>
                <input type="text" id="mpkEditName_${pid}" value="${escapeHtml(proj.name)}" required style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:6px 8px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              </div>
              <div style="width:130px;">
                <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:3px; font-weight:600;">Kod / MPK:</label>
                <input type="text" id="mpkEditCode_${pid}" value="${escapeHtml(proj.code || '')}" placeholder="np. MPK-101" style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:6px 8px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              </div>
              <div style="width:120px;">
                <label style="display:block; font-size:0.7rem; color:#a1a1aa; margin-bottom:3px; font-weight:600;">Pula Godzin (h):</label>
                <input type="number" id="mpkEditHours_${pid}" value="${proj.allocatedHours}" step="0.5" min="0.5" max="10000" required style="width:100%; background:#111; border:1px solid #333; color:#fff; padding:6px 8px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              </div>
              <div style="display:flex; gap:6px;">
                <button type="submit" class="btn-action" style="padding:6px 14px; font-size:0.75rem;">
                  Zapisz Zmiany
                </button>
                <button type="button" class="btn-secondary" onclick="window.toggleEditMpkProject('${pid}', false)" style="padding:6px 10px; font-size:0.75rem;">
                  Anuluj
                </button>
              </div>
            </form>
          </div>

          <!-- Szybki wiersz dodawania godzin (Inline Excel-like) -->
          <div style="background:#141416; border-bottom:1px solid #222; padding:10px 16px;">
            <form onsubmit="window.submitMpkEntry(event, '${pid}')" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <input type="date" id="mpkDate_${pid}" value="${todayStr}" required style="height:28px; background:#111; border:1px solid #333; color:#fff; padding:0 8px; border-radius:4px; font-size:0.75rem; width:130px; box-sizing:border-box;">
              <input type="number" id="mpkHours_${pid}" step="0.5" min="0.5" max="24" placeholder="h (np. 2)" required style="height:28px; background:#111; border:1px solid #333; color:#fff; padding:0 8px; border-radius:4px; font-size:0.75rem; width:80px; box-sizing:border-box;">
              <div style="display:flex; gap:4px;">
                <button type="button" class="btn-secondary" onclick="window.setMpkHoursField('${pid}', 1.0)" style="font-size:0.7rem; padding:3px 8px;">+1h</button>
                <button type="button" class="btn-secondary" onclick="window.setMpkHoursField('${pid}', 2.0)" style="font-size:0.7rem; padding:3px 8px;">+2h</button>
                <button type="button" class="btn-secondary" onclick="window.setMpkHoursField('${pid}', 4.0)" style="font-size:0.7rem; padding:3px 8px;">+4h</button>
                <button type="button" class="btn-secondary" onclick="window.setMpkHoursField('${pid}', 8.0)" style="font-size:0.7rem; padding:3px 8px;">+8h</button>
              </div>
              <input type="text" id="mpkDesc_${pid}" placeholder="Opis zrealizowanego zadania..." required style="height:28px; flex:1; min-width:180px; background:#111; border:1px solid #333; color:#fff; padding:0 8px; border-radius:4px; font-size:0.75rem; box-sizing:border-box;">
              <button type="submit" class="btn-action" style="padding:5px 14px; font-size:0.75rem;">
                + Dodaj Wpis
              </button>
            </form>
          </div>

          <!-- Tabela Wpisów Projektu -->
          ${entriesTableHtml}
        </div>
      </div>
    `;
  }

  container.innerHTML = html;
}

window.setMpkHoursField = function(pid, hours) {
  const el = document.getElementById(`mpkHours_${pid}`);
  if (el) el.value = hours;
};

window.submitNewMpkProject = async function(event) {
  if (event) event.preventDefault();
  const nameEl = document.getElementById('mpkNewProjName');
  const codeEl = document.getElementById('mpkNewProjCode');
  const hoursEl = document.getElementById('mpkNewProjHours');
  if (!nameEl || !hoursEl) return;

  const name = nameEl.value.trim();
  const code = codeEl ? codeEl.value.trim() : '';
  const allocatedHours = parseFloat(hoursEl.value) || 0;

  if (!name) {
    alert('Wprowadź nazwę projektu.');
    return;
  }
  if (allocatedHours <= 0) {
    alert('Pula godzin musi być większa od zera.');
    return;
  }

  try {
    const res = await fetch('/api/mpk/project', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ name, code, allocatedHours })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd tworzenia projektu');
    }

    nameEl.value = '';
    if (codeEl) codeEl.value = '';
    hoursEl.value = '';
    window.toggleNewMpkProjectForm(false);

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    renderMpkProjectsAndStats();
  } catch (err) {
    alert('Nie udało się utworzyć projektu: ' + err.message);
  }
};

window.deleteMpkProject = async function(pid, pName) {
  try {
    const res = await fetch('/api/mpk/project', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: pid })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd usuwania projektu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    renderMpkProjectsAndStats();
    showToast(`Projekt "${pName}" został pomyślnie usunięty.`, 'info');
  } catch (err) {
    showToast('Nie udało się usunąć projektu: ' + err.message, 'error');
  }
};

window.submitMpkEntry = async function(event, pid) {
  if (event) event.preventDefault();
  const dateEl = document.getElementById(`mpkDate_${pid}`);
  const hoursEl = document.getElementById(`mpkHours_${pid}`);
  const descEl = document.getElementById(`mpkDesc_${pid}`);
  if (!dateEl || !hoursEl || !descEl) return;

  const date = dateEl.value;
  const hours = parseFloat(hoursEl.value) || 0;
  const description = descEl.value.trim();

  if (hours <= 0) {
    showToast('Ilość godzin musi być większa od zera.', 'warning');
    return;
  }
  if (!description) {
    showToast('Wprowadź opis wykonanego zadania.', 'warning');
    return;
  }

  try {
    const res = await fetch('/api/mpk/entry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ projectId: pid, date, hours, description })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd dodawania wpisu');
    }

    hoursEl.value = '';
    descEl.value = '';

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    mpkExpandedProjectIds.add(pid);
    renderMpkProjectsAndStats();
    showToast('Pomyślnie dodano godziny do projektu.', 'success');
  } catch (err) {
    showToast('Nie udało się dodać wpisu: ' + err.message, 'error');
  }
};

window.deleteMpkEntry = async function(eid) {
  const targetEntry = (mpkState.entries || []).find(e => e.id === eid);
  const targetPid = targetEntry ? targetEntry.projectId : null;

  try {
    const res = await fetch('/api/mpk/entry', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: eid })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd usuwania wpisu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    if (targetPid) mpkExpandedProjectIds.add(targetPid);
    renderMpkProjectsAndStats();
    showToast('Wpis godzin został pomyślnie usunięty.', 'info');
  } catch (err) {
    showToast('Nie udało się usunąć wpisu: ' + err.message, 'error');
  }
};

window.toggleMpkEntry = async function(eid, isReported) {
  const targetEntry = (mpkState.entries || []).find(e => e.id === eid);
  const targetPid = targetEntry ? targetEntry.projectId : null;

  try {
    const res = await fetch('/api/mpk/toggle', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: eid, isReported })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd aktualizacji statusu wpisu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    if (targetPid) mpkExpandedProjectIds.add(targetPid);
    renderMpkProjectsAndStats();
  } catch (err) {
    alert('Nie udało się zmienić statusu: ' + err.message);
  }
};

window.toggleMpkProjectDetails = function(pid, event) {
  if (event) event.stopPropagation();
  const body = document.getElementById(`mpkProjectBody_${pid}`);
  const ind = document.getElementById(`mpkCollapseInd_${pid}`);
  if (!body) return;
  const isCurrentlyHidden = (body.style.display === 'none');
  body.style.display = isCurrentlyHidden ? 'block' : 'none';
  if (ind) {
    ind.textContent = isCurrentlyHidden ? '[-] ZWIŃ' : '[+] ROZWIŃ';
  }
  if (isCurrentlyHidden) {
    mpkExpandedProjectIds.add(pid);
  } else {
    mpkExpandedProjectIds.delete(pid);
  }
};

window.toggleAllMpkProjects = function(expand) {
  for (const proj of mpkState.projects) {
    const pid = proj.id;
    const body = document.getElementById(`mpkProjectBody_${pid}`);
    const ind = document.getElementById(`mpkCollapseInd_${pid}`);
    if (body) {
      body.style.display = expand ? 'block' : 'none';
    }
    if (ind) {
      ind.textContent = expand ? '[-] ZWIŃ' : '[+] ROZWIŃ';
    }
    if (expand) {
      mpkExpandedProjectIds.add(pid);
    } else {
      mpkExpandedProjectIds.delete(pid);
    }
  }
};

window.toggleEditMpkProject = function(pid, forceOpen) {
  const panel = document.getElementById(`mpkEditPanel_${pid}`);
  const body = document.getElementById(`mpkProjectBody_${pid}`);
  const ind = document.getElementById(`mpkCollapseInd_${pid}`);
  if (!panel) return;
  const isVisible = (typeof forceOpen === 'boolean') ? forceOpen : (panel.style.display === 'none');
  panel.style.display = isVisible ? 'block' : 'none';
  if (isVisible) {
    if (body) body.style.display = 'block';
    if (ind) ind.textContent = '[-] ZWIŃ';
    mpkExpandedProjectIds.add(pid);
    const input = document.getElementById(`mpkEditName_${pid}`);
    if (input) input.focus();
  }
};

window.saveEditMpkProject = async function(event, pid) {
  if (event) event.preventDefault();
  const nameEl = document.getElementById(`mpkEditName_${pid}`);
  const codeEl = document.getElementById(`mpkEditCode_${pid}`);
  const hoursEl = document.getElementById(`mpkEditHours_${pid}`);
  if (!nameEl || !hoursEl) return;

  const name = nameEl.value.trim();
  const code = codeEl ? codeEl.value.trim() : '';
  const allocatedHours = parseFloat(hoursEl.value) || 0;

  if (!name) {
    alert('Nazwa projektu jest wymagana.');
    return;
  }
  if (allocatedHours <= 0) {
    alert('Pula godzin musi być większa od zera.');
    return;
  }

  try {
    const res = await fetch('/api/mpk/project', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: pid, name, code, allocatedHours })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu projektu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    renderMpkProjectsAndStats();
  } catch (err) {
    alert('Nie udało się zapisać zmian w projekcie: ' + err.message);
  }
};

window.editMpkEntry = async function(eid) {
  const entry = (mpkState.entries || []).find(e => e.id === eid);
  if (!entry) return;

  const newDate = prompt('Data wpisu (RRRR-MM-DD):', entry.date || '');
  if (newDate === null) return;
  const newHoursStr = prompt('Ilość godzin (h):', entry.hours);
  if (newHoursStr === null) return;
  const newHours = parseFloat(newHoursStr);
  if (isNaN(newHours) || newHours <= 0) {
    alert('Ilość godzin musi być większa od zera.');
    return;
  }
  const newDesc = prompt('Opis zrealizowanego zadania:', entry.description || '');
  if (newDesc === null) return;
  if (!newDesc.trim()) {
    alert('Opis zadania jest wymagany.');
    return;
  }

  try {
    const res = await fetch('/api/mpk/entry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ id: eid, projectId: entry.projectId, date: newDate.trim(), hours: newHours, description: newDesc.trim() })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu wpisu');
    }

    mpkState.projects = data.projects || [];
    mpkState.entries = data.entries || [];
    mpkState.stats = data.stats || {};
    renderMpkProjectsAndStats();
  } catch (err) {
    alert('Nie udało się zapisać zmian wpisu: ' + err.message);
  }
};

window.moveMpkProject = async function(pid, direction) {
  if (!mpkState || !Array.isArray(mpkState.projects) || mpkState.projects.length <= 1) return;
  const currentIndex = mpkState.projects.findIndex(p => p.id === pid);
  if (currentIndex === -1) return;

  const targetIndex = currentIndex + direction;
  if (targetIndex < 0 || targetIndex >= mpkState.projects.length) return;

  const temp = mpkState.projects[currentIndex];
  mpkState.projects[currentIndex] = mpkState.projects[targetIndex];
  mpkState.projects[targetIndex] = temp;

  renderMpkProjectsAndStats();

  try {
    const res = await fetch('/api/mpk/reorder', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(typeof getStoredToken === 'function' && getStoredToken() ? { 'Authorization': 'Bearer ' + getStoredToken() } : {})
      },
      body: JSON.stringify({ projectIds: mpkState.projects.map(p => p.id) })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Błąd zapisu kolejności projektów');
    }
  } catch (err) {
    console.error('[MPK Reorder Error]', err);
    await loadMpkData();
  }
};

window.renderMpkModule = renderMpkModule;

