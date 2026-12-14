// Cruscotto completo dei contatti (specifica, sezione 8): si apre toccando il mini cruscotto
// o da Impostazioni, "Contatti". Sta dove sta la scheda del citofono.
// - Persone: ognuno vede sé stesso; l'host tutti; i colleghi gli altri solo se l'host lo permette.
// - Periodo: oggi, settimana, mese, da inizio anno, oppure dal ... al ....
// - Obiettivo del mese (lo fissa solo l'host) e ferie (le segna la persona per sé, l'host per tutti),
//   con il calendario del mese: sabati, domeniche e festivi nazionali sono già esclusi.
// - Promemoria "da ricontattare": date passate, oggi, prossimi 7 giorni, nelle proprie sottozone.
// Tutto con elementi DOM e textContent: nessun testo degli utenti inserito come HTML.

import { crea, oggi, formattaData, nomePersona, messaggio, testoErrore } from './aiuti.js';
import { laMappa } from './mappa.js';
import { chiudiScheda } from './scheda-citofono.js';
import { apriPunto } from './scheda-punto.js';
import { chiudiGestione } from './gestione.js';
import { chiudiZone } from './pannello-zone.js';
import { modoCorrente } from './modo-mappa.js';
import { TIPI } from './tipi.js';
import {
  settimanaDi, ultimoDelMese, riepilogo, datiMese, nonLavorativo, giorniDelMese, daTesto, nomeMese, meseVicino,
  aggiungiGiorni, festivi,
} from './calendario-lavoro.js';
import * as dati from './contatti.js';
import { aggiornaMini } from './mini-cruscotto.js';

const PERIODI = [['oggi', 'Oggi'], ['settimana', 'Settimana'], ['mese', 'Mese'], ['anno', 'Da inizio anno'], ['scelta', 'Periodo a scelta']];
const MAX_GIORNI = 400;
// Scritta del riquadro dell'obiettivo secondo il periodo scelto
const ETICHETTE_OBIETTIVO = {
  oggi: 'Obiettivo di oggi', settimana: 'Obiettivo della settimana', mese: 'Obiettivo del mese',
  anno: 'Obiettivo fino a oggi', scelta: 'Obiettivo del periodo',
};

let pannello = null;
let io = null;
let sonoHost = false;
let elencoPersone = [];          // persone visibili
let scelte = null;               // Set degli id scelti
let periodo = 'mese';
let sceltaDal = null;
let sceltaAl = null;
let meseObiettivo = null;
let personaObiettivo = null;
let disegnoN = 0;                // per scartare risposte arrivate tardi
let vista = 'fatti';             // 'fatti' (contatti fatti e promemoria) oppure 'obiettivo' (obiettivo e ferie)
let possoObiettivo = false;      // il collega può cambiare il proprio obiettivo (permesso dato dall'host)

export function attivaContatti(profilo) {
  io = profilo;
  sonoHost = profilo.ruolo === 'host';
  pannello = crea('section', { className: 'scheda pannello-contatti', hidden: true, 'aria-label': 'Contatti e obiettivi' });
  document.querySelector('.area-mappa').append(pannello);
  laMappa().on('singleclick', () => { if (!pannello.hidden && !modoCorrente()) chiudiContatti(); });
}

export async function apriContatti() {
  chiudiScheda();
  chiudiGestione();
  chiudiZone();
  pannello.hidden = false;
  pannello.scrollTop = 0;
  const t = oggi();
  if (!scelte) {
    scelte = new Set([io.id]);
    sceltaDal = `${t.slice(0, 7)}-01`;
    sceltaAl = t;
  }
  meseObiettivo = t.slice(0, 7);
  personaObiettivo = personaObiettivo || io.id;
  pannello.replaceChildren();   // si riparte da capo (pannello vuoto = prima volta)
  try {
    [elencoPersone, possoObiettivo] = await Promise.all([
      dati.persone(),
      sonoHost ? true : dati.possoCambiareObiettivo(io.id),
    ]);
  } catch (e) {
    elencoPersone = [{ id: io.id, nome: io.nome_visualizzato, ruolo: io.ruolo, eliminato: false, io: true }];
  }
  // si tengono solo le persone ancora visibili
  for (const id of [...scelte]) if (!elencoPersone.some((p) => p.id === id)) scelte.delete(id);
  if (!scelte.size) scelte.add(io.id);
  disegna();
}

