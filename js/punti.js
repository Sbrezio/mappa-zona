// Lettura e scrittura dei layer (tabella "punti") nel database.
// Le regole di accesso del database decidono chi può fare cosa: qui si chiede e basta.
// Ogni funzione restituisce { data, error } come la libreria di Supabase.

import { db } from './database.js';
import { segnalaContatto } from './contatti.js';

const punto = (lon, lat) => `SRID=4326;POINT(${lon} ${lat})`;

// Puntini per la mappa: singoli e di gruppo (uno per citofono e tipo, con il numero)
export function caricaPuntiMappa() {
  return db.rpc('punti_mappa');
}

// Scheda di un layer, con dati in comune e storico
export function caricaSchedaPunto(id) {
  return db.rpc('scheda_punto', { id_punto: id });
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

export function modificaPunto(id, valori) {
  for (const k of Object.keys(valori)) if (!CAMPI_PUNTO.includes(k)) throw new Error('Campo non previsto: ' + k);
  return db.from('punti').update(valori).eq('id', id).select('id').single();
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
export function puntiDelGruppo(idCitofono, tipo) {
  return db.from('punti')
    .select('id, tipo, info, campanello:campanelli(id, nome, cognome, ultimo_contatto, ordine), citofono:citofoni(via, civico)')
    .eq('citofono_id', idCitofono).eq('tipo', tipo);
}

// Collega un puntino singolo a un campanello (regole nel database, funzione collega_punto)
export function collegaPunto(idPunto, idCampanello) {
  return db.rpc('collega_punto', { id_punto: idPunto, id_campanello: idCampanello });
}

// Aggiornamento di un puntino singolo (per i collegati si usa quello del campanello)
export async function salvaAggiornamentoPunto(idPunto, testo, contaContatto) {
  const risposta = await db.from('aggiornamenti')
    .insert({ punto_id: idPunto, testo, conta_contatto: contaContatto })
    .select('testo, data, conta_contatto, autore_nome').single();
  if (!risposta.error && contaContatto) segnalaContatto();   // il mini cruscotto si aggiorna
  return risposta;
}
