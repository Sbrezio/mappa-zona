// Punto di partenza dell'app (modulo ES, nessuna compilazione).

import { registraProiezioni } from './proiezioni.js';
import { creaMappa, caricaConfini, mostraAvviso } from './mappa.js';
import { attivaPannelloLayer } from './pannello-layer.js';
import { avviaAccesso } from './accesso.js';
import { db } from './database.js';
import { attivaCitofoni, ricaricaCitofoni, ricaricaSeVecchi } from './citofoni-mappa.js';
import { controllaChiamata } from './scheda-citofono.js';
import { attivaSottozone, ricaricaSottozone } from './sottozone-mappa.js';
import { attivaMioAccount } from './mio-account.js';
import { impostaExColleghi } from './aiuti.js';
import { attivaMicrozone } from './microzone-mappa.js';
import { attivaZone } from './pannello-zone.js';
import { attivaContatti, apriContatti } from './pannello-contatti.js';
import { attivaMiniCruscotto } from './mini-cruscotto.js';
import { attivaImpostazioni } from './impostazioni.js';
import { attivaElenco } from './pannello-elenco.js';
import { attivaBozze } from './bozze.js';
import { attivaAvvisoCopie } from './avviso-copie.js';

// Numero di versione dell'app.
// Va aumentato insieme a VERSIONE in sw.js a ogni pubblicazione.
export const VERSIONE = '0.11.0';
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

// Accesso: quando l'utente è dentro si caricano i dati
avviaAccesso(async (profilo) => {
  const utente = document.getElementById('utente-corrente');
  utente.textContent = profilo.ruolo === 'host' ? `${profilo.nome_visualizzato} (host)` : profilo.nome_visualizzato;
  // modifiche fatte senza connessione e non ancora inviate (barra sotto la testata)
  attivaBozze(profilo);
  // stato delle copie notturne (solo host, fase 11)
  attivaAvvisoCopie(profilo);
  document.addEventListener('bozze-inviate', () => ricaricaCitofoni());
  // menu del proprio account (cambio password)
  attivaMioAccount(profilo);
  // Contatti: mini cruscotto nella barra e cruscotto completo (fase 8)
  attivaContatti(profilo);
  attivaMiniCruscotto(profilo, apriContatti);
  // Elenco (fase 9) e Impostazioni (ingranaggio): Zone, Contatti, Elenco, Gestione, Logout
  attivaElenco(profilo);
  attivaImpostazioni(profilo);

  const { data, error } = await db.rpc('confini_comuni');
  if (error) mostraAvviso('Non riesco a leggere i confini dei comuni dal database', 6000);
  else caricaConfini(data);

  // Sottozone (contorni colorati) e nomi dei colleghi eliminati per lo storico
  attivaSottozone();
  ricaricaSottozone();
  db.rpc('ex_colleghi').then(({ data: nomi }) => impostaExColleghi(nomi));

  // Micro zone (sotto i citofoni) e pannello "Zone"
  attivaMicrozone();
  attivaZone(profilo);

  // Citofoni e campanelli
  attivaCitofoni();
  await ricaricaCitofoni();   // rilegge anche le micro zone
  controllaChiamata();
  // Tornando all'app (dopo una telefonata, telefono sbloccato) si rileggono i dati e,
  // se si era appena chiamato qualcuno, si chiede se aggiornare la data del contatto.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    controllaChiamata();
    ricaricaSeVecchi();
    ricaricaSottozone();
  });
});

// Registra il service worker (il programmino che permette l'installazione
// e l'apertura dell'app anche senza rete).
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((errore) => {
    console.error('Registrazione del service worker non riuscita:', errore);
  });
}
