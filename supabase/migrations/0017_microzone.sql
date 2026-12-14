-- 0017: micro zone (fase 7, specifica sezione 7).
-- Ogni citofono appartiene a una sola micro zona (citofoni.microzona_id). I confini non si salvano:
-- si calcolano dal database a metà tra citofoni vicini (diagramma di Voronoi), tagliati sul confine
-- della sottozona. Quindi niente sovrapposizioni e niente buchi per costruzione.
-- Le micro zone appartengono alla sottozona: le gestisce chi ha la sottozona, e l'host su tutte.
-- I calcoli di distanza si fanno in metri (sistema UTM 32N, EPSG:32632, quello della Lombardia).

set search_path = public, extensions;

create index if not exists citofoni_microzona_idx on public.citofoni (microzona_id);
create index if not exists citofoni_sottozona_idx on public.citofoni (sottozona_id);
create index if not exists punti_microzona_idx on public.punti (microzona_id);

-- La sottozona di una micro zona non si cambia: si cambiano solo nome, giorno, avviso e colore.
revoke update on public.microzone from authenticated;
grant update (nome, giorno, avviso, colore) on public.microzone to authenticated;

-- ---------------------------------------------------------------------------
-- Chi gestisce le micro zone di una sottozona: chi ce l'ha assegnata (attivo) e l'host.
-- ---------------------------------------------------------------------------
create or replace function privato.gestisce_sottozona(id_sottozona uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(privato.e_host() or (privato.e_attivo() and exists (
    select 1 from public.sottozone s where s.id = id_sottozona and s.assegnata_a = auth.uid())), false);
$$;

-- ---------------------------------------------------------------------------
-- Citofono: comune e sottozona dalla posizione (come prima) e in più:
-- - solo chi gestisce la sottozona può spostarlo da una micro zona all'altra;
-- - un citofono nuovo (o spostato in un'altra sottozona) prende la micro zona del citofono più vicino.
-- ---------------------------------------------------------------------------
create or replace function public.calcola_zona_citofono()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  ricalcolo boolean := coalesce(current_setting('mappa_zona.ricalcolo', true), '') = 'si';
begin
  if tg_op = 'UPDATE' and new.microzona_id is distinct from old.microzona_id and not ricalcolo
     and auth.uid() is not null and not privato.gestisce_sottozona(old.sottozona_id) then
    raise exception 'Solo chi ha la sottozona può cambiare le sue micro zone.' using errcode = '42501';
  end if;

  new.comune_id := (select c.id from public.comuni c where st_intersects(c.geom, new.geom) limit 1);
  new.sottozona_id := (select s.id from public.sottozone s where st_intersects(s.geom, new.geom) limit 1);
  -- la micro zona deve stare nella stessa sottozona
  if new.microzona_id is not null and not exists (
       select 1 from public.microzone m where m.id = new.microzona_id and m.sottozona_id = new.sottozona_id) then
    new.microzona_id := null;
  end if;

  -- citofono nuovo o che cambia posto senza micro zona: quella del citofono più vicino della stessa sottozona
  if new.microzona_id is null and new.sottozona_id is not null
     and (tg_op = 'INSERT' or new.sottozona_id is distinct from old.sottozona_id or not st_equals(new.geom, old.geom)) then
    new.microzona_id := (
      select c.microzona_id from public.citofoni c
      where c.sottozona_id = new.sottozona_id and c.microzona_id is not null and c.id <> new.id
      order by c.geom <-> new.geom limit 1);
  end if;
  return new;
end;
$$;

-- Punti collegati: prendono anche la micro zona del citofono.
create or replace function public.calcola_zona_punto()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  if new.campanello_id is not null and not exists (
       select 1 from public.campanelli b where b.id = new.campanello_id and b.citofono_id = new.citofono_id) then
    raise exception 'Il campanello non appartiene a questo citofono';
  end if;

  if new.citofono_id is not null then
    select c.comune_id, c.sottozona_id, c.microzona_id into new.comune_id, new.sottozona_id, new.microzona_id
    from public.citofoni c where c.id = new.citofono_id;
  else
    new.comune_id := (select c.id from public.comuni c where st_intersects(c.geom, new.geom) limit 1);
    new.sottozona_id := (select s.id from public.sottozone s where st_intersects(s.geom, new.geom) limit 1);
  end if;

  if new.microzona_id is not null and not exists (
       select 1 from public.microzone m where m.id = new.microzona_id and m.sottozona_id = new.sottozona_id) then
    new.microzona_id := null;
  end if;
  return new;
end;
$$;

-- Quando un citofono cambia sottozona o micro zona, i punti collegati lo seguono.
create or replace function public.allinea_punti_del_citofono()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  prima text := coalesce(current_setting('mappa_zona.ricalcolo', true), '');
begin
  perform set_config('mappa_zona.ricalcolo', 'si', true);
  update public.punti p set sottozona_id = new.sottozona_id, microzona_id = new.microzona_id
  where p.citofono_id = new.id
    and (p.sottozona_id is distinct from new.sottozona_id or p.microzona_id is distinct from new.microzona_id);
  perform set_config('mappa_zona.ricalcolo', prima, true);
  return null;
end;
$$;

drop trigger allinea_punti on public.citofoni;
create trigger allinea_punti after update on public.citofoni
  for each row when (old.sottozona_id is distinct from new.sottozona_id or old.comune_id is distinct from new.comune_id
                     or old.microzona_id is distinct from new.microzona_id)
  execute function public.allinea_punti_del_citofono();

-- ---------------------------------------------------------------------------
-- Celle dei citofoni di una sottozona: per ogni citofono la parte di sottozona più vicina a lui
-- che a ogni altro citofono (Voronoi), in gradi. Rispetta le regole di accesso di chi chiama.
-- Due citofoni nello stesso punto hanno la stessa cella (la prende il primo).
-- ---------------------------------------------------------------------------
create or replace function privato.celle_sottozona(id_sottozona uuid)
returns table (citofono_id uuid, microzona_id uuid, cella geometry)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  confine geometry := (select st_transform(s.geom, 32632) from public.sottozone s where s.id = id_sottozona);
  quanti integer;
begin
  if confine is null then return; end if;
  select count(*) into quanti from public.citofoni c where c.sottozona_id = id_sottozona;
  if quanti = 0 then return; end if;
  if quanti = 1 then
    return query select c.id, c.microzona_id, st_transform(confine, 4326)
      from public.citofoni c where c.sottozona_id = id_sottozona;
    return;
  end if;
  return query
    with punti as (
      select c.id, c.microzona_id, st_transform(c.geom, 32632) as g
      from public.citofoni c where c.sottozona_id = id_sottozona
    ),
    celle as (
      select d.path[1] as k, d.geom as v
      from (select st_dump(st_voronoipolygons(st_collect(p.g), 0, st_expand(confine, 200))) as d from punti p) x,
           lateral (select (x.d).path, (x.d).geom) d
    )
    select distinct on (v.k) p.id, p.microzona_id,
           st_transform(st_intersection(v.v, confine), 4326)
    from celle v join punti p on st_intersects(v.v, p.g)
    order by v.k, p.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Micro zone per la mappa e per il pannello "Zone" (GeoJSON). Una per micro zona visibile,
-- con il confine, il numero di citofoni e campanelli e un punto per il nome.
-- In più, per ogni sottozona con micro zone, l'area dei citofoni rimasti senza micro zona (libera = true).
-- Ognuno vede solo le micro zone delle sottozone che gestisce (l'host tutte).
-- ---------------------------------------------------------------------------
create or replace function public.microzone_mappa()
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  with zone as (
    select m.*, s.nome as sottozona, co.nome as comune,
           (s.assegnata_a = auth.uid() or (s.assegnata_a is null and privato.e_host())) as mia
    from public.microzone m
    join public.sottozone s on s.id = m.sottozona_id
    join public.comuni co on co.id = s.comune_id
    where privato.e_attivo()
  ),
  celle as (
    select x.* from (select distinct sottozona_id from zone) sz, lateral privato.celle_sottozona(sz.sottozona_id) x
  ),
  conti as (
    select c.microzona_id, count(*) as citofoni,
           sum((select count(*) from public.campanelli b where b.citofono_id = c.id)) as campanelli
    from public.citofoni c where c.microzona_id in (select id from zone)
    group by c.microzona_id
  ),
  forme as (
    select z.id, z.sottozona_id, st_union(ce.cella) as geom
    from zone z left join celle ce on ce.microzona_id = z.id
    group by z.id, z.sottozona_id
  ),
  libere as (
    select c.sottozona_id, st_union(ce.cella) as geom, count(*) as citofoni,
           sum((select count(*) from public.campanelli b where b.citofono_id = c.id)) as campanelli
    from celle ce join public.citofoni c on c.id = ce.citofono_id
    where ce.microzona_id is null
    group by c.sottozona_id
  )
  select jsonb_build_object('type', 'FeatureCollection', 'features',
    coalesce((select jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'id', z.id,
      'properties', jsonb_build_object(
        'nome', z.nome, 'colore', z.colore, 'giorno', z.giorno, 'avviso', z.avviso,
        'sottozona_id', z.sottozona_id, 'sottozona', z.sottozona, 'comune', z.comune, 'mia', z.mia,
        'citofoni', coalesce(k.citofoni, 0), 'campanelli', coalesce(k.campanelli, 0),
        'creata', z.created_at,
        'punto', case when f.geom is null then null
                      else (st_asgeojson(st_pointonsurface(f.geom), 7)::jsonb -> 'coordinates') end),
      'geometry', case when f.geom is null then null else st_asgeojson(f.geom, 7)::jsonb end)
      order by z.comune, z.sottozona, z.created_at, z.nome)
      from zone z left join conti k on k.microzona_id = z.id left join forme f on f.id = z.id), '[]'::jsonb)
    || coalesce((select jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'properties', jsonb_build_object('libera', true, 'sottozona_id', l.sottozona_id,
        'citofoni', l.citofoni, 'campanelli', l.campanelli),
      'geometry', st_asgeojson(l.geom, 7)::jsonb))
      from libere l), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Dati per la divisione automatica di una sottozona (la fa l'app, algoritmo del prototipo):
-- citofoni con posizione in metri, via, civico, numero di campanelli e micro zona attuale,
-- più le coppie di citofoni vicini (triangolazione di Delaunay, la stessa del Voronoi).
-- ---------------------------------------------------------------------------
create or replace function public.dati_divisione(id_sottozona uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  risultato jsonb;
begin
  if not privato.gestisce_sottozona(id_sottozona) then
    raise exception 'Non gestisci questa sottozona.' using errcode = '42501';
  end if;
  with punti as (
    select c.id, c.via, c.civico, c.microzona_id, st_transform(c.geom, 32632) as g,
           (select count(*) from public.campanelli b where b.citofono_id = c.id)::integer as n,
           c.comune_id
    from public.citofoni c where c.sottozona_id = id_sottozona
  ),
  lati as (
    select (st_dump(t.tri)).geom as l
    from (select st_delaunaytriangles(st_collect(p.g), 0, 1) as tri from punti p having count(*) >= 2) t
  ),
  chiavi as (
    select id, round(st_x(g)::numeric, 2) as x, round(st_y(g)::numeric, 2) as y from punti
  ),
  coppie as (
    select distinct least(a.id::text, b.id::text) as a, greatest(a.id::text, b.id::text) as b
    from lati
    join chiavi a on a.x = round(st_x(st_startpoint(l))::numeric, 2) and a.y = round(st_y(st_startpoint(l))::numeric, 2)
    join chiavi b on b.x = round(st_x(st_endpoint(l))::numeric, 2) and b.y = round(st_y(st_endpoint(l))::numeric, 2)
    where a.id <> b.id
  )
  select jsonb_build_object(
    'citofoni', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'via', p.via, 'civico', p.civico, 'n', p.n, 'microzona_id', p.microzona_id, 'comune_id', p.comune_id,
        'x', round(st_x(p.g)::numeric, 2), 'y', round(st_y(p.g)::numeric, 2)) order by p.id) from punti p), '[]'::jsonb),
    'vicini', coalesce((select jsonb_agg(jsonb_build_array(c.a, c.b)) from coppie c), '[]'::jsonb))
  into risultato;
  return risultato;
