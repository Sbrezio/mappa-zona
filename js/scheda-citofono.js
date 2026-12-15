// Scheda del citofono: in basso sul telefono, a destra sul computer.
// Come nel prototipo approvato: in alto via, civico, comune, amministratore e note;
// sotto ogni campanello con l'ultimo aggiornamento e SUBITO la casella per scriverne uno nuovo,
// con "Salva" e la spunta "Non aggiornare la data". "Scheda" apre i dettagli del campanello.
// Tutto costruito con elementi DOM: i testi degli utenti non vengono mai interpretati come HTML.

import { crea, formattaData, nomePersona, messaggio, chiediConferma, testoErrore, nomeAutore } from './aiuti.js';
import { TIPI, ELENCO_TIPI, testoScuro } from './tipi.js';
import * as dati from './citofoni.js';
import { classificaCampanello, salvaAggiornamentoPunto } from './punti.js';
import { apriPunto, lasciaPunto, pulsanteLayer, campiIniziali } from './scheda-punto.js';
import { profilo } from './accesso.js';
import { mostraMenu, nascondiMenu } from './menu-mappa.js';

export const STATI = ['residente', 'villeggiante', 'in affitto', 'non abitato'];
export const CHIAVE_CHIAMATA = 'mappa-zona:chiamata';
const CHIAMATA_VALIDA_MS = 60 * 60 * 1000;   // la domanda dopo la telefonata vale per un'ora

let azioni = { ricarica: () => {}, sposta: () => {}, vie: () => [], evidenzia: () => {} };
let corrente = null;   // { citofono, campanelli, aperti: Set, nuovo, veloci: Set }
// "veloci": campanelli che alla prima apertura non avevano nome né cognome: nella riga si scrivono subito
// cognome e nome, senza aprire la Scheda del campanello

const scheda = () => document.getElementById('scheda');

export function impostaAzioni(nuove) {
  azioni = { ...azioni, ...nuove };
}

export function idAperto() {
  return corrente?.citofono.id ?? null;
}

// ---------- Apertura e chiusura ----------

export async function apriCitofono(id, { nuovo = false, mantieniScorrimento = false } = {}) {
  const el = scheda();
  const scorrimento = el.scrollTop;
  if (!corrente || corrente.citofono.id !== id) {
    lasciaPunto();   // se era aperta la scheda di un layer, ora non lo è più
    el.replaceChildren(crea('div', { className: 'scheda-carico', textContent: 'Carico…' }));
    el.hidden = false;
  }
  const { data, error, daMemoria } = await dati.caricaScheda(id);
  if (daMemoria) messaggio('Senza internet: scheda letta prima che cadesse la linea.');
  if (error || !data) {
    chiudiScheda();
    messaggio(error ? testoErrore(error) : 'Citofono non trovato: forse è stato eliminato.');
    return;
  }
  const primaApertura = !corrente || corrente.citofono.id !== id;
  const aperti = primaApertura ? new Set() : corrente.aperti;
  const veloci = primaApertura ? new Set() : corrente.veloci;
  corrente = { citofono: data.citofono, campanelli: data.campanelli, aperti, nuovo, veloci };
  disegna();
  azioni.evidenzia(id);
  menuCitofono();
  if (mantieniScorrimento) el.scrollTop = scorrimento;
  // Se F.C.T., F.C.F. e P sono vuoti, si chiede la proposta al catasto (una domanda per citofono aperto)
  if (nuovo || primaApertura) cercaCatasto(true);
  if (nuovo) el.querySelector('.indirizzo-veloce [data-campo="via"]')?.focus();
}

export function chiudiScheda() {
  corrente = null;
  lasciaPunto();
  scheda().hidden = true;
  scheda().replaceChildren();
  azioni.evidenzia(null);
}

// ---------- Disegno ----------

function disegna() {
  const { citofono: c, campanelli } = corrente;
  const el = scheda();
  const modificabile = c.modificabile;

  const contenuto = crea('div', { className: 'scheda-corpo' });
  if (!modificabile) {
    contenuto.append(crea('p', { className: 'avviso-lettura', textContent: 'Sola lettura: questa zona non è tua.' }));
  }
  if (c.note) contenuto.append(crea('div', { className: 'nota-citofono', textContent: c.note }));
  // citofono senza via (appena inserito): via e civico subito in alto, senza aprire la Scheda condominio
  if (modificabile && (corrente.nuovo || !c.via)) contenuto.append(indirizzoVeloce(c));
  contenuto.append(schedaCondominio(c, modificabile));
  for (const b of campanelli) contenuto.append(rigaCampanello(b));

  if (modificabile) {
    const aggiungi = crea('button', { type: 'button', className: 'pulsante principale', textContent: '+ Campanello' });
    aggiungi.addEventListener('click', aggiungiCampanello);
    contenuto.append(crea('div', { className: 'riga-pulsanti fondo' }, [aggiungi]));
  }

  el.replaceChildren(testata(), contenuto);
  el.hidden = false;
}

