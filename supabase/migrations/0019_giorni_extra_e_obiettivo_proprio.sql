-- 0019: modifiche dopo la prima prova della fase 8 (14 dicembre 2026).
-- 1. Nel calendario dell'obiettivo si possono segnare come lavorativi anche sabati, domeniche e festivi
--    ("giorni extra"): contano nella divisione dell'obiettivo come gli altri giorni lavorativi.
-- 2. L'host decide per ogni collega se può cambiare da solo il proprio obiettivo mensile.

set search_path = public, extensions;

alter table public.obiettivi add column if not exists giorni_extra date[] not null default '{}';
alter table public.profili add column if not exists modifica_obiettivo boolean not null default false;

-- ---------------------------------------------------------------------------
-- Segna o toglie un giorno: elenco 'ferie' (giorno lavorativo che diventa di ferie) oppure
-- 'extra' (sabato, domenica o festivo che diventa lavorativo). Quale dei due lo decide l'app,
-- che conosce i festivi. Lo fa la persona per sé, l'host per tutti.
-- Sostituisce segna_ferie della 0018.
-- ---------------------------------------------------------------------------
drop function if exists public.segna_ferie(uuid, date, boolean);

create or replace function public.segna_giorno(id_utente uuid, giorno date, elenco text, presente boolean)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  m text := to_char(giorno, 'YYYY-MM');
begin
  if not privato.e_attivo() or not (privato.e_host() or id_utente = auth.uid()) then
    raise exception 'Non puoi cambiare il calendario di un altro.' using errcode = '42501';
  end if;
  if elenco not in ('ferie', 'extra') then
    raise exception 'Elenco non valido.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profili p where p.id = id_utente and not p.eliminato) then
    raise exception 'Persona non trovata.' using errcode = 'P0002';
  end if;
  insert into public.obiettivi (utente_id, mese, obiettivo) values (id_utente, m, 0)
    on conflict (utente_id, mese) do nothing;
  if elenco = 'ferie' then
    update public.obiettivi o set giorni_ferie = (
        select coalesce(array_agg(distinct g order by g), '{}'::date[])
        from unnest(case when presente then o.giorni_ferie || giorno else array_remove(o.giorni_ferie, giorno) end) as g),
      updated_at = now()
    where o.utente_id = id_utente and o.mese = m;
  else
    update public.obiettivi o set giorni_extra = (
        select coalesce(array_agg(distinct g order by g), '{}'::date[])
        from unnest(case when presente then o.giorni_extra || giorno else array_remove(o.giorni_extra, giorno) end) as g),
      updated_at = now()
    where o.utente_id = id_utente and o.mese = m;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Obiettivo del mese: l'host per tutti; il collega per sé solo se l'host gli ha dato il permesso.
-- Cambia solo il numero: ferie e giorni extra restano.
-- ---------------------------------------------------------------------------
create or replace function public.salva_obiettivo(id_utente uuid, mese_scelto text, numero integer)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not privato.e_attivo() or not (privato.e_host() or (id_utente = auth.uid() and exists (
      select 1 from public.profili p where p.id = auth.uid() and p.modifica_obiettivo))) then
    raise exception 'Non puoi cambiare questo obiettivo.' using errcode = '42501';
  end if;
  if numero is null or numero < 0 or numero > 100000 then
    raise exception 'Numero non valido.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profili p where p.id = id_utente and not p.eliminato) then
    raise exception 'Persona non trovata.' using errcode = 'P0002';
  end if;
  insert into public.obiettivi (utente_id, mese, obiettivo) values (id_utente, mese_scelto, numero)
    on conflict (utente_id, mese) do update set obiettivo = excluded.obiettivo, updated_at = now();
end;
$$;

revoke execute on function public.segna_giorno(uuid, date, text, boolean), public.salva_obiettivo(uuid, text, integer) from public, anon;
grant execute on function public.segna_giorno(uuid, date, text, boolean), public.salva_obiettivo(uuid, text, integer) to authenticated;
