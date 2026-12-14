// Pannello "Zone" (programma di zona, specifica sezione 7): si apre con il pulsante "Zone" sulla mappa.
// Mostra i campanelli della sottozona scelta, la divide in automatico in micro zone, apre la modifica
// dei confini e il disegno di una zona nuova; per ogni micro zona: nome, giorno, "Avvisami quel giorno".
// Ognuno lavora nelle proprie sottozone; l'host in tutte (anche in quelle non assegnate).
// Sta dove sta la scheda del citofono. Tutto con elementi DOM e textContent.

import { crea, messaggio, chiediConferma, testoErrore } from './aiuti.js';
import { laMappa } from './mappa.js';
import { modoCorrente } from './modo-mappa.js';
import { chiudiScheda } from './scheda-citofono.js';
import { chiudiGestione } from './gestione.js';
import { elencoCitofoni, ricaricaCitofoni } from './citofoni-mappa.js';
import { sottozoneLette } from './sottozone-mappa.js';
import {
  ricaricaMicrozone, microzoneLette, quandoCambiano, mostraZona, avviaModificaConfini, avviaDisegnoArea,
} from './microzone-mappa.js';
import {
  datiDivisione, dividi, unitaMassime, salvaDivisione, modificaMicrozona, eliminaMicrozona, eliminaTutte, COLORI_MICRO,
} from './microzone.js';

const CHIAVE_SOTTOZONA = 'mappa-zona:sottozona-zone';

let pannello;
let pulsante;
let sonoHost = false;
let numeroScelto = 5;

// Sottozone in cui l'utente può fare micro zone
function mieSottozone() {
  return sottozoneLette().filter((s) => sonoHost || s.mia);
}

function sottozonaScelta() {
  const mie = mieSottozone();
  const salvata = localStorage.getItem(CHIAVE_SOTTOZONA);
  return mie.find((s) => s.id === salvata) || mie[0] || null;
}

export function attivaZone(profilo) {
  sonoHost = profilo.ruolo === 'host';
  pannello = crea('section', { className: 'scheda pannello-zone', hidden: true, 'aria-label': 'Programma di zona' });
  document.querySelector('.area-mappa').append(pannello);
  pulsante = document.getElementById('pulsante-zone');
  pulsante.hidden = false;
  pulsante.addEventListener('click', () => (pannello.hidden ? apriZone() : chiudiZone()));
  // un tocco sulla mappa chiude il pannello (come le schede), tranne mentre si modificano i confini
  laMappa().on('singleclick', () => { if (!pannello.hidden && !modoCorrente()) chiudiZone(); });
  // se le micro zone cambiano (anche da un altro modo) il pannello aperto si aggiorna
  quandoCambiano(() => { if (!pannello.hidden) disegna(); });
}

export function apriZone() {
  chiudiScheda();
  chiudiGestione();
  pannello.hidden = false;
  pulsante.setAttribute('aria-expanded', 'true');
  disegna();
}

export function chiudiZone() {
  if (!pannello) return;
  pannello.hidden = true;
  pannello.replaceChildren();
  pulsante.setAttribute('aria-expanded', 'false');
}

// ---------- Disegno ----------

