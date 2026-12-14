-- 0014 (fase 6): taglio dei comuni in sottozone, letture per la mappa e per la gestione degli utenti.
--
-- Come funziona il taglio: l'host disegna una o più linee che attraversano il comune.
-- Il database "ritaglia" il confine del comune con le linee: ogni pezzo chiuso diventa una sottozona.
-- I pezzi nascono dal confine stesso, quindi coprono sempre tutto il comune, senza buchi né sovrapposizioni.
-- Le linee si salvano nel comune (comuni.linee_taglio), così si possono riprendere e correggere.
-- Quando si salva di nuovo, ogni pezzo nuovo "eredita" la sottozona vecchia con cui si sovrappone di più
-- (stesso nome, stesso collega assegnato, stesse micro zone): spostare una linea non cambia le assegnazioni.

set search_path = public, extensions;

-- Le linee stanno nel comune; la colonna per sottozona prevista all'inizio non serve più (era sempre vuota).
alter table public.comuni add column linee_taglio geometry(MultiLineString, 4326);
alter table public.sottozone drop column linea_taglio;

-- ---------------------------------------------------------------------------
-- Pezzi di un comune tagliato dalle linee (nessuna scrittura).
-- Le parti di linea fuori dal comune o che non arrivano da un bordo all'altro non tagliano nulla.
-- ---------------------------------------------------------------------------
create or replace function privato.pezzi_comune(id_comune uuid, linee geometry)
returns table (n integer, geom geometry)
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  with c as (select co.geom from public.comuni co where co.id = id_comune),
  rete as (
    select case when linee is null or st_isempty(linee) then st_boundary(c.geom)
                else st_union(st_boundary(c.geom), linee) end as g
    from c),
  pezzi as (select (st_dump(st_polygonize(rete.g))).geom as p from rete)
  select (row_number() over (order by st_y(st_pointonsurface(p)) desc, st_x(st_pointonsurface(p))))::integer,
         st_setsrid(p, 4326)
  from pezzi, c
  where st_contains(c.geom, st_pointonsurface(p));   -- toglie i "buchi" (eventuali enclavi)
$$;

-- Linee dall'app: [[ [lon,lat], [lon,lat], ... ], ...] -> MultiLineString (NULL se nessuna linea)
create or replace function privato.linee_da_json(linee jsonb)
returns geometry
language sql
immutable
set search_path = public, extensions, pg_temp
as $$
  select case when linee is null or jsonb_typeof(linee) <> 'array' or jsonb_array_length(linee) = 0 then null
    else st_setsrid(st_geomfromgeojson(jsonb_build_object('type', 'MultiLineString', 'coordinates', linee)), 4326) end;
$$;

-- Abbinamento pezzo -> sottozona esistente: la sovrapposizione più grande vince, una sottozona per pezzo.
create or replace function privato.abbina_pezzi(id_comune uuid, linee geometry)
returns table (n integer, geom geometry, sottozona_id uuid)
language plpgsql
stable
set search_path = public, extensions, pg_temp
as $$
declare
  coppia record;
  pezzi_usati integer[] := '{}';
  zone_usate uuid[] := '{}';
  abbinati jsonb := '{}'::jsonb;
begin
  for coppia in
    select p.n, s.id
    from privato.pezzi_comune(id_comune, linee) p
    join public.sottozone s on s.comune_id = id_comune and st_intersects(s.geom, p.geom)
    order by st_area(st_intersection(s.geom, p.geom)::geography) desc
  loop
    if coppia.n = any (pezzi_usati) or coppia.id = any (zone_usate) then continue; end if;
    pezzi_usati := pezzi_usati || coppia.n;
    zone_usate := zone_usate || coppia.id;
    abbinati := abbinati || jsonb_build_object(coppia.n::text, coppia.id);
  end loop;
  return query
    select p.n, p.geom, (abbinati ->> p.n::text)::uuid from privato.pezzi_comune(id_comune, linee) p;
end;
$$;

