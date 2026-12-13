-- 0003: logiche automatiche del database (trigger) e funzioni sui livelli di accesso.

set search_path = public, extensions;

-- Se si elimina una sottozona, i citofoni e i punti che c'erano dentro restano (zona vuota = solo host).
alter table public.citofoni drop constraint citofoni_sottozona_id_fkey,
  add constraint citofoni_sottozona_id_fkey foreign key (sottozona_id) references public.sottozone (id) on delete set null;
alter table public.punti drop constraint punti_sottozona_id_fkey,
  add constraint punti_sottozona_id_fkey foreign key (sottozona_id) references public.sottozone (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Livello di accesso dell'utente corrente su una sottozona:
--   'modifica'  se la sottozona è sua oppure se è l'host;
--   altrimenti il suo livello sulle zone altrui ('nascosti', 'lettura', 'modifica');
--   'nascosti'  per le sottozone non assegnate e per i punti fuori da ogni sottozona (solo host).
-- ---------------------------------------------------------------------------
create or replace function public.livello_su(id_sottozona uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when public.e_host() then 'modifica'
    when id_sottozona is null or not public.e_attivo() then 'nascosti'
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

create or replace function public.livello_citofono(id_citofono uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select public.livello_su((select c.sottozona_id from public.citofoni c where c.id = id_citofono));
$$;

create or replace function public.livello_campanello(id_campanello uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select public.livello_su((
    select c.sottozona_id from public.campanelli b join public.citofoni c on c.id = b.citofono_id
    where b.id = id_campanello));
$$;

create or replace function public.livello_punto(id_punto uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select public.livello_su((select p.sottozona_id from public.punti p where p.id = id_punto));
$$;

-- Fino a quando l'utente corrente può restare dentro senza reinserire la password (per l'app).
create or replace function public.scadenza_accesso()
returns timestamptz language sql stable set search_path = public, pg_temp as $$
  select public.ultimo_accesso_password() + interval '24 hours';
$$;

-- ---------------------------------------------------------------------------
-- Date e autore: compilati dal database, l'app non può falsificarli.
-- Durante i ricalcoli automatici delle zone (flag "mappa_zona.ricalcolo") la data
-- di modifica non cambia, perché i dati della riga non sono stati toccati da nessuno.
-- ---------------------------------------------------------------------------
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

do $$
declare t text;
begin
  foreach t in array array['profili', 'comuni', 'sottozone', 'microzone', 'citofoni', 'campanelli', 'punti',
                           'posizioni_gruppo', 'aggiornamenti', 'obiettivi', 'impostazioni']
  loop
    execute format('create trigger tempi_e_autore before insert or update on public.%I
                    for each row execute function public.imposta_tempi_e_autore()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Comune e sottozona di un citofono: calcolati dalla posizione a ogni salvataggio.
-- ---------------------------------------------------------------------------
create or replace function public.calcola_zona_citofono()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  new.comune_id := (select c.id from public.comuni c where st_intersects(c.geom, new.geom) limit 1);
  new.sottozona_id := (select s.id from public.sottozone s where st_intersects(s.geom, new.geom) limit 1);
  -- la micro zona deve stare nella stessa sottozona
  if new.microzona_id is not null and not exists (
       select 1 from public.microzone m where m.id = new.microzona_id and m.sottozona_id = new.sottozona_id) then
    new.microzona_id := null;
  end if;
  return new;
end;
$$;

create trigger calcola_zona before insert or update on public.citofoni
  for each row execute function public.calcola_zona_citofono();

-- Punti: se collegati prendono comune e sottozona dal citofono, altrimenti dalla loro posizione.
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
    select c.comune_id, c.sottozona_id into new.comune_id, new.sottozona_id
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

create trigger calcola_zona before insert or update on public.punti
  for each row execute function public.calcola_zona_punto();

-- Quando un citofono cambia sottozona, i punti collegati la seguono.
create or replace function public.allinea_punti_del_citofono()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  -- può essere chiamata dentro un ricalcolo più grande: alla fine si rimette il valore di prima
  prima text := coalesce(current_setting('mappa_zona.ricalcolo', true), '');
begin
  perform set_config('mappa_zona.ricalcolo', 'si', true);
  update public.punti p set sottozona_id = new.sottozona_id
  where p.citofono_id = new.id and p.sottozona_id is distinct from new.sottozona_id;
  perform set_config('mappa_zona.ricalcolo', prima, true);
  return null;
end;
$$;

create trigger allinea_punti after update of geom, sottozona_id, comune_id on public.citofoni
  for each row when (old.sottozona_id is distinct from new.sottozona_id or old.comune_id is distinct from new.comune_id)
  execute function public.allinea_punti_del_citofono();

-- Quando cambiano i confini delle sottozone, si ricalcola la sottozona di citofoni e puntini del comune.
create or replace function public.ricalcola_sottozone_comune()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform set_config('mappa_zona.ricalcolo', 'si', true);
  -- il trigger "calcola_zona" ricalcola la sottozona di ogni riga toccata
  update public.citofoni c set geom = c.geom
  where c.comune_id in (select comune_id from nuove union select comune_id from vecchie);
  update public.punti p set geom = p.geom
  where p.citofono_id is null
    and p.comune_id in (select comune_id from nuove union select comune_id from vecchie);
  perform set_config('mappa_zona.ricalcolo', '', true);
  return null;
end;
$$;

-- (le tabelle di transizione vanno dichiarate per ogni tipo di operazione)
create or replace function public.ricalcola_sottozone_comune_cancellate()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('mappa_zona.ricalcolo', 'si', true);
  update public.citofoni c set geom = c.geom where c.comune_id in (select comune_id from vecchie);
  update public.punti p set geom = p.geom where p.citofono_id is null and p.comune_id in (select comune_id from vecchie);
  perform set_config('mappa_zona.ricalcolo', '', true);
  return null;
end;
$$;

create or replace function public.ricalcola_sottozone_comune_nuove()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('mappa_zona.ricalcolo', 'si', true);
  update public.citofoni c set geom = c.geom where c.comune_id in (select comune_id from nuove);
  update public.punti p set geom = p.geom where p.citofono_id is null and p.comune_id in (select comune_id from nuove);
  perform set_config('mappa_zona.ricalcolo', '', true);
  return null;
end;
$$;

create trigger ricalcola_dopo_modifica after update on public.sottozone
  referencing old table as vecchie new table as nuove
  for each statement execute function public.ricalcola_sottozone_comune();
create trigger ricalcola_dopo_inserimento after insert on public.sottozone
  referencing new table as nuove
  for each statement execute function public.ricalcola_sottozone_comune_nuove();
create trigger ricalcola_dopo_cancellazione after delete on public.sottozone
  referencing old table as vecchie
  for each statement execute function public.ricalcola_sottozone_comune_cancellate();

-- Le sottozone di un comune non si sovrappongono e non escono dal comune
-- (tolleranza 1 m², controllo alla fine dell'operazione, così un taglio in più passaggi è possibile).
create or replace function public.controlla_sottozona()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  s public.sottozone;
begin
  select * into s from public.sottozone where id = new.id;
  if not found then return null; end if;

  if exists (
    select 1 from public.sottozone altra
    where altra.comune_id = s.comune_id and altra.id <> s.id
      and st_intersects(altra.geom, s.geom)
      and st_area(st_intersection(altra.geom, s.geom)::geography) > 1
  ) then
    raise exception 'La sottozona "%" si sovrappone a un''altra sottozona dello stesso comune', s.nome;
  end if;

  if st_area(st_difference(s.geom, (select c.geom from public.comuni c where c.id = s.comune_id))::geography) > 1 then
    raise exception 'La sottozona "%" esce dai confini del suo comune', s.nome;
  end if;
  return null;
end;
$$;

create constraint trigger controlla_confini after insert or update on public.sottozone
  deferrable initially deferred
  for each row execute function public.controlla_sottozona();

-- ---------------------------------------------------------------------------
-- Aggiornamento che conta come contatto: aggiorna la data dell'ultimo contatto
-- e registra il contatto (al massimo uno al giorno per persona).
-- ---------------------------------------------------------------------------
create or replace function public.registra_contatto()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not new.conta_contatto then return null; end if;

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

create trigger registra_contatto after insert on public.aggiornamenti
  for each row execute function public.registra_contatto();

-- Le funzioni dei trigger non si chiamano direttamente
revoke execute on function public.imposta_tempi_e_autore(), public.calcola_zona_citofono(),
  public.calcola_zona_punto(), public.allinea_punti_del_citofono(), public.ricalcola_sottozone_comune(),
  public.ricalcola_sottozone_comune_nuove(), public.ricalcola_sottozone_comune_cancellate(),
  public.controlla_sottozona(), public.registra_contatto()
  from public, anon, authenticated;
