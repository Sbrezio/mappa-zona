// Puntini dei layer sulla mappa.
// - Puntino singolo: un pallino del colore del tipo, dove è stato messo.
// - Layer collegati ai campanelli: per ogni citofono e ogni tipo UN solo pallino accanto al citofono,
//   con il numero dei campanelli di quel tipo (es. verde "3" = 3 numeri di telefono nel condominio).
//   Ogni tipo ha la sua direzione attorno al citofono; il pallino si può spostare a mano.
// Quali tipi si vedono si sceglie nel pannello Layer (scelta salvata sul dispositivo).

import { laMappa } from './mappa.js';
import { messaggio, testoErrore } from './aiuti.js';
import { TIPI, ELENCO_TIPI, testoScuro, angoloTipo } from './tipi.js';
import * as dati from './punti.js';
import { spostaElemento } from './modo-mappa.js';
import { apriPunto, apriGruppo, campiIniziali } from './scheda-punto.js';

const ol = window.ol;
const CHIAVE_NASCOSTI = 'mappa-zona:layer-nascosti';
// distanza in pixel del puntino di gruppo dal citofono (da vicino e da lontano)
const DISTANZA_VICINO = 28;
const DISTANZA_LONTANO = 11;

let strato;
let sorgente;
let elenco = [];
let selezionato = null;   // id della feature evidenziata (scheda aperta)
const nascosti = new Set(leggiNascosti());

function leggiNascosti() {
  try { return JSON.parse(localStorage.getItem(CHIAVE_NASCOSTI)) || []; } catch { return []; }
}

// ---------- Stile ----------

const stili = {};
function stile(f, risoluzione) {
  const tipo = f.get('tipo');
  if (nascosti.has(tipo) || !TIPI[tipo]) return null;
  const vicino = risoluzione < 1.2;
  const gruppo = f.get('gruppo');
  const sel = f.getId() === selezionato;
  const spostato = f.get('spostato');
  const testo = gruppo && vicino ? String(f.get('n')) : '';
  const chiave = `${tipo}|${gruppo}|${vicino}|${sel}|${spostato}|${testo}`;
  if (!stili[chiave]) {
    const colore = TIPI[tipo].colore;
    const raggio = vicino ? 9 : 5;
    // pallino di gruppo non spostato: disegnato accanto al citofono, nella direzione del suo tipo
    let dx = 0;
    let dy = 0;
    if (gruppo && !spostato) {
      const distanza = vicino ? DISTANZA_VICINO : DISTANZA_LONTANO;
      dx = Math.sin(angoloTipo(tipo)) * distanza;
      dy = Math.cos(angoloTipo(tipo)) * distanza;
    }
    stili[chiave] = new ol.style.Style({
      image: new ol.style.Circle({
        radius: raggio,
        displacement: [dx, dy],
        fill: new ol.style.Fill({ color: colore }),
        stroke: new ol.style.Stroke({ color: sel ? '#1d7a46' : '#ffffff', width: sel ? 4 : 2 }),
      }),
      text: testo ? new ol.style.Text({
        text: testo,
        offsetX: dx,
        offsetY: -dy,
        font: '700 11px system-ui, sans-serif',
        fill: new ol.style.Fill({ color: testoScuro(colore) ? '#111111' : '#ffffff' }),
      }) : undefined,
      zIndex: sel ? 30 : (gruppo ? 22 : 21),
    });
  }
  return stili[chiave];
}

// ---------- Avvio e lettura ----------

export function attivaPunti() {
  sorgente = new ol.source.Vector();
  strato = new ol.layer.Vector({ source: sorgente, style: stile, zIndex: 25 });
  laMappa().addLayer(strato);
}

export async function ricaricaPunti() {
  const { data, error } = await dati.caricaPuntiMappa();
  if (error) { messaggio('Non riesco a leggere i layer dal database', 5000); return; }
  elenco = data;
  const proiezione = laMappa().getView().getProjection();
  sorgente.clear();
  sorgente.addFeatures(data.map((p) => {
    const spostato = !p.gruppo || p.lon !== null;
    const lonlat = p.gruppo && !spostato ? [p.clon, p.clat] : [p.lon, p.lat];
    const f = new ol.Feature({
      geometry: new ol.geom.Point(ol.proj.fromLonLat(lonlat, proiezione)),
      tipo: p.tipo, gruppo: p.gruppo, n: p.n, spostato, rif: p.id,
    });
    f.setId(p.gruppo ? `g:${p.id}:${p.tipo}` : `p:${p.id}`);
    return f;
  }));
}

// Puntini singoli letti (id, lon, lat): servono a leggere in anticipo le loro schede
export function puntiSingoli() {
  return elenco.filter((p) => !p.gruppo);
}

