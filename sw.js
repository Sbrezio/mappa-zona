// Service worker: tiene una copia dei file dell'app sul dispositivo,
// così l'app si installa e si apre anche senza rete.
// Strategia: prima la rete (per avere sempre l'ultima versione), copia locale se manca la rete.
// I dati del database e le immagini delle mappe NON passano da qui: questa copia riguarda solo i file dell'app.

const VERSIONE = '0.11.0';
const NOME_CACHE = `mappa-zona-${VERSIONE}`;

const FILE_APP = [
  './',
  'index.html',
  'css/app.css',
  'js/app.js',
  'js/config.js',
  'js/database.js',
  'js/accesso.js',
  'js/proiezioni.js',
  'js/strati.js',
  'js/mappa.js',
  'js/pannello-layer.js',
  'js/aiuti.js',
  'js/tipi.js',
  'js/citofoni.js',
  'js/citofoni-mappa.js',
  'js/scheda-citofono.js',
  'js/modo-mappa.js',
  'js/menu-mappa.js',
  'js/punti.js',
  'js/punti-mappa.js',
  'js/scheda-punto.js',
  'js/sottozone-mappa.js',
  'js/gestione.js',
  'js/gestione-utenti.js',
  'js/gestione-sottozone.js',
  'js/taglio-comune.js',
  'js/mio-account.js',
  'js/microzone.js',
  'js/microzone-mappa.js',
  'js/pannello-zone.js',
  'js/calendario-lavoro.js',
  'js/contatti.js',
  'js/mini-cruscotto.js',
  'js/pannello-contatti.js',
  'js/impostazioni.js',
  'js/excel.js',
  'js/elenco-colonne.js',
  'js/elenco-esporta.js',
  'js/pannello-elenco.js',
  'js/bozze.js',
  'js/memoria-schede.js',
  'js/avviso-copie.js',
  'vendor/ol-10.11.0/ol.js',
  'vendor/ol-10.11.0/ol.css',
  'vendor/proj4-2.23.0/proj4.js',
  'vendor/supabase-js-2.120.0/supabase.js',
  'manifest.webmanifest',
  'icone/icona.svg',
  'icone/icona-192.png',
  'icone/icona-512.png',
  'icone/icona-maskable-512.png',
  'icone/apple-touch-icon.png',
];

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(NOME_CACHE).then((cache) => cache.addAll(FILE_APP)).then(() => self.skipWaiting())
  );
});

// Cancella le copie delle versioni precedenti.
self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((nomi) => Promise.all(
        nomi.filter((n) => n.startsWith('mappa-zona-') && n !== NOME_CACHE).map((n) => caches.delete(n))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (evento) => {
  const richiesta = evento.request;
  // Solo letture di file dello stesso sito: il resto (database, mappe) passa diretto.
  if (richiesta.method !== 'GET' || new URL(richiesta.url).origin !== self.location.origin) return;

  evento.respondWith(
    fetch(richiesta)
      .then((risposta) => {
        if (risposta.ok) {
          const copia = risposta.clone();
          caches.open(NOME_CACHE).then((cache) => cache.put(richiesta, copia));
        }
        return risposta;
      })
      .catch(() => caches.match(richiesta).then((r) => r || caches.match('index.html')))
  );
});
