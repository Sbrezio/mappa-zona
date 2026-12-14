-- 0011: layer (fase 5).
-- 1. Regole di cancellazione:
--    - si elimina un citofono: spariscono i suoi campanelli; i layer collegati restano come puntini
--      singoli con tutti i dati (nome, cognome, cellulare, via, civico, storico, ultimo contatto);
--    - si elimina un campanello: se non è collegato sparisce; se è collegato, i layer restano come
--      puntini singoli con i dati;
--    - si elimina un layer: il campanello resta con tutte le sue informazioni e gli altri layer restano.
--    Il puntino singolo nasce dove stava il puntino di gruppo accanto al citofono.
-- 2. Collegamento di un puntino singolo a un campanello (collega_punto), senza perdere dati.
-- 3. Letture per l'app: punti_mappa() e scheda_punto(id); scheda_citofono() restituisce anche gli id dei layer.

set search_path = public, extensions;

-- ---------- Copia dello storico durante la conversione ----------
-- Durante la conversione in puntino singolo lo storico del campanello si copia sul puntino così com'è
-- (stesse date, stessi autori, nessun contatto in più). Il segnale "mappa_zona.conversione" lo
-- imposta solo la funzione interna qui sotto, dentro la stessa operazione.

create or replace function public.data_aggiornamento_italiana()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or coalesce(current_setting('mappa_zona.conversione', true), '') = 'si' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.data := (now() at time zone 'Europe/Rome')::date;
  else
    new.data := old.data;
    new.conta_contatto := old.conta_contatto;
  end if;
  return new;
end;
$$;

create or replace function public.registra_contatto()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not new.conta_contatto then return null; end if;
  if coalesce(current_setting('mappa_zona.conversione', true), '') = 'si' then return null; end if;

  if new.campanello_id is not null then
    update public.campanelli b
      set ultimo_contatto = greatest(coalesce(b.ultimo_contatto, new.data), new.data)
      where b.id = new.campanello_id;
  else
    update public.punti p
      set ultimo_contatto = greatest(coalesce(p.ultimo_contatto, new.data), new.data)
      where p.id = new.punto_id;
  end if;

  insert into public.contatti (data, utente_id, utente_nome, campanello_id, punto_id)
  values (new.data, new.autore_id, new.autore_nome, new.campanello_id, new.punto_id)
  on conflict do nothing;
  return null;
end;
$$;

-- L'autore e le date di creazione restano quelli originali nelle copie dello storico
create or replace function public.imposta_tempi_e_autore()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid  uuid := auth.uid();
  nome text;
  valori jsonb;
begin
  if tg_op = 'INSERT' and tg_table_name = 'aggiornamenti'
     and coalesce(current_setting('mappa_zona.conversione', true), '') = 'si' then
    return new;
  end if;

  if uid is not null then
    select p.nome_visualizzato into nome from public.profili p where p.id = uid;
  end if;

  if tg_op = 'INSERT' then
    valori := jsonb_build_object('created_at', now(), 'updated_at', now());
    if uid is not null then
      valori := valori || jsonb_build_object(
        'created_by', uid, 'created_by_nome', nome, 'updated_by', uid,
        'autore_id', uid, 'autore_nome', nome, 'creata_da', uid);
    end if;
  else
    -- i dati di creazione non si cambiano mai
    select coalesce(jsonb_object_agg(chiave, valore), '{}'::jsonb) into valori
    from jsonb_each(to_jsonb(old)) as e(chiave, valore)
    where chiave in ('created_at', 'created_by', 'created_by_nome', 'autore_id', 'autore_nome', 'creata_da');
    if coalesce(current_setting('mappa_zona.ricalcolo', true), '') = 'si' then
      select valori || coalesce(jsonb_object_agg(chiave, valore), '{}'::jsonb) into valori
      from jsonb_each(to_jsonb(old)) as e(chiave, valore)
      where chiave in ('updated_at', 'updated_by');
    else
      valori := valori || jsonb_build_object('updated_at', now());
      if uid is not null then
        valori := valori || jsonb_build_object('updated_by', uid);
      end if;
    end if;
  end if;

  new := jsonb_populate_record(new, valori);
  return new;
end;
$$;

-- ---------- 1. Conversione dei layer collegati in puntini singoli ----------

