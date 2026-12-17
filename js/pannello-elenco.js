// Pannello "Elenco" (specifica, sezione 9), da Impostazioni (ingranaggio).
// Tutti i dati visibili in tabella: campanelli, citofoni oppure un tipo di layer.
// Ricerca per parole o numeri, filtri (comune, sottozona, micro zona, via, stato, date),
// scelta delle colonne, stampa in PDF ed Excel. Toccando una riga si va al punto sulla mappa.
// Si vede quello che si vede sulla mappa (anche le zone altrui in lettura);
// si esporta solo quello delle proprie sottozone (l'host tutto).
// Tutto con elementi DOM e textContent: nessun testo degli utenti inserito come HTML.

import { crea, messaggio, testoErrore } from './aiuti.js';
import { tutteLeRighe } from './database.js';
import { laMappa } from './mappa.js';
import { apriCitofono, chiudiScheda } from './scheda-citofono.js';
import { apriPunto } from './scheda-punto.js';
import { chiudiContatti } from './pannello-contatti.js';
import { chiudiZone } from './pannello-zone.js';
import { chiudiGestione } from './gestione.js';
import { sceltePossibili, nomeDiCosa, colonneDi, preparaRighe, testoCella, statiPossibili } from './elenco-colonne.js';
import { stampaPdf, esportaExcel } from './elenco-esporta.js';

const CHIAVE_COLONNE = 'mappa-zona:colonne-elenco';
const PER_PAGINA = 300;

let pannello = null;
let sonoHost = false;
let cosa = 'campanelli';
let righe = [];            // righe lette (tutte quelle visibili)
let ricerca = '';
let filtri = nuoviFiltri();
let ordine = { k: null, su: true };
let mostrate = PER_PAGINA;
let filtriAperti = false;
let colonneAperte = false;
let letturaN = 0;          // per scartare risposte arrivate tardi
let scorrimento = 0;       // posizione nella tabella, per tornare dove si era
let riprendi = false;      // riaprendo l'elenco si torna alla posizione di prima

function nuoviFiltri() {
  return { comune: '', sottozona: '', microzona: '', via: '', stato: '', campoData: '', dal: '', al: '', senzaData: false };
}

export function attivaElenco(profilo) {
  sonoHost = profilo.ruolo === 'host';
  pannello = crea('section', { className: 'pannello-elenco', hidden: true, 'aria-label': 'Elenco' });
  document.querySelector('.area-mappa').append(pannello);
}

export async function apriElenco() {
  chiudiScheda();
  chiudiContatti();
  chiudiZone();
  chiudiGestione();
  pannello.hidden = false;
  riprendi = true;
  await leggi();
}

export function chiudiElenco() {
  if (!pannello || pannello.hidden) return;
  scorrimento = pannello.querySelector('.scorri-tabella')?.scrollTop || 0;
  pannello.hidden = true;
}

// ---------- Lettura ----------

async function leggi() {
  const n = ++letturaN;
  if (!pannello.firstChild || pannello.dataset.cosa !== cosa) {
    pannello.replaceChildren(testata(), crea('p', { className: 'scheda-carico', textContent: 'Carico…' }));
  }
  const { data, error } = await tutteLeRighe('elenco_dati', { cosa });
  if (n !== letturaN) return;
  if (error) {
    pannello.replaceChildren(testata(), crea('p', { className: 'scheda-carico', textContent: testoErrore(error).replace('Non salvato', 'Elenco non letto') }));
    return;
  }
  righe = preparaRighe(cosa, data || []);
  pannello.dataset.cosa = cosa;
  disegna();
}

// ---------- Colonne scelte (ricordate su questo dispositivo) ----------

function colonneScelte() {
  const tutte = colonneDi(cosa);
  let salvate = null;
  try { salvate = JSON.parse(localStorage.getItem(CHIAVE_COLONNE))?.[cosa]; } catch { /* niente */ }
  const chiavi = Array.isArray(salvate) ? salvate : tutte.filter((c) => c.base).map((c) => c.k);
  return tutte.filter((c) => chiavi.includes(c.k));
}

function salvaColonne(chiavi) {
  let tutte = {};
  try { tutte = JSON.parse(localStorage.getItem(CHIAVE_COLONNE)) || {}; } catch { /* niente */ }
  tutte[cosa] = chiavi;
  localStorage.setItem(CHIAVE_COLONNE, JSON.stringify(tutte));
}

