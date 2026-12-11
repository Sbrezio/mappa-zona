// Service worker: tiene una copia dei file dell'app sul dispositivo,
// così l'app si installa e si apre anche senza rete.
// Strategia: prima la rete (per avere sempre l'ultima versione), copia locale se manca la rete.
// I dati del database NON passano da qui: questa copia riguarda solo i file dell'app.

const VERSIONE = '0.1.0';
const NOME_CACHE = `mappa-zona-${VERSIONE}`;

const FILE_APP = [
  './',
  'index.html',
  'css/app.css',
  'js/app.js',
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