-- Direzione del puntino di gruppo accanto al citofono, uguale a quella usata dall'app
-- (un angolo diverso per ogni tipo, in senso orario a partire dall'alto).
create or replace function privato.angolo_tipo(t text)
returns double precision
language sql
immutable
set search_path = public, pg_temp
as $$
  select (array_position(array['traccia', 'notizia', 'vendesi_privati', 'vendesi_agenzie', 'affittasi_privati',
           'informatore', 'telefono', 'centro_influenza', 'banca_dati', 'cliente_passato', 'def'], t) - 1)
         * 2 * pi() / 11;
$$;

create or replace function privato.scollega_punti_campanello(id_campanello uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  b public.campanelli;
  c public.citofoni;
  p public.punti;
  posizione geometry;
  extra jsonb;
  primo boolean := true;
  prima text := coalesce(current_setting('mappa_zona.conversione', true), '');
begin
  select * into b from public.campanelli where id = id_campanello;
  if not found then return; end if;
  select * into c from public.citofoni where id = b.citofono_id;

  for p in select * from public.punti where campanello_id = id_campanello order by created_at loop
    -- posizione: quella del puntino di gruppo se era stato spostato, altrimenti 8 metri dal citofono
    posizione := coalesce(
      (select g.geom from public.posizioni_gruppo g where g.citofono_id = c.id and g.tipo = p.tipo),
      st_project(c.geom::geography, 8, privato.angolo_tipo(p.tipo))::geometry);

    -- dati del campanello che il puntino non ha come colonne: si conservano nei campi
    extra := jsonb_strip_nulls(jsonb_build_object(
      'telefono2', nullif(b.telefono2, ''),
      'subalterno', nullif(b.subalterno, ''),
      'stato_campanello', b.stato,
      'comproprietari', nullif(b.comproprietari, '')));

    update public.punti set
      campanello_id   = null,
      citofono_id     = null,
      geom            = posizione,
      nome            = b.nome,
      cognome         = b.cognome,
      telefono        = b.telefono,
      via             = c.via,
      civico          = c.civico,
      ultimo_contatto = greatest(p.ultimo_contatto, b.ultimo_contatto),
      campi           = extra || p.campi
    where id = p.id;

    -- copia dello storico del campanello (stesse date e autori, nessun contatto in più)
    perform set_config('mappa_zona.conversione', 'si', true);
    insert into public.aggiornamenti (punto_id, testo, data, conta_contatto, autore_id, autore_nome, created_at, updated_at)
      select p.id, a.testo, a.data, a.conta_contatto, a.autore_id, a.autore_nome, a.created_at, a.updated_at
      from public.aggiornamenti a where a.campanello_id = id_campanello;
    perform set_config('mappa_zona.conversione', prima, true);

    -- i contatti del campanello passano al primo puntino (così resta "al massimo uno al giorno")
    if primo then
      update public.contatti k set punto_id = p.id, campanello_id = null
      where k.campanello_id = id_campanello
        and not exists (select 1 from public.contatti x where x.punto_id = p.id and x.data = k.data);
      primo := false;
    end if;
  end loop;
end;
$$;

create or replace function privato.prima_di_eliminare_campanello()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform privato.scollega_punti_campanello(old.id);
  return old;
end;
$$;

create or replace function privato.prima_di_eliminare_citofono()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  id_b uuid;
begin
  -- prima di tutto, finché le posizioni dei puntini di gruppo esistono ancora
  for id_b in select id from public.campanelli where citofono_id = old.id loop
    perform privato.scollega_punti_campanello(id_b);
  end loop;
  -- eventuali punti legati al citofono ma non a un campanello: restano dove stava il citofono
  update public.punti set citofono_id = null, geom = old.geom,
    via = coalesce(via, old.via), civico = coalesce(civico, old.civico)
  where citofono_id = old.id;
  return old;
end;
$$;

create trigger scollega_layer before delete on public.campanelli
  for each row execute function privato.prima_di_eliminare_campanello();
create trigger scollega_layer before delete on public.citofoni
  for each row execute function privato.prima_di_eliminare_citofono();

-- Eliminando un layer (puntino singolo) se ne va anche il suo storico; i contatti restano (0009).
alter table public.aggiornamenti drop constraint aggiornamenti_punto_id_fkey,
  add constraint aggiornamenti_punto_id_fkey foreign key (punto_id)
    references public.punti (id) on delete cascade;

-- ---------- 2. Collegare un puntino singolo a un campanello ----------
-- Regole: il campanello tiene i suoi dati; dove è vuoto prende quelli del puntino; se un dato è
-- diverso, quello del puntino si scrive nello storico del campanello (non conta come contatto).
-- Lo storico del puntino passa al campanello. Gira con i permessi di chi la chiama.
create or replace function public.collega_punto(id_punto uuid, id_campanello uuid)
returns void
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  p public.punti;
  b public.campanelli;
  c public.citofoni;
  diversi text[] := '{}';
begin
  select * into p from public.punti where id = id_punto;
  if not found then raise exception 'Puntino non trovato'; end if;
  if p.campanello_id is not null then raise exception 'Il puntino è già collegato a un campanello'; end if;
  select * into b from public.campanelli where id = id_campanello;
  if not found then raise exception 'Campanello non trovato'; end if;
  select * into c from public.citofoni where id = b.citofono_id;
  if exists (select 1 from public.punti x where x.campanello_id = id_campanello and x.tipo = p.tipo) then
    raise exception 'Il campanello ha già un layer di questo tipo' using errcode = '23505';
  end if;

  -- dati diversi: si annotano
  if nullif(p.nome, '') is not null and nullif(b.nome, '') is not null and p.nome <> b.nome then
    diversi := diversi || ('nome ' || p.nome); end if;
  if nullif(p.cognome, '') is not null and nullif(b.cognome, '') is not null and p.cognome <> b.cognome then
    diversi := diversi || ('cognome ' || p.cognome); end if;
  if nullif(p.telefono, '') is not null and nullif(b.telefono, '') is not null and p.telefono <> b.telefono
     and nullif(b.telefono2, '') is not null and p.telefono <> b.telefono2 then
    diversi := diversi || ('cellulare ' || p.telefono); end if;
  if nullif(p.via, '') is not null and nullif(c.via, '') is not null and p.via <> c.via then
    diversi := diversi || ('via ' || p.via); end if;
  if nullif(p.civico, '') is not null and nullif(c.civico, '') is not null and p.civico <> c.civico then
    diversi := diversi || ('civico ' || p.civico); end if;

  -- dove il campanello è vuoto prende i dati del puntino
  update public.campanelli set
    nome      = coalesce(nullif(nome, ''), p.nome),
    cognome   = coalesce(nullif(cognome, ''), p.cognome),
    telefono  = coalesce(nullif(telefono, ''), p.telefono),
    telefono2 = case when nullif(telefono, '') is not null and nullif(telefono2, '') is null
                      and nullif(p.telefono, '') is not null and p.telefono <> telefono
                     then p.telefono else telefono2 end,
    ultimo_contatto = greatest(ultimo_contatto, p.ultimo_contatto)
  where id = b.id;
  if nullif(c.via, '') is null and nullif(p.via, '') is not null then
    update public.citofoni set via = p.via, civico = coalesce(nullif(civico, ''), p.civico) where id = c.id;
  elsif nullif(c.civico, '') is null and nullif(p.civico, '') is not null and nullif(p.via, '') is not distinct from nullif(c.via, '') then
    update public.citofoni set civico = p.civico where id = c.id;
  end if;

  -- lo storico del puntino passa al campanello
  update public.aggiornamenti set campanello_id = b.id, punto_id = null where punto_id = p.id;

  update public.punti set
    campanello_id = b.id, citofono_id = c.id, geom = null,
    nome = null, cognome = null, telefono = null, via = null, civico = null, comune_id = null
  where id = p.id;

  if array_length(diversi, 1) > 0 then
    insert into public.aggiornamenti (campanello_id, testo, conta_contatto)
    values (b.id, 'Collegato un puntino con dati diversi: ' || array_to_string(diversi, ', '), false);
  end if;
end;
$$;

-- ---------- 3. Letture per l'app ----------

-- Puntini per la mappa:
--   puntini singoli (gruppo = false): id del punto, posizione propria;
--   puntini di gruppo (gruppo = true): uno per citofono e tipo, id del citofono, numero di campanelli
--   di quel tipo, posizione spostata a mano (lon, lat) se c'è, sempre la posizione del citofono (clon, clat).
create or replace function public.punti_mappa()
returns table (id uuid, tipo text, gruppo boolean, n integer, lon double precision, lat double precision,
               clon double precision, clat double precision, etichetta text)
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  select p.id, p.tipo, false, 1, st_x(p.geom), st_y(p.geom), null::double precision, null::double precision,
         nullif(trim(concat_ws(' ', p.cognome, p.nome)), '')
  from public.punti p
  where p.citofono_id is null
  union all
  select c.id, p.tipo, true, count(*)::integer, st_x(g.geom), st_y(g.geom), st_x(c.geom), st_y(c.geom), null
  from public.punti p
  join public.citofoni c on c.id = p.citofono_id
  left join public.posizioni_gruppo g on g.citofono_id = c.id and g.tipo = p.tipo
  group by c.id, p.tipo, g.geom;
$$;

-- Scheda di un layer: dati del punto; per i collegati nome, cognome, cellulare, via e civico
-- sono quelli del campanello e del citofono (dati in comune). Con lo storico.
create or replace function public.scheda_punto(id_punto uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  select (to_jsonb(p) - 'geom') || jsonb_build_object(
    'lon', st_x(coalesce(p.geom, c.geom)),
    'lat', st_y(coalesce(p.geom, c.geom)),
    'comune', co.nome,
    'modificabile', privato.livello_su(p.sottozona_id) = 'modifica',
    'collegato', p.campanello_id is not null,
    'nome', case when b.id is null then p.nome else b.nome end,
    'cognome', case when b.id is null then p.cognome else b.cognome end,
    'telefono', case when b.id is null then p.telefono else b.telefono end,
    'via', case when c.id is null then p.via else c.via end,
    'civico', case when c.id is null then p.civico else c.civico end,
    'ultimo_contatto', case when b.id is null then p.ultimo_contatto else b.ultimo_contatto end,
    'altri_layer', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'tipo', x.tipo))
                             from public.punti x where b.id is not null and x.campanello_id = b.id and x.id <> p.id), '[]'::jsonb),
    'storico', coalesce((
      select jsonb_agg(jsonb_build_object('testo', a.testo, 'data', a.data, 'conta', a.conta_contatto,
                                          'autore', a.autore_nome) order by a.created_at desc)
      from public.aggiornamenti a
      where (b.id is not null and a.campanello_id = b.id) or (b.id is null and a.punto_id = p.id)), '[]'::jsonb))
  from public.punti p
  left join public.campanelli b on b.id = p.campanello_id
  left join public.citofoni c on c.id = p.citofono_id
  left join public.comuni co on co.id = coalesce(c.comune_id, p.comune_id)
  where p.id = id_punto;
