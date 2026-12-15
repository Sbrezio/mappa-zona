// Accesso all'app: nome utente e password, codice a 6 cifre per l'host,
// nuova richiesta della password ogni 24 ore, uscita immediata se l'account viene sospeso.
// Il database applica le stesse regole per conto suo: questo file serve a far capire
// all'utente cosa succede, la protezione vera sta nelle regole di accesso del database.
// Tutti i testi sono inseriti con textContent (mai come HTML).

import { db } from './database.js';
import { DOMINIO_INTERNO, ORE_VALIDITA_PASSWORD } from './config.js';
import { cancellaBozzeUtente } from './bozze.js';

const CHIAVE_MESSAGGIO = 'mappa-zona:messaggio-accesso';
const CONTROLLO_OGNI_MS = 60 * 1000;   // ogni minuto si ricontrolla che l'account sia ancora attivo

// Messaggio per l'account sospeso, bloccato o eliminato: volutamente generico,
// così chi viene sospeso non lo capisce dal messaggio.
const MESSAGGIO_NON_DISPONIBILE = 'Servizio non disponibile. Riprova più tardi.';

let alEntrare = () => {};
let profiloCorrente = null;
let sorveglianza = null;
let timerScadenza = null;

const schermata = () => document.getElementById('schermata-accesso');

// ---------- Piccoli aiuti per costruire la schermata ----------

function crea(tag, proprieta = {}, figli = []) {
  const el = document.createElement(tag);
  Object.assign(el, proprieta);
  for (const f of figli) el.append(f);
  return el;
}

function campo(etichetta, input) {
  return crea('label', { className: 'campo' }, [crea('span', { textContent: etichetta }), input]);
}

function mostraRiquadro(titolo, contenuto) {
  const el = schermata();
  const riquadro = crea('div', { className: 'riquadro-accesso' }, [
    crea('img', { src: 'icone/icona.svg', alt: '', width: 56, height: 56 }),
    crea('h2', { textContent: titolo }),
    ...contenuto,
  ]);
  el.replaceChildren(riquadro);
  el.hidden = false;
  const primo = riquadro.querySelector('input');
  if (primo) primo.focus();
}

function rigaErrore() {
  return crea('p', { className: 'errore-accesso', role: 'alert' });
}

// ---------- Lettura del "lasciapassare" (token) ----------

// Ora (in millisecondi) dell'ultimo accesso con password, scritta da Supabase nel token firmato.
function oraAccessoPassword(sessione) {
  try {
    const parte = sessione.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const dati = JSON.parse(atob(parte));
    const voci = (dati.amr || []).filter((v) => v.method === 'password').map((v) => v.timestamp);
    return voci.length ? Math.max(...voci) * 1000 : 0;
  } catch {
    return 0;
  }
}

function scadenza(sessione) {
  return oraAccessoPassword(sessione) + ORE_VALIDITA_PASSWORD * 3600 * 1000;
}

// ---------- Uscita ----------

// Esce, cancella l'accesso salvato sul dispositivo e riparte dalla schermata di accesso.
export async function esci(messaggio = '') {
  clearInterval(sorveglianza);
  clearTimeout(timerScadenza);
  if (messaggio) sessionStorage.setItem(CHIAVE_MESSAGGIO, messaggio);
  try { await db.auth.signOut({ scope: 'local' }); } catch { /* senza rete: l'accesso salvato si cancella comunque */ }
  location.reload();
}

// ---------- Passo 1: nome utente e password ----------

function mostraPassword() {
  const messaggio = sessionStorage.getItem(CHIAVE_MESSAGGIO);
  sessionStorage.removeItem(CHIAVE_MESSAGGIO);

  const nome = crea('input', { type: 'text', name: 'username', autocomplete: 'username', required: true });
  nome.setAttribute('autocapitalize', 'none');
  nome.setAttribute('spellcheck', 'false');
  const password = crea('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
  const errore = rigaErrore();
  const entra = crea('button', { type: 'submit', className: 'pulsante principale', textContent: 'Entra' });

  const modulo = crea('form', { className: 'modulo-accesso' }, [
    campo('Nome utente', nome),
    campo('Password', password),
    errore,
    entra,
  ]);
  modulo.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    errore.textContent = '';
    if (!navigator.onLine) { errore.textContent = 'Senza internet non si può entrare. Riprova quando c\'è campo.'; return; }
    entra.disabled = true;
    entra.textContent = 'Controllo…';
    const email = `${nome.value.trim().toLowerCase()}@${DOMINIO_INTERNO}`;
    const { error } = await db.auth.signInWithPassword({ email, password: password.value });
    entra.disabled = false;
    entra.textContent = 'Entra';
    if (error) {
      if (error.code === 'user_banned') errore.textContent = MESSAGGIO_NON_DISPONIBILE;
      else if (error.status === 400) errore.textContent = 'Nome utente o password sbagliati.';
      else errore.textContent = 'Accesso non riuscito. Controlla la connessione e riprova.';
      password.value = '';
      password.focus();
      return;
    }
    controlla();
  });

  const contenuto = [];
  if (messaggio) contenuto.push(crea('p', { className: 'messaggio-accesso', textContent: messaggio }));
  contenuto.push(modulo);
  mostraRiquadro('Entra in Mappa Zona', contenuto);
}