-- ---------------------------------------------------------------------------
-- Anteprima per l'app (solo host): i pezzi che nascerebbero dalle linee, senza salvare.
-- Per ogni pezzo: area, citofoni dentro, sottozona che eredita (nome e collega).
-- ---------------------------------------------------------------------------
create or replace function public.anteprima_sottozone(id_comune uuid, linee jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
begin
  if not privato.e_host() then
    raise exception 'Solo l''host può dividere i comuni' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'properties', jsonb_build_object(
        'n', a.n,
        'area', round(st_area(a.geom::geography)),
        'citofoni', (select count(*) from public.citofoni c where c.comune_id = id_comune and st_intersects(a.geom, c.geom)),
        'sottozona_id', a.sottozona_id,
        'nome', s.nome,
        'assegnata', p.nome_visualizzato),
      'geometry', st_asgeojson(a.geom, 7)::jsonb) order by a.n), '[]'::jsonb))
    from privato.abbina_pezzi(id_comune, privato.linee_da_json(linee)) a
    left join public.sottozone s on s.id = a.sottozona_id
    left join public.profili p on p.id = s.assegnata_a);
end;
$$;

-- ---------------------------------------------------------------------------
-- Salvataggio del taglio (solo host), tutto insieme o niente.
-- Senza linee il comune diventa una sola sottozona. Pezzi nuovi: "Nome comune 2", "3"..., non assegnati.
-- Una sottozona che sparisce perde i suoi punti (passano ai pezzi che li contengono); se ha micro zone
-- non si può far sparire (si sposta la linea o si tolgono prima le micro zone).
-- ---------------------------------------------------------------------------
create or replace function public.salva_sottozone(id_comune uuid, linee jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  g_linee geometry := privato.linee_da_json(linee);
  nome_comune text;
  pezzo record;
  pezzi jsonb;
  numero integer;
  piccolo numeric;
  restano uuid[];
  tolte integer;
begin
  if not privato.e_host() then
    raise exception 'Solo l''host può dividere i comuni' using errcode = '42501';
  end if;
  select c.nome into nome_comune from public.comuni c where c.id = id_comune;
  if nome_comune is null then raise exception 'Comune non trovato'; end if;

  -- i pezzi si calcolano una volta sola, prima di cambiare qualcosa (geometrie in formato binario esatto)
  select jsonb_agg(jsonb_build_object('n', a.n, 'g', encode(st_asewkb(a.geom), 'hex'), 's', a.sottozona_id))
    into pezzi from privato.abbina_pezzi(id_comune, g_linee) a;
  if pezzi is null then raise exception 'Nessun pezzo: controlla le linee'; end if;

  select min(st_area(st_geomfromewkb(decode(x ->> 'g', 'hex'))::geography)) into piccolo
  from jsonb_array_elements(pezzi) x;
  if piccolo < 500 then
    raise exception 'Un pezzo è troppo piccolo (% m²): probabilmente una linea passa troppo vicina al confine. Allungala oltre il confine.',
      round(piccolo) using errcode = 'P0001';
  end if;

  -- sottozone che spariscono: non devono avere micro zone
  restano := array(select (x ->> 's')::uuid from jsonb_array_elements(pezzi) x where x ->> 's' is not null);
  if exists (select 1 from public.microzone m join public.sottozone s on s.id = m.sottozona_id
             where s.comune_id = id_comune and not (s.id = any (restano))) then
    raise exception 'Una sottozona che sparirebbe ha delle micro zone: spostale o eliminale prima.' using errcode = 'P0001';
  end if;
  delete from public.sottozone s where s.comune_id = id_comune and not (s.id = any (restano));
  get diagnostics tolte = row_count;

  -- le sottozone che restano prendono la nuova forma (il controllo dei confini avviene alla fine dell'operazione)
  for pezzo in select (x ->> 's')::uuid as sottozona_id, st_geomfromewkb(decode(x ->> 'g', 'hex')) as geom
               from jsonb_array_elements(pezzi) x where x ->> 's' is not null loop
    update public.sottozone set geom = pezzo.geom where id = pezzo.sottozona_id;
  end loop;

  numero := (select count(*) from public.sottozone where comune_id = id_comune);
  for pezzo in select st_geomfromewkb(decode(x ->> 'g', 'hex')) as geom
               from jsonb_array_elements(pezzi) x where x ->> 's' is null order by (x ->> 'n')::integer loop
    numero := numero + 1;
    -- nome libero: "Fino del Monte 2", oppure il primo numero non ancora usato
    while exists (select 1 from public.sottozone where comune_id = id_comune
                  and nome = case when numero = 1 then nome_comune else nome_comune || ' ' || numero end) loop
      numero := numero + 1;
    end loop;
    insert into public.sottozone (comune_id, nome, geom)
    values (id_comune, case when numero = 1 then nome_comune else nome_comune || ' ' || numero end, pezzo.geom);
  end loop;

  update public.comuni set linee_taglio = st_multi(g_linee) where id = id_comune;

  return jsonb_build_object(
    'sottozone', (select count(*) from public.sottozone where comune_id = id_comune),
    'eliminate', tolte);
end;
$$;

-- ---------------------------------------------------------------------------
-- Sottozone per la mappa (GeoJSON) con nome del collega assegnato.
-- Rispetta i livelli: ognuno riceve solo le sottozone che può vedere (come le regole della tabella).
-- SECURITY DEFINER solo per leggere il nome del collega, che il profilo altrui non mostrerebbe.
-- ---------------------------------------------------------------------------
create or replace function public.sottozone_mappa()
returns jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
    'type', 'Feature',
    'id', s.id,
    'properties', jsonb_build_object(
      'nome', s.nome,
      'comune_id', s.comune_id,
      'comune', c.nome,
      'assegnata_a', s.assegnata_a,
      'assegnata', p.nome_visualizzato,
      'mia', s.assegnata_a = auth.uid()),
    'geometry', st_asgeojson(s.geom, 7)::jsonb) order by c.nome, s.nome), '[]'::jsonb))
  from public.sottozone s
  join public.comuni c on c.id = s.comune_id
  left join public.profili p on p.id = s.assegnata_a
  where privato.e_attivo() and privato.livello_su(s.id) in ('lettura', 'modifica');
