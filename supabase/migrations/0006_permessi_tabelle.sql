-- 0006: permessi di base sulle tabelle.
-- Questo progetto Supabase non concede nulla in automatico: qui si dice quali operazioni
-- sono possibili in generale per chi ha fatto l'accesso ("authenticated").
-- Le regole di accesso (0004) decidono poi riga per riga chi vede e chi modifica cosa.
-- Chi non ha fatto l'accesso ("anon") non riceve nessun permesso.
-- "service_role" è la chiave segreta usata solo dalle funzioni del server e dalle copie notturne.

grant select, insert, update, delete on
  public.profili, public.comuni, public.sottozone, public.microzone, public.citofoni, public.campanelli,
  public.punti, public.posizioni_gruppo, public.aggiornamenti, public.contatti, public.obiettivi
  to authenticated;
grant select, update on public.impostazioni to authenticated;
grant select on public.registro_copie to authenticated;

grant all on all tables in schema public to service_role;
grant execute on function public.confini_comuni(), public.scadenza_accesso() to authenticated;