function disegna() {
  const scorrimento = pannello.scrollTop;
  const chiudi = crea('button', { type: 'button', className: 'chiudi', textContent: '×', 'aria-label': 'Chiudi' });
  chiudi.addEventListener('click', chiudiZone);
  const corpo = crea('div', { className: 'scheda-corpo' });
  pannello.replaceChildren(
    crea('div', { className: 'scheda-testa' }, [
      crea('div', {}, [
        crea('h2', { textContent: 'Programma di zona' }),
        crea('div', { className: 'sotto', textContent: 'Dividi la tua zona in micro zone e programma le giornate' }),
      ]),
      chiudi,
    ]),
    corpo,
  );

  const sz = sottozonaScelta();
  if (!sz) {
    corpo.append(crea('p', { className: 'avviso-lettura', textContent: sonoHost
      ? 'Non ci sono ancora sottozone: creale in Gestione, Sottozone.'
      : 'Non hai sottozone assegnate: le assegna l\'host.' }));
    return;
  }

  // scelta della sottozona (se ce n'è più di una)
  const mie = mieSottozone();
  if (mie.length > 1) {
    const scelta = crea('select', { className: 'scelta', 'aria-label': 'Sottozona' });
    for (const s of mie) {
      const chi = sonoHost ? ` (${s.assegnata || 'non assegnata'})` : '';
      scelta.append(crea('option', { value: s.id, textContent: `${s.comune} · ${s.nome}${chi}`, selected: s.id === sz.id }));
    }
    scelta.addEventListener('change', () => { localStorage.setItem(CHIAVE_SOTTOZONA, scelta.value); disegna(); });
    corpo.append(crea('label', { className: 'campo' }, [crea('span', { textContent: 'Sottozona' }), scelta]));
  } else {
    corpo.append(crea('p', { className: 'nota', textContent: `${sz.comune} · ${sz.nome}` }));
  }

  const citofoni = elencoCitofoni().filter((c) => c.sottozona_id === sz.id);
  const campanelli = citofoni.reduce((a, c) => a + c.campanelli, 0);
  const zone = microzoneLette().filter((z) => z.sottozona_id === sz.id);

  corpo.append(crea('div', { className: 'numeri-zona' }, [
    numero('Campanelli', campanelli),
    numero('Citofoni', citofoni.length),
    zone.length ? numero('Media per zona', Math.round(campanelli / zone.length)) : null,
  ]));

  // divisione automatica
  const quante = crea('input', { type: 'number', min: 2, max: 30, value: zone.length || numeroScelto, inputMode: 'numeric', className: 'numero-zone' });
  const dividiBtn = crea('button', { type: 'button', className: 'pulsante principale', textContent: 'Dividi in automatico', disabled: citofoni.length < 2 });
  dividiBtn.addEventListener('click', () => divisioneAutomatica(sz, Number(quante.value), zone, dividiBtn));
  corpo.append(
    crea('div', { className: 'riga-pulsanti' }, [
      crea('label', { className: 'campo-in-riga' }, [crea('span', { textContent: 'Quante micro zone' }), quante]),
      dividiBtn,
    ]),
    crea('p', { className: 'nota', textContent: 'La divisione automatica tiene insieme le vie e spezza solo quelle molto lunghe. Poi puoi correggere i confini: le micro zone non si sovrappongono mai e non restano buchi.' }),
  );

  const confini = crea('button', { type: 'button', className: 'pulsante', textContent: 'Modifica confini', disabled: !zone.length });
  confini.addEventListener('click', () => {
    pannello.hidden = true;
    avviaModificaConfini(sz.id, zone[0].id, () => apriZone());
  });
  const nuova = crea('button', { type: 'button', className: 'pulsante', textContent: 'Nuova zona disegnata a mano', disabled: !citofoni.length });
  nuova.addEventListener('click', () => {
    pannello.hidden = true;
    avviaDisegnoArea(sz.id, null, () => apriZone());
  });
  corpo.append(crea('div', { className: 'riga-pulsanti' }, [confini, nuova]));

  // campanelli rimasti fuori da tutte le micro zone
  if (zone.length) {
    const liberi = citofoni.filter((c) => !c.microzona_id).reduce((a, c) => a + c.campanelli, 0);
    if (liberi) corpo.append(crea('p', { className: 'avviso-lettura', textContent: `${liberi} campanelli non sono in nessuna micro zona: assegnali con "Modifica confini".` }));
  }

  for (const z of zone) corpo.append(rigaZona(z, sz));

  if (zone.length) {
    const tutte = crea('button', { type: 'button', className: 'pulsante pericolo', textContent: 'Cancella tutte le micro zone' });
    tutte.addEventListener('click', async () => {
      if (!await chiediConferma(tutte, `Cancellare tutte le ${zone.length} micro zone di ${sz.nome}? I citofoni e i loro dati restano.`, 'Sì, cancella')) return;
      const { error } = await eliminaTutte(sz.id);
      if (error) { messaggio(testoErrore(error), 4000); return; }
      messaggio('Micro zone cancellate');
      await aggiorna();
    });
    corpo.append(crea('div', { className: 'riga-pulsanti' }, [tutte]));
  }
  pannello.scrollTop = scorrimento;
}

function numero(etichetta, valore) {
  return crea('div', { className: 'numero-zona' }, [
    crea('div', { className: 'etichetta', textContent: etichetta }),
    crea('div', { className: 'valore', textContent: String(valore) }),
  ]);
}

