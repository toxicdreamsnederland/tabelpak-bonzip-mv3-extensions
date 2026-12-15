// Bonzip MV3 — Zero-OAuth Local PDF Collector & Pure-JS Store-Mode ZIP Packer
// Centralized selectors for easy maintenance if Gmail/Outlook DOM updates.
const SELECTORS = {
  attachmentLinks: 'a[href*=".pdf"], a[download$=".pdf"], span[download_url*=".pdf"], a[href*="attid="]'
};

let foundPdfs = [];

function detectPdfsInTab(selStr) {
  const seen = new Set();
  const out = [];
  const today = new Date().toISOString().slice(0, 10);
  document.querySelectorAll(selStr).forEach((el) => {
    const dlAttr = el.getAttribute('download_url') || '';
    let url = el.href || '';
    let name = el.getAttribute('download') || el.textContent.trim() || 'invoice.pdf';
    if (dlAttr && dlAttr.includes(':http')) {
      const parts = dlAttr.split(':');
      name = parts[1] || name;
      url = parts.slice(2).join(':');
    }
    if (!url || seen.has(url)) return;
    seen.add(url);
    const cleanName = `${today}_${name.replace(/[^a-zA-Z0-9._-]+/g, '_')}`.replace(/(?<!\.pdf)$/i, '.pdf');
    out.push({ url, name: cleanName });
  });
  return out.slice(0, 40);
}

// Pure-JS CRC32 + PKZIP builder (0 external libraries)
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[i] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function makeZip(entries) {
  const enc = new TextEncoder(), loc = [], cen = []; let off = 0;
  for (const e of entries) {
    const nm = enc.encode(e.name), dt = e.bytes, crc = crc32(dt);
    const lh = new Uint8Array(30 + nm.length), lhv = new DataView(lh.buffer);
    lhv.setUint32(0, 0x04034b50, true); lhv.setUint16(4, 20, true); lhv.setUint16(6, 0x0800, true);
    lhv.setUint32(14, crc, true); lhv.setUint32(18, dt.length, true); lhv.setUint32(22, dt.length, true);
    lhv.setUint16(26, nm.length, true); lh.set(nm, 30);
    const ch = new Uint8Array(46 + nm.length), chv = new DataView(ch.buffer);
    chv.setUint32(0, 0x02014b50, true); chv.setUint16(4, 20, true); chv.setUint16(6, 20, true); chv.setUint16(8, 0x0800, true);
    chv.setUint32(16, crc, true); chv.setUint32(20, dt.length, true); chv.setUint32(24, dt.length, true);
    chv.setUint16(28, nm.length, true); chv.setUint32(42, off, true); ch.set(nm, 46);
    loc.push(lh, dt); cen.push(ch); off += lh.length + dt.length;
  }
  const cs = cen.reduce((a, b) => a + b.length, 0), eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cs, true); ev.setUint32(16, off, true);
  const out = new Uint8Array(off + cs + 22); let p = 0;
  for (const part of [...loc, ...cen, eocd]) { out.set(part, p); p += part.length; }
  return out;
}

document.getElementById('btnScan').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: detectPdfsInTab, args: [SELECTORS.attachmentLinks] });
  foundPdfs = result || [];
  const box = document.getElementById('list');
  if (!foundPdfs.length) { box.textContent = 'No PDF attachment links detected in this open tab.'; return; }
  box.innerHTML = foundPdfs.map((p, i) => `<div><label><input type="checkbox" checked data-i="${i}"/> ${p.name}</label></div>`).join('');
  document.getElementById('btnZip').style.display = 'block';
};

document.getElementById('btnZip').onclick = async () => {
  const chosen = [...document.querySelectorAll('#list input:checked')].map(cb => foundPdfs[Number(cb.dataset.i)]);
  const entries = [];
  for (const item of chosen) {
    try {
      const r = await fetch(item.url, { credentials: 'include' });
      if (r.ok) entries.push({ name: item.name, bytes: new Uint8Array(await r.arrayBuffer()) });
    } catch {}
  }
  if (!entries.length) return;
  const zip = makeZip(entries);
  const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
  const a = document.createElement('a'); a.href = url; a.download = `Bonzip_Invoices_${entries.length}.zip`; a.click();
};