// ---------- Passo 2 (solo host): codice a 6 cifre ----------

function inputCodice() {
  const input = crea('input', { type: 'text', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, required: true, pattern: '[0-9]{6}' });
  input.className = 'codice';
  return input;
}

async function mostraCodice(idFattore) {
  const codice = inputCodice();
  const errore = rigaErrore();
  const conferma = crea('button', { type: 'submit', className: 'pulsante principale', textContent: 'Conferma' });
  const altroUtente = crea('button', { type: 'button', className: 'pulsante', textContent: 'Esci' });
  altroUtente.addEventListener('click', () => esci());

  const modulo = crea('form', { className: 'modulo-accesso' }, [
    crea('p', { textContent: 'Apri l\'app dei codici sul telefono e scrivi il codice a 6 cifre di "Mappa Zona".' }),
    campo('Codice', codice), errore, conferma, altroUtente,
  ]);
  modulo.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    errore.textContent = '';
    conferma.disabled = true;
    const { error } = await db.auth.mfa.challengeAndVerify({ factorId: idFattore, code: codice.value.trim() });
    conferma.disabled = false;
    if (error) {
      errore.textContent = 'Codice non valido o scaduto. Scrivi quello nuovo.';
      codice.value = '';
      codice.focus();
      return;
    }
    controlla();
  });
  mostraRiquadro('Verifica in due passaggi', [modulo]);
}

// ---------- Passo 2 bis (host, prima volta): attivazione del codice a 6 cifre ----------

async function mostraAttivaCodice() {
  // toglie eventuali tentativi di attivazione lasciati a metà
  const { data: elenco } = await db.auth.mfa.listFactors();
  for (const f of (elenco?.all || []).filter((f) => f.status !== 'verified')) {
    await db.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Mappa Zona', issuer: 'Mappa Zona' });
  if (error) {
    mostraRiquadro('Verifica in due passaggi', [crea('p', { className: 'errore-accesso', textContent: 'Non riesco ad attivare la verifica: ' + error.message })]);
    return;
  }

  const codice = inputCodice();
  const errore = rigaErrore();
  const conferma = crea('button', { type: 'submit', className: 'pulsante principale', textContent: 'Attiva' });
  const modulo = crea('form', { className: 'modulo-accesso' }, [
    crea('p', { textContent: 'Sei l\'host: per entrare servirà anche un codice a 6 cifre. Nell\'app dei codici sul telefono tocca "+" e inquadra questo quadrato:' }),
    crea('img', { className: 'qr', src: data.totp.qr_code, alt: 'Codice QR per l\'app dei codici' }),
    crea('p', { className: 'nota', textContent: 'Se non riesci a inquadrarlo, inserisci a mano questa chiave:' }),
    crea('p', { className: 'chiave', textContent: data.totp.secret }),
    campo('Codice a 6 cifre mostrato dall\'app', codice), errore, conferma,
  ]);
  modulo.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    errore.textContent = '';
    conferma.disabled = true;
    const { error: e } = await db.auth.mfa.challengeAndVerify({ factorId: data.id, code: codice.value.trim() });
    conferma.disabled = false;
    if (e) { errore.textContent = 'Codice non valido. Scrivi quello nuovo mostrato dall\'app.'; codice.value = ''; return; }
    controlla();
  });
  mostraRiquadro('Attiva la verifica in due passaggi', [modulo]);
}

// ---------- Controllo completo dello stato dell'accesso ----------

