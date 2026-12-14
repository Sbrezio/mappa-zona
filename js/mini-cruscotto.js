// Mini cruscotto nella barra in alto (specifica, sezione 8, come nel prototipo):
// tre caselle Oggi, Settimana, Mese con fatti / obiettivo, barretta, tacca "dove dovresti essere",
// numero verde se in linea e rosso se indietro. Mostra sempre e solo i numeri di chi ha fatto l'accesso
// Toccandolo si apre il cruscotto completo.

import { crea, oggi } from './aiuti.js';
import { settimanaDi, ultimoDelMese, riepilogo, datiMese } from './calendario-lavoro.js';
import { conteggi, obiettivi, EVENTO_CONTATTO } from './contatti.js';

let pulsante = null;
let io = null;
let alTocco = () => {};
let inCorso = false;

export function attivaMiniCruscotto(profilo, apriCruscotto) {
  io = profilo;
  alTocco = apriCruscotto;
  pulsante = document.getElementById('mini-cruscotto');
  pulsante.hidden = false;
  pulsante.addEventListener('click', () => alTocco());
  document.addEventListener(EVENTO_CONTATTO, () => aggiornaMini());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') aggiornaMini(); });
  setInterval(aggiornaMini, 5 * 60 * 1000);   // ogni 5 minuti (anche per il cambio di giorno)
  aggiornaMini();
}

// Casella: etichetta, fatti / obiettivo, barretta con tacca
function casella(etichetta, fatti, obiettivo, atteso, conObiettivo) {
  const indietro = conObiettivo && atteso != null && fatti < atteso;
  const perc = (v) => (obiettivo ? Math.min(100, (v / obiettivo) * 100) : 0);
  const barra = crea('span', { className: 'mb' }, [
    crea('span', { className: `f${indietro ? ' ko' : ''}`, style: `width:${perc(fatti)}%` }),
    conObiettivo && atteso != null ? crea('span', { className: 'k', style: `left:${perc(atteso)}%` }) : null,
  ]);
  return crea('span', { className: 'mi' }, [
    crea('span', { className: 'ml', textContent: etichetta }),
    crea('span', { className: 'mv' }, [
      crea('b', { className: indietro ? 'ko' : 'ok', textContent: String(fatti) }),
      crea('span', { className: 'mt', textContent: ` / ${conObiettivo ? obiettivo : '–'}` }),
    ]),
    barra,
  ]);
}

export async function aggiornaMini() {
  if (!pulsante || !io || inCorso || !navigator.onLine) return;
  inCorso = true;
  try {
    const t = oggi();
    const mese = t.slice(0, 7);
    const [lun, dom] = settimanaDi(t);
    const dal = lun < `${mese}-01` ? lun : `${mese}-01`;
    const fine = ultimoDelMese(mese);
    const al = dom > fine ? dom : fine;
    const [c, o] = await Promise.all([conteggi(dal, al, [io.id]), obiettivi(dal, al, [io.id])]);
    const perGiorno = c.get(io.id);
    const righe = o.get(io.id);

    // Oggi: obiettivo del giorno se è lavorativo (non di ferie, oppure festivo segnato come lavorativo)
    const dm = datiMese(mese, righe.get(mese));
    const lavoroOggi = dm.lavorativi.includes(t);
    const fattiOggi = perGiorno.get(t) || 0;
    const sett = riepilogo(lun, dom, perGiorno, righe, t);
    const mes = riepilogo(`${mese}-01`, fine, perGiorno, righe, t);
    const tondo = Math.round;

    pulsante.replaceChildren(
      casella('Oggi', fattiOggi, lavoroOggi ? tondo(dm.alGiorno) : 0, null, dm.obiettivo > 0),
      casella('Settimana', sett.fatti, tondo(sett.obiettivo), tondo(sett.atteso), sett.conObiettivo),
      casella('Mese', mes.fatti, tondo(mes.obiettivo), tondo(mes.atteso), mes.conObiettivo),
    );
    pulsante.setAttribute('aria-label', `Contatti: oggi ${fattiOggi}, settimana ${sett.fatti}, mese ${mes.fatti}. Apri il cruscotto`);
  } catch (e) {
    console.error('Mini cruscotto non aggiornato:', e);
  } finally {
    inCorso = false;
  }
}