// ---------- Filtri e ricerca ----------

// minuscole e senza accenti, per cercare "perche" e trovare "perché"
const semplice = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const soloCifre = (t) => String(t).replace(/\D/g, '');

function colonnaStato() {
  return colonneDi(cosa).find((c) => c.k === 'stato');
}

function righeFiltrate() {
  const f = filtri;
  const parole = semplice(ricerca).split(/\s+/).filter(Boolean);
  const out = righe.filter((r) => {
    if (f.comune && r.comuneId !== f.comune) return false;
    if (f.sottozona && r.sottozonaId !== f.sottozona) return false;
    if (f.microzona === '-' ? r.microzonaId : (f.microzona && r.microzonaId !== f.microzona)) return false;
    if (f.via && r.v.via !== f.via) return false;
    if (f.stato && r.v.stato !== f.stato) return false;
    if (f.campoData) {
      const d = r.v[f.campoData] || '';
      if (f.senzaData) { if (d) return false; } else {
        if ((f.dal || f.al) && !d) return false;
        if (f.dal && d < f.dal) return false;
        if (f.al && d > f.al) return false;
      }
    }
    if (parole.length) {
      // ogni parola deve comparire in un campo qualsiasi (anche nelle colonne non mostrate);
      // i numeri si cercano anche senza spazi (es. un cellulare scritto "333 12 34")
      const testo = semplice(Object.values(r.v).join(' | '));
      const cifre = soloCifre(Object.values(r.v).join('|'));
      for (const p of parole) {
        if (testo.includes(p)) continue;
        if (/^\d+$/.test(p) && cifre.includes(p)) continue;
        return false;
      }
    }
    return true;
  });
  // ordine scelto toccando un'intestazione; a parità (e all'inizio) comune, via, civico, cognome, nome
  const chiavi = [ordine.k, 'comune', 'via', 'civico', 'cognome', 'nome'].filter((k, i, a) => k && a.indexOf(k) === i);
  const tipi = Object.fromEntries(colonneDi(cosa).map((c) => [c.k, c.tipo]));
  out.sort((a, b) => {
    for (const k of chiavi) {
      if (!(k in a.v)) continue;
      const verso = k === ordine.k && !ordine.su ? -1 : 1;
      const x = a.v[k], y = b.v[k];
      if (x === y) continue;
      if (x === '') return 1;    // vuoti sempre in fondo
      if (y === '') return -1;
      const d = tipi[k] === 'numero' ? Number(x) - Number(y)
        : String(x).localeCompare(String(y), 'it', { numeric: true, sensitivity: 'base' });
      if (d) return d * verso;
    }
    return 0;
  });
  return out;
}

// Valori distinti per un menu a tendina: [[valore, etichetta]] in ordine alfabetico
function opzioni(elenco, valore, etichetta) {
  const m = new Map();
  for (const r of elenco) {
    const v = valore(r);
    if (v) m.set(v, etichetta(r));
  }
  return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'it', { numeric: true }));
}

// Descrizione dei filtri attivi, per il PDF e per il riepilogo
function descriviFiltri() {
  const f = filtri;
  const parti = [];
  const trova = (k) => righe.find(k);
  if (f.comune) parti.push(trova((r) => r.comuneId === f.comune)?.v.comune);
  if (f.sottozona) parti.push(`sottozona ${trova((r) => r.sottozonaId === f.sottozona)?.v.sottozona}`);
  if (f.microzona === '-') parti.push('senza micro zona');
  else if (f.microzona) parti.push(`micro zona ${trova((r) => r.microzonaId === f.microzona)?.v.microzona}`);
  if (f.via) parti.push(f.via);
  if (f.stato) parti.push(f.stato);
  if (f.campoData) {
    const nome = colonneDi(cosa).find((c) => c.k === f.campoData)?.nome.toLowerCase();
    if (f.senzaData) parti.push(`${nome}: non inserita`);
    else if (f.dal || f.al) parti.push(`${nome}${f.dal ? ` dal ${testoCella(f.dal, 'data')}` : ''}${f.al ? ` al ${testoCella(f.al, 'data')}` : ''}`);
  }
  if (ricerca.trim()) parti.push(`ricerca "${ricerca.trim()}"`);
  return parti.filter(Boolean).join(', ');
}