export function chiudiContatti() {
  if (!pannello) return;
  pannello.hidden = true;
  pannello.replaceChildren();
}

export function contattiAperto() {
  return !!pannello && !pannello.hidden;
}

// ---------- Periodo ----------

function intervallo() {
  const t = oggi();
  if (periodo === 'oggi') return [t, t];
  if (periodo === 'settimana') return settimanaDi(t);
  if (periodo === 'mese') return [`${t.slice(0, 7)}-01`, ultimoDelMese(t.slice(0, 7))];
  if (periodo === 'anno') return [`${t.slice(0, 4)}-01-01`, t];
  return [sceltaDal, sceltaAl];
}

function descriviPeriodo(dal, al) {
  if (dal === al) return formattaData(dal);
  return `dal ${formattaData(dal)} al ${formattaData(al)}`;
}

const nomeDi = (id) => {
  const p = elencoPersone.find((x) => x.id === id);
  if (!p) return '';
  return p.eliminato ? `${p.nome}, ex collega` : p.nome;
};

// ---------- Disegno ----------

function disegna() {
  const n = ++disegnoN;
  const scorrimento = pannello.scrollTop;
  const chiudi = crea('button', { type: 'button', className: 'chiudi', textContent: '×', 'aria-label': 'Chiudi' });
  chiudi.addEventListener('click', chiudiContatti);
  const corpo = crea('div', { className: 'scheda-corpo' });
  // Due parti separate: i contatti fatti da una parte, obiettivo e ferie dall'altra
  const schede = crea('div', { className: 'schede-contatti', role: 'tablist' });
  for (const [id, nome] of [['fatti', 'Contatti fatti'], ['obiettivo', 'Obiettivo e ferie']]) {
    const b = crea('button', { type: 'button', role: 'tab', className: `chip${vista === id ? ' attiva' : ''}`, textContent: nome,
      'aria-selected': String(vista === id) });
    b.addEventListener('click', () => { if (vista !== id) { vista = id; pannello.scrollTop = 0; disegna(); } });
    schede.append(b);
  }
  const testa = crea('div', { className: 'scheda-testa' }, [crea('h2', { textContent: 'Contatti' }), schede, chiudi]);

  const lavori = [];
  if (vista === 'fatti') {
    if (elencoPersone.length > 1) corpo.append(sceltaPersone());
    corpo.append(sceltaPeriodo());
    const numeri = crea('div', { className: 'blocco-contatti', textContent: 'Carico…' });
    const promemoria = crea('div', { className: 'blocco-contatti' });
    corpo.append(numeri, promemoria);
    lavori.push(disegnaNumeri(numeri, n), disegnaPromemoria(promemoria, n));
  } else {
    const obiettivo = crea('div', { className: 'blocco-contatti', textContent: 'Carico…' });
    corpo.append(obiettivo);
    lavori.push(disegnaObiettivo(obiettivo, n));
  }

  // La prima volta il pannello si mostra subito ("Carico…"). Quando si ridisegna (per esempio dopo aver
  // toccato un giorno del calendario) il vecchio contenuto resta visibile finché il nuovo è pronto:
  // così niente sparisce per un attimo. Poi si torna alla posizione di prima.
  const primaVolta = !pannello.firstChild;
  if (primaVolta) pannello.replaceChildren(testa, corpo);
  Promise.all(lavori)
    .then(() => {
      if (n !== disegnoN) return;
      if (!primaVolta) pannello.replaceChildren(testa, corpo);
      pannello.scrollTop = scorrimento;
    });
}

