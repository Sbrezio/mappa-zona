// Scheda di un layer (traccia, notizia, informatore...), nello stesso riquadro della scheda del citofono.
// Come nel prototipo: in alto la casella per l'aggiornamento (per i layer collegati è lo storico del
// campanello, in comune), poi i campi del tipo, poi "Persona e indirizzo" (in comune con il campanello),
// lo storico e i pulsanti: trasforma, collega o apri citofono, sposta, elimina.
// Qui ci sono anche l'elenco del puntino di gruppo, la scelta del campanello da collegare
// e il pannello "Aggiungi" del pulsante "+".
// Tutto costruito con elementi DOM: i testi degli utenti non vengono mai interpretati come HTML.

import { crea, formattaData, nomePersona, messaggio, chiediConferma, testoErrore, oggi, nomeAutore } from './aiuti.js';
import { TIPI, ELENCO_TIPI, CAMPI, SCELTE, testoScuro, etichettaCampo } from './tipi.js';
import * as dati from './punti.js';
import * as datiCitofoni from './citofoni.js';
import { apriCitofono, chiudiScheda, CHIAVE_CHIAMATA } from './scheda-citofono.js';
import { ricaricaCitofoni, scegliCitofono, rendiVisibileCoordinata } from './citofoni-mappa.js';
import { evidenziaPunto, coordinataPunto, spostaPuntoSingolo, spostaGruppo } from './punti-mappa.js';
import { mostraMenu, nascondiMenu } from './menu-mappa.js';
import { profilo } from './accesso.js';

const scheda = () => document.getElementById('scheda');
let attuale = null;   // punto aperto (come lo restituisce scheda_punto)

// Campi già compilati quando nasce un layer di questo tipo
export function campiIniziali(tipo) {
  if (tipo === 'notizia') return { stato: 'aperta' };
  if (tipo === 'cliente_passato') return { data_vendita: oggi() };
  return {};
}

// La scheda del citofono si apre al posto di questa: si dimentica il punto aperto
export function lasciaPunto() {
  attuale = null;
  evidenziaPunto(null);
  nascondiMenu();
}

function chiudi() {
  chiudiScheda();   // chiama anche lasciaPunto()
}

// Testata comune: pallino del colore, titolo, sottotitolo, ×
function testata(titolo, sotto, colore) {
  const x = crea('button', { type: 'button', className: 'chiudi', 'aria-label': 'Chiudi', textContent: '×' });
  x.addEventListener('click', chiudi);
  return crea('div', { className: 'scheda-testa' }, [
    colore ? crea('span', { className: 'pallino', style: `background:${colore}` }) : null,
    crea('div', {}, [
      crea('h2', { textContent: titolo }),
      sotto ? crea('div', { className: 'sotto', textContent: sotto }) : null,
    ]),
    x,
  ]);
}

function mostra(...figli) {
  const el = scheda();
  el.replaceChildren(...figli);
  el.hidden = false;
  el.scrollTop = 0;
}

// ---------- Scheda del layer ----------

export async function apriPunto(id, { nuovo = false, mantieniScorrimento = false } = {}) {
  const el = scheda();
  const scorrimento = el.scrollTop;
  if (!attuale || attuale.id !== id) {
    chiudiScheda();
    el.replaceChildren(crea('div', { className: 'scheda-carico', textContent: 'Carico…' }));
    el.hidden = false;
  }
  const { data, error, daMemoria } = await dati.caricaSchedaPunto(id);
  if (daMemoria) messaggio('Senza internet: scheda letta prima che cadesse la linea.');
  if (error || !data) {
    chiudi();
    messaggio(error ? testoErrore(error) : 'Layer non trovato: forse è stato eliminato.');
    return;
  }
  attuale = data;
  disegnaPunto(nuovo);
  if (mantieniScorrimento) el.scrollTop = scorrimento;
  if (data.collegato) evidenziaPunto(data.citofono_id, data.tipo);
  else {
    evidenziaPunto(data.id);
    rendiVisibileCoordinata(coordinataPunto(data.id));
  }
  menuPunto(data);
}