end;
$$;

-- ---------------------------------------------------------------------------
-- Spostare citofoni in una micro zona (tocco, tutta la via, area disegnata).
-- Solo citofoni della stessa sottozona. Restituisce quanti campanelli sono passati.
-- La data di ultima modifica dei citofoni non cambia (non è una modifica dei loro dati).
-- ---------------------------------------------------------------------------
create or replace function public.assegna_microzona(id_microzona uuid, citofoni uuid[])
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  sz uuid := (select m.sottozona_id from public.microzone m where m.id = id_microzona);
  quanti integer;
begin
  if sz is null or not privato.gestisce_sottozona(sz) then
    raise exception 'Non puoi modificare questa micro zona.' using errcode = '42501';
  end if;
  perform set_config('mappa_zona.ricalcolo', 'si', true);
  update public.citofoni c set microzona_id = id_microzona
  where c.id = any (citofoni) and c.sottozona_id = sz and c.microzona_id is distinct from id_microzona;
  perform set_config('mappa_zona.ricalcolo', '', true);
  select count(*) into quanti from public.campanelli b where b.citofono_id = any (citofoni)
    and exists (select 1 from public.citofoni c where c.id = b.citofono_id and c.sottozona_id = sz);
  return quanti;
end;
$$;

-- Nuova micro zona (disegnata a mano) con i citofoni scelti. Restituisce l'id.
create or replace function public.crea_microzona(id_sottozona uuid, nome text, colore text, citofoni uuid[])
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  nuova uuid;
begin
  if not privato.gestisce_sottozona(id_sottozona) then
    raise exception 'Non gestisci questa sottozona.' using errcode = '42501';
  end if;
  insert into public.microzone (sottozona_id, nome, colore) values (id_sottozona, nome, colore) returning id into nuova;
  perform public.assegna_microzona(nuova, citofoni);
  return nuova;
