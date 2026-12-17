// Contatti e obiettivi: lettura e scrittura nel database (migrazione 0018).
// I contatti li registra il database quando si salva un aggiornamento che conta (al massimo uno al giorno
// per persona). Qui si leggono i conteggi, gli obiettivi mensili, le ferie e i promemoria.

import { db, tutteLeRighe } from './database.js';
import { mesiTra } from './calendario-lavoro.js';

// Avviso interno: un aggiornamento appena salvato conta come contatto (il mini cruscotto si aggiorna)
export const EVENTO_CONTATTO = 'mappa-zona:contatto';
export function segnalaContatto() {
  document.dispatchEvent(new Event(EVENTO_CONTATTO));
}

// Persone di cui si possono vedere i contatti: { id, nome, ruolo, eliminato, io }
export async function persone() {
  const { data, error } = await db.rpc('persone_contatti');
  if (error) throw error;
  return data || [];
}

// Contatti per persona e per giorno: Map(id persona -> Map(giorno -> numero))
export async function conteggi(dal, al, idPersone) {
  const risultato = new Map(idPersone.map((id) => [id, new Map()]));
  if (!idPersone.length) return risultato;
  const { data, error } = await tutteLeRighe('contatti_per_giorno', { dal, al, persone: idPersone }, ['utente_id', 'data']);
  if (error) throw error;
  for (const r of data || []) risultato.get(r.utente_id)?.set(r.data, r.n);
  return risultato;
}

// Obiettivi dei mesi di un periodo: Map(id persona -> Map(mese -> riga))
export async function obiettivi(dal, al, idPersone) {
  const risultato = new Map(idPersone.map((id) => [id, new Map()]));
  if (!idPersone.length) return risultato;
  const { data, error } = await db.from('obiettivi')
    .select('utente_id, mese, obiettivo, giorni_ferie, giorni_extra')
    .in('utente_id', idPersone)
    .in('mese', mesiTra(dal, al));
  if (error) throw error;
  for (const r of data || []) risultato.get(r.utente_id)?.set(r.mese, r);
  return risultato;
}

// Obiettivo del mese: l'host per tutti, il collega per sé se l'host glielo permette
// (lo controlla il database, migrazione 0019). Ferie e giorni extra restano come sono.
export function salvaObiettivo(idPersona, mese, numero) {
  return db.rpc('salva_obiettivo', { id_utente: idPersona, mese_scelto: mese, numero });
}

// Segna o toglie un giorno nel calendario (la persona per sé, l'host per tutti):
// elenco 'ferie' per un giorno lavorativo, 'extra' per un sabato, domenica o festivo in cui si lavora.
export function segnaGiorno(idPersona, giorno, elenco, presente) {
  return db.rpc('segna_giorno', { id_utente: idPersona, giorno, elenco, presente });
}

// Il collega può cambiare da solo il proprio obiettivo? (lo decide l'host in Gestione)
export async function possoCambiareObiettivo(id) {
  const { data } = await db.from('profili').select('modifica_obiettivo').eq('id', id).maybeSingle();
  return !!data?.modifica_obiettivo;
}

// Layer da ricontattare fino al giorno indicato (date già passate comprese)
export function daRicontattare(finoAl) {
  return db.rpc('da_ricontattare', { fino_al: finoAl });
}