// Tre puntini accanto al puntino: Sposta ed Elimina (solo se la zona si può modificare)
function menuPunto(p) {
  if (!p.modificabile) { nascondiMenu(); return; }
  mostraMenu([
    { testo: 'Sposta puntino', azione: () => {
      const id = p.id;
      const poi = () => apriPunto(id);
      chiudi();
      if (p.collegato) spostaGruppo(p.citofono_id, p.tipo, poi);
      else spostaPuntoSingolo(id, poi);
    } },
    { testo: p.collegato ? 'Elimina questo layer' : 'Elimina puntino', pericolo: true, azione: (ancora) => elimina(p, ancora) },
  ]);
}

function disegnaPunto(nuovo) {
  const p = attuale;
  const tipo = TIPI[p.tipo];
  const modificabile = p.modificabile;
  const sotto = p.collegato
    ? `Collegato al campanello di ${nomePersona(p)}, ${[p.via, p.civico].filter(Boolean).join(' ') || 'citofono senza via'}`
    : 'Puntino singolo, non collegato a un campanello';
  const corpo = crea('div', { className: 'scheda-corpo scheda-layer' });

  if (!modificabile) corpo.append(crea('p', { className: 'avviso-lettura', textContent: 'Sola lettura: questa zona non è tua.' }));
  if (p.telefono) corpo.append(crea('div', { className: 'riga-pulsanti' }, [crea('span', { textContent: 'Chiama' }), linkTelefono(p.telefono)]));

  corpo.append(crea('div', { className: 'ultimo' }, [
    crea('span', { className: 'data', textContent: p.ultimo_contatto ? `Ultimo contatto ${formattaData(p.ultimo_contatto)}` : 'Mai contattato' }),
    p.storico[0] ? crea('span', { textContent: p.storico[0].testo }) : null,
  ]));
  if (modificabile) corpo.append(casellaAggiornamento(p));

  // campi del tipo
  for (const [chiave, etichetta, genere] of CAMPI[p.tipo] || []) corpo.append(campoTipo(chiave, etichetta, genere, modificabile));
  corpo.append(casella('Da ricontattare il', p.da_ricontattare, { tipo: 'date', abilitato: modificabile, salva: (v) => salvaColonna('da_ricontattare', v || null) }));

  // dati portati da un campanello eliminato o da un tipo precedente: si vedono e si modificano
  const previsti = new Set((CAMPI[p.tipo] || []).map(([k]) => k).concat(['data_info']));
  const altri = Object.keys(p.campi || {}).filter((k) => !previsti.has(k) && p.campi[k] !== null && p.campi[k] !== '');
  if (altri.length) {
    corpo.append(crea('div', { className: 'titoletto', textContent: 'Altri dati' }));
    for (const k of altri) corpo.append(campoTipo(k, etichettaCampo(k), 'testo', modificabile));
  }

  corpo.append(personaEIndirizzo(p, modificabile, nuovo));

  // altri layer dello stesso campanello
  if (p.altri_layer.length) {
    corpo.append(crea('div', { className: 'titoletto', textContent: 'Altri layer dello stesso campanello' }));
    corpo.append(crea('div', { className: 'scelta-layer' }, p.altri_layer.map((l) => pulsanteLayer(l.tipo, `Apri ${TIPI[l.tipo].nome.toLowerCase()}`, () => apriPunto(l.id)))));
  }

  corpo.append(crea('div', { className: 'titoletto', textContent: p.collegato ? 'Storico (in comune con il campanello)' : 'Storico' }));
  corpo.append(listaStorico(p.storico));
  if (p.created_by_nome) {
    corpo.append(crea('p', { className: 'nota', textContent: `Inserito da ${p.created_by_nome} il ${formattaData(p.created_at?.slice(0, 10))}` }));
  }
  corpo.append(pulsantiFondo(p, modificabile));

  mostra(testata(`${tipo.nome}: ${nomePersona(p)}`, sotto, tipo.colore), corpo);
  if (nuovo) corpo.querySelector('.persona [data-campo="cognome"]')?.focus();
}

// Casella collegata a un valore: salva quando si esce dalla casella
function casella(etichetta, valore, { tipo = 'text', area = false, abilitato, salva, campo } = {}) {
  const input = area ? crea('textarea', { rows: 2, value: valore ?? '' }) : crea('input', { type: tipo, value: valore ?? '' });
  if (campo) input.dataset.campo = campo;
  input.disabled = !abilitato;
  if (tipo === 'tel') input.inputMode = 'tel';
  input.addEventListener('change', async () => {
    const ok = await salva(input.value.trim(), input);
    if (ok === false) input.value = valore ?? '';
    else valore = input.value.trim();
  });
  return crea('label', { className: 'campo-scheda' }, [crea('span', { textContent: etichetta }), input]);
}

