// Crea un file Excel (.xlsx) senza librerie esterne.
// Un file .xlsx è una cartella compressa (zip) con alcuni file di testo XML dentro:
// qui si scrivono quei file e si mettono in uno zip "senza compressione" (più semplice, sempre valido).
// Uso: scaricaExcel('elenco.xlsx', 'Campanelli', ['Cognome', 'Nome'], [['Rossi', 'Mario']], tipi)
// tipi (facoltativo): per ogni colonna 'testo', 'numero' o 'data' (le date arrivano come 2026-12-13).

const enc = new TextEncoder();

// I caratteri speciali dell'XML e i caratteri di controllo (non ammessi) vanno tolti o sostituiti
function xml(testo) {
  return String(testo)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Nome della colonna di Excel: 0 -> A, 25 -> Z, 26 -> AA
function lettera(n) {
  let s = '';
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// 2026-12-13 -> numero di giorni dal 30/12/1899, come Excel conta le date
function numeroData(iso) {
  const [a, m, g] = iso.split('-').map(Number);
  return Math.round((Date.UTC(a, m - 1, g) - Date.UTC(1899, 11, 30)) / 86400000);
}

function cella(rif, valore, tipo, intestazione) {
  if (valore === null || valore === undefined || valore === '') return '';
  if (intestazione) return `<c r="${rif}" s="1" t="inlineStr"><is><t xml:space="preserve">${xml(valore)}</t></is></c>`;
  if (tipo === 'data' && /^\d{4}-\d{2}-\d{2}$/.test(valore)) return `<c r="${rif}" s="2"><v>${numeroData(valore)}</v></c>`;
  if (tipo === 'numero' && Number.isFinite(Number(valore))) return `<c r="${rif}"><v>${Number(valore)}</v></c>`;
  return `<c r="${rif}" t="inlineStr"><is><t xml:space="preserve">${xml(valore)}</t></is></c>`;
}

function foglio(intestazioni, righe, tipi) {
  // larghezza delle colonne secondo il testo più lungo (al massimo 50 caratteri)
  const larghezze = intestazioni.map((h, i) => {
    let max = String(h).length;
    for (const r of righe.slice(0, 500)) max = Math.max(max, String(r[i] ?? '').length);
    return Math.min(50, Math.max(8, max + 2));
  });
  const colonne = larghezze.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const tutte = [intestazioni, ...righe];
  const dati = tutte.map((r, n) => `<row r="${n + 1}">${r.map((v, i) => cella(lettera(i) + (n + 1), v, tipi?.[i], n === 0)).join('')}</row>`).join('');
  const ultima = lettera(Math.max(0, intestazioni.length - 1)) + tutte.length;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    // prima riga sempre visibile scorrendo
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols>${colonne}</cols><sheetData>${dati}</sheetData>`
    // filtri di Excel sulla prima riga
    + `<autoFilter ref="A1:${ultima}"/>`
    + '</worksheet>';
}

function fileDelPacchetto(nomeFoglio, intestazioni, righe, tipi) {
  const nome = xml(nomeFoglio.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Elenco');
  return [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + '</Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '</Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + `<sheets><sheet name="${nome}" sheetId="1" r:id="rId1"/></sheets>`
      + `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${nome.replace(/'/g, "''")}'!$A$1:$${lettera(Math.max(0, intestazioni.length - 1))}$${righe.length + 1}</definedName></definedNames>`
      + '</workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
      + '</Relationships>'],
    // stili: 0 normale, 1 intestazione in grassetto con sfondo grigio, 2 data (gg/mm/aaaa)
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>'
      + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
      + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
      + '<fill><patternFill patternType="solid"><fgColor rgb="FFE8EEEA"/><bgColor indexed="64"/></patternFill></fill></fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
      + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
      + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
      + '</styleSheet>'],
    ['xl/worksheets/sheet1.xml', foglio(intestazioni, righe, tipi)],
  ];
}

// ---------- Zip senza compressione ----------

let tabellaCrc = null;
function crc32(byte) {
  if (!tabellaCrc) {
    tabellaCrc = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      tabellaCrc[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < byte.length; i++) c = tabellaCrc[(c ^ byte[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function zip(file) {
  const parti = [];
  const centrale = [];
  let posizione = 0;
  // data e ora fisse nel formato del vecchio DOS (1/1/2020): non servono
  const ora = 0;
  const data = ((2020 - 1980) << 9) | (1 << 5) | 1;
  for (const [nome, testo] of file) {
    const n = enc.encode(nome);
    const d = enc.encode(testo);
    const crc = crc32(d);
    const locale = new DataView(new ArrayBuffer(30));
    locale.setUint32(0, 0x04034b50, true);
    locale.setUint16(4, 20, true);
    locale.setUint16(6, 0x0800, true);   // nomi in UTF-8
    locale.setUint16(8, 0, true);        // nessuna compressione
    locale.setUint16(10, ora, true);
    locale.setUint16(12, data, true);
    locale.setUint32(14, crc, true);
    locale.setUint32(18, d.length, true);
    locale.setUint32(22, d.length, true);
    locale.setUint16(26, n.length, true);
    locale.setUint16(28, 0, true);
    parti.push(new Uint8Array(locale.buffer), n, d);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, ora, true);
    c.setUint16(14, data, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, d.length, true);
    c.setUint32(24, d.length, true);
    c.setUint16(28, n.length, true);
    c.setUint32(42, posizione, true);
    centrale.push(new Uint8Array(c.buffer), n);
    posizione += 30 + n.length + d.length;
  }
  const lunghezzaCentrale = centrale.reduce((s, x) => s + x.length, 0);
  const fine = new DataView(new ArrayBuffer(22));
  fine.setUint32(0, 0x06054b50, true);
  fine.setUint16(8, file.length, true);
  fine.setUint16(10, file.length, true);
  fine.setUint32(12, lunghezzaCentrale, true);
  fine.setUint32(16, posizione, true);
  return new Blob([...parti, ...centrale, new Uint8Array(fine.buffer)],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function creaExcel(nomeFoglio, intestazioni, righe, tipi) {
  return zip(fileDelPacchetto(nomeFoglio, intestazioni, righe, tipi));
}

// Crea il file e lo fa scaricare dal browser
export function scaricaExcel(nomeFile, nomeFoglio, intestazioni, righe, tipi) {
  const blob = creaExcel(nomeFoglio, intestazioni, righe, tipi);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeFile;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
