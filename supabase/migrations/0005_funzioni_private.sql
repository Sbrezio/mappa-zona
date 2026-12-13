-- 0005: le funzioni di controllo usate dalle regole di accesso passano nello schema "privato",
-- che non è raggiungibile dall'esterno (l'interfaccia web del database espone solo "public").
-- Le regole continuano a usarle; nessuno può più chiamarle direttamente.

create schema if not exists privato;
revoke all on schema privato from public, anon;
grant usage on schema privato to authenticated;

alter function public.ultimo_accesso_password() set schema privato;
alter function public.e_attivo() set schema privato;
alter function public.e_host() set schema privato;
alter function public.livello_su(uuid) set schema privato;
alter function public.livello_citofono(uuid) set schema privato;
alter function public.livello_campanello(uuid) set schema privato;
alter function public.livello_punto(uuid) set schema privato;

-- I testi delle funzioni nominano le altre funzioni: vanno riscritti con il nuovo schema.
create or replace function privato.e_attivo()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    exists (select 1 from public.profili p where p.id = auth.uid() and p.attivo and not p.eliminato)
    and privato.ultimo_accesso_password() > now() - interval '24 hours',
    false);
$$;

create or replace function privato.e_host()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    privato.e_attivo()
    and auth.jwt() ->> 'aal' = 'aal2'
    and exists (select 1 from public.profili p where p.id = auth.uid() and p.ruolo = 'host'),
    false);
$$;

create or replace function privato.livello_su(id_sottozona uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when privato.e_host() then 'modifica'
    when id_sottozona is null or not privato.e_attivo() then 'nascosti'
    else coalesce((
      select case
        when s.assegnata_a = auth.uid() then 'modifica'
        when s.assegnata_a is null then 'nascosti'
        else (select p.vede_altri from public.profili p where p.id = auth.uid())
      end
      from public.sottozone s where s.id = id_sottozona
    ), 'nascosti')
  end;
$$;

create or replace function privato.livello_citofono(id_citofono uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select privato.livello_su((select c.sottozona_id from public.citofoni c where c.id = id_citofono));
$$;

create or replace function privato.livello_campanello(id_campanello uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select privato.livello_su((
    select c.sottozona_id from public.campanelli b join public.citofoni c on c.id = b.citofono_id
    where b.id = id_campanello));
$$;

create or replace function privato.livello_punto(id_punto uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select privato.livello_su((select p.sottozona_id from public.punti p where p.id = id_punto));
$$;

-- Per l'app: fino a quando si può restare dentro senza reinserire la password
create or replace function public.scadenza_accesso()
returns timestamptz language sql stable set search_path = public, pg_temp as $$
  select privato.ultimo_accesso_password() + interval '24 hours';
$$;

revoke execute on all functions in schema privato from public, anon;
grant execute on all functions in schema privato to authenticated;