function campoTipo(chiave, etichetta, genere = 'testo', abilitato) {
  const p = attuale;
  const valore = chiave === 'info' ? p.info : p.campi?.[chiave];
  const salva = (v, input) => (chiave === 'info' ? salvaInfo(v) : salvaCampo(chiave, v, input));

  if (genere === 'scelta') {
    const select = crea('select', {}, [crea('option', { value: '', textContent: '' }),
      ...SCELTE[chiave].map((s) => crea('option', { value: s, textContent: s, selected: s === valore }))]);
    select.disabled = !abilitato;
    select.addEventListener('change', () => salva(select.value, select));
    return crea('label', { className: 'campo-scheda' }, [crea('span', { textContent: etichetta }), select]);
  }
  let testoEtichetta = etichetta;
  if (chiave === 'info' && p.tipo === 'notizia' && p.campi?.data_info) testoEtichetta += ` (${formattaData(p.campi.data_info)})`;
  const tipoInput = { data: 'date', link: 'url', email: 'email' }[genere] || 'text';
  const campo = casella(testoEtichetta, valore, { tipo: tipoInput, area: genere === 'area', abilitato, salva });
  // link dell'annuncio: si apre solo se è un indirizzo web vero (http o https)
  if (genere === 'link' && /^https?:\/\//i.test(valore || '')) {
    campo.append(crea('a', { href: valore, target: '_blank', rel: 'noopener noreferrer', className: 'apri-link', textContent: 'Apri l\'annuncio' }));
  }
  return campo;
}

async function salvaColonna(colonna, valore) {
  const { error } = await dati.modificaPunto(attuale.id, { [colonna]: valore }, `${descrivi(attuale)}: ${colonna} "${valore || ''}"`);
  if (error) { messaggio(testoErrore(error)); return false; }
  attuale[colonna] = valore;
  messaggio('Salvato', 1200);
  return true;
}

// Info utili: sulla notizia si segna anche la data della modifica (data automatica della specifica)
async function salvaInfo(valore) {
  const p = attuale;
  const valori = { info: valore || null };
  if (p.tipo === 'notizia') valori.campi = { ...p.campi, data_info: oggi() };
  const { error } = await dati.modificaPunto(p.id, valori, `${descrivi(p)}: info "${valore || ''}"`);
  if (error) { messaggio(testoErrore(error)); return false; }
  Object.assign(p, valori);
  messaggio('Salvato', 1200);
  return true;
}

async function salvaCampo(chiave, valore, input) {
  const p = attuale;
  const campi = { ...p.campi, [chiave]: valore || null };
  if (!valore) delete campi[chiave];
  const { error } = await dati.modificaPunto(p.id, { campi }, `${descrivi(p)}: ${chiave} "${valore || ''}"`);
  if (error) { messaggio(testoErrore(error)); if (input) input.value = p.campi?.[chiave] ?? ''; return false; }
  p.campi = campi;
  messaggio('Salvato', 1200);
  // notizia venduta da noi: si propone di trasformarla in Cliente passato
  if (p.tipo === 'notizia' && chiave === 'stato' && valore === 'venduto da noi' && input && navigator.onLine) {
    const ok = await chiediConferma(input.closest('label'), 'Venduto da noi: trasformo la notizia in Cliente passato?', 'Sì, trasforma');
    if (ok) await trasforma('cliente_passato');
  }
  return true;
}

// ---------- Persona e indirizzo (in comune con il campanello) ----------