async function leggiProfilo(id) {
  const { data, error } = await db.from('profili').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

// Chiede al database se l'utente può lavorare: stessa verifica delle regole di accesso
// (profilo attivo, account non bloccato né eliminato, password delle ultime 24 ore).
async function possoEntrare() {
  const { data, error } = await db.rpc('posso_entrare');
  if (error) throw error;
  return data === true;
}

// Profilo letto e permesso del database: se uno dei due dice no, l'account è sospeso.
async function eSospeso(profilo) {
  return !profilo || !profilo.attivo || profilo.eliminato || !(await possoEntrare());
}

async function controlla() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) { mostraPassword(); return; }

  if (Date.now() > scadenza(session)) {
    await esci(`Sono passate ${ORE_VALIDITA_PASSWORD} ore dall'ultimo accesso: inserisci di nuovo la password.`);
    return;
  }

  let profilo, sospeso;
  try {
    profilo = await leggiProfilo(session.user.id);
    sospeso = await eSospeso(profilo);
  } catch {
    const riprova = crea('button', { className: 'pulsante principale', textContent: 'Riprova' });
    riprova.addEventListener('click', controlla);
    // senza internet l'app si apre, ma i dati si leggono solo dal database (scelta della fase 10:
    // nessuna copia dei dati sul dispositivo; restano solo le modifiche non inviate)
    const senzaRete = !navigator.onLine;
    mostraRiquadro(senzaRete ? 'Senza internet' : 'Database non raggiungibile', [
      crea('p', { textContent: senzaRete
        ? 'Citofoni e layer si leggono solo con internet. Appena torna il campo l\'app riprova da sola.'
        : 'Il database non risponde. Se succede per più di qualche minuto avvisa l\'host: il progetto del database '
          + 'potrebbe essere in pausa (con il piano gratuito succede dopo una settimana senza uso) e si riattiva dal sito di Supabase.' }),
      crea('p', { className: 'nota', textContent: 'Le modifiche non ancora inviate restano salvate su questo dispositivo.' }),
      riprova,
    ]);
    if (senzaRete) window.addEventListener('online', controlla, { once: true });
    return;
  }

  if (sospeso) {
    cancellaBozzeUtente(session.user.id);   // utente sospeso o eliminato: niente suoi dati sul dispositivo
    await esci(MESSAGGIO_NON_DISPONIBILE);
    return;
  }

  if (profilo.ruolo === 'host') {
    const { data: livello } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (livello?.currentLevel !== 'aal2') {
      const { data: fattori } = await db.auth.mfa.listFactors();
      const verificato = (fattori?.totp || []).find((f) => f.status === 'verified');
      if (verificato) mostraCodice(verificato.id);
      else mostraAttivaCodice();
      return;
    }
  }

  // Tutto a posto: si entra
  schermata().hidden = true;
  const primaVolta = !profiloCorrente;
  profiloCorrente = profilo;
  avviaSorveglianza(session);
  if (primaVolta) alEntrare(profilo);
}

// Mentre l'app è aperta: controllo periodico (sospensione) e uscita allo scadere delle 24 ore.
function avviaSorveglianza(sessione) {
  clearInterval(sorveglianza);
  clearTimeout(timerScadenza);
  sorveglianza = setInterval(controllaInSilenzio, CONTROLLO_OGNI_MS);
  const restano = scadenza(sessione) - Date.now();
  // setTimeout non accetta attese oltre circa 24,8 giorni: qui sono al massimo 24 ore
  timerScadenza = setTimeout(controllaInSilenzio, Math.max(0, restano) + 1000);
}

async function controllaInSilenzio() {
  if (!profiloCorrente || !navigator.onLine) return;
  const { data: { session } } = await db.auth.getSession();
  if (!session) { await esci('Accesso terminato: entra di nuovo.'); return; }
  if (Date.now() > scadenza(session)) {
    await esci(`Sono passate ${ORE_VALIDITA_PASSWORD} ore dall'ultimo accesso: inserisci di nuovo la password.`);
    return;
  }
  try {
    const profilo = await leggiProfilo(session.user.id);
    if (await eSospeso(profilo)) {
      cancellaBozzeUtente(session.user.id);
      await esci(MESSAGGIO_NON_DISPONIBILE);
    }
  } catch { /* rete assente o lenta: si riprova al prossimo giro */ }
}

// ---------- Avvio ----------

// Mostra la schermata di accesso se serve; quando l'utente è dentro chiama "quandoEntra(profilo)".
export function avviaAccesso(quandoEntra) {
  alEntrare = quandoEntra;
  // tornando all'app (telefono sbloccato, scheda riaperta) si ricontrolla subito
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') controllaInSilenzio();
  });
  controlla();
}

export function profilo() {
  return profiloCorrente;
}
