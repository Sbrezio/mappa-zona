// Pannello "Layer": scelta dello sfondo e strati da accendere o spegnere.
// Resta aperto mentre si guarda la mappa; si chiude con "Chiudi" o con lo stesso pulsante.
// Costruito con elementi DOM (niente HTML in stringhe).

import { SFONDI } from './strati.js';
import { impostaSfondo, impostaStrato, leggiScelteCorrenti } from './mappa.js';
import { citofoniVisibili, mostraCitofoni, numeroCitofoni } from './citofoni-mappa.js';

const STRATI = [
  { id: 'catasto', nome: 'Catasto', nota: 'si vede ingrandendo' },
  { id: 'confini', nome: 'Confini dei comuni' },
];

function crea(tag, proprieta = {}, figli = []) {
  const el = document.createElement(tag);
  Object.assign(el, proprieta);
  for (const f of figli) el.append(f);
  return el;
}

function riga(input, testo, nota) {
  const etichetta = crea('label', { className: 'riga-layer' }, [input, crea('span', { textContent: testo })]);
  if (nota) etichetta.append(crea('span', { className: 'nota-layer', textContent: nota }));
  return etichetta;
}

function costruisci(pannello) {
  const scelte = leggiScelteCorrenti();
  pannello.replaceChildren();

  pannello.append(crea('div', { className: 'gruppo', textContent: 'Sfondo' }));
  for (const s of SFONDI) {
    const input = crea('input', { type: 'radio', name: 'sfondo', value: s.id, checked: scelte.sfondo === s.id });
    input.addEventListener('change', () => impostaSfondo(s.id));
    pannello.append(riga(input, s.nome));
  }

  pannello.append(crea('div', { className: 'gruppo', textContent: 'Mappa' }));
  for (const s of STRATI) {
    const input = crea('input', { type: 'checkbox', checked: scelte[s.id] });
    input.addEventListener('change', () => impostaStrato(s.id, input.checked));
    pannello.append(riga(input, s.nome, s.nota));
  }

  pannello.append(crea('div', { className: 'gruppo', textContent: 'Dati' }));
  const citofoni = crea('input', { type: 'checkbox', checked: citofoniVisibili() });
  citofoni.addEventListener('change', () => mostraCitofoni(citofoni.checked));
  const rigaCitofoni = riga(citofoni, 'Citofoni', String(numeroCitofoni()));
  rigaCitofoni.querySelector('span').before(crea('span', { className: 'pallino-citofono' }));
  pannello.append(rigaCitofoni);

  const chiudi = crea('button', { className: 'pulsante', type: 'button', textContent: 'Chiudi' });
  chiudi.addEventListener('click', () => apri(false));
  pannello.append(chiudi);
}

let pannello;
let pulsante;

function apri(aperto) {
  if (aperto) costruisci(pannello);
  pannello.hidden = !aperto;
  pulsante.setAttribute('aria-expanded', String(aperto));
}

export function attivaPannelloLayer() {
  pannello = document.getElementById('pannello-layer');
  pulsante = document.getElementById('pulsante-layer');
  pulsante.addEventListener('click', () => apri(pannello.hidden));
}