function personaEIndirizzo(p, modificabile, nuovo) {
  const salva = (campo) => async (valore) => {
    let error;
    const descrizione = `${descrivi(p)}: ${campo} "${valore || ''}"`;
    if (!p.collegato) ({ error } = await dati.modificaPunto(p.id, { [campo]: valore || null }, descrizione));
    else if (campo === 'via' || campo === 'civico') ({ error } = await datiCitofoni.modificaCitofono(p.citofono_id, campo, valore, descrizione));
    else ({ error } = await datiCitofoni.modificaCampanello(p.campanello_id, campo, valore, descrizione));
    if (error) { messaggio(testoErrore(error)); return false; }
    p[campo] = valore || null;
    messaggio('Salvato', 1200);
    if (campo === 'nome' || campo === 'cognome') {
      scheda().querySelector('.scheda-testa h2').textContent = `${TIPI[p.tipo].nome}: ${nomePersona(p)}`;
    }
    if (campo === 'telefono' || campo === 'via' || campo === 'civico') ricaricaCitofoni();
    return true;
  };
  const opz = (campo, extra = {}) => ({ campo, abilitato: modificabile, salva: salva(campo), ...extra });
  const cognome = casella('Cognome', p.cognome, opz('cognome'));
  const nome = casella('Nome', p.nome, opz('nome'));
  return crea('details', { className: 'blocco persona', open: !p.collegato || nuovo }, [
    crea('summary', { textContent: p.collegato ? 'Persona e indirizzo (in comune con il campanello)' : 'Persona e indirizzo' }),
    crea('div', { className: 'griglia2' }, [
      cognome, nome,
      casella('Cellulare', p.telefono, opz('telefono', { tipo: 'tel' })),
      crea('label', { className: 'campo-scheda' }, [
        crea('span', { textContent: 'Comune (dalla posizione)' }),
        crea('input', { type: 'text', value: p.comune ?? 'Fuori dai comuni caricati', disabled: true }),
      ]),
      casella('Via', p.via, opz('via')),
      casella('Civico', p.civico, opz('civico')),
    ]),
  ]);
}

// ---------- Aggiornamento e storico ----------

function casellaAggiornamento(p) {
  const etichetta = p.collegato ? 'Aggiornamento (in comune con il campanello)' : 'Nuovo aggiornamento';
  const testo = crea('textarea', { rows: 1, placeholder: 'Nuovo aggiornamento', 'aria-label': etichetta });
  const salva = crea('button', { type: 'button', className: 'pulsante principale', textContent: 'Salva' });
  const nonData = crea('input', { type: 'checkbox' });
  const box = crea('div', { className: 'rapida' }, [
    crea('div', { className: 'rapida-riga' }, [testo, salva]),
    crea('label', { className: 'non-data' }, [nonData, crea('span', { textContent: 'Non aggiornare la data' })]),
  ]);
  box.addEventListener('focusin', () => box.classList.add('aperta'));
  testo.addEventListener('input', () => { testo.style.height = 'auto'; testo.style.height = Math.min(140, testo.scrollHeight) + 'px'; });
  testo.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); salva.click(); } });
  salva.addEventListener('click', async () => {
    const t = testo.value.trim();
    if (!t) { testo.focus(); return; }
    const conta = !nonData.checked;
    salva.disabled = true;
    salva.textContent = 'Salvo…';
    const { error, bozza } = await salvaAggiornamento(p, t, conta);
    salva.disabled = false;
    salva.textContent = 'Salva';
    if (error) { messaggio(testoErrore(error), 4000); return; }
    if (bozza) {
      // senza connessione: il testo è al sicuro sul telefono, nella barra "modifiche non inviate"
      testo.value = '';
      testo.placeholder = `Da inviare: ${t}`;
      return;
    }
    await apriPunto(p.id, { mantieniScorrimento: true });
    if (!conta) { messaggio('Salvato, data non aggiornata'); return; }
    const io = profilo();
    const n = io ? await datiCitofoni.contattiDiOggi(io.id) : 0;
    messaggio(n ? `Salvato: contatto n. ${n} di oggi` : 'Salvato');
  });
  return box;
}

// Per i layer collegati l'aggiornamento va nello storico del campanello (in comune)
function salvaAggiornamento(p, testo, conta) {
  return p.collegato
    ? datiCitofoni.salvaAggiornamento(p.campanello_id, testo, conta, descrivi(p))
    : dati.salvaAggiornamentoPunto(p.id, testo, conta, descrivi(p));
}

// Tipo e persona del layer (per l'elenco delle modifiche non inviate)
function descrivi(p) {
  return `${TIPI[p.tipo].nome}: ${nomePersona(p)}`;
}

