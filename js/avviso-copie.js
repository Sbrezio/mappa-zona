// Avviso delle copie notturne, visibile solo all'host (fase 11).
// Legge dal database lo stato delle due copie (Fogli Google e copia tecnica su GitHub) e mostra
// una barra sotto la testata se una delle due:
//   - non ha una copia buona da più di 36 ore (un giorno e mezzo);
//   - ha l'ultima copia fallita o bloccata dalla protezione anti sovrascrittura;
//   - segnala che lo spazio delle copie sta finendo.
// Per i colleghi non fa nulla (e comunque il database non darebbe loro nessun dato).

import { db } from './database.js';
import { crea } from './aiuti.js';

const ORE_MASSIME = 36;
const OGNI_QUANTO = 6 * 60 * 60 * 1000;   // ricontrollo ogni 6 ore ad app aperta

const NOMI = { fogli_google: 'Fogli Google', copia_tecnica: 'Copia GitHub' };

let problemi = [];
let infoAperta = false;
let nascosta = false;   // "Nascondi" vale fino alla prossima apertura dell'app

export function attivaAvvisoCopie(profilo) {
  if (profilo?.ruolo !== 'host') return;
  controlla();
  setInterval(controlla, OGNI_QUANTO);
}

async function controlla() {
  if (!navigator.onLine) return;
  const { data, error } = await db.rpc('stato_copie');
  if (error || !Array.isArray(data)) return;   // in caso di dubbio non si allarma nessuno
  problemi = data.map(valuta).filter(Boolean);
  disegna();
}

// Restituisce una frase breve se la copia ha un problema, altrimenti null.
function valuta(s) {
  const nome = NOMI[s.tipo] ?? s.tipo;
  if (!s.ultima_data) return { breve: `${nome}: nessuna copia ancora fatta`, nota: '' };
  if (s.ultima_esito === 'errore') return { breve: `${nome}: ultima copia fallita`, nota: s.ultima_note ?? '' };
  if (s.ultima_esito === 'bloccata') return { breve: `${nome}: copia bloccata (calo di righe)`, nota: s.ultima_note ?? '' };
  const ore = s.buona_data ? (Date.now() - new Date(s.buona_data).getTime()) / 3600000 : Infinity;
  if (ore > ORE_MASSIME) {
    const giorni = Math.floor(ore / 24);
    return { breve: `${nome}: ultima copia buona ${giorni >= 1 ? `${giorni} ${giorni === 1 ? 'giorno' : 'giorni'} fa` : 'troppo vecchia'}`, nota: '' };
  }
  if (s.ultima_esito === 'spazio') return { breve: `${nome}: spazio delle copie quasi finito`, nota: s.ultima_note ?? '' };
  return null;
}

function disegna() {
  const barra = document.getElementById('barra-copie');
  if (!barra) return;
  if (!problemi.length || nascosta) { barra.replaceChildren(); return; }

  const info = crea('button', { type: 'button', className: 'tasto-info', textContent: 'i', 'aria-label': 'Maggiori informazioni' });
  info.setAttribute('aria-expanded', String(infoAperta));
  info.addEventListener('click', () => { infoAperta = !infoAperta; disegna(); });

  const nascondi = crea('button', { type: 'button', className: 'pulsante', textContent: 'Nascondi' });
  nascondi.addEventListener('click', () => { nascosta = true; disegna(); });

  const figli = [
    crea('strong', { textContent: `Copie: ${problemi.map((p) => p.breve).join('; ')}` }),
    info,
    crea('div', { className: 'azioni-bozze' }, [nascondi]),
  ];
  if (infoAperta) {
    const dettagli = problemi.map((p) => p.nota).filter(Boolean).join(' | ');
    figli.push(crea('span', {
      className: 'spiegazione-rete',
      textContent: 'Le copie notturne servono a non perdere i dati. L\'ultima copia buona resta comunque intatta. '
        + 'Controlla l\'email: di solito spiega il motivo. Se Supabase era in pausa, la copia riparte da sola la notte dopo. '
        + (dettagli ? `Dettagli: ${dettagli}` : ''),
    }));
  }
  barra.replaceChildren(crea('div', { className: 'riga-rete copie' }, figli));
}
