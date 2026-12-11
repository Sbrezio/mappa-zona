// Punto di partenza dell'app (modulo ES, nessuna compilazione).

// Numero di versione mostrato in fondo alla pagina.
// Va aumentato insieme a VERSIONE in sw.js a ogni pubblicazione.
const VERSIONE = '0.1.0';

document.getElementById('versione').textContent = VERSIONE;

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

// Registra il service worker (il programmino che permette l'installazione
// e l'apertura dell'app anche senza rete).
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((errore) => {
    console.error('Registrazione del service worker non riuscita:', errore);
  });
}
