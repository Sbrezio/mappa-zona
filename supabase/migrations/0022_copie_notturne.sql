-- 0022: copie notturne.
-- 1) Funzioni che preparano i dati di un comune per la copia leggibile nei Fogli Google.
--    Le usa solo la Edge Function "esporta-copia" con la chiave segreta (ruolo service_role):
--    nessun utente dell'app può chiamarle.
-- 2) Registro delle copie: chi scrive l'esito (script Google tramite la funzione, copia tecnica
--    con la stringa di collegamento) e lettura per l'avviso dell'host nell'app.

set search_path = public, extensions;

-- Esiti ammessi nel registro:
--   ok        copia fatta
--   spazio    copia fatta, ma lo spazio delle copie sta finendo (da controllare)
--   bloccata  copia NON scritta per la protezione anti sovrascrittura (l'ultima buona resta)
--   errore    copia non riuscita
alter table public.registro_copie
  add constraint registro_copie_esito_valido check (esito in ('ok', 'spazio', 'bloccata', 'errore')),
  add constraint registro_copie_tipo_valido check (tipo in ('fogli_google', 'copia_tecnica'));
create index if not exists registro_copie_tipo_data_idx on public.registro_copie (tipo, data desc);

-- Geometria come testo GeoJSON che entra in una cella dei Fogli (massimo 50.000 caratteri):
-- se è troppo lunga si semplifica (circa 1 m, poi 5 m); se non basta ancora resta vuota.
create or replace function privato.geojson_per_foglio(g geometry)
returns text
language plpgsql
immutable
set search_path = public, extensions, pg_temp
as $$
declare
  t text;
begin
  if g is null then return null; end if;
  t := st_asgeojson(g, 6);
  if length(t) <= 45000 then return t; end if;
  t := st_asgeojson(st_simplifypreservetopology(g, 0.00001), 6);
  if length(t) <= 45000 then return t; end if;
  t := st_asgeojson(st_simplifypreservetopology(g, 0.00005), 6);
  if length(t) <= 45000 then return t; end if;
  return null;
end;
$$;

-- Elenco dei comuni da copiare, con il numero di citofoni e di puntini.
-- La voce con id nullo raccoglie quello che sta fuori da ogni comune (di solito niente).
create or replace function public.copia_elenco_comuni()
returns jsonb
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  with conti as (
    select comune_id, count(*) as n from public.citofoni group by comune_id
    union all
    select coalesce(p.comune_id, c.comune_id), count(*)
    from public.punti p left join public.citofoni c on c.id = p.citofono_id
    group by 1
  ),
  totali as (select comune_id, sum(n)::int as n from conti group by comune_id)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'nome', x.nome, 'elementi', x.n) order by x.nome nulls last), '[]'::jsonb)
  from (
    select c.id, c.nome, coalesce(t.n, 0) as n
    from public.comuni c left join totali t on t.comune_id = c.id
    union all
    select null, null, t.n from totali t where t.comune_id is null
  ) x;
$$;

-- Tutti i dati di un comune, una voce per scheda del Foglio. Ogni riga ha id, id dei
-- collegamenti e, dove c'è una posizione, latitudine e longitudine.
-- id_comune nullo = quello che sta fuori da ogni comune.
create or replace function public.copia_dati_comune(id_comune uuid)
returns jsonb
language plpgsql
stable
set search_path = public, extensions, pg_temp
as $$
declare
  risultato jsonb := '{}'::jsonb;
  tipo_layer text;
  cit uuid[];
  cam uuid[];
  pun uuid[];
