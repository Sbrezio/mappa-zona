// Lettura e scrittura di citofoni, campanelli e aggiornamenti nel database.
// Le regole di accesso del database decidono chi può fare cosa: qui si chiede e basta.
// Ogni funzione restituisce { data, error } come la libreria di Supabase.

import { db, tutteLeRighe } from './database.js';
import { oggi } from './aiuti.js';
import { segnalaContatto } from './contatti.js';
import { scriviOBozza, erroreDiRete } from './bozze.js';
import { ricordaCitofono, citofonoInMemoria } from './memoria-schede.js';

// Campi che l'app può modificare (gli altri li compila il database)
// foglio = F.C.T. (catasto terreni), foglio_fabbricati = F.C.F. (catasto fabbricati), particella = P
const CAMPI_CITOFONO = ['via', 'civico', 'amministratore', 'note', 'foglio', 'foglio_fabbricati', 'particella'];
const CAMPI_CAMPANELLO = ['nome', 'cognome', 'telefono', 'telefono2', 'subalterno', 'stato', 'comproprietari'];

// Citofoni visibili, con il numero di campanelli (per la mappa)
export function caricaCitofoni() {
  return tutteLeRighe('citofoni_mappa');
}

// Scheda completa di un citofono: { citofono, campanelli: [...] }.
// Senza connessione si usa la copia in memoria (memoria-schede.js), se c'è: risposta con daMemoria = true.
export async function caricaScheda(idCitofono) {
  if (navigator.onLine) {
    const r = await db.rpc('scheda_citofono', { id_citofono: idCitofono });
    if (!erroreDiRete(r)) { if (!r.error) ricordaCitofono(idCitofono, r.data); return r; }
  }
  const copia = citofonoInMemoria(idCitofono);
  if (copia) return { data: copia, error: null, daMemoria: true };
  return { data: null, error: { code: 'NON_IN_MEMORIA', message: 'non in memoria' }, status: 0 };
}

// Nuovo citofono in un punto (gradi), con un primo campanello vuoto
export async function creaCitofono(lon, lat) {
  const { data, error } = await db.from('citofoni')
    .insert({ geom: `SRID=4326;POINT(${lon} ${lat})` })
    .select('id').single();
  if (error) return { error };
  await db.from('campanelli').insert({ citofono_id: data.id, ordine: 0 });
  return { data };
}

export function spostaCitofono(id, lon, lat) {
  return db.from('citofoni').update({ geom: `SRID=4326;POINT(${lon} ${lat})` }).eq('id', id).select('id').single();
}

// Senza connessione la modifica resta sul dispositivo come bozza (vedi bozze.js): risposta { bozza: true }.
// "descrizione" serve solo all'elenco delle bozze.
export function modificaCitofono(id, campo, valore, descrizione = '') {
  if (!CAMPI_CITOFONO.includes(campo)) throw new Error('Campo non previsto: ' + campo);
  return scriviOBozza('citofono', { id, campo, valore }, descrizione || `Citofono, ${campo}: "${valore || ''}"`);
}

export function eliminaCitofono(id) {
  return db.from('citofoni').delete().eq('id', id).select('id');
}

export function aggiungiCampanello(idCitofono, ordine) {
  return db.from('campanelli').insert({ citofono_id: idCitofono, ordine }).select('*').single();
}

export function modificaCampanello(id, campo, valore, descrizione = '') {
  if (!CAMPI_CAMPANELLO.includes(campo)) throw new Error('Campo non previsto: ' + campo);
  return scriviOBozza('campanello', { id, campo, valore }, descrizione || `Campanello, ${campo}: "${valore || ''}"`);
}

export function eliminaCampanello(id) {
  return db.from('campanelli').delete().eq('id', id).select('id');
}

// Nuovo aggiornamento di un campanello. "contaContatto" = false se è spuntato "Non aggiornare la data".
// Data e autore li decide il database. Senza connessione resta come bozza (risposta { bozza: true }):
// in quel caso la data sarà quella del giorno in cui si invia.
export async function salvaAggiornamento(idCampanello, testo, contaContatto, descrizione = '') {
  const risposta = await scriviOBozza('aggiornamento',
    { campanello_id: idCampanello, testo, conta: contaContatto }, descrizione);
  if (!risposta.error && !risposta.bozza && contaContatto) segnalaContatto();   // il mini cruscotto si aggiorna
  return risposta;
}

export function storico(idCampanello) {
  return db.from('aggiornamenti')
    .select('id, testo, data, conta_contatto, autore_nome, created_at')
    .eq('campanello_id', idCampanello)
    .order('created_at', { ascending: false });
}

// Quanti contatti ha fatto oggi l'utente
export async function contattiDiOggi(idUtente) {
  const { count } = await db.from('contatti')
    .select('id', { count: 'exact', head: true })
    .eq('utente_id', idUtente).eq('data', oggi());
  return count ?? 0;
}

// Proposta di foglio e particella dal catasto (Edge Function intermediaria)
export async function propostaCatasto(lon, lat) {
  const { data, error } = await db.functions.invoke('catasto-particella', { body: { lat, lon } });
  if (error) return { error };
  return { data };
}
