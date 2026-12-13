// Citofoni sulla mappa: puntini bianchi (con il numero dei campanelli quando si ingrandisce),
// tocco per aprire la scheda, pulsante "+" per aggiungerne uno, spostamento.

import { laMappa } from './mappa.js';
import { crea, messaggio, testoErrore } from './aiuti.js';
import * as dati from './citofoni.js';
import { apriCitofono, chiudiScheda, impostaAzioni, idAperto } from './scheda-citofono.js';

const ol = window.ol;
const CHIAVE_VISIBILE = 'mappa-zona:citofoni-visibili';

let strato;
let sorgente;
let elenco = [];          // ultimi citofoni letti dal database
let modo = null;          // null | 'aggiungi' | 'sposta'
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

  impostaAzioni({
    ricarica: () => ricaricaCitofoni(),
    sposta: (id) => avviaSpostamento(id),
    vie: () => [...new Set(elenco.map((c) => c.via).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it')),
    evidenzia: (id) => { selezionato = id; strato.changed(); if (id) rendiVisibile(id); },
  });

  mappa.on('singleclick', (evento) => {
    if (modo === 'aggiungi') { aggiungiQui(evento.coordinate); return; }
    if (modo) return;
    const elemento = mappa.forEachFeatureAtPixel(evento.pixel, (f) => f, { hitTolerance: 10, layerFilter: (l) => l === strato });
    if (elemento) apriCitofono(elemento.getId());
  });
  mappa.on('pointermove', (evento) => {
    if (evento.dragging) return;
    const sopra = !modo && mappa.hasFeatureAtPixel(evento.pixel, { hitTolerance: 10, layerFilter: (l) => l === strato });
    mappa.getTargetElement().style.cursor = modo === 'aggiungi' ? 'crosshair' : sopra ? 'pointer' : '';
  });

  const piu = document.getElementById('pulsante-aggiungi');
  piu.hidden = false;
  piu.addEventListener('click', () => {
    if (modo === 'aggiungi') { terminaModo(); return; }
    terminaModo();
    chiudiScheda();
    modo = 'aggiungi';
    piu.classList.add('attivo');
    if (mappa.getView().getResolution() > 2) messaggio('Ingrandisci la mappa per mettere il citofono nel punto giusto', 4000);
    mostraSuggerimento('Tocca la mappa dove si trova il citofono', [['Annulla', terminaModo]]);
  });
}

// Rilegge i citofoni dal database (dopo l'accesso, dopo una modifica, al ritorno nell'app)
export async function ricaricaCitofoni() {
  ultimaLettura = Date.now();
  const { data, error } = await dati.caricaCitofoni();
  if (error) { messaggio('Non riesco a leggere i citofoni dal database', 5000); return; }
  elenco = data;
  if (modo === 'sposta') return;   // non si ridisegna mentre si trascina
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
}

// Se il citofono aperto è coperto dalla scheda, la mappa si sposta per mostrarlo
// (sul telefono nella parte alta rimasta libera, sul computer a sinistra della scheda).
function rendiVisibile(id) {
  const mappa = laMappa();
  const elemento = sorgente.getFeatureById(id);
  const dimensioni = mappa.getSize();
  if (!elemento || !dimensioni) return;
  const coordinata = elemento.getGeometry().getCoordinates();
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
  // calcola il centro che porta il citofono nella posizione voluta, poi anima
  vista.centerOn(coordinata, dimensioni, posizione);
  const nuovoCentro = vista.getCenter();
  vista.setCenter(centro);
  vista.animate({ center: nuovoCentro, duration: 300 });
}

// Al ritorno nell'app si rilegge, ma non più di una volta ogni 30 secondi
export function ricaricaSeVecchi() {
  if (Date.now() - ultimaLettura > 30000) ricaricaCitofoni();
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
  terminaModo();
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

let traslazione = null;
let posizioneIniziale = null;

function avviaSpostamento(id) {
  const elemento = sorgente.getFeatureById(id);
  if (!elemento) return;
  if (!strato.getVisible()) mostraCitofoni(true);
  modo = 'sposta';
  selezionato = id;
  strato.changed();
  posizioneIniziale = elemento.getGeometry().getCoordinates();
  traslazione = new ol.interaction.Translate({ features: new ol.Collection([elemento]), hitTolerance: 12 });
  laMappa().addInteraction(traslazione);
  laMappa().getView().animate({ center: posizioneIniziale, duration: 300 });

  const fatto = async () => {
    const [lon, lat] = ol.proj.toLonLat(elemento.getGeometry().getCoordinates(), laMappa().getView().getProjection());
    terminaModo();
    const { error } = await dati.spostaCitofono(id, lon, lat);
    if (error) {
      elemento.getGeometry().setCoordinates(posizioneIniziale);
      messaggio(error.code === '42501' || String(error.message).includes('row-level security')
        ? 'Non spostato: la nuova posizione è fuori dalla tua zona.'
        : testoErrore(error), 5000);
    } else {
      messaggio('Posizione salvata');
    }
    await ricaricaCitofoni();
    apriCitofono(id);
  };
  const annulla = () => {
    elemento.getGeometry().setCoordinates(posizioneIniziale);
    terminaModo();
    apriCitofono(id);
  };
  mostraSuggerimento('Trascina il citofono nella nuova posizione', [['Fatto', fatto, true], ['Annulla', annulla]]);
}

// ---------- Modi e suggerimento in alto ----------

function terminaModo() {
  modo = null;
  document.getElementById('pulsante-aggiungi').classList.remove('attivo');
  if (traslazione) { laMappa().removeInteraction(traslazione); traslazione = null; }
  if (!idAperto()) { selezionato = null; strato.changed(); }
  document.getElementById('suggerimento').hidden = true;
}

function mostraSuggerimento(testo, pulsanti) {
  const el = document.getElementById('suggerimento');
  el.replaceChildren(
    crea('span', { textContent: testo }),
    ...pulsanti.map(([etichetta, azione, principale]) => {
      const b = crea('button', { type: 'button', className: principale ? 'principale' : '', textContent: etichetta });
      b.addEventListener('click', azione);
      return b;
    }),
  );
  el.hidden = false;
}