$$;

-- Linee di taglio salvate di un comune, per riprenderle nell'app (solo host).
create or replace function public.linee_taglio(id_comune uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  select case when privato.e_host() then
    coalesce((select (st_asgeojson(c.linee_taglio, 7)::jsonb) -> 'coordinates' from public.comuni c where c.id = id_comune), '[]'::jsonb)
  else '[]'::jsonb end;
$$;

-- Per la Edge Function "gestione-utenti": chi chiama è l'host (attivo, con il codice a 6 cifre)?
create or replace function public.sono_host()
returns boolean
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select privato.e_host();
$$;

-- Nomi dei colleghi eliminati (per scrivere "ex collega" accanto ai loro aggiornamenti).
-- Restituisce solo i nomi, già visibili nello storico; esclusi i nomi uguali a quelli di un collega attivo.
create or replace function public.ex_colleghi()
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(distinct p.nome_visualizzato), '{}')
  from public.profili p
  where privato.e_attivo() and p.eliminato
    and not exists (select 1 from public.profili a where not a.eliminato and a.nome_visualizzato = p.nome_visualizzato);
$$;

revoke execute on function privato.pezzi_comune(uuid, geometry), privato.linee_da_json(jsonb),
  privato.abbina_pezzi(uuid, geometry) from public, anon;
grant execute on function privato.pezzi_comune(uuid, geometry), privato.linee_da_json(jsonb),
  privato.abbina_pezzi(uuid, geometry) to authenticated;

revoke execute on function public.anteprima_sottozone(uuid, jsonb), public.salva_sottozone(uuid, jsonb),
  public.sottozone_mappa(), public.linee_taglio(uuid), public.sono_host(), public.ex_colleghi() from public, anon;
grant execute on function public.anteprima_sottozone(uuid, jsonb), public.salva_sottozone(uuid, jsonb),
  public.sottozone_mappa(), public.linee_taglio(uuid), public.sono_host(), public.ex_colleghi() to authenticated;
