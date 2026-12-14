// "Modo" corrente della mappa, condiviso da citofoni e layer:
//   null       = normale (un tocco apre citofoni e puntini)
//   'aggiungi' = il prossimo tocco mette un citofono o un puntino (dati.tipo)
//   'scegli'   = il prossimo tocco su un citofono lo sceglie (per collegare un puntino singolo)
//   'sposta'   = si sta trascinando un elemento
// Più il riquadro di suggerimento in alto con i suoi pulsanti.

import { crea } from './aiuti.js';
import { laMappa } from './mappa.js';

const ol = window.ol;

let modo = null;
let dati = {};
let traslazione = null;
let allaFine = [];   // azioni da fare quando il modo finisce

export function modoCorrente() { return modo; }
export function datiModo() { return dati; }

export function iniziaModo(nuovo, nuoviDati = {}, fine) {
  terminaModo();
  modo = nuovo;
  dati = nuoviDati;
  if (fine) allaFine.push(fine);
}

export function terminaModo() {
  modo = null;
  dati = {};
  if (traslazione) { laMappa().removeInteraction(traslazione); traslazione = null; }
  document.getElementById('suggerimento').hidden = true;
  const azioni = allaFine;
  allaFine = [];
  for (const a of azioni) a();
}

export function mostraSuggerimento(testo, pulsanti) {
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

// Trascinamento di un elemento della mappa. "salva(lon, lat)" restituisce un errore o null;
// in caso di errore o di "Annulla" l'elemento torna dov'era. "dopo()" si chiama sempre alla fine.
export function spostaElemento(elemento, testo, salva, dopo) {
  const mappa = laMappa();
  const proiezione = mappa.getView().getProjection();
  iniziaModo('sposta');
  const iniziale = elemento.getGeometry().getCoordinates();
  traslazione = new ol.interaction.Translate({ features: new ol.Collection([elemento]), hitTolerance: 14 });
  mappa.addInteraction(traslazione);
  mappa.getView().animate({ center: iniziale, duration: 300 });

  const fatto = async () => {
    const [lon, lat] = ol.proj.toLonLat(elemento.getGeometry().getCoordinates(), proiezione);
    terminaModo();
    const errore = await salva(lon, lat);
    if (errore) elemento.getGeometry().setCoordinates(iniziale);
    dopo(!errore);
  };
  const annulla = () => {
    elemento.getGeometry().setCoordinates(iniziale);
    terminaModo();
    dopo(false);
  };
  mostraSuggerimento(testo, [['Fatto', fatto, true], ['Annulla', annulla]]);
}
