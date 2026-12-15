// Modifiche non inviate ("bozze").
// Se manca la connessione mentre si salva un aggiornamento o un campo di testo, la modifica resta
// salvata sul dispositivo e una barra rossa sotto la testata avvisa: "N modifiche non inviate",
// con il pulsante "Invia tutte" (un tocco le manda tutte, nell'ordine in cui sono state fatte).
// Le bozze sono legate all'utente: un altro utente sullo stesso dispositivo non le vede e non le invia.
// Le altre operazioni (nuovo citofono, spostare, eliminare...) senza connessione non si fanno.

import { db } from './database.js';
import { crea, messaggio } from './aiuti.js';
import { segnalaContatto } from './contatti.js';

const PREFISSO = 'mappa-zona:bozze:';
const TESTO_BOZZA = 'Senza connessione: salvato sul telefono. Invialo quando torna il campo.';

let chiave = null;        // chiave di memoria dell'utente corrente
let invioInCorso = false;

// ---------- Memoria sul dispositivo ----------

function leggi() {
  if (!chiave) return [];
  try { return JSON.parse(localStorage.getItem(chiave)) || []; } catch { return []; }
}

function scrivi(lista) {
  if (!chiave) return false;
  try {
    if (lista.length) localStorage.setItem(chiave, JSON.stringify(lista));
    else localStorage.removeItem(chiave);
    return true;
  } catch {
    return false;   // memoria piena o non disponibile
  } finally {
    disegnaBarra();
  }
}

export function quanteBozze() {
  return leggi().length;
}

// Da chiamare appena l'utente è entrato
export function attivaBozze(profilo) {
  chiave = PREFISSO + profilo.id;
  window.addEventListener('online', alCambioRete);
  window.addEventListener('offline', alCambioRete);
  disegnaBarra();
}

// Utente sospeso o eliminato: le sue bozze si cancellano dal dispositivo
export function cancellaBozzeUtente(idUtente) {
  try { localStorage.removeItem(PREFISSO + idUtente); } catch { /* niente */ }
}

function alCambioRete() {
  disegnaBarra();
  if (navigator.onLine && quanteBozze()) {
    messaggio(`Connessione tornata: hai ${testoQuante(quanteBozze())}. Tocca "Invia tutte".`, 5000);
  }
}

// ---------- Scrittura con bozza ----------

// Errore di rete: richiesta non partita o senza risposta (status 0), oppure database
// che non risponde (errori 5xx, per esempio progetto in pausa).
export function erroreDiRete(risposta) {
  if (!risposta?.error) return false;
  return !navigator.onLine || !risposta.status || risposta.status >= 500;
}

// Chiave che identifica "lo stesso campo dello stesso dato": una bozza più nuova sostituisce la vecchia
function chiaveCampo(b) {
  if (b.tipo === 'aggiornamento') return 'aggiornamento:' + b.dati.id;
  if (b.tipo === 'punto') return `punto:${b.dati.id}:${Object.keys(b.dati.valori).sort().join(',')}`;
  return `${b.tipo}:${b.dati.id}:${b.dati.campo}`;
}

// Esegue la scrittura nel database. Le stesse istruzioni servono al primo tentativo e all'invio delle bozze.
function esegui(b) {
  const d = b.dati;
  switch (b.tipo) {
    case 'aggiornamento': {
      // l'identificativo è scelto qui: se la prima volta il dato era arrivato ma la risposta no,
      // il secondo invio viene rifiutato come doppione invece di creare due aggiornamenti
      const riga = { id: d.id, testo: d.testo, conta_contatto: d.conta };
      if (d.campanello_id) riga.campanello_id = d.campanello_id; else riga.punto_id = d.punto_id;
      return db.from('aggiornamenti').insert(riga).select('testo, data, conta_contatto, autore_nome').single();
    }
    case 'citofono':
    case 'campanello': {
      const tabella = b.tipo === 'citofono' ? 'citofoni' : 'campanelli';
      return db.from(tabella).update({ [d.campo]: d.valore || null }).eq('id', d.id).select('id').single();
    }
    case 'punto':
      return db.from('punti').update(d.valori).eq('id', d.id).select('id').single();
    default:
      return Promise.resolve({ error: { message: 'Tipo di bozza sconosciuto' }, status: 400 });
  }
}

