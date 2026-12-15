// Schede in memoria per quando la linea cade ad app aperta.
// Con la connessione, l'app legge in un colpo solo le schede dei citofoni inquadrati sulla mappa
// e dei loro layer (funzione schede_zona, migrazione 0021) e le tiene in memoria finché l'app resta aperta.
// Niente viene scritto sul disco: chiudendo l'app la memoria si svuota.
// Senza connessione le schede si aprono da qui; le modifiche diventano bozze (vedi bozze.js).

import { db } from './database.js';

const MAX_PER_RICHIESTA = 400;
const VALIDA_MS = 5 * 60 * 1000;   // una scheda letta da meno di 5 minuti non si rilegge

const citofoni = new Map();   // id → { scheda, letta }
const punti = new Map();
let inCorso = false;

export function ricordaCitofono(id, scheda) {
  if (scheda) citofoni.set(id, { scheda, letta: Date.now() });
}

export function ricordaPunto(id, scheda) {
  if (scheda) punti.set(id, { scheda, letta: Date.now() });
}

export function citofonoInMemoria(id) {
  return citofoni.get(id)?.scheda || null;
}

export function puntoInMemoria(id) {
  return punti.get(id)?.scheda || null;
}

// Layer di un tipo collegati ai campanelli di un citofono, ricavati dalle schede in memoria
// (stessa forma di puntiDelGruppo in punti.js)
export function gruppoInMemoria(idCitofono, tipo) {
  const lista = [];
  for (const { scheda: p } of punti.values()) {
    if (p.citofono_id !== idCitofono || p.tipo !== tipo || !p.campanello_id) continue;
    const b = citofonoInMemoria(idCitofono)?.campanelli.find((x) => x.id === p.campanello_id);
    lista.push({
      id: p.id, tipo: p.tipo, info: p.info,
      campanello: { id: p.campanello_id, nome: p.nome, cognome: p.cognome, ultimo_contatto: p.ultimo_contatto, ordine: b?.ordine ?? 0 },
      citofono: { via: p.via, civico: p.civico },
    });
  }
  return lista.length ? lista : null;
}

// Legge in anticipo le schede che mancano o sono vecchie. Se i citofoni inquadrati sono troppi
// (mappa molto rimpicciolita) non legge niente: si aspetta che si ingrandisca sulla zona di lavoro.
export async function precarica(idCitofoni, idPunti) {
  if (inCorso || !navigator.onLine) return;
  if (idCitofoni.length > MAX_PER_RICHIESTA || idPunti.length > MAX_PER_RICHIESTA) return;
  const ora = Date.now();
  const vecchio = (m, id) => !m.has(id) || ora - m.get(id).letta > VALIDA_MS;
  const c = idCitofoni.filter((id) => vecchio(citofoni, id));
  const p = idPunti.filter((id) => vecchio(punti, id));
  if (!c.length && !p.length) return;
  inCorso = true;
  try {
    const { data, error } = await db.rpc('schede_zona', { id_citofoni: c, id_punti: p });
    if (error || !data) return;
    for (const [id, scheda] of Object.entries(data.citofoni || {})) ricordaCitofono(id, scheda);
    for (const [id, scheda] of Object.entries(data.punti || {})) ricordaPunto(id, scheda);
  } finally {
    inCorso = false;
  }
}
