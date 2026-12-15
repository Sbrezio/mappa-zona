// Citofoni sulla mappa: puntini bianchi (con il numero dei campanelli quando si ingrandisce),
// tocco per aprire la scheda, pulsante "+" per aggiungere un citofono o un puntino, spostamento.
// Qui arrivano tutti i tocchi sulla mappa: prima i puntini dei layer, poi i citofoni.

import { laMappa } from './mappa.js';
import { crea, messaggio, testoErrore } from './aiuti.js';
import * as dati from './citofoni.js';
import { apriCitofono, chiudiScheda, impostaAzioni } from './scheda-citofono.js';
import { iniziaModo, terminaModo, modoCorrente, datiModo, mostraSuggerimento, spostaElemento } from './modo-mappa.js';
import { attivaPunti, ricaricaPunti, puntoAlPixel, aggiungiPuntoQui, apriDaMappa, puntiSingoli } from './punti-mappa.js';
import { precarica } from './memoria-schede.js';
import { apriAggiungi } from './scheda-punto.js';
import { TIPI } from './tipi.js';

const ol = window.ol;
const CHIAVE_VISIBILE = 'mappa-zona:citofoni-visibili';

let strato;
let sorgente;
let elenco = [];          // ultimi citofoni letti dal database
let selezionato = null;   // id del citofono con la scheda aperta
let ultimaLettura = 0;

// ---------- Stile dei puntini ----------

const stili = {};
function stile(elemento, risoluzione) {
  const vicino = risoluzione < 1.2;   // circa da 1:4.000 in su si legge il numero
  const sel = elemento.getId() === selezionato;
  const testo = vicino ? String(elemento.get('campanelli')) : '';
  const chiave = `${vicino}|${sel}|${testo}`;
  if (!stili[chiave]) {
    stili[chiave] = new ol.style.Style({
      image: new ol.style.Circle({
        radius: vicino ? 10 : 6,
        fill: new ol.style.Fill({ color: '#ffffff' }),
        stroke: new ol.style.Stroke({ color: sel ? '#1d7a46' : '#2b2f2c', width: sel ? 4 : 1.6 }),
      }),
      text: testo ? new ol.style.Text({
        text: testo,
        font: '700 11px system-ui, sans-serif',
        fill: new ol.style.Fill({ color: '#17201b' }),
      }) : undefined,
      zIndex: sel ? 10 : 1,
    });
  }
  return stili[chiave];
}

// ---------- Avvio ----------

