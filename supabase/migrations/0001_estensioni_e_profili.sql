-- 0001: estensioni, profili degli utenti e funzioni di controllo dell'accesso.
-- Ogni regola di accesso delle tabelle usa le funzioni definite qui.

-- PostGIS per punti, linee e poligoni (Supabase la tiene nello schema "extensions")
create extension if not exists postgis with schema extensions;

-- ---------------------------------------------------------------------------
-- Profili: un record per ogni utente.
-- Nessun collegamento "a cascata" con auth.users: se l'account viene eliminato
-- il profilo resta (eliminato = true) e i dati scritti da quell'utente restano.
-- ---------------------------------------------------------------------------
create table public.profili (
  id                  uuid primary key,
  nome_utente         text not null unique check (nome_utente ~ '^[a-z0-9._-]{2,40}$'),
  nome_visualizzato   text not null,
  ruolo               text not null default 'utente' check (ruolo in ('host', 'utente')),
  attivo              boolean not null default true,
  eliminato           boolean not null default false,
  eliminato_il        timestamptz,
  -- livello sui punti delle zone degli altri colleghi
  vede_altri          text not null default 'nascosti' check (vede_altri in ('nascosti', 'lettura', 'modifica')),
  vede_contatti_altri boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- un utente eliminato non può essere attivo
  check (not (eliminato and attivo))
);

comment on table public.profili is 'Utenti dell''app. Il profilo resta anche dopo l''eliminazione dell''account.';

-- Quando l'host crea un account, nasce in automatico il profilo.
-- Il nome utente è la parte prima della @ dell'indirizzo interno (nessuna email viene mai inviata).
create or replace function public.crea_profilo_nuovo_utente()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  nome text := lower(split_part(new.email, '@', 1));
begin
  insert into public.profili (id, nome_utente, nome_visualizzato)
  values (
    new.id,
    nome,
    coalesce(nullif(new.raw_user_meta_data ->> 'nome', ''), nome)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger crea_profilo_dopo_nuovo_utente
  after insert on auth.users
  for each row execute function public.crea_profilo_nuovo_utente();

-- ---------------------------------------------------------------------------
-- Funzioni di controllo (usate da tutte le regole di accesso).
-- SECURITY DEFINER: leggono i profili senza passare dalle regole, evitando giri a vuoto.
-- ---------------------------------------------------------------------------

-- Ora dell'ultimo accesso con password, letta dal "lasciapassare" (token) firmato da Supabase.
-- L'utente non può modificarlo: se lo altera, la firma non torna e Supabase lo rifiuta.
-- Il campo "amr" del token conserva l'ora dell'accesso con password anche quando il token
-- viene rinnovato automaticamente: per questo vale come controllo delle 24 ore.
create or replace function public.ultimo_accesso_password()
returns timestamptz
language sql
stable
set search_path = public, pg_temp
as $$
  select to_timestamp(max((voce ->> 'timestamp')::double precision))
  from jsonb_array_elements(
    case jsonb_typeof(auth.jwt() -> 'amr') when 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
  ) as voce
  where voce ->> 'method' = 'password';
$$;

-- L'utente corrente è attivo, non eliminato, e ha inserito la password nelle ultime 24 ore.
create or replace function public.e_attivo()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    exists (
      select 1 from public.profili p
      where p.id = auth.uid() and p.attivo and not p.eliminato
    )
    and public.ultimo_accesso_password() > now() - interval '24 hours',
    false
  );
$$;

-- L'utente corrente è l'host, attivo, ed è entrato con la verifica in due passaggi (aal2).
-- Senza il codice a 6 cifre l'host ha gli stessi diritti di nessuno: vede solo il suo profilo.
create or replace function public.e_host()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.e_attivo()
    and auth.jwt() ->> 'aal' = 'aal2'
    and exists (select 1 from public.profili p where p.id = auth.uid() and p.ruolo = 'host'),
    false
  );
$$;

revoke execute on function public.crea_profilo_nuovo_utente() from public, anon, authenticated;