function testata() {
  const c = corrente.citofono;
  const titolo = c.via ? `${c.via} ${c.civico ?? ''}`.trim() : 'Citofono';
  const n = corrente.campanelli.length;
  const sotto = [c.comune, c.amministratore ? `Amm. ${c.amministratore}` : '', `${n} ${n === 1 ? 'campanello' : 'campanelli'}`]
    .filter(Boolean).join(' · ');
  // dati del catasto già salvati, subito visibili in alto
  const catasto = [
    c.foglio ? `F.C.T. ${c.foglio}` : '',
    c.foglio_fabbricati ? `F.C.F. ${c.foglio_fabbricati}` : '',
    c.particella ? `P ${c.particella}` : '',
  ].filter(Boolean).join(' · ');
  const chiudi = crea('button', { type: 'button', className: 'chiudi', 'aria-label': 'Chiudi', textContent: '×' });
  chiudi.addEventListener('click', chiudiScheda);
  return crea('div', { className: 'scheda-testa' }, [
    crea('div', {}, [
      crea('h2', { textContent: titolo }),
      crea('div', { className: 'sotto', textContent: sotto }),
      catasto ? crea('div', { className: 'sotto', textContent: catasto }) : null,
    ]),
    chiudi,
  ]);
}

function aggiornaTestata() {
  scheda().querySelector('.scheda-testa')?.replaceWith(testata());
}

// Casella di testo collegata a un campo: salva quando si esce dalla casella
function casella(etichetta, valore, { tipo = 'text', area = false, campo, abilitato, salva, lista } = {}) {
  const input = area
    ? crea('textarea', { rows: 2, value: valore ?? '' })
    : crea('input', { type: tipo, value: valore ?? '', list: lista });
  input.dataset.campo = campo;
  input.disabled = !abilitato;
  if (tipo === 'tel') input.inputMode = 'tel';
  if (campo === 'via') input.autocapitalize = 'words';
  input.addEventListener('change', () => salva(campo, input.value.trim(), input));
  return crea('label', { className: 'campo-scheda' }, [crea('span', { textContent: etichetta }), input]);
}

function sceltaStato(valore, abilitato, salva) {
  const select = crea('select', {}, [crea('option', { value: '', textContent: '' }),
    ...STATI.map((s) => crea('option', { value: s, textContent: s, selected: s === valore }))]);
  select.disabled = !abilitato;
  select.addEventListener('change', () => salva('stato', select.value, select));
  return crea('label', { className: 'campo-scheda' }, [crea('span', { textContent: 'Stato' }), select]);
}

// ---------- Scheda condominio (chiusa, aperta sui citofoni nuovi) ----------

// Salva un campo del citofono e allinea le altre caselle dello stesso campo (via e civico compaiono due volte)
async function salvaCitofono(campo, valore, input) {
  const c = corrente.citofono;
  const descrizione = `Citofono ${[c.via, c.civico].filter(Boolean).join(' ') || 'senza indirizzo'}, ${campo}: "${valore || ''}"`;
  const { error } = await dati.modificaCitofono(c.id, campo, valore, descrizione);
  if (error) { messaggio(testoErrore(error)); input.value = c[campo] ?? ''; return false; }
  c[campo] = valore || null;
  scheda().querySelectorAll(`[data-campo="${campo}"]`).forEach((x) => { if (x !== input && 'value' in x) x.value = valore; });
  return true;
}

function indirizzoVeloce(c) {
  const opz = (campo, extra = {}) => ({ campo, abilitato: true, salva: salvaEAggiorna, ...extra });
  const riga = crea('div', { className: 'griglia2 indirizzo-veloce' }, [
    casella('Via', c.via, opz('via', { lista: 'elenco-vie' })),
    casella('Civico', c.civico, opz('civico')),
  ]);
  // Invio passa alla casella successiva: via → civico → cognome del primo campanello
  const [via, civico] = riga.querySelectorAll('input');
  via.enterKeyHint = 'next';
  civico.enterKeyHint = 'next';
  via.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); civico.focus(); } });
  civico.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    scheda().querySelector('.nome-veloce input')?.focus();
  });
  return riga;
}