// Numero di layer per tipo (per il pannello Layer)
export function conteggi() {
  const n = Object.fromEntries(ELENCO_TIPI.map((t) => [t, 0]));
  for (const p of elenco) if (n[p.tipo] !== undefined) n[p.tipo] += p.n;
  return n;
}

export function tipoVisibile(tipo) {
  return !nascosti.has(tipo);
}

export function mostraTipi(visibili) {
  nascosti.clear();
  for (const t of ELENCO_TIPI) if (!visibili.includes(t)) nascosti.add(t);
  try { localStorage.setItem(CHIAVE_NASCOSTI, JSON.stringify([...nascosti])); } catch { /* niente */ }
  strato?.changed();
}

export function puntoAlPixel(pixel) {
  return laMappa().forEachFeatureAtPixel(pixel, (f) => f, { hitTolerance: 6, layerFilter: (l) => l === strato }) || null;
}

export function apriDaMappa(f) {
  if (f.get('gruppo')) apriGruppo(f.get('rif'), f.get('tipo'));
  else apriPunto(f.get('rif'));
}

// Evidenzia il puntino della scheda aperta: (idPunto) per un singolo, (idCitofono, tipo) per un gruppo
export function evidenziaPunto(id, tipo) {
  selezionato = !id ? null : tipo ? `g:${id}:${tipo}` : `p:${id}`;
  strato?.changed();
}

// Coordinate (della mappa) di un puntino singolo, per mostrarlo
export function coordinataPunto(id) {
  return sorgente?.getFeatureById(`p:${id}`)?.getGeometry().getCoordinates() ?? null;
}

// ---------- Aggiungere un puntino singolo ----------

export async function aggiungiPuntoQui(tipo, coordinata) {
  const [lon, lat] = ol.proj.toLonLat(coordinata, laMappa().getView().getProjection());
  const { data, error } = await dati.creaPuntoSingolo(tipo, lon, lat, campiIniziali(tipo));
  if (error) {
    messaggio(error.code === '42501' || String(error.message).includes('row-level security')
      ? 'Qui non puoi aggiungere puntini: la zona non è tua.'
      : testoErrore(error), 5000);
    return;
  }
  if (nascosti.has(tipo)) mostraTipi(ELENCO_TIPI.filter((t) => t === tipo || !nascosti.has(t)));
  await ricaricaPunti();
  apriPunto(data.id, { nuovo: true });
}

// ---------- Spostare ----------

function errorePosizione(error) {
  messaggio(error.code === '42501' || String(error.message).includes('row-level security')
    ? 'Non spostato: la nuova posizione è fuori dalla tua zona.'
    : testoErrore(error), 5000);
  return error;
}

export function spostaPuntoSingolo(id, poi) {
  const f = sorgente.getFeatureById(`p:${id}`);
  if (!f) return;
  if (nascosti.has(f.get('tipo'))) mostraTipi(ELENCO_TIPI.filter((t) => t === f.get('tipo') || !nascosti.has(t)));
  evidenziaPunto(id);
  spostaElemento(f, 'Trascina il puntino nella nuova posizione', async (lon, lat) => {
    const { error } = await dati.spostaPunto(id, lon, lat);
    if (error) return errorePosizione(error);
    messaggio('Posizione salvata');
    return null;
  }, async (salvato) => { if (salvato) await ricaricaPunti(); poi(); });
}

export function spostaGruppo(idCitofono, tipo, poi) {
  const f = sorgente.getFeatureById(`g:${idCitofono}:${tipo}`);
  if (!f) return;
  if (nascosti.has(tipo)) mostraTipi(ELENCO_TIPI.filter((t) => t === tipo || !nascosti.has(t)));
  // se è ancora nella posizione automatica, il pallino passa nel punto dove si vede (accanto al citofono)
  if (!f.get('spostato')) {
    const mappa = laMappa();
    const risoluzione = mappa.getView().getResolution();
    const distanza = risoluzione < 1.2 ? DISTANZA_VICINO : DISTANZA_LONTANO;
    const pixel = mappa.getPixelFromCoordinate(f.getGeometry().getCoordinates());
    const dove = mappa.getCoordinateFromPixel([
      pixel[0] + Math.sin(angoloTipo(tipo)) * distanza,
      pixel[1] - Math.cos(angoloTipo(tipo)) * distanza,
    ]);
    f.getGeometry().setCoordinates(dove);
    f.set('spostato', true);
  }
  evidenziaPunto(idCitofono, tipo);
  spostaElemento(f, 'Trascina il puntino nella nuova posizione', async (lon, lat) => {
    const { error } = await dati.salvaPosizioneGruppo(idCitofono, tipo, lon, lat);
    if (error) return errorePosizione(error);
    messaggio('Posizione salvata');
    return null;
  }, async () => { await ricaricaPunti(); poi(); });
}