// ---------- Disegno ----------

function testata() {
  const chiudi = crea('button', { type: 'button', className: 'chiudi', textContent: '×', 'aria-label': 'Chiudi l\'elenco' });
  chiudi.addEventListener('click', chiudiElenco);
  const scelta = crea('select', { className: 'scelta-cosa', 'aria-label': 'Cosa elencare' },
    sceltePossibili().map(([k, nome]) => crea('option', { value: k, textContent: nome, selected: k === cosa })));
  scelta.addEventListener('change', () => {
    cosa = scelta.value;
    filtri = nuoviFiltri();
    ordine = { k: null, su: true };
    mostrate = PER_PAGINA;
    scorrimento = 0;
    leggi();
  });
  return crea('div', { className: 'scheda-testa testa-elenco' }, [crea('h2', { textContent: 'Elenco' }), scelta, chiudi]);
}

function disegna() {
  const vecchia = pannello.querySelector('.scorri-tabella');
  const conservaScorrimento = riprendi ? scorrimento : (vecchia?.scrollTop || 0);
  riprendi = false;
  const filtrate = righeFiltrate();
  const colonne = colonneScelte();

  // ricerca
  const campoRicerca = crea('input', {
    type: 'search', className: 'ricerca-elenco', value: ricerca, placeholder: 'Cerca nomi, vie, numeri…', 'aria-label': 'Cerca',
  });
  let attesa;
  campoRicerca.addEventListener('input', () => {
    clearTimeout(attesa);
    attesa = setTimeout(() => { ricerca = campoRicerca.value; mostrate = PER_PAGINA; aggiornaTabella(); }, 250);
  });

  const quanti = crea('span', { className: 'conteggio-elenco' });
  const pdf = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Stampa PDF' });
  const excel = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Excel' });
  pdf.addEventListener('click', () => esporta('pdf'));
  excel.addEventListener('click', () => esporta('excel'));

  const corpo = crea('div', { className: 'corpo-elenco' }, [
    crea('div', { className: 'riga-ricerca' }, [campoRicerca]),
    pannelloFiltri(),
    pannelloColonne(colonne),
    crea('div', { className: 'riga-azioni-elenco' }, [quanti, pdf, excel]),
  ]);
  const scorri = crea('div', { className: 'scorri-tabella' });
  pannello.replaceChildren(testata(), corpo, scorri);

  function aggiornaTabella() {
    const lista = righeFiltrate();
    quanti.textContent = `${lista.length} ${lista.length === 1 ? 'riga' : 'righe'}`;
    scorri.replaceChildren(tabella(lista, colonne));
  }
  quanti.textContent = `${filtrate.length} ${filtrate.length === 1 ? 'riga' : 'righe'}`;
  scorri.append(tabella(filtrate, colonne));
  scorri.scrollTop = conservaScorrimento;
}

function tabella(lista, colonne) {
  if (!colonne.length) return crea('p', { className: 'nota vuoto-elenco', textContent: 'Nessuna colonna scelta: aprile da "Colonne".' });
  if (!lista.length) return crea('p', { className: 'nota vuoto-elenco', textContent: righe.length ? 'Nessuna riga con questi filtri.' : 'Nessun dato da mostrare.' });
  const intestazione = crea('tr', {}, colonne.map((c) => {
    const freccia = ordine.k === c.k ? (ordine.su ? ' ▲' : ' ▼') : '';
    const b = crea('button', { type: 'button', className: 'ordina', textContent: c.nome + freccia, title: 'Ordina per questa colonna' });
    b.addEventListener('click', () => {
      ordine = ordine.k === c.k ? { k: c.k, su: !ordine.su } : { k: c.k, su: c.tipo !== 'data' };
      disegna();
    });
    return crea('th', { 'aria-sort': ordine.k === c.k ? (ordine.su ? 'ascending' : 'descending') : null }, [b]);
  }));
  const corpo = crea('tbody', {}, lista.slice(0, mostrate).map((r) => {
    const tr = crea('tr', { className: r.esportabile || sonoHost ? '' : 'altrui', tabIndex: 0 },
      colonne.map((c) => crea('td', { textContent: testoCella(r.v[c.k], c.tipo), className: c.tipo === 'numero' ? 'num' : '' })));
    tr.addEventListener('click', () => vaiAlPunto(r));
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') vaiAlPunto(r); });
    return tr;
  }));
  const parti = [crea('table', { className: 'tabella-elenco' }, [crea('thead', {}, [intestazione]), corpo])];
  if (lista.length > mostrate) {
    const altre = crea('button', { type: 'button', className: 'pulsante piccolo altre-righe',
      textContent: `Mostra altre ${Math.min(PER_PAGINA, lista.length - mostrate)} (ne restano ${lista.length - mostrate})` });
    altre.addEventListener('click', () => { mostrate += PER_PAGINA; disegna(); });
    parti.push(altre);
  }
  if (!sonoHost && lista.some((r) => !r.esportabile)) {
    parti.push(crea('p', { className: 'nota nota-elenco', textContent: 'Le righe in grigio sono di zone di altri colleghi: si vedono ma non si esportano.' }));
  }
  return crea('div', {}, parti);
}

