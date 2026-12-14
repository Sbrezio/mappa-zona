// Menu a tre puntini: quando è aperto un citofono o un layer, in alto a destra
// della mappa compare un pulsante con tre puntini che propone "Sposta" ed "Elimina".
// Così queste azioni non stanno nella scheda. Compare solo per chi può modificare in quella zona.
// Le voci si aprono sotto il pulsante, sopra a tutto (anche sopra la scheda), sempre dentro lo schermo.
// Tutto con elementi DOM, niente HTML dai dati.

import { crea } from './aiuti.js';

let tre = null;    // pulsante con i tre puntini
let voci = null;   // riquadro delle voci

function prepara() {
  if (tre) return;
  tre = crea('button', {
    type: 'button', className: 'menu-tre', textContent: '⋯', hidden: true,
    'aria-label': 'Altre azioni: sposta o elimina', title: 'Sposta o elimina',
  });
  tre.addEventListener('click', () => {
    if (!voci.hidden) { chiudiVoci(); return; }
    voci.hidden = false;
    collocaVoci();
  });
  document.querySelector('.area-mappa').append(tre);
  voci = crea('div', { className: 'menu-voci', hidden: true, role: 'menu' });
  document.body.append(voci);
  // la conferma allunga il riquadro: lo si rimette dentro lo schermo
  new ResizeObserver(() => { if (!voci.hidden) collocaVoci(); }).observe(voci);
  // tocco fuori dal menu: le voci si chiudono
  document.addEventListener('pointerdown', (e) => {
    if (!voci.hidden && !voci.contains(e.target) && !tre.contains(e.target)) chiudiVoci();
  });
}

function collocaVoci() {
  const r = tre.getBoundingClientRect();
  const margine = 8;
  const sinistra = Math.min(r.right - voci.offsetWidth, window.innerWidth - voci.offsetWidth - margine);
  const sopra = Math.min(r.bottom + 6, window.innerHeight - voci.offsetHeight - margine);
  voci.style.left = `${Math.max(margine, sinistra)}px`;
  voci.style.top = `${Math.max(margine, sopra)}px`;
}

function chiudiVoci() {
  if (!voci || voci.hidden) return;
  voci.hidden = true;
  voci.querySelectorAll('.conferma').forEach((c) => c.remove());
}

// vociMenu: [{ testo, azione(ancora), pericolo }]. L'azione riceve l'elemento dopo cui mostrare una conferma.
export function mostraMenu(vociMenu) {
  prepara();
  chiudiVoci();
  const pulsanti = crea('div', { className: 'menu-pulsanti' });
  for (const v of vociMenu) {
    const b = crea('button', { type: 'button', className: `pulsante${v.pericolo ? ' pericolo' : ''}`, textContent: v.testo });
    b.addEventListener('click', () => v.azione(pulsanti));
    pulsanti.append(b);
  }
  voci.replaceChildren(pulsanti);
  tre.hidden = false;
}

export function nascondiMenu() {
  if (!tre) return;
  chiudiVoci();
  voci.replaceChildren();
  tre.hidden = true;
}
