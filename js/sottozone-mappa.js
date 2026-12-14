// Sottozone sulla mappa: contorno colorato e nome con il collega assegnato.
// Ognuno vede solo le sottozone che il suo livello permette (lo decide il database, funzione sottozone_mappa).
// Colore: uno per collega (lo stesso collega ha sempre lo stesso colore); grigio tratteggiato se non assegnata.

import { db } from './database.js';
import { laMappa } from './mappa.js';

const ol = window.ol;
const CHIAVE_VISIBILE = 'mappa-zona:sottozone-visibili';

// Colori ben distinguibili sulla foto aerea e sulla mappa stradale
export const COLORI = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#00a5a8', '#f032e6', '#9a6324', '#808000', '#000075'];
const GRIGIO = '#6b6f6c';

let strato;
let elenco = [];        // sottozone lette (proprietà + id)

// Colore fisso per ogni collega: il database dà a ognuno un numero in ordine di creazione (colore_n)
export function coloreDi(numero, assegnata = true) {
  if (!assegnata || numero === null || numero === undefined) return GRIGIO;
  return COLORI[numero % COLORI.length];
}

function trasparente(colore, alfa) {
  const n = parseInt(colore.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alfa})`;
}

function stile(elemento, risoluzione) {
  const colore = coloreDi(elemento.get('colore_n'), !!elemento.get('assegnata_a'));
  const libera = !elemento.get('assegnata_a');
  const stili = [
    new ol.style.Style({ stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,0.8)', width: 5 }) }),
    new ol.style.Style({
      stroke: new ol.style.Stroke({ color: colore, width: 2.5, lineDash: libera ? [8, 6] : undefined }),
      fill: new ol.style.Fill({ color: trasparente(colore, 0.06) }),
    }),
  ];
  // il nome solo a ingrandimento medio, per non coprire i citofoni da vicino
  if (risoluzione < 25 && risoluzione > 0.8) {
    stili.push(new ol.style.Style({
      text: new ol.style.Text({
        // scritte piccole: nome della zona 11 px, collega sotto 10 px
        text: [
          elemento.get('nome'), '700 11px system-ui, sans-serif',
          '\n', '',
          elemento.get('assegnata') || 'Non assegnata', '400 10px system-ui, sans-serif',
        ],
        fill: new ol.style.Fill({ color: colore }),
        stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,0.95)', width: 3 }),
        overflow: true,
      }),
    }));
  }
  return stili;
}

export function attivaSottozone() {
  strato = new ol.layer.Vector({ source: new ol.source.Vector(), style: stile, zIndex: 10 });
  strato.setVisible(localStorage.getItem(CHIAVE_VISIBILE) !== 'no');
  laMappa().addLayer(strato);
}

// Rilegge le sottozone dal database (dopo l'accesso e dopo ogni modifica)
export async function ricaricaSottozone() {
  if (!strato) return;
  const { data, error } = await db.rpc('sottozone_mappa');
  if (error) return;
  const elementi = new ol.format.GeoJSON().readFeatures(data, { featureProjection: laMappa().getView().getProjection() });
  strato.getSource().clear();
  strato.getSource().addFeatures(elementi);
  elenco = elementi.map((f) => ({ id: f.getId(), ...f.getProperties() }));
}

export function sottozoneLette() {
  return elenco;
}
// Confine di una sottozona (nella proiezione della mappa), per le micro zone
export function geometriaSottozona(id) {
  return strato?.getSource().getFeatureById(id)?.getGeometry() || null;
}
export function sottozoneVisibili() {
  return strato ? strato.getVisible() : true;
}
export function mostraSottozone(visibili) {
  if (!strato) return;
  strato.setVisible(visibili);
  localStorage.setItem(CHIAVE_VISIBILE, visibili ? 'si' : 'no');
}
// Durante il taglio di un comune lo strato si nasconde (si vede l'anteprima dei pezzi)
export function nascondiTemporaneamente(nascosto) {
  if (!strato) return;
  strato.setVisible(nascosto ? false : localStorage.getItem(CHIAVE_VISIBILE) !== 'no');
}
