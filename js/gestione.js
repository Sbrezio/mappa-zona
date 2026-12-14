// Pannello "Gestione" (solo host): due sezioni, Utenti e Sottozone.
// Sta dove sta la scheda del citofono: in basso sul telefono, a destra sul computer.
// Un tocco sulla mappa vuota lo chiude (come le schede), tranne mentre si taglia un comune.
// Tutto con elementi DOM e textContent: nessun testo degli utenti inserito come HTML.

import { crea } from './aiuti.js';
import { laMappa } from './mappa.js';
import { modoCorrente } from './modo-mappa.js';
import { chiudiScheda } from './scheda-citofono.js';
import { disegnaUtenti } from './gestione-utenti.js';
import { disegnaSottozone } from './gestione-sottozone.js';
import { chiudiZone } from './pannello-zone.js';

let pannello = null;
let sezione = 'utenti';

function prepara() {
  if (pannello) return;
  pannello = crea('section', { id: 'gestione', className: 'scheda gestione', hidden: true, 'aria-label': 'Gestione' });
  document.querySelector('.area-mappa').append(pannello);
  laMappa().on('singleclick', () => {
    if (!pannello.hidden && !modoCorrente()) chiudiGestione();
  });
}

// Testata con le due sezioni; restituisce il contenitore del corpo
export function testataGestione(titolo, sotto) {
  const chiudi = crea('button', { type: 'button', className: 'chiudi', textContent: '×', 'aria-label': 'Chiudi' });
  chiudi.addEventListener('click', chiudiGestione);
  const schede = crea('div', { className: 'schede-gestione', role: 'tablist' });
  for (const [id, nome] of [['utenti', 'Utenti'], ['sottozone', 'Sottozone']]) {
    const b = crea('button', { type: 'button', className: `scheda-tab${id === sezione ? ' attiva' : ''}`, textContent: nome, role: 'tab',
      'aria-selected': String(id === sezione) });
    b.addEventListener('click', () => apriGestione(id));
    schede.append(b);
  }
  const corpo = crea('div', { className: 'scheda-corpo' });
  pannello.replaceChildren(
    crea('div', { className: 'scheda-testa' }, [
      crea('div', {}, [crea('h2', { textContent: titolo }), sotto ? crea('div', { className: 'sotto', textContent: sotto }) : null]),
      chiudi,
    ]),
    schede,
    corpo,
  );
  return corpo;
}

// Testata semplice senza le sezioni (usata durante il taglio di un comune)
export function testataSemplice(titolo, sotto) {
  const corpo = crea('div', { className: 'scheda-corpo' });
  pannello.replaceChildren(
    crea('div', { className: 'scheda-testa' }, [
      crea('div', {}, [crea('h2', { textContent: titolo }), sotto ? crea('div', { className: 'sotto', textContent: sotto }) : null]),
    ]),
    corpo,
  );
  return corpo;
}

export function apriGestione(quale = sezione) {
  prepara();
  chiudiScheda();
  chiudiZone();
  sezione = quale;
  pannello.hidden = false;
  pannello.scrollTop = 0;
  if (sezione === 'utenti') disegnaUtenti();
  else disegnaSottozone();
}

export function chiudiGestione() {
  if (!pannello) return;
  pannello.hidden = true;
  pannello.replaceChildren();
}

export function gestioneAperta() {
  return !!pannello && !pannello.hidden;
}