function sceltaPersone() {
  const riga = crea('div', { className: 'scelte-persone', role: 'group', 'aria-label': 'Persone' });
  const tutte = elencoPersone.every((p) => scelte.has(p.id));
  const tutti = crea('button', { type: 'button', className: 'chip', textContent: 'Tutti', 'aria-pressed': String(tutte) });
  tutti.addEventListener('click', () => {
    scelte = tutte ? new Set([io.id]) : new Set(elencoPersone.map((p) => p.id));
    disegna();
  });
  riga.append(tutti);
  for (const p of elencoPersone) {
    const b = crea('button', {
      type: 'button', className: `chip${p.eliminato ? ' ex' : ''}`,
      textContent: p.io ? `${p.nome} (io)` : nomeDi(p.id), 'aria-pressed': String(scelte.has(p.id)),
    });
    b.addEventListener('click', () => {
      if (scelte.has(p.id)) { if (scelte.size > 1) scelte.delete(p.id); } else scelte.add(p.id);
      if (scelte.size === 1) personaObiettivo = [...scelte][0];
      disegna();
    });
    riga.append(b);
  }
  return riga;
}

function sceltaPeriodo() {
  const riga = crea('div', { className: 'scelte-persone', role: 'group', 'aria-label': 'Periodo' });
  for (const [id, nome] of PERIODI) {
    const b = crea('button', { type: 'button', className: 'chip', textContent: nome, 'aria-pressed': String(periodo === id) });
    b.addEventListener('click', () => { periodo = id; disegna(); });
    riga.append(b);
  }
  const blocco = crea('div', {}, [riga]);
  if (periodo === 'scelta') {
    const dal = crea('input', { type: 'date', value: sceltaDal });
    const al = crea('input', { type: 'date', value: sceltaAl });
    const errore = crea('p', { className: 'errore-accesso', role: 'alert', hidden: true });
    const cambia = () => {
      if (!dal.value || !al.value) return;
      if (al.value < dal.value) { errore.textContent = 'La seconda data viene prima della prima.'; errore.hidden = false; return; }
      const giorni = (daTesto(al.value) - daTesto(dal.value)) / 86400000;
      if (giorni > MAX_GIORNI) { errore.textContent = `Al massimo ${MAX_GIORNI} giorni.`; errore.hidden = false; return; }
      sceltaDal = dal.value;
      sceltaAl = al.value;
      disegna();
    };
    dal.addEventListener('change', cambia);
    al.addEventListener('change', cambia);
    riga.append(
      crea('label', { className: 'campo-in-riga data-breve' }, [crea('span', { textContent: 'dal' }), dal]),
      crea('label', { className: 'campo-in-riga data-breve' }, [crea('span', { textContent: 'al' }), al]),
    );
    blocco.append(errore);
  }
  return blocco;
}

function riquadro(etichetta, valore, colore) {
  return crea('div', { className: 'kpi' }, [
    crea('div', { className: 'l', textContent: etichetta }),
    crea('div', { className: 'big', textContent: valore, style: colore ? `color:${colore}` : undefined }),
  ]);
}