async function salvaEAggiorna(campo, valore, input) {
  if (!(await salvaCitofono(campo, valore, input))) return;
  messaggio('Salvato', 1200);
  aggiornaTestata();
  if (campo === 'via' || campo === 'civico') azioni.ricarica();
}

function schedaCondominio(c, modificabile) {
  const salva = async (campo, valore, input) => {
    if (!(await salvaCitofono(campo, valore, input))) return;
    messaggio('Salvato', 1200);
    aggiornaTestata();
    if (campo === 'note') {
      const box = scheda().querySelector('.nota-citofono');
      if (valore && box) box.textContent = valore;
      else if (valore) scheda().querySelector('.scheda-corpo').prepend(crea('div', { className: 'nota-citofono', textContent: valore }));
      else box?.remove();
    }
    if (campo === 'via' || campo === 'civico') azioni.ricarica();
  };
  const opz = (campo, extra = {}) => ({ campo, abilitato: modificabile, salva, ...extra });

  const listaVie = crea('datalist', { id: 'elenco-vie' }, azioni.vie().map((v) => crea('option', { value: v })));

  const blocco = crea('details', { className: 'blocco' }, [
    crea('summary', { textContent: 'Scheda condominio' }),
    listaVie,
    crea('div', { className: 'griglia2' }, [
      casella('Via', c.via, opz('via', { lista: 'elenco-vie' })),
      casella('Civico', c.civico, opz('civico')),
    ]),
    crea('label', { className: 'campo-scheda' }, [
      crea('span', { textContent: 'Comune (dalla posizione)' }),
      crea('input', { type: 'text', value: c.comune ?? 'Fuori dai comuni caricati', disabled: true }),
    ]),
    casella('Amministratore', c.amministratore, opz('amministratore')),
    casella('Note', c.note, opz('note', { area: true })),
    // F.C.T. = foglio catasto terreni, F.C.F. = foglio catasto fabbricati, P = particella (sigle usate nell'app)
    crea('div', { className: 'griglia3' }, [
      casella('F.C.T.', c.foglio, opz('foglio')),
      casella('F.C.F.', c.foglio_fabbricati, opz('foglio_fabbricati')),
      casella('P', c.particella, opz('particella')),
    ]),
  ]);

  // Proposta dal catasto
  const proponi = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Proponi dal catasto' });
  proponi.addEventListener('click', () => cercaCatasto(false));
  blocco.append(crea('div', { className: 'riga-catasto' }, [proponi, crea('span', { className: 'esito-catasto' })]));
  if (!modificabile) proponi.hidden = true;

  const creato = c.created_by_nome ? `Inserito da ${c.created_by_nome} il ${formattaData(c.created_at?.slice(0, 10))}` : '';
  if (creato) blocco.append(crea('p', { className: 'nota', textContent: creato }));
  // si chiude anche dal titolo, ma in fondo serve un pulsante ben visibile
  const chiudiBlocco = crea('button', { type: 'button', className: 'pulsante', textContent: 'Chiudi scheda condominio' });
  chiudiBlocco.addEventListener('click', () => { blocco.open = false; blocco.scrollIntoView({ block: 'nearest' }); });
  blocco.append(crea('div', { className: 'riga-pulsanti' }, [chiudiBlocco]));
  return blocco;
}

// Tre puntini accanto al citofono sulla mappa: Sposta ed Elimina (solo se la zona si può modificare)
function menuCitofono() {
  const c = corrente.citofono;
  if (!c.modificabile) { nascondiMenu(); return; }
  mostraMenu([
    { testo: 'Sposta citofono', azione: () => { const id = c.id; chiudiScheda(); azioni.sposta(id); } },
    { testo: 'Elimina citofono', pericolo: true, azione: async (ancora) => {
      const n = corrente.campanelli.length;
      const layer = corrente.campanelli.reduce((somma, b) => somma + (b.punti || []).length, 0);
      const ok = await chiediConferma(ancora,
        `Eliminare il citofono e ${n === 1 ? 'il suo campanello' : `i suoi ${n} campanelli`}, con tutto lo storico? I contatti già fatti restano nel conteggio.`
        + (layer ? ` ${layer === 1 ? 'Il layer collegato resta' : `I ${layer} layer collegati restano`} come puntini singoli, con i loro dati e lo storico.` : ''));
      if (!ok) return;
      const { data, error } = await dati.eliminaCitofono(c.id);
      if (error || !data?.length) { messaggio(error ? testoErrore(error) : 'Non eliminato: non hai il permesso.'); return; }
      chiudiScheda();
      azioni.ricarica();
      messaggio('Citofono eliminato');
    } },
  ]);
}