function listaStorico(storico) {
  if (!storico.length) return crea('ul', { className: 'storico' }, [crea('li', { className: 'nota', textContent: 'Nessun aggiornamento' })]);
  return crea('ul', { className: 'storico' }, storico.map((a) => crea('li', {}, [
    crea('span', { className: 'data', textContent: formattaData(a.data) }),
    crea('span', { textContent: a.testo }),
    crea('span', { className: 'autore', textContent: ` · ${nomeAutore(a.autore)}` }),
    a.conta ? null : crea('span', { className: 'non-contato', textContent: ' (data non aggiornata)' }),
  ])));
}

function linkTelefono(numero) {
  const p = attuale;
  const a = crea('a', { className: 'telefono', href: `tel:${numero.replace(/[^\d+]/g, '')}`, textContent: numero });
  a.addEventListener('click', () => {
    try {
      sessionStorage.setItem(CHIAVE_CHIAMATA, JSON.stringify(p.collegato
        ? { campanello: p.campanello_id, citofono: p.citofono_id, punto: p.id, nome: nomePersona(p), ora: Date.now() }
        : { punto: p.id, nome: nomePersona(p), ora: Date.now() }));
    } catch { /* memoria del browser non disponibile */ }
  });
  return a;
}

// ---------- Pulsanti in fondo ----------

function pulsantiFondo(p, modificabile) {
  const riga = crea('div', { className: 'riga-pulsanti fondo' });
  const pulsante = (testo, azione, classi = '') => {
    const b = crea('button', { type: 'button', className: `pulsante ${classi}`.trim(), textContent: testo });
    b.addEventListener('click', () => azione(b));
    riga.append(b);
    return b;
  };
  if (modificabile && p.tipo === 'traccia') pulsante('Trasforma in notizia', () => trasforma('notizia'), 'principale');
  if (p.collegato) pulsante('Apri citofono', () => apriCitofono(p.citofono_id));
  else if (modificabile) pulsante('Collega a un campanello', () => avviaCollegamento(p));
  return riga;
}

async function elimina(p, ancora) {
  const riepilogo = p.collegato ? riepilogoLayer(p) : '';
  const testo = p.collegato
    ? `Eliminare questo layer (${TIPI[p.tipo].nome})? Il campanello resta con tutte le sue informazioni e con gli altri layer collegati.`
      + (riepilogo ? ' I dati del layer restano scritti nello storico del campanello.' : '')
    : `Eliminare il puntino (${TIPI[p.tipo].nome}) con il suo storico? I contatti già fatti restano nel conteggio.`;
  const ok = await chiediConferma(ancora, testo);
  if (!ok) return;
  const { error } = await dati.eliminaPunto(p.id, riepilogo);
  if (error) { messaggio(testoErrore(error)); return; }
  nascondiMenu();
  messaggio(p.collegato ? 'Layer eliminato: il campanello resta' : 'Puntino eliminato');
  await ricaricaCitofoni();
  if (p.collegato) apriCitofono(p.citofono_id);
  else chiudi();
}

// Testo con i dati propri del layer (campi del tipo, altri dati, data da ricontattare):
// eliminando un layer collegato si scrive nello storico del campanello, così non si perde nulla.
// Nome, cognome, cellulare e indirizzo sono già nel campanello e nel citofono.
function riepilogoLayer(p) {
  const parti = [];
  const visti = new Set(['data_info']);
  const aggiungi = (etichetta, valore) => {
    if (valore === null || valore === undefined || String(valore).trim() === '') return;
    const v = /^\d{4}-\d{2}-\d{2}$/.test(valore) ? formattaData(valore) : String(valore).trim();
    parti.push(`${etichetta}: ${v}`);
  };
  for (const [chiave, etichetta] of CAMPI[p.tipo] || []) {
    visti.add(chiave);
    aggiungi(etichetta, chiave === 'info' ? p.info : p.campi?.[chiave]);
  }
  for (const [k, v] of Object.entries(p.campi || {})) if (!visti.has(k)) aggiungi(etichettaCampo(k), v);
  if (!visti.has('info')) aggiungi('Informazioni', p.info);
  aggiungi('Da ricontattare il', p.da_ricontattare);
  if (!parti.length) return '';
  return `Eliminato il layer ${TIPI[p.tipo].nome}. Dati: ${parti.join('; ')}`;
}