begin
  -- citofoni del comune e i loro campanelli
  cit := array(select id from public.citofoni where comune_id is not distinct from id_comune);
  cam := array(select id from public.campanelli where citofono_id = any(cit));
  -- punti (layer) del comune: collegati a un suo citofono, oppure singoli nel comune
  pun := array(select p.id from public.punti p left join public.citofoni c on c.id = p.citofono_id
               where coalesce(p.comune_id, c.comune_id) is not distinct from id_comune);

  risultato := risultato || jsonb_build_object('Citofoni', (
    select coalesce(jsonb_agg((to_jsonb(c) - 'geom')
             || jsonb_build_object('lat', round(st_y(c.geom)::numeric, 7), 'lon', round(st_x(c.geom)::numeric, 7))
             order by c.via, c.civico, c.id), '[]'::jsonb)
    from public.citofoni c where c.id = any(cit)));

  risultato := risultato || jsonb_build_object('Campanelli', (
    select coalesce(jsonb_agg(to_jsonb(b) order by b.citofono_id, b.ordine, b.id), '[]'::jsonb)
    from public.campanelli b where b.citofono_id = any(cit)));

  risultato := risultato || jsonb_build_object('Aggiornamenti', (
    select coalesce(jsonb_agg(to_jsonb(a) order by a.data, a.created_at, a.id), '[]'::jsonb)
    from public.aggiornamenti a
    where a.punto_id = any(pun)
       or a.campanello_id = any(cam)));

  -- una scheda per ogni tipo di layer; i campi propri del tipo diventano colonne "campo_..."
  for tipo_layer in select distinct p.tipo from public.punti p where p.id = any(pun) order by 1 loop
    risultato := risultato || jsonb_build_object('Layer ' || tipo_layer, (
      select coalesce(jsonb_agg(
               (to_jsonb(p) - 'geom' - 'campi')
               || coalesce((select jsonb_object_agg('campo_' || e.key,
                              case jsonb_typeof(e.value) when 'string' then e.value else to_jsonb(e.value::text) end)
                            from jsonb_each(p.campi) e), '{}'::jsonb)
               || jsonb_build_object(
                    'lat', round(st_y(coalesce(p.geom, c.geom))::numeric, 7),
                    'lon', round(st_x(coalesce(p.geom, c.geom))::numeric, 7))
               order by p.created_at, p.id), '[]'::jsonb)
      from public.punti p left join public.citofoni c on c.id = p.citofono_id
      where p.id = any(pun) and p.tipo = tipo_layer));
  end loop;

  risultato := risultato || jsonb_build_object('Posizioni gruppo', (
    select coalesce(jsonb_agg((to_jsonb(g) - 'geom')
             || jsonb_build_object('lat', round(st_y(g.geom)::numeric, 7), 'lon', round(st_x(g.geom)::numeric, 7))
             order by g.citofono_id, g.tipo), '[]'::jsonb)
    from public.posizioni_gruppo g where g.citofono_id = any(cit)));

  risultato := risultato || jsonb_build_object('Sottozone', (
    select coalesce(jsonb_agg((to_jsonb(s) - 'geom')
             || jsonb_build_object('confine_geojson', privato.geojson_per_foglio(s.geom))
             order by s.nome), '[]'::jsonb)
    from public.sottozone s where s.comune_id is not distinct from id_comune));

  -- il comune, con le linee di taglio delle sottozone (il confine ISTAT è un dato pubblico e non serve)
  risultato := risultato || jsonb_build_object('Comune', (
    select coalesce(jsonb_agg((to_jsonb(c) - 'geom' - 'linee_taglio')
             || jsonb_build_object('linee_taglio_geojson', privato.geojson_per_foglio(c.linee_taglio))), '[]'::jsonb)
    from public.comuni c where c.id = id_comune));

  risultato := risultato || jsonb_build_object('Micro zone', (
    select coalesce(jsonb_agg(to_jsonb(m) order by m.nome), '[]'::jsonb)
    from public.microzone m join public.sottozone s on s.id = m.sottozona_id
    where s.comune_id is not distinct from id_comune));

  risultato := risultato || jsonb_build_object('Contatti', (
    select coalesce(jsonb_agg(to_jsonb(k) order by k.data, k.id), '[]'::jsonb)
    from public.contatti k
    where k.punto_id = any(pun)
       or k.campanello_id = any(cam)));

  -- dati generali, uguali in ogni file: obiettivi e profili (le password stanno altrove e non escono mai)
  risultato := risultato || jsonb_build_object('Obiettivi', (
    select coalesce(jsonb_agg(to_jsonb(o) order by o.mese, o.utente_id), '[]'::jsonb) from public.obiettivi o));

  risultato := risultato || jsonb_build_object('Profili', (
    select coalesce(jsonb_agg(to_jsonb(p) order by p.nome_utente), '[]'::jsonb) from public.profili p));

  return risultato;
end;
$$;

-- Scrive l'esito di una copia nel registro (usata dalla funzione "esporta-copia" per lo script Google).
create or replace function public.copia_registra(tipo_copia text, esito_copia text, righe_copia jsonb, note_copia text)
returns void
language sql
set search_path = public, pg_temp
as $$
  insert into public.registro_copie (tipo, esito, righe, note)
  values (tipo_copia, esito_copia, coalesce(righe_copia, '{}'::jsonb), left(note_copia, 2000));
$$;

-- Stato delle copie per l'avviso dell'host nell'app: ultima copia e ultima copia buona di ogni tipo.
-- Rispetta le regole della tabella: solo l'host vede qualcosa.
create or replace function public.stato_copie()
returns jsonb
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'tipo', t.tipo,
           'ultima_data', u.data, 'ultima_esito', u.esito, 'ultima_note', u.note,
           'buona_data', b.data)), '[]'::jsonb)
  from (values ('fogli_google'), ('copia_tecnica')) t(tipo)
  left join lateral (select r.data, r.esito, r.note from public.registro_copie r
                     where r.tipo = t.tipo order by r.data desc limit 1) u on true
  left join lateral (select r.data from public.registro_copie r
                     where r.tipo = t.tipo and r.esito in ('ok', 'spazio') order by r.data desc limit 1) b on true
  where privato.e_host();
$$;

-- Permessi: le funzioni della copia solo alla chiave segreta; lo stato solo a chi ha fatto l'accesso.
revoke execute on function public.copia_elenco_comuni(), public.copia_dati_comune(uuid),
  public.copia_registra(text, text, jsonb, text), privato.geojson_per_foglio(geometry)
  from public, anon, authenticated;
grant execute on function public.copia_elenco_comuni(), public.copia_dati_comune(uuid),
  public.copia_registra(text, text, jsonb, text), privato.geojson_per_foglio(geometry)
  to service_role;
grant usage on schema privato to service_role;

revoke execute on function public.stato_copie() from public, anon;
grant execute on function public.stato_copie() to authenticated;