export function attivaCitofoni() {
  const mappa = laMappa();
  sorgente = new ol.source.Vector();
  strato = new ol.layer.Vector({ source: sorgente, style: stile, zIndex: 20 });
  strato.setVisible(localStorage.getItem(CHIAVE_VISIBILE) !== 'no');
  mappa.addLayer(strato);
  attivaPunti();
  // dopo ogni spostamento della mappa si leggono in anticipo le schede inquadrate (per quando cade la linea)
  let attesa;
  mappa.on('moveend', () => { clearTimeout(attesa); attesa = setTimeout(precaricaInVista, 1500); });

  impostaAzioni({
    ricarica: () => ricaricaCitofoni(),
    sposta: (id) => avviaSpostamento(id),
    vie: () => [...new Set(elenco.map((c) => c.via).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it')),
    evidenzia: (id) => { selezionato = id; strato.changed(); if (id) rendiVisibile(id); },
  });

  mappa.on('singleclick', (evento) => {
    const modo = modoCorrente();
    if (modo === 'aggiungi') {
      const { tipo } = datiModo();
      terminaModo();
      if (tipo === 'citofono') aggiungiQui(evento.coordinate);
      else aggiungiPuntoQui(tipo, evento.coordinate);
      return;
    }
    if (modo === 'scegli') {
      const citofono = citofonoAlPixel(evento.pixel);
      if (!citofono) { messaggio('Tocca un citofono bianco'); return; }
      const { scelto } = datiModo();
      terminaModo();
      scelto(citofono.getId());
      return;
    }
    if (modo) return;
    const p = puntoAlPixel(evento.pixel);
    if (p) { apriDaMappa(p); return; }
    const citofono = citofonoAlPixel(evento.pixel);
    if (citofono) { apriCitofono(citofono.getId()); return; }
    // tocco sulla mappa vuota: si chiude la scheda aperta, senza toccare la ×
    chiudiScheda();
  });
  mappa.on('pointermove', (evento) => {
    if (evento.dragging) return;
    const modo = modoCorrente();
    const sopra = (!modo || modo === 'scegli') && (citofonoAlPixel(evento.pixel) || (!modo && puntoAlPixel(evento.pixel)));
    mappa.getTargetElement().style.cursor = modo === 'aggiungi' ? 'crosshair' : sopra ? 'pointer' : '';
  });

  // "+": aggiunge subito il tipo impostato nel pulsante sotto (citofono all'inizio).
  // Per cambiare tipo si tocca il pulsante sotto, si sceglie, poi si usa il "+".
  const piu = document.getElementById('pulsante-aggiungi');
  piu.hidden = false;
  piu.addEventListener('click', () => {
    if (modoCorrente()) { terminaModo(); return; }
    avviaAggiunta(tipoAggiunta());
  });
  const scelta = document.getElementById('scelta-aggiungi');
  scelta.hidden = false;
  scelta.addEventListener('click', () => {
    if (modoCorrente()) terminaModo();
    apriAggiungi(impostaTipoAggiunta, tipoAggiunta());
  });
  disegnaSceltaAggiunta();
}

// ---------- Tipo che aggiunge il "+" (salvato sul dispositivo) ----------

const CHIAVE_TIPO_AGGIUNTA = 'mappa-zona:tipo-aggiunta';

function tipoAggiunta() {
  const t = localStorage.getItem(CHIAVE_TIPO_AGGIUNTA);
  return t && TIPI[t] ? t : 'citofono';
}

function impostaTipoAggiunta(tipo) {
  localStorage.setItem(CHIAVE_TIPO_AGGIUNTA, tipo);
  chiudiScheda();
  disegnaSceltaAggiunta();
  messaggio(`Il + ora aggiunge: ${tipo === 'citofono' ? 'Citofono' : TIPI[tipo].nome}`);
}

function disegnaSceltaAggiunta() {
  const t = tipoAggiunta();
  const colore = t === 'citofono' ? '#ffffff' : TIPI[t].colore;
  const nome = t === 'citofono' ? 'Citofono' : TIPI[t].breve;
  const pallino = crea('span', { className: 'pallino' });
  pallino.style.background = colore;
  const el = document.getElementById('scelta-aggiungi');
  el.replaceChildren(pallino, crea('span', { textContent: nome }));
  el.style.borderColor = t === 'citofono' ? '' : colore;
  el.setAttribute('aria-label', `Il + aggiunge: ${t === 'citofono' ? 'Citofono' : TIPI[t].nome}. Tocca per cambiare`);
  el.title = 'Cambia cosa aggiunge il +';
}

function citofonoAlPixel(pixel) {
  if (!strato.getVisible()) return null;
  return laMappa().forEachFeatureAtPixel(pixel, (f) => f, { hitTolerance: 10, layerFilter: (l) => l === strato }) || null;
}

// Dopo il "+": il prossimo tocco sulla mappa mette citofono o puntino
function avviaAggiunta(tipo) {
  chiudiScheda();
  const piu = document.getElementById('pulsante-aggiungi');
  iniziaModo('aggiungi', { tipo }, () => piu.classList.remove('attivo'));
  piu.classList.add('attivo');
  if (laMappa().getView().getResolution() > 2) messaggio('Ingrandisci la mappa per metterlo nel punto giusto', 4000);
  const cosa = tipo === 'citofono' ? 'il citofono' : `il puntino "${TIPI[tipo].nome}"`;
  mostraSuggerimento(`Tocca la mappa dove mettere ${cosa}`, [['Annulla', terminaModo]]);
}

// Per collegare un puntino singolo: si tocca un citofono
export function scegliCitofono(testo, scelto, annullato = () => {}) {
  chiudiScheda();
  if (!strato.getVisible()) mostraCitofoni(true);
  iniziaModo('scegli', { scelto });
  mostraSuggerimento(testo, [['Annulla', () => { terminaModo(); annullato(); }]]);
}

// Azioni da fare ogni volta che i citofoni sono stati riletti
const dopoLettura = [];
export function dopoOgniLettura(azione) {
  dopoLettura.push(azione);
}

// Rilegge citofoni e puntini dal database (dopo l'accesso, dopo una modifica, al ritorno nell'app)
export async function ricaricaCitofoni() {
  if (!navigator.onLine) return;   // senza connessione resta quello che c'è sulla mappa (avviso nella barra in alto)
  ultimaLettura = Date.now();
  const [{ data, error }] = await Promise.all([dati.caricaCitofoni(), ricaricaPunti()]);
  if (error) { messaggio('Non riesco a leggere i citofoni dal database', 5000); return; }
  elenco = data;
  // le micro zone dipendono dai citofoni (un citofono nuovo prende la micro zona del più vicino):
  // si rileggono insieme, e chi aspetta questa funzione trova anche le micro zone aggiornate
  const altre = Promise.all(dopoLettura.map((azione) => azione()));
  if (modoCorrente() === 'sposta') { await altre; return; }   // non si ridisegna mentre si trascina
  const proiezione = laMappa().getView().getProjection();
  sorgente.clear();
  sorgente.addFeatures(data.map((c) => {
    const f = new ol.Feature({
      geometry: new ol.geom.Point(ol.proj.fromLonLat([c.lon, c.lat], proiezione)),
      campanelli: c.campanelli,
    });
    f.setId(c.id);
    return f;
  }));
  await altre;
  precaricaInVista();
}

// Schede dei citofoni e dei puntini singoli inquadrati (con un margine): restano in memoria
// finché l'app è aperta, così se cade la linea si possono ancora aprire e modificare.
function precaricaInVista() {
  const mappa = laMappa();
  const vista = mappa.getView();
  const area = ol.extent.buffer(vista.calculateExtent(mappa.getSize()), 300);
  const [x1, y1, x2, y2] = ol.proj.transformExtent(area, vista.getProjection(), 'EPSG:4326');
  const dentro = (o) => o.lon >= x1 && o.lon <= x2 && o.lat >= y1 && o.lat <= y2;
  precarica(elenco.filter(dentro).map((c) => c.id), puntiSingoli().filter(dentro).map((p) => p.id));
}

// Se l'elemento aperto è coperto dalla scheda, la mappa si sposta per mostrarlo
// (sul telefono nella parte alta rimasta libera, sul computer a sinistra della scheda).
export function rendiVisibileCoordinata(coordinata) {
  const mappa = laMappa();
  const dimensioni = mappa.getSize();
  if (!coordinata || !dimensioni) return;
  const pixel = mappa.getPixelFromCoordinate(coordinata);
  const [larghezza, altezza] = dimensioni;
  const computer = window.innerWidth >= 900;
  const libero = computer
    ? pixel[0] > 40 && pixel[0] < larghezza - 440 - 40 && pixel[1] > 60 && pixel[1] < altezza - 40
    : pixel[1] > 60 && pixel[1] < altezza * 0.34 - 20 && pixel[0] > 30 && pixel[0] < larghezza - 30;
  if (libero) return;
  const posizione = computer ? [(larghezza - 440) / 2, altezza / 2] : [larghezza / 2, altezza * 0.19];
  const vista = mappa.getView();
  const centro = vista.getCenter();
  // calcola il centro che porta l'elemento nella posizione voluta, poi anima
  vista.centerOn(coordinata, dimensioni, posizione);
  const nuovoCentro = vista.getCenter();
  vista.setCenter(centro);
  vista.animate({ center: nuovoCentro, duration: 300 });
}

function rendiVisibile(id) {
  const elemento = sorgente.getFeatureById(id);
  if (elemento) rendiVisibileCoordinata(elemento.getGeometry().getCoordinates());
}

// Al ritorno nell'app si rilegge, ma non più di una volta ogni 30 secondi
export function ricaricaSeVecchi() {
  if (Date.now() - ultimaLettura > 30000) ricaricaCitofoni();
}

// Citofoni letti (id, lon, lat, via, civico...): servono al controllo della linea di taglio
export function elencoCitofoni() {
  return elenco;
}

export function numeroCitofoni() {
  return elenco.length;
}
export function citofoniVisibili() {
  return strato ? strato.getVisible() : true;
}
export function mostraCitofoni(visibili) {
  if (!strato) return;
  strato.setVisible(visibili);
  localStorage.setItem(CHIAVE_VISIBILE, visibili ? 'si' : 'no');
}

// ---------- Aggiungere ----------

async function aggiungiQui(coordinata) {
  const [lon, lat] = ol.proj.toLonLat(coordinata, laMappa().getView().getProjection());
  messaggio('Salvo il citofono…', 5000);
  const { data, error } = await dati.creaCitofono(lon, lat);
  if (error) {
    messaggio(error.code === '42501' || String(error.message).includes('row-level security')
      ? 'Qui non puoi aggiungere citofoni: la zona non è tua.'
      : testoErrore(error), 5000);
    return;
  }
  messaggio('Citofono aggiunto', 1500);
  if (!strato.getVisible()) mostraCitofoni(true);
  await ricaricaCitofoni();
  apriCitofono(data.id, { nuovo: true });
}

// ---------- Spostare ----------

function avviaSpostamento(id) {
  const elemento = sorgente.getFeatureById(id);
  if (!elemento) return;
  if (!strato.getVisible()) mostraCitofoni(true);
  selezionato = id;
  strato.changed();
  spostaElemento(elemento, 'Trascina il citofono nella nuova posizione', async (lon, lat) => {
    const { error } = await dati.spostaCitofono(id, lon, lat);
    if (!error) { messaggio('Posizione salvata'); return null; }
    messaggio(error.code === '42501' || String(error.message).includes('row-level security')
      ? 'Non spostato: la nuova posizione è fuori dalla tua zona.'
      : testoErrore(error), 5000);
    return error;
  }, async (salvato) => {
    if (salvato) await ricaricaCitofoni();
    apriCitofono(id);
  });
}