// Traccia → notizia; notizia venduta da noi → cliente passato. Nessun dato si perde:
// i campi restano (quelli che il nuovo tipo non ha si vedono in "Altri dati") e si scrive una nota.
async function trasforma(nuovoTipo) {
  const p = attuale;
  const valori = { tipo: nuovoTipo, campi: { ...p.campi } };
  if (nuovoTipo === 'notizia') valori.campi.stato = valori.campi.stato || 'aperta';
  if (nuovoTipo === 'cliente_passato') {
    valori.campi.data_vendita = valori.campi.data_vendita || oggi();
    // le info utili della notizia non sono "informazioni personali": restano in un campo a parte
    if (p.info) { valori.campi.info_notizia = p.info; valori.info = null; }
  }
  const { error } = await dati.modificaPunto(p.id, valori);
  if (error) {
    messaggio(error.code === '23505' ? `Questo campanello ha già un layer "${TIPI[nuovoTipo].nome}".` : testoErrore(error), 5000);
    return;
  }
  await salvaAggiornamento(p, `${TIPI[p.tipo].nome} trasformata in ${TIPI[nuovoTipo].nome.toLowerCase()}`, false);
  await ricaricaCitofoni();
  await apriPunto(p.id);
  messaggio(`Ora è: ${TIPI[nuovoTipo].nome}`);
}

// ---------- Collegare un puntino singolo a un campanello ----------

function avviaCollegamento(p) {
  const id = p.id;
  scegliCitofono('Tocca il citofono a cui collegare questo puntino', (idCitofono) => sceltaCampanello(id, idCitofono), () => apriPunto(id));
}

async function sceltaCampanello(idPunto, idCitofono) {
  const [{ data: s, error }, { data: p }] = await Promise.all([datiCitofoni.caricaScheda(idCitofono), dati.caricaSchedaPunto(idPunto)]);
  if (error || !s || !p) { messaggio(error ? testoErrore(error) : 'Citofono non trovato'); return; }
  attuale = p;
  const c = s.citofono;
  const corpo = crea('div', { className: 'scheda-corpo' });
  if (!c.modificabile) corpo.append(crea('p', { className: 'avviso-lettura', textContent: 'Questo citofono è in una zona non tua: non puoi collegarlo.' }));

  const collega = async (idCampanello) => {
    const { error: e } = await dati.collegaPunto(idPunto, idCampanello);
    if (e) { messaggio(e.code === '23505' ? 'Il campanello ha già un layer di questo tipo.' : testoErrore(e), 5000); return; }
    await ricaricaCitofoni();
    await apriPunto(idPunto);
    messaggio('Collegato al campanello');
  };

  for (const b of s.campanelli) {
    const gia = (b.layer || []).includes(p.tipo);
    const pulsante = crea('button', { type: 'button', className: 'pulsante piccolo principale', textContent: 'Collega', disabled: gia || !c.modificabile });
    pulsante.addEventListener('click', () => collega(b.id));
    corpo.append(crea('div', { className: 'riga-elenco' }, [
      crea('div', { className: 'riga-elenco-testo' }, [
        crea('b', { textContent: nomePersona(b) }),
        crea('div', { className: 'nota', textContent: gia ? `Ha già: ${TIPI[p.tipo].nome}` : (b.stato || '') }),
      ]),
      pulsante,
    ]));
  }
  const fondo = crea('div', { className: 'riga-pulsanti fondo' });
  if (c.modificabile) {
    const nuovo = crea('button', { type: 'button', className: 'pulsante', textContent: '+ Nuovo campanello con questi dati' });
    nuovo.addEventListener('click', async () => {
      const { data: b, error: e } = await datiCitofoni.aggiungiCampanello(c.id, s.campanelli.length);
      if (e) { messaggio(testoErrore(e)); return; }
      collega(b.id);
    });
    fondo.append(nuovo);
  }
  const annulla = crea('button', { type: 'button', className: 'pulsante', textContent: 'Annulla' });
  annulla.addEventListener('click', () => apriPunto(idPunto));
  fondo.append(annulla);
  corpo.append(fondo);

  mostra(testata('Scegli il campanello', [c.via, c.civico].filter(Boolean).join(' ') || 'Citofono senza via', TIPI[p.tipo].colore), corpo);
}

// ---------- Elenco del puntino di gruppo ----------