async function disegnaNumeri(box, n) {
  const [dal, al] = intervallo();
  const t = oggi();
  const ids = elencoPersone.filter((p) => scelte.has(p.id)).map((p) => p.id);
  let c, o;
  try {
    [c, o] = await Promise.all([dati.conteggi(dal, al, ids), dati.obiettivi(dal, al, ids)]);
  } catch (e) {
    if (n === disegnoN) box.replaceChildren(crea('p', { className: 'avviso-lettura', textContent: testoErrore(e).replace('Non salvato', 'Non letto') }));
    return;
  }
  if (n !== disegnoN) return;

  // numeri di ogni persona e totale
  const righe = ids.map((id) => ({ id, ...riepilogo(dal, al, c.get(id), o.get(id), t) }));
  const tot = righe.reduce((a, r) => ({
    fatti: a.fatti + r.fatti, obiettivo: a.obiettivo + r.obiettivo, atteso: a.atteso + r.atteso, conObiettivo: a.conObiettivo || r.conObiettivo,
  }), { fatti: 0, obiettivo: 0, atteso: 0, conObiettivo: false });
  const obiettivo = Math.round(tot.obiettivo);
  const atteso = Math.round(tot.atteso);
  const inCorso = dal <= t && t < al;          // il periodo non è finito: ha senso "dove dovresti essere"
  const iniziato = dal <= t;
  const diff = tot.fatti - atteso;
  const chi = ids.length === 1 ? (ids[0] === io.id ? 'I tuoi contatti' : `Contatti di ${nomeDi(ids[0])}`) : `Contatti di ${ids.length} persone`;

  const kpi = crea('div', { className: 'kpis' }, [
    riquadro('Fatti', String(tot.fatti)),
    riquadro(ETICHETTE_OBIETTIVO[periodo], tot.conObiettivo ? String(obiettivo) : '–'),
    tot.conObiettivo && inCorso ? riquadro('Dove dovresti essere', String(atteso)) : null,
    tot.conObiettivo && iniziato ? riquadro(diff >= 0 ? 'Sei avanti di' : 'Sei indietro di', String(Math.abs(diff)), diff >= 0 ? 'var(--acc)' : 'var(--warn)') : null,
  ]);
  const perc = (v) => (obiettivo ? Math.min(100, (v / obiettivo) * 100) : 0);
  const contenuto = [
    crea('div', { className: 'gruppo-titolo', textContent: `${chi} · ${descriviPeriodo(dal, al)}` }),
    kpi,
  ];
  if (tot.conObiettivo) {
    contenuto.push(
      crea('div', { className: 'barra-obiettivo' }, [
        crea('div', { className: `fill${diff < 0 && iniziato ? ' ko' : ''}`, style: `width:${perc(tot.fatti)}%` }),
        inCorso ? crea('div', { className: 'mk', style: `left:${perc(atteso)}%`, title: 'Dove dovresti essere oggi' }) : null,
      ]),
    );
  } else {
    contenuto.push(crea('p', { className: 'nota', textContent: sonoHost || possoObiettivo
      ?'Nessun obiettivo fissato per questo periodo: lo imposti in "Obiettivo e ferie".'
      : 'Nessun obiettivo fissato per questo periodo: lo fissa l\'host.' }));
  }

  // tabella per persona
  if (ids.length > 1) {
    const tabella = crea('table', { className: 'tabella-contatti' });
    tabella.append(crea('thead', {}, [crea('tr', {}, ['Persona', 'Fatti', 'Obiettivo', 'Avanti / indietro'].map((x) => crea('th', { textContent: x })))]));
    const corpo = crea('tbody');
    for (const r of righe) {
      const d = r.fatti - Math.round(r.atteso);
      const tr = crea('tr', { title: 'Mostra solo questa persona' }, [
        crea('td', { textContent: nomeDi(r.id) }),
        crea('td', { textContent: String(r.fatti) }),
        crea('td', { textContent: r.conObiettivo ? String(Math.round(r.obiettivo)) : '–' }),
        crea('td', {
          textContent: r.conObiettivo && iniziato ? (d >= 0 ? `+${d}` : String(d)) : '–',
          className: r.conObiettivo && iniziato ? (d >= 0 ? 'ok' : 'ko') : '',
        }),
      ]);
      tr.addEventListener('click', () => { scelte = new Set([r.id]); personaObiettivo = r.id; disegna(); });
      corpo.append(tr);
    }
    tabella.append(corpo);
    const senza = righe.filter((r) => !r.conObiettivo).map((r) => nomeDi(r.id));
    contenuto.push(
      crea('div', { className: 'scorri-tabella' }, [tabella]),
      tot.conObiettivo && senza.length ? crea('p', { className: 'nota', textContent: `Senza obiettivo: ${senza.join(', ')} (contano nei fatti, non nell'obiettivo).` }) : null,
    );
  }
  box.replaceChildren(...contenuto);
}

// ---------- Obiettivo e ferie ----------