// Risposte del catasto già avute in questa sessione: riaprendo lo stesso citofono non si richiede
const risposteCatasto = new Map();

// Chiede al catasto F.C.T., F.C.F. e P del punto del citofono e li propone.
// "automatica": all'apertura del citofono, solo se i tre campi sono vuoti. Se la Scheda condominio
// è chiusa la proposta compare in un riquadro sopra di essa; se il catasto non trova nulla non si mostra niente.
async function cercaCatasto(automatica) {
  const c = corrente?.citofono;
  if (!c || !c.modificabile) return;
  if (automatica && (c.foglio || c.foglio_fabbricati || c.particella)) return;
  if (automatica && !navigator.onLine) return;   // il catasto si interroga solo con la connessione
  const blocco = scheda().querySelector('.blocco');
  if (!blocco) return;
  const id = c.id;

  let esito;
  if (!automatica || blocco.open) {
    esito = blocco.querySelector('.esito-catasto');
  } else {
    esito = crea('div', { className: 'proposta-catasto esito-catasto' });
    blocco.before(esito);
  }
  const scrivi = (testo) => {
    if (automatica && esito.classList.contains('proposta-catasto')) { esito.remove(); return; }
    esito.replaceChildren(crea('span', { textContent: testo }));
  };

  let risposta = risposteCatasto.get(id);
  if (!risposta || !automatica) {
    if (!esito.classList.contains('proposta-catasto')) esito.replaceChildren(crea('span', { textContent: 'Cerco nel catasto…' }));
    risposta = await dati.propostaCatasto(c.lon, c.lat);
    if (!risposta.error) risposteCatasto.set(id, risposta);
  }
  if (!corrente || corrente.citofono.id !== id) return;   // nel frattempo è stata aperta un'altra scheda
  const { data, error } = risposta;
  if (error) { scrivi('Il catasto non risponde. Riprova più tardi.'); return; }
  if (!data.trovato) { scrivi('Nessuna particella in questo punto (strada o area senza numero). Metti il citofono sopra l\'edificio.'); return; }
  if (!data.foglio) { scrivi(`Dal catasto: ${data.codice}`); return; }

  // F.C.F. si ricava solo nei comuni con il vecchio catasto (come quelli della zona); altrove resta vuoto
  const proposta = { foglio: data.foglio, foglio_fabbricati: data.foglio_fabbricati || '', particella: data.particella };
  const sigle = [`F.C.T. ${proposta.foglio}`];
  if (proposta.foglio_fabbricati) sigle.push(`F.C.F. ${proposta.foglio_fabbricati}`);
  sigle.push(`P ${proposta.particella}`);
  const usa = crea('button', { type: 'button', className: 'pulsante piccolo principale', textContent: 'Usa questi' });
  usa.addEventListener('click', async () => {
    for (const [campo, valore] of Object.entries(proposta)) {
      if (!valore && campo === 'foglio_fabbricati') continue;   // non si cancella un F.C.F. scritto a mano
      const { error: e } = await dati.modificaCitofono(id, campo, valore);
      if (e) { messaggio(testoErrore(e)); return; }
      c[campo] = valore;
      const input = scheda().querySelector(`[data-campo="${campo}"]`);
      if (input) input.value = valore;
    }
    aggiornaTestata();
    if (esito.classList.contains('proposta-catasto')) { esito.remove(); messaggio(`Salvati: ${sigle.join(' · ')}`); return; }
    esito.replaceChildren(crea('span', { textContent: `Salvati: ${sigle.join(' · ')}.` }));
  });
  esito.replaceChildren(
    crea('span', { textContent: `Catasto: ${sigle.join(' · ')}` }),
    crea('span', { className: 'codice-catasto', textContent: ` (codice ${data.codice})` }),
    usa,
  );
}

// ---------- Riga del campanello ----------

