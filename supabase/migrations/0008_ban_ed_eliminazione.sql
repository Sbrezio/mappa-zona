-- 0008: il blocco ("ban") e l'eliminazione dell'account fatti dal pannello di Supabase
-- valgono subito come la sospensione.
-- Prima: il ban impediva solo di rinnovare il lasciapassare (valido fino a un'ora) e
-- l'eliminazione lasciava il profilo attivo. Ora le regole guardano anche l'account.

-- Utente attivo = profilo attivo e non eliminato, account esistente e non bloccato,
-- password inserita nelle ultime 24 ore.
create or replace function privato.e_attivo()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    exists (select 1 from public.profili p where p.id = auth.uid() and p.attivo and not p.eliminato)
    and exists (select 1 from auth.users u where u.id = auth.uid()
                and (u.banned_until is null or u.banned_until <= now()) and u.deleted_at is null)
    and privato.ultimo_accesso_password() > now() - interval '24 hours',
    false);
$$;

-- Se un account viene eliminato (da qualunque parte), il profilo resta ma diventa
-- "eliminato" e non attivo, e le sue sottozone diventano non assegnate (solo host).
-- Nessun dato scritto da quell'utente viene cancellato.
create or replace function public.segna_profilo_eliminato()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.profili set attivo = false, eliminato = true, eliminato_il = now() where id = old.id;
  update public.sottozone set assegnata_a = null where assegnata_a = old.id;
  return old;
end;
$$;

create trigger segna_profilo_dopo_eliminazione
  after delete on auth.users
  for each row execute function public.segna_profilo_eliminato();

revoke execute on function public.segna_profilo_eliminato() from public, anon, authenticated;

-- Per l'app: l'utente corrente può lavorare? (stessa verifica delle regole di accesso)
create or replace function public.posso_entrare()
returns boolean language sql stable security invoker set search_path = public, pg_temp as $$
  select privato.e_attivo();
$$;
revoke execute on function public.posso_entrare() from public, anon;
grant execute on function public.posso_entrare() to authenticated;