function selezione(etichetta, valore, scelte, cambia, primaVoce = 'Tutti') {
  const s = crea('select', { 'aria-label': etichetta }, [
    crea('option', { value: '', textContent: primaVoce }),
    ...scelte.map(([v, nome]) => crea('option', { value: v, textContent: nome, selected: v === valore })),
  ]);
  s.addEventListener('change', () => { cambia(s.value); mostrate = PER_PAGINA; disegna(); });
  return crea('label', { className: 'filtro' }, [crea('span', { textContent: etichetta }), s]);
}

function pannelloFiltri() {
  const f = filtri;
  // i menu si restringono secondo i filtri già scelti (comune -> sottozona -> micro zona -> via)
  const nelComune = righe.filter((r) => !f.comune || r.comuneId === f.comune);
  const nellaSottozona = nelComune.filter((r) => !f.sottozona || r.sottozonaId === f.sottozona);
  const nellaMicro = nellaSottozona.filter((r) => !f.microzona || (f.microzona === '-' ? !r.microzonaId : r.microzonaId === f.microzona));
  // le micro zone delle sottozone altrui non hanno nome (non si leggono): non si propongono
  const microzone = opzioni(nellaSottozona, (r) => (r.v.microzona ? r.microzonaId : ''), (r) => r.v.microzona);
  if (nellaSottozona.some((r) => !r.microzonaId)) microzone.push(['-', 'Senza micro zona']);
  const date = colonneDi(cosa).filter((c) => c.tipo === 'data');
  const contenuto = [
    selezione('Comune', f.comune, opzioni(righe, (r) => r.comuneId, (r) => r.v.comune || 'senza comune'),
      (v) => { f.comune = v; f.sottozona = ''; f.microzona = ''; f.via = ''; }),
    selezione('Sottozona', f.sottozona, opzioni(nelComune, (r) => r.sottozonaId, (r) => `${r.v.sottozona}${f.comune ? '' : ` (${r.v.comune})`}`),
      (v) => { f.sottozona = v; f.microzona = ''; f.via = ''; }),
    selezione('Micro zona', f.microzona, microzone, (v) => { f.microzona = v; f.via = ''; }),
    selezione('Via', f.via, opzioni(nellaMicro, (r) => r.v.via, (r) => r.v.via), (v) => { f.via = v; }, 'Tutte'),
  ];
  if (colonnaStato()) {
    const stati = [...new Set([...statiPossibili(cosa), ...righe.map((r) => r.v.stato).filter(Boolean)])];
    contenuto.push(selezione('Stato', f.stato, stati.map((s) => [s, s]), (v) => { f.stato = v; }));
  }
  // date: si sceglie quale data, poi dal ... al ..., oppure "vuota"
  const campoData = selezione('Data', f.campoData, date.map((c) => [c.k, c.nome]), (v) => { f.campoData = v; if (!v) { f.dal = ''; f.al = ''; f.senzaData = false; } }, 'Nessuna');
  contenuto.push(campoData);
  if (f.campoData) {
    const dal = crea('input', { type: 'date', value: f.dal, disabled: f.senzaData, 'aria-label': 'Dal' });
    const al = crea('input', { type: 'date', value: f.al, disabled: f.senzaData, 'aria-label': 'Al' });
    const vuota = crea('input', { type: 'checkbox', checked: f.senzaData });
    dal.addEventListener('change', () => { f.dal = dal.value; disegna(); });
    al.addEventListener('change', () => { f.al = al.value; disegna(); });
    vuota.addEventListener('change', () => { f.senzaData = vuota.checked; disegna(); });
    contenuto.push(crea('div', { className: 'riga-date filtro-date' }, [
      crea('label', { className: 'filtro' }, [crea('span', { textContent: 'Dal' }), dal]),
      crea('label', { className: 'filtro' }, [crea('span', { textContent: 'Al' }), al]),
      crea('label', { className: 'spunta-vuota' }, [vuota, crea('span', { textContent: 'Data non inserita' })]),
    ]));
  }
  const attivi = descriviFiltri();
  const azzera = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Togli i filtri' });
  azzera.addEventListener('click', () => { filtri = nuoviFiltri(); ricerca = ''; mostrate = PER_PAGINA; disegna(); });
  if (attivi) contenuto.push(azzera);
  const box = crea('details', { className: 'blocco-elenco', open: filtriAperti }, [
    crea('summary', { textContent: attivi ? `Filtri: ${attivi}` : 'Filtri' }),
    crea('div', { className: 'griglia-filtri' }, contenuto),
  ]);
  box.addEventListener('toggle', () => { filtriAperti = box.open; });
  return box;
}

