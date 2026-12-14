// Pannello "Layer": scelta dello sfondo e strati da accendere o spegnere.
// Si chiude con "Chiudi", con lo stesso pulsante o toccando la mappa.
// Costruito con elementi DOM (niente HTML in stringhe).

import { SFONDI } from './strati.js';
import { impostaSfondo, impostaStrato, leggiScelteCorrenti, laMappa } from './mappa.js';
import { citofoniVisibili, mostraCitofoni, numeroCitofoni } from './citofoni-mappa.js';
import { conteggi, tipoVisibile, mostraTipi } from './punti-mappa.js';
import { TIPI, ELENCO_TIPI } from './tipi.js';
import { sottozoneVisibili, mostraSottozone, sottozoneLette } from './sottozone-mappa.js';
import { microzoneVisibili, mostraMicrozone, microzoneLette, etichetteVisibili, mostraEtichette } from './microzone-mappa.js';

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
  // Sottozone (contorni colorati con il nome del collega)
  const sottozone = crea('input', { type: 'checkbox', checked: sottozoneVisibili() });
  sottozone.addEventListener('change', () => mostraSottozone(sottozone.checked));
  pannello.append(riga(sottozone, 'Sottozone', String(sottozoneLette().length)));
  // Micro zone (aree colorate con nome e campanelli)
  const micro = crea('input', { type: 'checkbox', checked: microzoneVisibili() });
  micro.addEventListener('change', () => mostraMicrozone(micro.checked));
  pannello.append(riga(micro, 'Micro zone', String(microzoneLette().length)));
  const nomi = crea('input', { type: 'checkbox', checked: etichetteVisibili() });
  nomi.addEventListener('change', () => mostraEtichette(nomi.checked));
  pannello.append(riga(nomi, 'Nomi delle micro zone'));

  // Dati: citofoni e gli 11 tipi di layer, con il numero e il pulsante "Solo"
  pannello.append(crea('div', { className: 'gruppo', textContent: 'Dati' }));
  const n = conteggi();
  const visibili = () => ELENCO_TIPI.filter((t) => tipoVisibile(t));
  const solo = (chi) => {
    mostraCitofoni(chi === 'citofoni');
    mostraTipi(chi === 'citofoni' ? [] : [chi]);
    costruisci(pannello);
  };
  const rigaDati = (input, pallino, testo, numero, chi) => {
    const r = riga(input, testo, String(numero));
    r.querySelector('span').before(pallino);
    const b = crea('button', { type: 'button', className: 'pulsante-solo', textContent: 'Solo' });
    b.addEventListener('click', () => solo(chi));
    return crea('div', { className: 'riga-dati' }, [r, b]);
  };

  const citofoni = crea('input', { type: 'checkbox', checked: citofoniVisibili() });
  citofoni.addEventListener('change', () => mostraCitofoni(citofoni.checked));
  pannello.append(rigaDati(citofoni, crea('span', { className: 'pallino-citofono' }), 'Citofoni', numeroCitofoni(), 'citofoni'));

  for (const t of ELENCO_TIPI) {
    const input = crea('input', { type: 'checkbox', checked: tipoVisibile(t) });
    input.addEventListener('change', () => {
      const v = visibili().filter((x) => x !== t);
      if (input.checked) v.push(t);
      mostraTipi(v);
    });
    const pallino = crea('span', { className: 'pallino' });
    pallino.style.background = TIPI[t].colore;
    pannello.append(rigaDati(input, pallino, TIPI[t].plurale, n[t], t));
  }

  const tutti = crea('button', { className: 'pulsante', type: 'button', textContent: 'Mostra tutti' });
  tutti.addEventListener('click', () => { mostraCitofoni(true); mostraTipi(ELENCO_TIPI); costruisci(pannello); });

  const chiudi = crea('button', { className: 'pulsante', type: 'button', textContent: 'Chiudi' });
  chiudi.addEventListener('click', () => apri(false));
  pannello.append(crea('div', { className: 'riga-pulsanti' }, [tutti, chiudi]));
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
  pulsante.addEventListener('click', () => {
    // aprendo Layer si chiude tutto il resto (menu dell'ingranaggio, Contatti, Zone, Gestione)
    if (pannello.hidden) document.dispatchEvent(new CustomEvent('mappa-zona:apro-menu', { detail: 'layer' }));
    apri(pannello.hidden);
  });
  // aprendo l'ingranaggio si chiude Layer
  document.addEventListener('mappa-zona:apro-menu', (e) => { if (e.detail !== 'layer' && !pannello.hidden) apri(false); });
  // un tocco sulla mappa chiude il pannello (anche se tocca un citofono o un puntino)
  laMappa().on('click', () => { if (!pannello.hidden) apri(false); });
}