function rigaZona(z, sz) {
  const nome = crea('input', { type: 'text', value: z.nome, 'aria-label': 'Nome della micro zona', className: 'nome-zona' });
  nome.addEventListener('change', async () => {
    const valore = nome.value.trim();
    if (!valore) { nome.value = z.nome; return; }
    const { error } = await modificaMicrozona(z.id, { nome: valore });
    if (error) { nome.value = z.nome; messaggio(testoErrore(error), 4000); return; }
    messaggio('Nome salvato');
    ricaricaMicrozone();
  });

  const giorno = crea('input', { type: 'date', value: z.giorno || '', 'aria-label': `Giorno in cui fare ${z.nome}` });
  giorno.addEventListener('change', async () => {
    const { error } = await modificaMicrozona(z.id, { giorno: giorno.value || null });
    if (error) { giorno.value = z.giorno || ''; messaggio(testoErrore(error), 4000); return; }
    messaggio(giorno.value ? 'Giorno salvato' : 'Giorno tolto');
    ricaricaMicrozone();
  });
  const avviso = crea('input', { type: 'checkbox', checked: !!z.avviso });
  avviso.addEventListener('change', async () => {
    const { error } = await modificaMicrozona(z.id, { avviso: avviso.checked });
    if (error) { avviso.checked = !!z.avviso; messaggio(testoErrore(error), 4000); return; }
    if (avviso.checked && !giorno.value) messaggio('Scegli anche il giorno', 3000);
    ricaricaMicrozone();
  });

  const mostra = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Mostra' });
  mostra.addEventListener('click', () => mostraZona(z.id));
  const confini = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Confini' });
  confini.title = 'Modifica i confini di questa micro zona';
  confini.addEventListener('click', () => { pannello.hidden = true; avviaModificaConfini(sz.id, z.id, () => apriZone()); });
  const elimina = crea('button', { type: 'button', className: 'pulsante piccolo pericolo', textContent: 'Elimina' });
  const riga = crea('div', { className: 'riga-pulsanti' }, [mostra, confini, elimina]);
  elimina.addEventListener('click', async () => {
    if (!await chiediConferma(riga, `Eliminare ${z.nome}? I suoi ${z.campanelli} campanelli restano senza micro zona (i dati restano).`)) return;
    const { error } = await eliminaMicrozona(z.id);
    if (error) { messaggio(testoErrore(error), 4000); return; }
    messaggio(`${z.nome} eliminata`);
    await aggiorna();
  });

  const blocco = crea('div', { className: 'blocco riga-zona' }, [
    crea('div', { className: 'riga-nome-zona' }, [
      nome,
      crea('strong', { textContent: String(z.campanelli) }),
      crea('span', { className: 'nota', textContent: 'campanelli' }),
    ]),
    crea('div', { className: 'riga-giorno' }, [
      crea('label', { className: 'campo-in-riga' }, [crea('span', { textContent: 'Da fare il' }), giorno]),
      crea('label', { className: 'spunta' }, [avviso, crea('span', { textContent: 'Avvisami quel giorno' })]),
    ]),
    riga,
  ]);
  blocco.style.borderLeft = `6px solid ${z.colore || COLORI_MICRO[0]}`;
  return blocco;
}

// ---------- Divisione automatica ----------

async function divisioneAutomatica(sz, richieste, zone, pulsanteDividi) {
  if (!Number.isFinite(richieste) || richieste < 2) { messaggio('Scegli almeno 2 micro zone'); return; }
  if (zone.length && !await chiediConferma(pulsanteDividi,
    `Le ${zone.length} micro zone attuali di ${sz.nome} verranno sostituite (con nomi, giorni e avvisi). Continuare?`, 'Sì, dividi')) return;
  pulsanteDividi.disabled = true;
  messaggio('Divido la zona…', 8000);
  const { data, error } = await datiDivisione(sz.id);
  if (error) { pulsanteDividi.disabled = false; messaggio(testoErrore(error), 4000); return; }
  const citofoni = data.citofoni.map((c) => ({ ...c, x: Number(c.x), y: Number(c.y) }));
  const massimo = unitaMassime(citofoni, richieste);
  const n = Math.min(richieste, massimo);
  numeroScelto = n;
  const gruppi = dividi(citofoni, data.vicini, n);
  const nuove = gruppi.map((ids, i) => ({ nome: `Zona ${i + 1}`, colore: COLORI_MICRO[i % COLORI_MICRO.length], citofoni: ids }));
  const { error: e2 } = await salvaDivisione(sz.id, nuove);
  pulsanteDividi.disabled = false;
  if (e2) { messaggio(testoErrore(e2), 4000); return; }
  await aggiorna();
  messaggio(n < richieste
    ? `Divisa in ${n} micro zone (di più non si può: ci sono solo ${massimo} vie o tratti di via)`
    : `Zona divisa in ${n} micro zone`, 4000);
}

// si rileggono i citofoni: le micro zone seguono e il pannello si ridisegna da solo (quandoCambiano)
async function aggiorna() {
  await ricaricaCitofoni();
  if (!pannello.hidden) disegna();
}