// Prova a scrivere; se manca la rete salva la bozza sul dispositivo.
// Restituisce la risposta del database oppure { data: null, error: null, bozza: true }.
// tipo: 'aggiornamento' | 'citofono' | 'campanello' | 'punto'; descrizione: testo per l'elenco delle bozze.
export async function scriviOBozza(tipo, dati, descrizione) {
  const b = { tipo, dati, descrizione: descrizione || '', quando: new Date().toISOString() };
  if (tipo === 'aggiornamento' && !dati.id) dati.id = crypto.randomUUID();
  b.chiave = chiaveCampo(b);

  const risposta = navigator.onLine ? await esegui(b) : { error: { message: 'offline' }, status: 0 };
  if (!erroreDiRete(risposta)) {
    // salvato davvero: una vecchia bozza dello stesso campo non va più inviata (sovrascriverebbe il nuovo valore)
    if (!risposta.error && tipo !== 'aggiornamento') {
      const lista = leggi();
      const resto = lista.filter((x) => x.chiave !== b.chiave);
      if (resto.length !== lista.length) scrivi(resto);
    }
    return risposta;
  }

  const lista = leggi().filter((x) => x.chiave !== b.chiave);
  lista.push(b);
  if (!scrivi(lista)) {
    return { data: null, error: { message: 'Senza connessione e memoria del telefono piena: non salvato.' }, status: 0 };
  }
  // il messaggio parte subito dopo: così non viene coperto da un "Salvato" scritto da chi ha chiamato
  setTimeout(() => messaggio(TESTO_BOZZA, 5000), 0);
  return { data: null, error: null, bozza: true };
}

// ---------- Invio ----------

export async function inviaTutte() {
  if (invioInCorso) return;
  if (!navigator.onLine) { messaggio('Ancora senza connessione: riprova quando c\'è campo.', 4000); return; }
  invioInCorso = true;
  disegnaBarra();
  let inviate = 0, nonInviate = 0, reteCaduta = false, contatto = false;
  try {
    for (const b of leggi()) {
      const r = await esegui(b);
      const doppione = r.error?.code === '23505' && b.tipo === 'aggiornamento';   // era già arrivato
      if (!r.error || doppione) {
        inviate++;
        if (b.tipo === 'aggiornamento' && b.dati.conta && !doppione) contatto = true;
        scrivi(leggi().filter((x) => x.chiave !== b.chiave));
        continue;
      }
      if (erroreDiRete(r)) { reteCaduta = true; break; }
      // rifiutato dal database (permesso tolto, dato eliminato nel frattempo...): resta, con il motivo
      nonInviate++;
      const motivo = r.error.code === 'PGRST116' ? 'Non trovato: forse è stato eliminato, o non hai più il permesso.'
        : (r.error.code === '42501' || String(r.error.message).includes('row-level security'))
          ? 'Non hai più il permesso di modificare in questa zona.'
          : 'Il database l\'ha rifiutato.';
      scrivi(leggi().map((x) => (x.chiave === b.chiave ? { ...x, errore: motivo } : x)));
    }
  } finally {
    invioInCorso = false;
    disegnaBarra();
  }
  if (contatto) segnalaContatto();
  if (inviate) document.dispatchEvent(new CustomEvent('bozze-inviate'));
  const restano = quanteBozze();
  if (reteCaduta) messaggio(`Connessione caduta durante l'invio: inviate ${inviate}, ne restano ${restano}.`, 5000);
  else if (nonInviate) messaggio(`Inviate ${inviate}. ${nonInviate} non accettate: tocca "Vedi" per il motivo.`, 6000);
  else messaggio(inviate === 1 ? 'Modifica inviata' : `Inviate ${inviate} modifiche`, 3000);
}

function elimina(chiaveBozza) {
  scrivi(leggi().filter((x) => x.chiave !== chiaveBozza));
}