$$;

-- Scheda del citofono: come nella 0009, con in più l'elenco dei layer di ogni campanello (id e tipo)
create or replace function public.scheda_citofono(id_citofono uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object(
    'citofono', (to_jsonb(c) - 'geom') || jsonb_build_object(
        'lon', st_x(c.geom),
        'lat', st_y(c.geom),
        'comune', co.nome,
        'modificabile', privato.livello_su(c.sottozona_id) = 'modifica'),
    'campanelli', coalesce((
      select jsonb_agg(to_jsonb(b) || jsonb_build_object(
          'ultimo_aggiornamento', (
            select jsonb_build_object('testo', a.testo, 'data', a.data, 'autore', a.autore_nome, 'conta', a.conta_contatto)
            from public.aggiornamenti a where a.campanello_id = b.id
            order by a.created_at desc limit 1),
          'layer', coalesce((
            select jsonb_agg(p.tipo order by privato.angolo_tipo(p.tipo)) from public.punti p where p.campanello_id = b.id), '[]'::jsonb),
          'punti', coalesce((
            select jsonb_agg(jsonb_build_object('id', p.id, 'tipo', p.tipo) order by privato.angolo_tipo(p.tipo))
            from public.punti p where p.campanello_id = b.id), '[]'::jsonb))
        order by b.ordine, b.created_at)
      from public.campanelli b where b.citofono_id = c.id), '[]'::jsonb)
  )
  from public.citofoni c
  left join public.comuni co on co.id = c.comune_id
  where c.id = id_citofono;
$$;

-- ---------- Permessi sulle funzioni ----------
revoke execute on function privato.angolo_tipo(text), privato.scollega_punti_campanello(uuid),
  privato.prima_di_eliminare_campanello(), privato.prima_di_eliminare_citofono()
  from public, anon;
grant execute on function privato.angolo_tipo(text) to authenticated;
revoke execute on function privato.scollega_punti_campanello(uuid),
  privato.prima_di_eliminare_campanello(), privato.prima_di_eliminare_citofono() from authenticated;

revoke execute on function public.collega_punto(uuid, uuid), public.punti_mappa(), public.scheda_punto(uuid)
  from public, anon;
grant execute on function public.collega_punto(uuid, uuid), public.punti_mappa(), public.scheda_punto(uuid)
  to authenticated;