function rigaCampanello(b) {
  const modificabile = corrente.citofono.modificabile;
  if (modificabile && !b.nome && !b.cognome) corrente.veloci.add(b.id);
  const riga = crea('div', { className: 'campanello', dataset: { id: b.id } });

  // striscia con i colori dei layer collegati
  const colori = [...new Set((b.layer || []).map((t) => TIPI[t]?.colore).filter(Boolean))];
  const striscia = crea('div', { className: 'striscia' },
    (colori.length ? colori : ['#ffffff']).map((col) => crea('i', { style: `background:${col}` })));

  const corpo = crea('div', { className: 'campanello-corpo' }, [testaCampanello(b), ultimoAggiornamento(b)]);
  if (modificabile) corpo.append(casellaRapida(b));
  if (corrente.aperti.has(b.id)) corpo.append(dettaglioCampanello(b));
  riga.append(striscia, corpo);
  return riga;
}

function testaCampanello(b) {
  const aperto = corrente.aperti.has(b.id);
  const pulsante = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: aperto ? 'Chiudi' : 'Scheda' });
  pulsante.addEventListener('click', () => {
    if (corrente.aperti.has(b.id)) corrente.aperti.delete(b.id); else corrente.aperti.add(b.id);
    sostituisciRiga(b);
  });
  // etichette dei layer collegati: toccandole si apre il layer
  const etichette = (b.punti || []).filter((l) => TIPI[l.tipo]).map((l) => {
    const e = crea('button', {
      type: 'button',
      className: 'etichetta',
      style: `background:${TIPI[l.tipo].colore};color:${testoScuro(TIPI[l.tipo].colore) ? '#111' : '#fff'}`,
      textContent: TIPI[l.tipo].breve,
      title: `Apri ${TIPI[l.tipo].nome.toLowerCase()}`,
    });
    e.addEventListener('click', () => apriPunto(l.id));
    return e;
  });
  // campanello senza nome: cognome e nome si scrivono qui (se la Scheda è aperta, si usano i campi della Scheda)
  const veloce = corrente.veloci.has(b.id) && !aperto;
  return crea('div', { className: 'campanello-testa' }, [
    veloce ? nomeVeloce(b) : crea('b', { textContent: nomePersona(b) }),
    etichette.length ? crea('span', { className: 'etichette' }, etichette) : null,
    pulsante,
  ]);
}

// Cognome e nome direttamente nella riga del campanello; si salvano uscendo dalla casella.
// Invio: dal cognome al nome, dal nome all'aggiornamento.
function nomeVeloce(b) {
  const voce = (campo, testo) => {
    const input = crea('input', { type: 'text', value: b[campo] ?? '', placeholder: testo, 'aria-label': testo });
    input.dataset.campo = campo;
    input.autocapitalize = 'words';
    input.autocomplete = 'off';
    input.enterKeyHint = 'next';
    input.addEventListener('change', async () => {
      const valore = input.value.trim();
      const { error } = await dati.modificaCampanello(b.id, campo, valore, `${indirizzoCorrente()}, campanello: ${campo} "${valore}"`);
      if (error) { messaggio(testoErrore(error)); input.value = b[campo] ?? ''; return; }
      b[campo] = valore || null;
    });
    return input;
  };
  const cognome = voce('cognome', 'Cognome');
  const nome = voce('nome', 'Nome');
  cognome.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); nome.focus(); } });
  nome.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    nome.closest('.campanello')?.querySelector('.rapida textarea')?.focus();
  });
  return crea('div', { className: 'nome-veloce' }, [cognome, nome]);
}

// Via e civico del citofono aperto (per l'elenco delle modifiche non inviate)
function indirizzoCorrente() {
  const c = corrente.citofono;
  return [c?.via, c?.civico].filter(Boolean).join(' ') || 'Citofono senza indirizzo';
}

function ultimoAggiornamento(b) {
  const u = b.ultimo_aggiornamento;
  return crea('div', { className: 'ultimo' }, [
    crea('span', { className: 'data', textContent: b.ultimo_contatto ? formattaData(b.ultimo_contatto) : 'Mai contattato' }),
    u ? crea('span', { textContent: u.testo }) : null,
  ]);
}

function linkTelefono(numero, b) {
  const a = crea('a', { className: 'telefono', href: `tel:${numero.replace(/[^\d+]/g, '')}`, textContent: numero });
  a.addEventListener('click', () => {
    try {
      sessionStorage.setItem(CHIAVE_CHIAMATA, JSON.stringify({
        campanello: b.id, citofono: corrente.citofono.id, nome: nomePersona(b), ora: Date.now(),
      }));
    } catch { /* memoria del browser non disponibile */ }
  });
  return a;
}