end;
$$;

-- Divisione automatica: sostituisce tutte le micro zone della sottozona, tutto insieme o niente.
-- zone = [{ "nome": "Zona 1", "colore": "#1d7a46", "citofoni": [id, ...] }, ...]
create or replace function public.salva_divisione(id_sottozona uuid, zone jsonb)
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  z jsonb;
  nuova uuid;
  numero integer := 0;
begin
  if not privato.gestisce_sottozona(id_sottozona) then
    raise exception 'Non gestisci questa sottozona.' using errcode = '42501';
  end if;
  if jsonb_typeof(zone) <> 'array' or jsonb_array_length(zone) < 1 then
    raise exception 'Nessuna micro zona da salvare.' using errcode = 'P0001';
  end if;
  perform set_config('mappa_zona.ricalcolo', 'si', true);
  delete from public.microzone m where m.sottozona_id = id_sottozona;
  for z in select * from jsonb_array_elements(zone) loop
    insert into public.microzone (sottozona_id, nome, colore)
    values (id_sottozona, coalesce(nullif(trim(z ->> 'nome'), ''), 'Zona'), z ->> 'colore')
    returning id into nuova;
    update public.citofoni c set microzona_id = nuova
    where c.sottozona_id = id_sottozona
      and c.id in (select (x #>> '{}')::uuid from jsonb_array_elements(z -> 'citofoni') x);
    numero := numero + 1;
  end loop;
  perform set_config('mappa_zona.ricalcolo', '', true);
  return numero;
end;
$$;

-- ---------------------------------------------------------------------------
-- Citofoni per la mappa: in più sottozona e micro zona (servono al tocco "il citofono più vicino").
-- ---------------------------------------------------------------------------
drop function public.citofoni_mappa();
create function public.citofoni_mappa()
returns table (id uuid, lon double precision, lat double precision, via text, civico text, campanelli integer,
               sottozona_id uuid, microzona_id uuid, comune_id uuid)
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  select c.id, st_x(c.geom), st_y(c.geom), c.via, c.civico,
         (select count(*)::integer from public.campanelli b where b.citofono_id = c.id),
         c.sottozona_id, c.microzona_id, c.comune_id
  from public.citofoni c;
$$;

revoke execute on function privato.gestisce_sottozona(uuid), privato.celle_sottozona(uuid) from public, anon;
grant execute on function privato.gestisce_sottozona(uuid), privato.celle_sottozona(uuid) to authenticated;
revoke execute on function public.citofoni_mappa(), public.microzone_mappa(), public.dati_divisione(uuid),
  public.assegna_microzona(uuid, uuid[]), public.crea_microzona(uuid, text, text, uuid[]),
  public.salva_divisione(uuid, jsonb) from public, anon;
grant execute on function public.citofoni_mappa(), public.microzone_mappa(), public.dati_divisione(uuid),
  public.assegna_microzona(uuid, uuid[]), public.crea_microzona(uuid, text, text, uuid[]),
  public.salva_divisione(uuid, jsonb) to authenticated;