export async function apriGruppo(idCitofono, tipo) {
  const { data, error } = await dati.puntiDelGruppo(idCitofono, tipo);
  if (error) { messaggio(testoErrore(error)); return; }
  if (data.length === 1) { apriPunto(data[0].id); return; }
  if (!data.length) { ricaricaCitofoni(); return; }
  chiudiScheda();
  attuale = null;
  evidenziaPunto(idCitofono, tipo);
  data.sort((a, b) => (a.campanello?.ordine ?? 0) - (b.campanello?.ordine ?? 0));
  const c = data[0].citofono || {};
  const corpo = crea('div', { className: 'scheda-corpo' });
  for (const l of data) {
    const b = l.campanello || {};
    const apri = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Apri' });
    apri.addEventListener('click', () => apriPunto(l.id));
    corpo.append(crea('div', { className: 'riga-elenco' }, [
      crea('div', { className: 'riga-elenco-testo' }, [
        crea('b', { textContent: nomePersona(b) }),
        crea('div', { className: 'nota', textContent: [b.ultimo_contatto ? formattaData(b.ultimo_contatto) : 'Mai contattato', l.info].filter(Boolean).join(' · ') }),
      ]),
      apri,
    ]));
  }
  const citofono = crea('button', { type: 'button', className: 'pulsante', textContent: 'Apri citofono' });
  citofono.addEventListener('click', () => apriCitofono(idCitofono));
  corpo.append(crea('div', { className: 'riga-pulsanti fondo' }, [citofono]));
  mostra(testata(`${TIPI[tipo].plurale}: ${data.length}`, [c.via, c.civico].filter(Boolean).join(' '), TIPI[tipo].colore), corpo);
  const { data: primo } = await dati.caricaSchedaPunto(data[0].id);
  if (primo?.modificabile) {
    mostraMenu([
      { testo: 'Sposta puntino', azione: () => { chiudi(); spostaGruppo(idCitofono, tipo, () => apriGruppo(idCitofono, tipo)); } },
    ]);
  }
}

// ---------- Pannello "Aggiungi" del pulsante + ----------

// Scelta di cosa aggiunge il "+" (resta impostata finché non la si cambia)
export function apriAggiungi(scegli, attuale) {
  chiudiScheda();
  const corpo = crea('div', { className: 'scheda-corpo' });
  const citofono = crea('button', {
    type: 'button',
    className: `pulsante grande${attuale === 'citofono' ? ' principale' : ''}`,
    textContent: attuale === 'citofono' ? 'Citofono (impostato)' : 'Citofono',
  });
  citofono.addEventListener('click', () => scegli('citofono'));
  corpo.append(citofono);
  corpo.append(crea('div', { className: 'titoletto', textContent: 'Puntino singolo, non legato a un campanello' }));
  corpo.append(crea('div', { className: 'scelta-layer' }, ELENCO_TIPI.map((t) => {
    const b = pulsanteLayer(t, t === attuale ? `${TIPI[t].nome} (impostato)` : TIPI[t].nome, () => scegli(t));
    if (t === attuale) b.classList.add('scelto');
    return b;
  })));
  corpo.append(crea('p', { className: 'nota', textContent: 'Per un layer legato a un campanello: apri il citofono, tocca "Scheda" sul campanello e scegli il layer. I dati si compilano da soli.' }));
  mostra(testata('Cosa aggiunge il +', 'Scegli: resta impostato finché non lo cambi'), corpo);
}

// Pulsante con il bordo e il pallino del colore del tipo
export function pulsanteLayer(tipo, testo, azione) {
  const b = crea('button', { type: 'button', className: 'pulsante-layer', style: `border-color:${TIPI[tipo].colore}` }, [
    crea('span', { className: 'pallino', style: `background:${TIPI[tipo].colore}` }),
    crea('span', { textContent: testo }),
  ]);
  b.addEventListener('click', azione);
  return b;
}

// Etichetta colorata del tipo (righe dei campanelli)
export function etichettaTipo(tipo) {
  const col = TIPI[tipo].colore;
  return crea('span', { className: 'etichetta', style: `background:${col};color:${testoScuro(col) ? '#111' : '#fff'}`, textContent: TIPI[tipo].nome });
}

// Esc chiude la scheda (sul computer)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && attuale && !document.querySelector('.conferma')) chiudi();
});