// Casella per il nuovo aggiornamento, sempre pronta sotto il campanello.
// Niente tasto Salva: Invio salva e passa al campanello successivo (con la casella vuota, passa e basta).
function casellaRapida(b) {
  const testo = crea('textarea', { rows: 1, placeholder: 'Nuovo aggiornamento (Invio per salvare)', 'aria-label': `Nuovo aggiornamento per ${nomePersona(b)}` });
  testo.enterKeyHint = 'send';
  const nonData = crea('input', { type: 'checkbox' });
  const opzioni = crea('label', { className: 'non-data' }, [nonData, crea('span', { textContent: 'Non aggiornare la data' })]);
  const box = crea('div', { className: 'rapida' }, [crea('div', { className: 'rapida-riga' }, [testo]), opzioni]);
  let inCorso = false;

  box.addEventListener('focusin', () => box.classList.add('aperta'));
  testo.addEventListener('input', () => {
    testo.style.height = 'auto';
    testo.style.height = Math.min(140, testo.scrollHeight) + 'px';
  });
  premendoInvio(testo, salva);

  async function salva() {
    if (inCorso) return;
    const t = testo.value.trim();
    if (!t) { vaiAlSuccessivo(b.id); return; }
    const conta = !nonData.checked;
    inCorso = true;
    testo.readOnly = true;
    box.classList.add('salvo');
    const { data, error, bozza } = await dati.salvaAggiornamento(b.id, t, conta, `${nomePersona(b)}, ${indirizzoCorrente()}`);
    inCorso = false;
    testo.readOnly = false;
    box.classList.remove('salvo');
    if (error) { messaggio(testoErrore(error), 4000); return; }   // il testo resta nella casella
    if (bozza) {
      // senza connessione: il testo è al sicuro sul telefono, nella barra "modifiche non inviate"
      b.ultimo_aggiornamento = { testo: `Da inviare: ${t}` };
      sostituisciRiga(b);
      vaiAlSuccessivo(b.id);
      return;
    }
    b.ultimo_aggiornamento = { testo: data.testo, data: data.data, autore: data.autore_nome, conta: data.conta_contatto };
    if (data.conta_contatto && (!b.ultimo_contatto || data.data > b.ultimo_contatto)) b.ultimo_contatto = data.data;
    if (b.nome || b.cognome) corrente.veloci.delete(b.id);
    sostituisciRiga(b);
    vaiAlSuccessivo(b.id);
    if (!conta) { messaggio('Salvato, data non aggiornata'); return; }
    const p = profilo();
    const n = p ? await dati.contattiDiOggi(p.id) : 0;
    messaggio(n ? `Salvato: contatto n. ${n} di oggi` : 'Salvato');
  }
  return box;
}

// Invio nella casella: salva invece di andare a capo. Alcune tastiere dei telefoni non segnalano il tasto
// come "Enter": per quelle si intercetta l'inserimento dell'a capo.
export function premendoInvio(casella, azione) {
  casella.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    azione();
  });
  casella.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
    e.preventDefault();
    azione();
  });
}

// Dopo l'aggiornamento di un campanello: cognome del successivo se è senza nome, altrimenti la sua casella
// dell'aggiornamento. Dopo l'ultimo campanello la tastiera si chiude.
function vaiAlSuccessivo(idCampanello) {
  const riga = scheda().querySelector(`.campanello[data-id="${idCampanello}"]`);
  let dopo = riga?.nextElementSibling;
  while (dopo && !dopo.classList.contains('campanello')) dopo = dopo.nextElementSibling;
  const destinazione = dopo?.querySelector('.nome-veloce input, .rapida textarea');
  if (destinazione) {
    destinazione.focus();
    destinazione.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } else {
    document.activeElement?.blur();
  }
}

function sostituisciRiga(b) {
  const vecchia = scheda().querySelector(`.campanello[data-id="${b.id}"]`);
  if (vecchia) vecchia.replaceWith(rigaCampanello(b));
}

// ---------- Dettagli del campanello ("Scheda") ----------

