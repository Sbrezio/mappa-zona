// Colonne dell'Elenco (specifica, sezione 9): per campanelli, citofoni e ogni tipo di layer.
// Ogni colonna: { k: chiave, nome: etichetta, tipo: 'testo' | 'data' | 'numero', base: mostrata all'inizio }.
// Le righe arrivano dal database (funzione elenco_dati) e qui diventano valori semplici, uguali
// per la tabella sullo schermo, per la stampa in PDF e per il file Excel.

import { TIPI, CAMPI, SCELTE } from './tipi.js';
import { STATI } from './scheda-citofono.js';
import { nomeComune } from './mappa.js';
import { sottozoneLette } from './sottozone-mappa.js';
import { microzoneLette } from './microzone-mappa.js';
import { nomeAutore } from './aiuti.js';

// Colonne della posizione, in comune a tutti
const POSIZIONE = [
  { k: 'via', nome: 'Via', base: true },
  { k: 'civico', nome: 'Civico', base: true },
  { k: 'comune', nome: 'Comune', base: true },
  { k: 'sottozona', nome: 'Sottozona' },
  { k: 'microzona', nome: 'Micro zona' },
  { k: 'collega', nome: 'Collega della sottozona' },
];

const CATASTO = [
  { k: 'foglio', nome: 'F.C.T.' },
  { k: 'foglio_fabbricati', nome: 'F.C.F.' },
  { k: 'particella', nome: 'Particella' },
];

const AGGIORNAMENTO = [
  { k: 'ultimo_aggiornamento', nome: 'Ultimo aggiornamento' },
  { k: 'data_aggiornamento', nome: 'Data ultimo aggiornamento', tipo: 'data' },
  { k: 'autore_aggiornamento', nome: 'Autore ultimo aggiornamento' },
];

const DATE_SCHEDA = [
  { k: 'creato_il', nome: 'Creato il', tipo: 'data' },
  { k: 'modificato_il', nome: 'Ultima modifica', tipo: 'data' },
];

const COLONNE_CAMPANELLI = [
  { k: 'cognome', nome: 'Cognome', base: true },
  { k: 'nome', nome: 'Nome', base: true },
  { k: 'telefono', nome: 'Cellulare', base: true },
  { k: 'telefono2', nome: 'Secondo cellulare' },
  ...POSIZIONE,
  { k: 'stato', nome: 'Stato', base: true },
  { k: 'subalterno', nome: 'Subalterno' },
  { k: 'comproprietari', nome: 'Comproprietari' },
  { k: 'ultimo_contatto', nome: 'Ultimo contatto', tipo: 'data', base: true },
  ...AGGIORNAMENTO,
  { k: 'layer', nome: 'Layer' },
  { k: 'amministratore', nome: 'Amministratore' },
  { k: 'note', nome: 'Note del citofono' },
  ...CATASTO,
  ...DATE_SCHEDA,
];

const COLONNE_CITOFONI = [
  ...POSIZIONE,
  { k: 'campanelli', nome: 'Campanelli', tipo: 'numero', base: true },
  { k: 'ultimo_contatto', nome: 'Ultimo contatto', tipo: 'data', base: true },
  { k: 'amministratore', nome: 'Amministratore', base: true },
  { k: 'note', nome: 'Note' },
  ...CATASTO,
  ...DATE_SCHEDA,
];

function colonneLayer(tipo) {
  // campi propri del tipo, nell'ordine della scheda; i primi due si mostrano all'inizio
  const propri = (CAMPI[tipo] || []).map(([k, nome, genere], i) => ({
    k, nome, tipo: genere === 'data' ? 'data' : 'testo', base: i < 2,
  }));
  return [
    { k: 'cognome', nome: 'Cognome', base: true },
    { k: 'nome', nome: 'Nome', base: true },
    { k: 'telefono', nome: 'Cellulare', base: true },
    ...POSIZIONE,
    ...propri,
    { k: 'da_ricontattare', nome: 'Da ricontattare il', tipo: 'data', base: true },
    { k: 'ultimo_contatto', nome: 'Ultimo contatto', tipo: 'data', base: true },
    ...AGGIORNAMENTO,
    { k: 'collegato', nome: 'Collegato a campanello' },
    { k: 'creato_da', nome: 'Creato da' },
    ...DATE_SCHEDA,
  ];
}

// Cosa si può elencare: [chiave, nome]
export function sceltePossibili() {
  return [['campanelli', 'Campanelli'], ['citofoni', 'Citofoni'],
    ...Object.entries(TIPI).map(([k, t]) => [k, t.plurale])];
}

export function nomeDiCosa(cosa) {
  return sceltePossibili().find(([k]) => k === cosa)?.[1] || cosa;
}

export function colonneDi(cosa) {
  const elenco = cosa === 'campanelli' ? COLONNE_CAMPANELLI : cosa === 'citofoni' ? COLONNE_CITOFONI : colonneLayer(cosa);
  return elenco.map((c) => ({ tipo: 'testo', ...c }));
}

// Righe del database -> righe dell'Elenco:
// { id, citofono, lon, lat, esportabile, comuneId, sottozonaId, microzonaId, v: { chiave: valore } }
export function preparaRighe(cosa, righeDb) {
  const sottozone = new Map(sottozoneLette().map((s) => [s.id, s]));
  const microzone = new Map(microzoneLette().map((m) => [m.id, m]));
  const colonne = colonneDi(cosa);
  return righeDb.map((r) => {
    const d = r.dati || {};
    const s = sottozone.get(r.sottozona_id);
    const v = {};
    for (const c of colonne) v[c.k] = d[c.k] ?? '';
    v.comune = nomeComune(r.comune_id) || s?.comune || '';
    v.sottozona = s?.nome || '';
    v.microzona = microzone.get(r.microzona_id)?.nome || '';
    v.collega = s ? (s.assegnata || 'non assegnata') : '';
    if ('layer' in v) v.layer = (d.layer || []).map((t) => TIPI[t]?.nome || t).join(', ');
    if ('collegato' in v) v.collegato = d.collegato ? 'sì' : 'no';
    if ('autore_aggiornamento' in v && d.autore_aggiornamento) v.autore_aggiornamento = nomeAutore(d.autore_aggiornamento);
    for (const c of colonne) if (v[c.k] === null || v[c.k] === undefined) v[c.k] = '';
    return {
      id: r.id, citofono: r.citofono_id, lon: r.lon, lat: r.lat, esportabile: r.esportabile,
      comuneId: r.comune_id, sottozonaId: r.sottozona_id, microzonaId: r.microzona_id, v,
    };
  });
}

// Stati che si possono scegliere nel filtro "Stato" (anche se nessuna riga li ha ancora)
export function statiPossibili(cosa) {
  if (cosa === 'campanelli') return STATI;
  if (cosa === 'notizia') return SCELTE.stato;
  return [];
}

// Valore da mostrare: le date in formato italiano
export function testoCella(valore, tipo) {
  if (valore === '' || valore === null || valore === undefined) return '';
  if (tipo === 'data' && /^\d{4}-\d{2}-\d{2}/.test(valore)) return `${valore.slice(8, 10)}/${valore.slice(5, 7)}/${valore.slice(0, 4)}`;
  return String(valore);
}