function pannelloColonne(scelte) {
  const tutte = colonneDi(cosa);
  const chiavi = new Set(scelte.map((c) => c.k));
  const caselle = tutte.map((c) => {
    const i = crea('input', { type: 'checkbox', checked: chiavi.has(c.k) });
    i.addEventListener('change', () => {
      if (i.checked) chiavi.add(c.k); else chiavi.delete(c.k);
      // si tiene l'ordine dell'elenco completo
      salvaColonne(tutte.filter((x) => chiavi.has(x.k)).map((x) => x.k));
      disegna();
    });
    return crea('label', { className: 'scelta-colonna' }, [i, crea('span', { textContent: c.nome })]);
  });
  const base = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Colonne di partenza' });
  base.addEventListener('click', () => { salvaColonne(tutte.filter((c) => c.base).map((c) => c.k)); disegna(); });
  const box = crea('details', { className: 'blocco-elenco', open: colonneAperte }, [
    crea('summary', { textContent: `Colonne (${scelte.length} di ${tutte.length})` }),
    crea('div', { className: 'griglia-colonne' }, caselle),
    base,
  ]);
  box.addEventListener('toggle', () => { colonneAperte = box.open; });
  return box;
}

// ---------- Esportazione ----------

function esporta(come) {
  const colonne = colonneScelte();
  if (!colonne.length) { messaggio('Scegli almeno una colonna'); return; }
  const lista = righeFiltrate();
  // i colleghi esportano solo le righe delle proprie sottozone
  const mie = sonoHost ? lista : lista.filter((r) => r.esportabile);
  const escluse = lista.length - mie.length;
  if (!mie.length) {
    messaggio(escluse ? 'Nessuna riga delle tue zone da esportare: le altre righe sono di altri colleghi.' : 'Nessuna riga da esportare', 4000);
    return;
  }
  if (escluse) messaggio(`Esportate ${mie.length} righe delle tue zone; ${escluse} di altri colleghi escluse.`, 4500);
  const titolo = `Elenco ${nomeDiCosa(cosa).toLowerCase()}`;
  if (come === 'pdf') {
    stampaPdf({ titolo, descrizione: descriviFiltri() || 'tutti', colonne, righe: mie });
  } else {
    esportaExcel({ cosa, nomeFoglio: nomeDiCosa(cosa), colonne, righe: mie });
  }
}

// ---------- Vai al punto ----------

function vaiAlPunto(r) {
  chiudiElenco();
  if (r.lon != null && r.lat != null) {
    const vista = laMappa().getView();
    vista.animate({ center: ol.proj.fromLonLat([r.lon, r.lat], vista.getProjection()), zoom: Math.max(vista.getZoom() || 0, 18), duration: 400 });
  }
  if (cosa === 'campanelli' || cosa === 'citofoni') apriCitofono(r.citofono);
  else apriPunto(r.id);
}