function dettaglioCampanello(b) {
  const modificabile = corrente.citofono.modificabile;
  const salva = async (campo, valore, input) => {
    const { error } = await dati.modificaCampanello(b.id, campo, valore, `${nomePersona(b)}, ${indirizzoCorrente()}: ${campo} "${valore || ''}"`);
    if (error) { messaggio(testoErrore(error)); input.value = b[campo] ?? ''; return; }
    b[campo] = valore || null;
    messaggio('Salvato', 1200);
    // aggiorna solo la testa della riga, così non si perde la casella in cui si sta scrivendo
    const riga = scheda().querySelector(`.campanello[data-id="${b.id}"] .campanello-testa`);
    if (riga) riga.replaceWith(testaCampanello(b));
  };
  const opz = (campo, extra = {}) => ({ campo, abilitato: modificabile, salva, ...extra });

  const listaStorico = crea('ul', { className: 'storico' }, [crea('li', { className: 'nota', textContent: 'Carico lo storico…' })]);
  caricaStorico(b.id, listaStorico);

  // Il numero non sta più nella riga (occupava spazio): si chiama da qui
  const telefoni = [b.telefono, b.telefono2].filter(Boolean);
  const dettaglio = crea('div', { className: 'dettaglio' }, [
    telefoni.length ? crea('div', { className: 'riga-pulsanti' }, [
      crea('span', { textContent: 'Chiama' }), ...telefoni.map((t) => linkTelefono(t, b))]) : null,
    crea('div', { className: 'griglia2' }, [
      casella('Nome', b.nome, opz('nome')),
      casella('Cognome', b.cognome, opz('cognome')),
      casella('Cellulare', b.telefono, opz('telefono', { tipo: 'tel' })),
      casella('Secondo cellulare', b.telefono2, opz('telefono2', { tipo: 'tel' })),
      casella('Subalterno', b.subalterno, opz('subalterno')),
      sceltaStato(b.stato, modificabile, salva),
    ]),
    casella('Comproprietari', b.comproprietari, opz('comproprietari')),
  ]);

  // Layer collegati e classificazione (crea un layer collegato, con i dati del campanello)
  const punti = b.punti || [];
  dettaglio.append(crea('div', { className: 'titoletto', textContent: 'Layer collegati' }));
  dettaglio.append(punti.length
    ? crea('div', { className: 'scelta-layer' }, punti.map((l) => pulsanteLayer(l.tipo, `Apri ${TIPI[l.tipo].nome.toLowerCase()}`, () => apriPunto(l.id))))
    : crea('p', { className: 'nota', textContent: 'Nessuno' }));
  if (modificabile) {
    const liberi = ELENCO_TIPI.filter((t) => !punti.some((l) => l.tipo === t));
    dettaglio.append(crea('div', { className: 'titoletto', textContent: 'Classifica il campanello' }));
    dettaglio.append(crea('div', { className: 'scelta-layer' }, liberi.map((t) => pulsanteLayer(t, `+ ${TIPI[t].nome}`, () => classifica(b, t)))));
  }
  dettaglio.append(crea('div', { className: 'titoletto', textContent: 'Storico' }), listaStorico);

  if (modificabile) {
    const elimina = crea('button', { type: 'button', className: 'pulsante piccolo pericolo', textContent: 'Elimina campanello' });
    elimina.addEventListener('click', async () => {
      const n = (b.punti || []).length;
      const ok = await chiediConferma(elimina.parentElement,
        `Eliminare il campanello di ${nomePersona(b)} con il suo storico? I contatti già fatti restano nel conteggio.`
        + (n ? ` ${n === 1 ? 'Il layer collegato resta' : `I ${n} layer collegati restano`} come puntini singoli, con i loro dati e lo storico.` : ''));
      if (!ok) return;
      const { data, error } = await dati.eliminaCampanello(b.id);
      if (error || !data?.length) { messaggio(error ? testoErrore(error) : 'Non eliminato: non hai il permesso.'); return; }
      corrente.campanelli = corrente.campanelli.filter((x) => x.id !== b.id);
      scheda().querySelector(`.campanello[data-id="${b.id}"]`)?.remove();
      aggiornaTestata();
      azioni.ricarica();
      messaggio('Campanello eliminato');
    });
    dettaglio.append(crea('div', { className: 'riga-pulsanti' }, [elimina]));
  }
  return dettaglio;
}

// Classifica il campanello: nuovo layer collegato. Nome, cognome, cellulare, via e civico
// sono quelli del campanello e del citofono (in comune), quindi già compilati.
async function classifica(b, tipo) {
  const c = corrente.citofono;
  const { data, error } = await classificaCampanello(c.id, b.id, tipo, campiIniziali(tipo));
  if (error) {
    messaggio(error.code === '23505' ? `Il campanello ha già: ${TIPI[tipo].nome}` : testoErrore(error), 4000);
    return;
  }
  b.punti = [...(b.punti || []), { id: data.id, tipo }].sort((x, y) => ELENCO_TIPI.indexOf(x.tipo) - ELENCO_TIPI.indexOf(y.tipo));
  b.layer = b.punti.map((l) => l.tipo);
  sostituisciRiga(b);
  azioni.ricarica();
  messaggio(`${TIPI[tipo].nome}: collegato al campanello`);
}