// ---------- Barra sotto la testata ----------

function testoQuante(n) {
  return n === 1 ? '1 modifica non inviata' : `${n} modifiche non inviate`;
}

let elencoAperto = false;
const infoAperta = { rete: false, bozze: false };   // spiegazioni aperte con il tasto "i"

// Tasto "i": mostra o nasconde la spiegazione sotto la riga
function tastoInfo(chiaveInfo) {
  const b = crea('button', { type: 'button', className: 'tasto-info', textContent: 'i', 'aria-label': 'Maggiori informazioni' });
  b.setAttribute('aria-expanded', String(infoAperta[chiaveInfo]));
  b.addEventListener('click', () => { infoAperta[chiaveInfo] = !infoAperta[chiaveInfo]; disegnaBarra(); });
  return b;
}

function spiegazione(chiaveInfo, testo) {
  return infoAperta[chiaveInfo] ? crea('span', { className: 'spiegazione-rete', textContent: testo }) : null;
}

function disegnaBarra() {
  const barra = document.getElementById('barra-rete');
  if (!barra) return;
  const lista = leggi();
  const online = navigator.onLine;
  const righe = [];

  if (!online) {
    righe.push(crea('div', { className: 'riga-rete senza-rete' }, [
      crea('strong', { textContent: 'Nessuna connessione' }),
      tastoInfo('rete'),
      spiegazione('rete', 'Aggiornamenti e campi di testo restano su questo dispositivo, da inviare dopo. '
        + 'Si aprono solo le schede dei citofoni già inquadrati con il campo. Nuovi citofoni, spostamenti ed eliminazioni non si possono fare.'),
    ]));
  }

  if (lista.length) {
    const invia = crea('button', {
      type: 'button', className: 'pulsante principale',
      textContent: invioInCorso ? 'Invio…' : 'Invia tutte',
    });
    invia.disabled = invioInCorso || !online;
    invia.addEventListener('click', inviaTutte);
    const vedi = crea('button', { type: 'button', className: 'pulsante', textContent: elencoAperto ? 'Chiudi' : 'Vedi' });
    vedi.addEventListener('click', () => { elencoAperto = !elencoAperto; disegnaBarra(); });
    righe.push(crea('div', { className: 'riga-rete bozze' }, [
      crea('strong', { textContent: testoQuante(lista.length) }),
      tastoInfo('bozze'),
      crea('div', { className: 'azioni-bozze' }, [vedi, invia]),
      spiegazione('bozze', (lista.length === 1
        ? 'Resta solo su questo dispositivo finché non la invii'
        : 'Restano solo su questo dispositivo finché non le invii')
        + ' con "Invia tutte" (serve la connessione). "Vedi" mostra l\'elenco.'),
    ]));
    if (elencoAperto) righe.push(elencoBozze(lista));
  } else {
    elencoAperto = false;
  }
  barra.replaceChildren(...righe);
}

function elencoBozze(lista) {
  const ul = crea('ul', { className: 'elenco-bozze' });
  for (const b of lista) {
    const quando = new Date(b.quando).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const cosa = b.tipo === 'aggiornamento' ? `Aggiornamento: "${b.dati.testo}"` : b.descrizione;
    const togli = crea('button', { type: 'button', className: 'pulsante pericolo piccolo', textContent: 'Elimina' });
    togli.addEventListener('click', () => {
      if (togli.dataset.conferma) { elimina(b.chiave); return; }
      togli.dataset.conferma = '1';
      togli.textContent = 'Sicuro? Si perde';
    });
    ul.append(crea('li', {}, [
      crea('div', { className: 'testo-bozza' }, [
        crea('span', { className: 'quando', textContent: quando }),
        crea('span', { textContent: b.tipo === 'aggiornamento' ? b.descrizione : '' }),
        crea('span', { textContent: cosa }),
        b.errore ? crea('span', { className: 'errore-bozza', textContent: b.errore }) : null,
      ]),
      togli,
    ]));
  }
  return ul;
}
