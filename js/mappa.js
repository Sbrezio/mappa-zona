// Creazione della mappa: sfondo scelto, catasto, confini, posizione dell'utente.
// Le scelte (sfondo, strati accesi, ultima zona guardata) restano salvate sul dispositivo.

import { SFONDI, creaCatasto, coloraCatasto, creaConfini, RISOLUZIONE_MAX_CATASTO } from './strati.js';

const ol = window.ol;
const CHIAVE_SCELTE = 'mappa-zona:scelte-mappa';

// Scelte predefinite: foto 2024, confini accesi, catasto spento
const scelte = Object.assign(
  { sfondo: 'foto2024', catasto: false, confini: true, vista: null },
  leggiScelte()
);

function leggiScelte() {
  try { return JSON.parse(localStorage.getItem(CHIAVE_SCELTE)) || {}; } catch { return {}; }
}
function salvaScelte() {
  try { localStorage.setItem(CHIAVE_SCELTE, JSON.stringify(scelte)); } catch { /* spazio pieno o modalità privata */ }
}

let mappa;
const sfondi = {};
let catasto;
let confini;

export function creaMappa(idContenitore) {
  for (const s of SFONDI) {
    sfondi[s.id] = s.crea();
    sfondi[s.id].setVisible(false);
  }
  if (!sfondi[scelte.sfondo]) scelte.sfondo = 'foto2024';

  catasto = creaCatasto();
  confini = creaConfini();

  mappa = new ol.Map({
    target: idContenitore,
    layers: [...Object.values(sfondi), catasto, confini],
    // sul telefono le fonti partono chiuse (pulsante "i" in basso a destra) per non coprire la mappa
    controls: ol.control.defaults.defaults({ rotate: false, attributionOptions: { collapsible: true, collapsed: window.innerWidth < 600 } }),
    view: new ol.View({
      center: ol.proj.fromLonLat([9.95, 45.89]),
      zoom: 12,
      maxZoom: 21,
      enableRotation: false,
    }),
  });

  impostaSfondo(scelte.sfondo);
  impostaStrato('catasto', scelte.catasto);
  impostaStrato('confini', scelte.confini);

  // Vista iniziale: l'ultima guardata, altrimenti tutti i comuni
  if (scelte.vista) {
    mappa.getView().setCenter(scelte.vista.centro);
    mappa.getView().setZoom(scelte.vista.zoom);
  }
  mappa.on('moveend', () => {
    const v = mappa.getView();
    scelte.vista = { centro: v.getCenter(), zoom: v.getZoom() };
    salvaScelte();
    aggiornaAvvisoCatasto();
  });

  attivaPosizione();
  return mappa;
}

// Confini dei comuni letti dal database (GeoJSON in gradi, WGS84).
// Alla prima apertura la mappa si centra su tutti i comuni.
export function caricaConfini(geojson) {
  const sorgente = confini.getSource();
  sorgente.clear();
  sorgente.addFeatures(new ol.format.GeoJSON().readFeatures(geojson, { featureProjection: mappa.getView().getProjection() }));
  if (!scelte.vista && sorgente.getFeatures().length) {
    mappa.getView().fit(sorgente.getExtent(), { padding: [30, 30, 30, 30] });
  }
}

export function laMappa() {
  return mappa;
}

// Confine di un comune (geometria nella proiezione della mappa), letto dai confini già caricati
export function geometriaComune(idComune) {
  return confini?.getSource().getFeatureById(idComune)?.getGeometry() || null;
}

// Nome di un comune, letto dai confini già caricati (per l'Elenco)
export function nomeComune(idComune) {
  return confini?.getSource().getFeatureById(idComune)?.get('nome') || '';
}

export function leggiScelteCorrenti() {
  return { ...scelte };
}

export function impostaSfondo(id) {
  for (const s of SFONDI) sfondi[s.id].setVisible(s.id === id);
  scelte.sfondo = id;
  const datiSfondo = SFONDI.find((s) => s.id === id);
  coloraCatasto(catasto, datiSfondo.foto);
  salvaScelte();
}

export function impostaStrato(nome, acceso) {
  const strato = nome === 'catasto' ? catasto : confini;
  strato.setVisible(acceso);
  scelte[nome] = acceso;
  salvaScelte();
  aggiornaAvvisoCatasto();
}

// ---------- Avvisi sulla mappa ----------

const avviso = () => document.getElementById('avviso');
let timerAvviso;

export function mostraAvviso(testo, durataMs = 0) {
  const el = avviso();
  el.textContent = testo;
  el.hidden = false;
  clearTimeout(timerAvviso);
  if (durataMs) timerAvviso = setTimeout(() => { el.hidden = true; }, durataMs);
}
function nascondiAvviso() {
  avviso().hidden = true;
}

// Se il catasto è acceso ma la mappa è troppo lontana, lo dice
function aggiornaAvvisoCatasto() {
  if (!mappa) return;
  const troppoLontano = mappa.getView().getResolution() > RISOLUZIONE_MAX_CATASTO;
  if (scelte.catasto && troppoLontano) mostraAvviso('Ingrandisci la mappa per vedere il catasto');
  else if (avviso().textContent.startsWith('Ingrandisci')) nascondiAvviso();
}

// ---------- Dove sono ----------

function attivaPosizione() {
  const geolocalizzazione = new ol.Geolocation({
    projection: mappa.getView().getProjection(),
    trackingOptions: { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
  });
  const punto = new ol.Feature();
  const precisione = new ol.Feature();
  punto.setStyle(new ol.style.Style({
    image: new ol.style.Circle({
      radius: 8,
      fill: new ol.style.Fill({ color: '#1a73e8' }),
      stroke: new ol.style.Stroke({ color: '#ffffff', width: 3 }),
    }),
  }));
  precisione.setStyle(new ol.style.Style({
    fill: new ol.style.Fill({ color: 'rgba(26,115,232,0.12)' }),
    stroke: new ol.style.Stroke({ color: 'rgba(26,115,232,0.5)', width: 1 }),
  }));
  mappa.addLayer(new ol.layer.Vector({ source: new ol.source.Vector({ features: [precisione, punto] }), zIndex: 50 }));

  let centraAlProssimo = false;
  geolocalizzazione.on('change:position', () => {
    const p = geolocalizzazione.getPosition();
    punto.setGeometry(p ? new ol.geom.Point(p) : null);
    if (p && centraAlProssimo) {
      centraAlProssimo = false;
      mappa.getView().animate({ center: p, zoom: Math.max(mappa.getView().getZoom(), 18), duration: 400 });
      nascondiAvviso();
    }
  });
  geolocalizzazione.on('change:accuracyGeometry', () => {
    precisione.setGeometry(geolocalizzazione.getAccuracyGeometry());
  });
  geolocalizzazione.on('error', (errore) => {
    centraAlProssimo = false;
    const negato = errore.code === 1;
    mostraAvviso(negato
      ? 'Posizione non consentita: abilitala nelle impostazioni del browser'
      : 'Posizione non disponibile in questo momento', 5000);
  });

  document.getElementById('pulsante-posizione').addEventListener('click', () => {
    const p = geolocalizzazione.getPosition();
    if (p) {
      mappa.getView().animate({ center: p, zoom: Math.max(mappa.getView().getZoom(), 18), duration: 400 });
    } else {
      centraAlProssimo = true;
      mostraAvviso('Cerco la tua posizione…', 8000);
    }
    geolocalizzazione.setTracking(true);
  });
}