async function caricaStorico(idCampanello, lista) {
  const { data, error } = navigator.onLine ? await dati.storico(idCampanello) : { error: true };
  if (error) {
    const testo = navigator.onLine ? 'Storico non disponibile.' : 'Senza internet lo storico completo non si vede (c\'è solo l\'ultimo aggiornamento).';
    lista.replaceChildren(crea('li', { className: 'nota', textContent: testo }));
    return;
  }
  if (!data.length) { lista.replaceChildren(crea('li', { className: 'nota', textContent: 'Nessun aggiornamento' })); return; }
  lista.replaceChildren(...data.map((a) => crea('li', {}, [
    crea('span', { className: 'data', textContent: formattaData(a.data) }),
    crea('span', { textContent: a.testo }),
    crea('span', { className: 'autore', textContent: ` · ${nomeAutore(a.autore_nome)}` }),
    a.conta_contatto ? null : crea('span', { className: 'non-contato', textContent: ' (data non aggiornata)' }),
  ])));
}

async function aggiungiCampanello() {
  const c = corrente.citofono;
  const { data, error } = await dati.aggiungiCampanello(c.id, corrente.campanelli.length);
  if (error) { messaggio(testoErrore(error)); return; }
  const b = { ...data, layer: [], ultimo_aggiornamento: null };
  corrente.campanelli.push(b);
  const fondo = scheda().querySelector('.riga-pulsanti.fondo');
  fondo.before(rigaCampanello(b));
  aggiornaTestata();
  azioni.ricarica();
  const cognome = scheda().querySelector(`.campanello[data-id="${b.id}"] .nome-veloce [data-campo="cognome"]`);
  if (cognome) { cognome.scrollIntoView({ block: 'center' }); cognome.focus(); }
}

// ---------- Dopo una telefonata: "Aggiorno la data di ultimo contatto?" ----------

export function controllaChiamata() {
  let chiamata;
  try { chiamata = JSON.parse(sessionStorage.getItem(CHIAVE_CHIAMATA) || 'null'); } catch { chiamata = null; }
  if (!chiamata) return;
  // si aspetta di essere tornati nell'app almeno qualche secondo dopo aver toccato il numero
  if (Date.now() - chiamata.ora < 3000) return;
  sessionStorage.removeItem(CHIAVE_CHIAMATA);
  if (Date.now() - chiamata.ora > CHIAMATA_VALIDA_MS) return;

  document.querySelector('.domanda-chiamata')?.remove();
  const si = crea('button', { type: 'button', className: 'pulsante principale', textContent: 'Sì' });
  const no = crea('button', { type: 'button', className: 'pulsante', textContent: 'No' });
  const box = crea('div', { className: 'domanda-chiamata', role: 'alertdialog' }, [
    crea('p', { textContent: `Hai chiamato ${chiamata.nome}. Aggiorno la data di ultimo contatto?` }),
    crea('div', { className: 'riga-pulsanti' }, [si, no]),
  ]);
  no.addEventListener('click', () => box.remove());
  si.addEventListener('click', async () => {
    si.disabled = true;
    // chiamata da un puntino singolo: l'aggiornamento va sul puntino; altrimenti sul campanello
    const { error, bozza } = chiamata.campanello
      ? await dati.salvaAggiornamento(chiamata.campanello, 'Telefonata', true, chiamata.nome)
      : await salvaAggiornamentoPunto(chiamata.punto, 'Telefonata', true, chiamata.nome);
    if (error) { si.disabled = false; messaggio(testoErrore(error)); return; }
    box.remove();
    if (bozza) return;   // senza connessione: resta tra le modifiche da inviare
    messaggio('Data aggiornata: scrivi pure cosa vi siete detti');
    if (chiamata.punto) {
      await apriPunto(chiamata.punto, { mantieniScorrimento: true });
      scheda().querySelector('.rapida textarea')?.scrollIntoView({ block: 'center' });
      return;
    }
    await apriCitofono(chiamata.citofono, { mantieniScorrimento: true });
    const casellaTesto = scheda().querySelector(`.campanello[data-id="${chiamata.campanello}"] .rapida textarea`);
    casellaTesto?.scrollIntoView({ block: 'center' });
  });
  document.querySelector('.area-mappa').append(box);
}

// Esc chiude la scheda (sul computer)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && corrente && !document.querySelector('.conferma')) chiudiScheda();
});