async function disegnaObiettivo(box, n) {
  const mese = meseObiettivo;
  const persona = personaObiettivo;
  const attive = elencoPersone.filter((p) => !p.eliminato);
  let o, c;
  try {
    [o, c] = await Promise.all([
      dati.obiettivi(`${mese}-01`, ultimoDelMese(mese), [persona]),
      dati.conteggi(`${mese}-01`, ultimoDelMese(mese), [persona]),
    ]);
  } catch (e) {
    if (n === disegnoN) box.replaceChildren();
    return;
  }
  if (n !== disegnoN) return;
  const riga = o.get(persona).get(mese) || null;
  const dm = datiMese(mese, riga);
  const perGiorno = c.get(persona);
  const puoiFerie = sonoHost || persona === io.id;
  const t = oggi();

  const contenuto = [];

  // scelta della persona (se ce n'è più di una)
  if (attive.length > 1) {
    const sel = crea('select', { className: 'scelta scelta-breve', 'aria-label': 'Persona' });
    for (const p of attive) sel.append(crea('option', { value: p.id, textContent: p.io ? `${p.nome} (io)` : p.nome, selected: p.id === persona }));
    sel.addEventListener('change', () => { personaObiettivo = sel.value; disegnaObiettivo(box, disegnoN); });
    contenuto.push(sel);
  }

  // in una sola riga: mese con le frecce e obiettivo del mese
  const prima = crea('button', { type: 'button', className: 'freccia-mese', textContent: '‹', 'aria-label': 'Mese prima' });
  const dopo = crea('button', { type: 'button', className: 'freccia-mese', textContent: '›', 'aria-label': 'Mese dopo' });
  prima.addEventListener('click', () => { meseObiettivo = meseVicino(mese, -1); disegnaObiettivo(box, disegnoN); });
  dopo.addEventListener('click', () => { meseObiettivo = meseVicino(mese, 1); disegnaObiettivo(box, disegnoN); });
  const rigaMese = crea('div', { className: 'riga-mese' }, [prima, crea('strong', { className: 'nome-mese', textContent: nomeMese(mese) }), dopo]);

  // obiettivo: l'host lo scrive per tutti; il collega per sé solo se l'host gli ha dato il permesso
  if (sonoHost || (persona === io.id && possoObiettivo)) {
    const input = crea('input', { type: 'number', min: 0, max: 100000, step: 1, inputMode: 'numeric', value: String(dm.obiettivo), className: 'numero-obiettivo' });
    const salva = async () => {
      const v = Math.max(0, Math.round(Number(input.value) || 0));
      if (v === dm.obiettivo) return;
      const { error } = await dati.salvaObiettivo(persona, mese, v);
      if (error) { messaggio(testoErrore(error), 4000); return; }
      messaggio('Obiettivo salvato');
      if (persona === io.id) aggiornaMini();
      disegna();
    };
    input.addEventListener('change', salva);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    rigaMese.append(crea('label', { className: 'campo-in-riga' }, [crea('span', { textContent: 'Obiettivo' }), input]));
  } else {
    rigaMese.append(crea('span', { className: 'campo-in-riga' }, [crea('span', { textContent: 'Obiettivo' }), crea('strong', { textContent: dm.obiettivo ? String(dm.obiettivo) : 'non fissato' })]));
  }
  contenuto.push(rigaMese);
  const dettagli = [dm.ferie.size ? `${dm.ferie.size} di ferie` : '', dm.extra.size ? `${dm.extra.size} ${dm.extra.size === 1 ? 'festivo lavorato' : 'festivi lavorati'}` : ''].filter(Boolean).join(', ');
  contenuto.push(crea('p', { className: 'nota riga-corta', textContent:
    `${dm.lavorativi.length} giorni lavorativi (in verde${dettagli ? `; ${dettagli}` : ''})`
    + `${dm.obiettivo ? `, circa ${(Math.round(dm.alGiorno * 10) / 10).toLocaleString('it-IT')} contatti al giorno` : ''}.` }));

  // calendario
  const cal = crea('div', { className: 'cal' });
  for (const g of ['L', 'M', 'M', 'G', 'V', 'S', 'D']) cal.append(crea('div', { className: 'h', textContent: g }));
  const giorni = giorniDelMese(mese);
  const vuoti = (daTesto(giorni[0]).getDay() + 6) % 7;
  for (let i = 0; i < vuoti; i++) cal.append(crea('div'));
  const fest = festivi(Number(mese.slice(0, 4)));
  for (const g of giorni) {
    const num = perGiorno?.get(g) || 0;
    const figli = [crea('span', { className: 'gn', textContent: String(Number(g.slice(8))) }), crea('span', { className: 'gc', textContent: num ? String(num) : '' })];
    // verde = si lavora; bianco con la data barrata = non si lavora (sabato, domenica, festivo, ferie)
    const normale = !nonLavorativo(g);
    const lavora = normale ? !dm.ferie.has(g) : dm.extra.has(g);
    const tipo = normale ? (lavora ? 'lavorativo' : 'ferie') : (lavora ? 'lavorativo (extra)' : (fest.has(g) ? 'festivo' : 'fine settimana'));
    const b = crea('button', {
      type: 'button', className: `${lavora ? 'lav' : 'off'}${g === t ? ' td' : ''}`, disabled: !puoiFerie,
      title: tipo, 'aria-label': `${formattaData(g)}, ${tipo}, ${num} contatti`,
    }, figli);
    b.addEventListener('click', async () => {
      b.disabled = true;
      // giorno normalmente lavorativo: si segna o toglie come ferie; altrimenti come giorno lavorato in più
      const { error } = normale
        ? await dati.segnaGiorno(persona, g, 'ferie', lavora)
        : await dati.segnaGiorno(persona, g, 'extra', !lavora);
      if (error) { b.disabled = false; messaggio(testoErrore(error), 4000); return; }
      if (persona === io.id) aggiornaMini();
      disegna();
    });
    cal.append(b);
  }
  contenuto.push(cal);
  box.replaceChildren(...contenuto);
}

