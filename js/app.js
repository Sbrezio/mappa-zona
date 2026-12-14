// Punto di partenza dell'app (modulo ES, nessuna compilazione).

import { registraProiezioni } from './proiezioni.js';
import { creaMappa, caricaConfini, mostraAvviso } from './mappa.js';
import { attivaPannelloLayer } from './pannello-layer.js';
import { avviaAccesso, esci } from './accesso.js';
import { db } from './database.js';
import { attivaCitofoni, ricaricaCitofoni, ricaricaSeVecchi } from './citofoni-mappa.js';
import { controllaChiamata } from './scheda-citofono.js';

// Numero di versione dell'app.
// Va aumentato insieme a VERSIONE in sw.js a ogni pubblicazione.
export const VERSIONE = '0.5.4';
document.getElementById('versione-app').textContent = `versione ${VERSIONE}`;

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

// Mappa (si vede già dietro la schermata di accesso; i dati arrivano solo dopo l'accesso)
registraProiezioni();
creaMappa('mappa');
attivaPannelloLayer();

// Pulsante "Esci" nella barra
document.getElementById('pulsante-esci').addEventListener('click', () => esci());

// Accesso: quando l'utente è dentro si caricano i dati
avviaAccesso(async (profilo) => {
  const utente = document.getElementById('utente-corrente');
  utente.textContent = profilo.ruolo === 'host' ? `${profilo.nome_visualizzato} (host)` : profilo.nome_visualizzato;
  document.getElementById('pulsante-esci').hidden = false;

  const { data, error } = await db.rpc('confini_comuni');
  if (error) mostraAvviso('Non riesco a leggere i confini dei comuni dal database', 6000);
  else caricaConfini(data);

  // Citofoni e campanelli
  attivaCitofoni();
  await ricaricaCitofoni();
  controllaChiamata();
  // Tornando all'app (dopo una telefonata, telefono sbloccato) si rileggono i dati e,
  // se si era appena chiamato qualcuno, si chiede se aggiornare la data del contatto.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    controllaChiamata();
    ricaricaSeVecchi();
  });
});

// Registra il service worker (il programmino che permette l'installazione
// e l'apertura dell'app anche senza rete).
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((errore) => {
    console.error('Registrazione del service worker non riuscita:', errore);
  });
}
