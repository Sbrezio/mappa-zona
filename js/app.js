// Punto di partenza dell'app (modulo ES, nessuna compilazione).

import { registraProiezioni } from './proiezioni.js';
import { creaMappa } from './mappa.js';
import { attivaPannelloLayer } from './pannello-layer.js';

// Numero di versione dell'app.
// Va aumentato insieme a VERSIONE in sw.js a ogni pubblicazione.
export const VERSIONE = '0.2.0';

// Mostra se c'è connessione a internet.
const statoRete = document.getElementById('stato-rete');
function aggiornaStatoRete() {
  const online = navigator.onLine;
  statoRete.textContent = online ? 'In linea' : 'Senza internet';
  statoRete.classList.toggle('offline', !online);
}
window.addEventListener('online', aggiornaStatoRete);
window.addEventListener('offline', aggiornaStatoRete);
aggiornaStatoRete();

// Mappa
registraProiezioni();
creaMappa('mappa');
attivaPannelloLayer();

// Registra il service worker (il programmino che permette l'installazione
// e l'apertura dell'app anche senza rete).
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((errore) => {
    console.error('Registrazione del service worker non riuscita:', errore);
  });
}
