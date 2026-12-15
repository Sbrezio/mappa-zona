// Pulsante "Impostazioni" (ingranaggio) sulla mappa, accanto a "Layer" (fase 8).
// Raccoglie i pulsanti per impostare e consultare: Zone, Contatti, Elenco, Gestione (solo host) e Logout.
// "Layer" resta fuori, sulla mappa, perché si usa spesso.

import { crea } from './aiuti.js';
import { apriZone, chiudiZone } from './pannello-zone.js';
import { apriContatti, chiudiContatti } from './pannello-contatti.js';
import { apriGestione, chiudiGestione } from './gestione.js';
import { apriElenco, chiudiElenco } from './pannello-elenco.js';
import { esci } from './accesso.js';
import { quanteBozze } from './bozze.js';
import { chiudiScheda } from './scheda-citofono.js';

// I menu e i pannelli non si sovrappongono: chi apre Layer o l'ingranaggio
// lo annuncia con questo avviso, e ognuno chiude il proprio pannello.
export const EVENTO_MENU = 'mappa-zona:apro-menu';

let menu = null;
let pulsante = null;

function chiudiMenu() {
  if (!menu) return;
  menu.hidden = true;
  pulsante.setAttribute('aria-expanded', 'false');
}

// Logout: se ci sono modifiche non inviate si avvisa prima (restano sul dispositivo e si ritrovano rientrando)
function esciControllando() {
  const n = quanteBozze();
  if (n && !window.confirm(n === 1
    ? 'Hai 1 modifica non inviata. Resta su questo dispositivo e la ritrovi al prossimo accesso, ma finché non rientri non si può inviare. Esci lo stesso?'
    : `Hai ${n} modifiche non inviate. Restano su questo dispositivo e le ritrovi al prossimo accesso, ma finché non rientri non si possono inviare. Esci lo stesso?`)) return;
  esci();
}

export function attivaImpostazioni(profilo) {
  pulsante = document.getElementById('pulsante-impostazioni');
  menu = document.getElementById('menu-impostazioni');
  // voci brevi, senza spiegazioni (menu più piccolo)
  const voci = [
    ['Zone', () => apriZone()],
    ['Contatti', () => apriContatti()],
    ['Elenco', () => apriElenco()],
    profilo.ruolo === 'host' ? ['Gestione', () => apriGestione()] : null,
    ['Logout', esciControllando],
  ].filter(Boolean);
  menu.replaceChildren(...voci.map(([nome, azione]) => {
    const b = crea('button', { type: 'button', role: 'menuitem', className: `voce-impostazioni${nome === 'Logout' ? ' esci' : ''}`, textContent: nome });
    b.addEventListener('click', () => { chiudiMenu(); if (nome !== 'Contatti') chiudiContatti(); azione(); });
    return b;
  }));
  pulsante.hidden = false;
  pulsante.addEventListener('click', () => {
    const apri = menu.hidden;
    if (apri) document.dispatchEvent(new CustomEvent(EVENTO_MENU, { detail: 'impostazioni' }));
    menu.hidden = !apri;
    pulsante.setAttribute('aria-expanded', String(apri));
  });
  // aprendo Layer o l'ingranaggio si chiudono il menu, i pannelli Zone, Contatti, Elenco e Gestione
  // e la scheda del citofono o del puntino aperta
  document.addEventListener(EVENTO_MENU, (e) => {
    if (e.detail !== 'impostazioni') chiudiMenu();
    chiudiContatti();
    chiudiZone();
    chiudiGestione();
    chiudiElenco();
    chiudiScheda();
  });
  // un tocco fuori dal menu lo chiude
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !pulsante.contains(e.target)) chiudiMenu();
  });
}
