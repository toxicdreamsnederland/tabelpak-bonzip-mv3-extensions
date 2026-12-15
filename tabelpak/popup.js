let scannedTables = [];
let batchRows = [];
let batchPages = 0;

function extractTablesInTab() {
  const tables = [...document.querySelectorAll('table')];
  return tables.map((tbl, idx) => {
    const rows = [...tbl.querySelectorAll('tr')].map(tr =>
      [...tr.querySelectorAll('th,td')].map(c => c.innerText.replace(/\s+/g, ' ').trim())
    ).filter(r => r.some(x => x !== ''));
    return { idx, rowCount: rows.length, colCount: rows[0]?.length || 0, preview: (rows[0] || []).slice(0, 3).join(' | '), rows };
  }).filter(t => t.rowCount >= 2);
}

function toCsv(rows) {
  return rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

function toXls(rows) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = rows.map(r => `<Row>${r.map(c => {
    const num = Number(String(c).replace(/[€$£,\s]/g, ''));
    const isNum = c !== '' && /^-?[€$£\s]*\d+(?:[.,]\d+)?$/.test(c) && Number.isFinite(num);
    return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${isNum ? num : esc(c)}</Data></Cell>`;
  }).join('')}</Row>`).join('');
  return `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Tabelpak"><Table>${body}</Table></Worksheet></Workbook>`;
}

function dl(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.getElementById('btnScan').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractTablesInTab });
  scannedTables = result || [];
  const sel = document.getElementById('tblSel');
  if (!scannedTables.length) {
    document.getElementById('info').textContent = 'No HTML tables with >=2 rows found on this tab.';
    return;
  }
  sel.innerHTML = scannedTables.map((t, i) => `<option value="${i}">Table #${i + 1} (${t.rowCount} rows × ${t.colCount} cols) — ${t.preview.slice(0, 32)}</option>`).join('');
  sel.style.display = 'block';
  ['btnAppend', 'btnCsv', 'btnXls'].forEach(id => document.getElementById(id).style.display = 'block');
  document.getElementById('info').textContent = `Found ${scannedTables.length} table(s). Ready for instant local export.`;
};

function currentRows() {
  const idx = Number(document.getElementById('tblSel').value || 0);
  const cur = scannedTables[idx]?.rows || [];
  return batchRows.length ? batchRows : cur;
}

document.getElementById('btnAppend').onclick = () => {
  if (batchPages >= 20) { document.getElementById('info').textContent = 'Reached 20-page session cap.'; return; }
  const idx = Number(document.getElementById('tblSel').value || 0);
  const cur = scannedTables[idx]?.rows || [];
  if (!cur.length) return;
  if (!batchRows.length) batchRows = [...cur];
  else batchRows.push(...cur.slice(1));
  batchPages++;
  document.getElementById('info').textContent = `Batch now holds ${batchRows.length} rows across ${batchPages} page(s). Navigate to next page & click Scan -> Append.`;
};

document.getElementById('btnCsv').onclick = () => dl(toCsv(currentRows()), 'tabelpak_export.csv', 'text/csv;charset=utf-8');
document.getElementById('btnXls').onclick = () => dl(toXls(currentRows()), 'tabelpak_export.xls', 'application/vnd.ms-excel');