// ---------- Da ricontattare ----------

async function disegnaPromemoria(box, n) {
  const t = oggi();
  const { data, error } = await dati.daRicontattare(aggiungiGiorni(t, 7));
  if (n !== disegnoN) return;
  const titolo = crea('div', { className: 'gruppo-titolo', textContent: 'Da ricontattare' });
  if (error) { box.replaceChildren(titolo, crea('p', { className: 'nota', textContent: 'Promemoria non letti: riprova più tardi.' })); return; }
  const righe = data || [];
  if (!righe.length) {
    box.replaceChildren(titolo, crea('p', { className: 'nota', textContent: 'Nessuno da ricontattare nei prossimi 7 giorni.' }));
    return;
  }
  const gruppi = [
    ['Date passate', righe.filter((r) => r.da_ricontattare < t), 'scaduto'],
    ['Oggi', righe.filter((r) => r.da_ricontattare === t), 'oggi'],
    ['Prossimi 7 giorni', righe.filter((r) => r.da_ricontattare > t), ''],
  ];
  const contenuto = [titolo];
  for (const [nome, elenco, classe] of gruppi) {
    if (!elenco.length) continue;
    contenuto.push(crea('div', { className: `sottotitolo-promemoria ${classe}`, textContent: `${nome} (${elenco.length})` }));
    const ul = crea('ul', { className: 'elenco-promemoria' });
    for (const r of elenco) ul.append(rigaPromemoria(r));
    contenuto.push(ul);
  }
  contenuto.push(crea('p', { className: 'nota', textContent: sonoHost
    ? 'I layer con "Da ricontattare il" di tutte le sottozone. Tocca una riga per aprirlo sulla mappa.'
    : 'I layer delle tue sottozone con "Da ricontattare il". Tocca una riga per aprirlo sulla mappa.' }));
  box.replaceChildren(...contenuto);
}

function rigaPromemoria(r) {
  const tipo = TIPI[r.tipo];
  const indirizzo = [[r.via, r.civico].filter(Boolean).join(' '), r.comune].filter(Boolean).join(', ');
  const sotto = [indirizzo, sonoHost ? (r.collega || 'sottozona non assegnata') : null].filter(Boolean).join(' · ');
  const b = crea('button', { type: 'button', className: 'riga-promemoria' }, [
    crea('span', { className: 'pallino', style: `background:${tipo?.colore || '#888'}` }),
    crea('span', { className: 'testo-promemoria' }, [
      crea('strong', { textContent: `${nomePersona(r)} · ${tipo?.nome || r.tipo}` }),
      crea('span', { className: 'nota', textContent: sotto }),
    ]),
    crea('span', { className: 'data-promemoria', textContent: formattaData(r.da_ricontattare) }),
  ]);
  b.addEventListener('click', () => {
    chiudiContatti();
    if (r.lon != null && r.lat != null) {
      const vista = laMappa().getView();
      vista.animate({ center: ol.proj.fromLonLat([r.lon, r.lat], vista.getProjection()), zoom: Math.max(vista.getZoom() || 0, 18), duration: 400 });
    }
    apriPunto(r.id);
  });
  return crea('li', {}, [b]);
}
