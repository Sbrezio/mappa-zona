// Lettura e scrittura dei layer (tabella "punti") nel database.
// Le regole di accesso del database decidono chi può fare cosa: qui si chiede e basta.
// Ogni funzione restituisce { data, error } come la libreria di Supabase.

import { db, tutteLeRighe } from './database.js';
import { segnalaContatto } from './contatti.js';
import { scriviOBozza, erroreDiRete } from './bozze.js';
import { ricordaPunto, puntoInMemoria, gruppoInMemoria } from './memoria-schede.js';

const punto = (lon, lat) => `SRID=4326;POINT(${lon} ${lat})`;

// Puntini per la mappa: singoli e di gruppo (uno per citofono e tipo, con il numero)
export function caricaPuntiMappa() {
  return tutteLeRighe('punti_mappa');
}

// Scheda di un layer, con dati in comune e storico
// Senza connessione si usa la copia in memoria (memoria-schede.js), se c'è.
export async function caricaSchedaPunto(id) {
  if (navigator.onLine) {
    const r = await db.rpc('scheda_punto', { id_punto: id });
    if (!erroreDiRete(r)) { if (!r.error) ricordaPunto(id, r.data); return r; }
  }
  const copia = puntoInMemoria(id);
  if (copia) return { data: copia, error: null, daMemoria: true };
  return { data: null, error: { code: 'NON_IN_MEMORIA', message: 'non in memoria' }, status: 0 };
}

// Puntino singolo in un punto della mappa (gradi)
export function creaPuntoSingolo(tipo, lon, lat, campi = {}) {
  return db.from('punti').insert({ tipo, geom: punto(lon, lat), campi }).select('id').single();
}

// Classificazione di un campanello: nuovo layer collegato
export function classificaCampanello(idCitofono, idCampanello, tipo, campi = {}) {
  return db.from('punti')
    .insert({ tipo, citofono_id: idCitofono, campanello_id: idCampanello, campi })
    .select('id').single();
}

// Colonne del punto che l'app può cambiare
const CAMPI_PUNTO = ['tipo', 'nome', 'cognome', 'telefono', 'via', 'civico', 'campi', 'info', 'da_ricontattare'];

// Senza connessione la modifica resta sul dispositivo come bozza (vedi bozze.js), tranne il cambio
// di tipo (trasformazione), che si fa solo con la connessione.
export function modificaPunto(id, valori, descrizione = '') {
  for (const k of Object.keys(valori)) if (!CAMPI_PUNTO.includes(k)) throw new Error('Campo non previsto: ' + k);
  if ('tipo' in valori) return db.from('punti').update(valori).eq('id', id).select('id').single();
  return scriviOBozza('punto', { id, valori }, descrizione || `Layer: ${Object.keys(valori).join(', ')}`);
}

export function spostaPunto(id, lon, lat) {
  return db.from('punti').update({ geom: punto(lon, lat) }).eq('id', id).select('id').single();
}

// riepilogo: per un layer collegato, i suoi dati da scrivere nello storico del campanello (migrazione 0013)
export function eliminaPunto(id, riepilogo = '') {
  return db.rpc('elimina_punto', { id_punto: id, riepilogo });
}

// Posizione del puntino di gruppo spostato a mano
export function salvaPosizioneGruppo(idCitofono, tipo, lon, lat) {
  return db.from('posizioni_gruppo')
    .upsert({ citofono_id: idCitofono, tipo, geom: punto(lon, lat) })
    .select('citofono_id').single();
}

// Layer di un tipo collegati ai campanelli di un citofono (elenco del puntino di gruppo)
export async function puntiDelGruppo(idCitofono, tipo) {
  if (navigator.onLine) {
    const r = await db.from('punti')
      .select('id, tipo, info, campanello:campanelli(id, nome, cognome, ultimo_contatto, ordine), citofono:citofoni(via, civico)')
      .eq('citofono_id', idCitofono).eq('tipo', tipo);
    if (!erroreDiRete(r)) return r;
  }
  const copia = gruppoInMemoria(idCitofono, tipo);
  if (copia) return { data: copia, error: null, daMemoria: true };
  return { data: null, error: { code: 'NON_IN_MEMORIA', message: 'non in memoria' }, status: 0 };
}

// Collega un puntino singolo a un campanello (regole nel database, funzione collega_punto)
export function collegaPunto(idPunto, idCampanello) {
  return db.rpc('collega_punto', { id_punto: idPunto, id_campanello: idCampanello });
}

// Aggiornamento di un puntino singolo (per i collegati si usa quello del campanello)
export async function salvaAggiornamentoPunto(idPunto, testo, contaContatto, descrizione = '') {
  const risposta = await scriviOBozza('aggiornamento', { punto_id: idPunto, testo, conta: contaContatto }, descrizione);
  if (!risposta.error && !risposta.bozza && contaContatto) segnalaContatto();   // il mini cruscotto si aggiorna
  return risposta;
}
