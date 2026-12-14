-- 0018: contatti e obiettivi (fase 8, specifica sezione 8).
-- I contatti si registrano già dalla fase 3 (tabella contatti, al massimo uno al giorno per persona).
-- Qui: lettura dei conteggi per il cruscotto, elenco delle persone visibili, ferie segnate anche
-- dal collega (solo le proprie), promemoria "da ricontattare".
-- L'obiettivo del mese lo scrive solo l'host (regola obiettivi_host_tutto della 0004).
-- I giorni lavorativi (lunedì-venerdì senza festivi nazionali e ferie) li calcola l'app.

set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Obiettivi: chi ha "vede i contatti degli altri" legge anche gli obiettivi degli altri
-- (serve per mostrare se sono avanti o indietro).
-- ---------------------------------------------------------------------------
create policy obiettivi_leggi_altri on public.obiettivi for select to authenticated
  using (privato.e_attivo() and exists (
    select 1 from public.profili p where p.id = auth.uid() and p.vede_contatti_altri));

-- ---------------------------------------------------------------------------
-- Persone di cui l'utente può vedere i contatti: sé stesso; tutti se è host
-- o se l'host gli ha dato "vede i contatti degli altri". I colleghi eliminati
-- compaiono (con eliminato = true) solo se hanno contatti, per i periodi passati.
-- ---------------------------------------------------------------------------
create or replace function public.persone_contatti()
returns table (id uuid, nome text, ruolo text, eliminato boolean, io boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.nome_visualizzato, p.ruolo, p.eliminato, p.id = auth.uid()
  from public.profili p
  where privato.e_attivo()
    and (p.id = auth.uid()
         or ((privato.e_host() or exists (select 1 from public.profili q where q.id = auth.uid() and q.vede_contatti_altri))
             and (not p.eliminato or exists (select 1 from public.contatti k where k.utente_id = p.id))))
  order by p.id <> auth.uid(), p.eliminato, p.nome_visualizzato;
$$;

-- ---------------------------------------------------------------------------
-- Contatti per persona e per giorno in un periodo (al massimo 400 giorni).
-- Security invoker: valgono le regole della tabella contatti.
-- ---------------------------------------------------------------------------
create or replace function public.contatti_per_giorno(dal date, al date, persone uuid[])
returns table (utente_id uuid, data date, n integer)
language sql stable security invoker set search_path = public, pg_temp as $$
  select k.utente_id, k.data, count(*)::integer
  from public.contatti k
  where k.data between dal and al
    and al - dal <= 400
    and k.utente_id = any (persone)
  group by k.utente_id, k.data;
$$;

-- ---------------------------------------------------------------------------
-- Ferie: segna o toglie un giorno di ferie. Le segna l'interessato per sé, l'host per tutti.
-- Se per quel mese non c'è ancora una riga di obiettivo, nasce con obiettivo 0.
-- ---------------------------------------------------------------------------
create or replace function public.segna_ferie(id_utente uuid, giorno date, ferie boolean)
returns date[]
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  m text := to_char(giorno, 'YYYY-MM');
  risultato date[];
begin
  if not privato.e_attivo() or not (privato.e_host() or id_utente = auth.uid()) then
    raise exception 'Non puoi segnare le ferie di un altro.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profili p where p.id = id_utente and not p.eliminato) then
    raise exception 'Persona non trovata.' using errcode = 'P0002';
  end if;
  insert into public.obiettivi (utente_id, mese, obiettivo, giorni_ferie)
    values (id_utente, m, 0, case when ferie then array[giorno] else '{}'::date[] end)
  on conflict (utente_id, mese) do update
    set giorni_ferie = (
      select coalesce(array_agg(distinct g order by g), '{}'::date[])
      from unnest(case when ferie then public.obiettivi.giorni_ferie || giorno
                       else array_remove(public.obiettivi.giorni_ferie, giorno) end) as g),
        updated_at = now()
  returning giorni_ferie into risultato;
  return risultato;
end;
$$;

-- ---------------------------------------------------------------------------
-- Promemoria "da ricontattare": layer con la data fino al giorno indicato, solo nelle
-- sottozone che l'utente gestisce (l'host: tutte, anche quelle non assegnate e i punti
-- fuori da ogni sottozona). Per i layer collegati nome e indirizzo sono quelli del
-- campanello e del citofono. Security invoker: valgono anche le regole delle tabelle.
-- ---------------------------------------------------------------------------
create or replace function public.da_ricontattare(fino_al date)
returns table (id uuid, tipo text, da_ricontattare date, nome text, cognome text, via text, civico text,
               comune text, lon double precision, lat double precision, collega text)
language sql stable security invoker set search_path = public, extensions, pg_temp as $$
  select p.id, p.tipo, p.da_ricontattare,
    case when p.campanello_id is null then p.nome else b.nome end,
    case when p.campanello_id is null then p.cognome else b.cognome end,
    case when c.id is null then p.via else c.via end,
    case when c.id is null then p.civico else c.civico end,
    co.nome,
    st_x(coalesce(p.geom, c.geom)), st_y(coalesce(p.geom, c.geom)),
    pr.nome_visualizzato
  from public.punti p
  left join public.campanelli b on b.id = p.campanello_id
  left join public.citofoni c on c.id = coalesce(p.citofono_id, b.citofono_id)
  left join public.comuni co on co.id = coalesce(c.comune_id, p.comune_id)
  left join public.sottozone s on s.id = coalesce(c.sottozona_id, p.sottozona_id)
  left join public.profili pr on pr.id = s.assegnata_a
  where p.da_ricontattare is not null
    and p.da_ricontattare <= fino_al
    and privato.gestisce_sottozona(coalesce(c.sottozona_id, p.sottozona_id))
  order by p.da_ricontattare, co.nome, c.via
  limit 300;
$$;

revoke execute on function public.persone_contatti(), public.contatti_per_giorno(date, date, uuid[]),
  public.segna_ferie(uuid, date, boolean), public.da_ricontattare(date) from public, anon;
grant execute on function public.persone_contatti(), public.contatti_per_giorno(date, date, uuid[]),
  public.segna_ferie(uuid, date, boolean), public.da_ricontattare(date) to authenticated;
