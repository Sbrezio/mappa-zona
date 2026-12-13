-- 0009: citofoni e campanelli (fase 4).
-- 1. La data di un aggiornamento la decide il database, con il giorno italiano
--    (il server lavora in ora di Greenwich: dopo mezzanotte italiana sarebbe ancora "ieri").
-- 2. Cancellazioni: eliminando un citofono spariscono i suoi campanelli e il loro storico,
--    ma i contatti già fatti restano nel conteggio di chi li ha fatti.
--    Un campanello o un citofono con layer collegati non si può ancora eliminare
--    (la conversione in puntini singoli arriva insieme ai layer): il database lo rifiuta.
-- 3. Due letture veloci per l'app: i citofoni per la mappa e la scheda di un citofono.
--    Sono "security invoker": valgono le stesse regole di accesso delle tabelle.

set search_path = public, extensions;

-- ---------- 1. Data degli aggiornamenti ----------
alter table public.aggiornamenti
  alter column data set default ((now() at time zone 'Europe/Rome')::date);

create or replace function public.data_aggiornamento_italiana()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Chi usa l'app non sceglie la data né cambia "conta come contatto" dopo il salvataggio.
  -- Senza utente (importazione dei dati da QField con la chiave segreta) le date restano quelle fornite.
  if auth.uid() is null then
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

create trigger data_italiana before insert or update on public.aggiornamenti
  for each row execute function public.data_aggiornamento_italiana();

revoke execute on function public.data_aggiornamento_italiana() from public, anon, authenticated;

-- ---------- 2. Cancellazioni ----------
-- Campanelli del citofono, storico dei campanelli e posizioni dei puntini di gruppo seguono il citofono.
alter table public.campanelli drop constraint campanelli_citofono_id_fkey,
  add constraint campanelli_citofono_id_fkey foreign key (citofono_id)
    references public.citofoni (id) on delete cascade;
alter table public.aggiornamenti drop constraint aggiornamenti_campanello_id_fkey,
  add constraint aggiornamenti_campanello_id_fkey foreign key (campanello_id)
    references public.campanelli (id) on delete cascade;
alter table public.posizioni_gruppo drop constraint posizioni_gruppo_citofono_id_fkey,
  add constraint posizioni_gruppo_citofono_id_fkey foreign key (citofono_id)
    references public.citofoni (id) on delete cascade;

-- I contatti restano (contano negli obiettivi), senza più il riferimento alla persona eliminata.
alter table public.contatti drop constraint contatti_campanello_id_fkey,
  add constraint contatti_campanello_id_fkey foreign key (campanello_id)
    references public.campanelli (id) on delete set null;
alter table public.contatti drop constraint contatti_punto_id_fkey,
  add constraint contatti_punto_id_fkey foreign key (punto_id)
    references public.punti (id) on delete set null;
alter table public.contatti drop constraint contatti_check,
  add constraint contatti_al_massimo_una_persona check (campanello_id is null or punto_id is null);

-- I punti collegati (punti.campanello_id, punti.citofono_id) restano senza cancellazione a cascata:
-- se ci sono layer collegati la cancellazione viene rifiutata, così nessun dato si perde.

-- ---------- 3. Letture per l'app ----------

-- Citofoni visibili all'utente, con il numero di campanelli, per disegnarli sulla mappa.
create or replace function public.citofoni_mappa()
returns table (id uuid, lon double precision, lat double precision, via text, civico text, campanelli integer)
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  select c.id, st_x(c.geom), st_y(c.geom), c.via, c.civico,
         (select count(*)::integer from public.campanelli b where b.citofono_id = c.id)
  from public.citofoni c;
$$;

-- Scheda di un citofono in una sola richiesta: dati del citofono, nome del comune,
-- se l'utente può modificarlo, campanelli con l'ultimo aggiornamento e i tipi di layer collegati.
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
            select jsonb_agg(p.tipo order by p.tipo) from public.punti p where p.campanello_id = b.id), '[]'::jsonb))
        order by b.ordine, b.created_at)
      from public.campanelli b where b.citofono_id = c.id), '[]'::jsonb)
  )
  from public.citofoni c
  left join public.comuni co on co.id = c.comune_id
  where c.id = id_citofono;
$$;

revoke execute on function public.citofoni_mappa(), public.scheda_citofono(uuid) from public, anon;
grant execute on function public.citofoni_mappa(), public.scheda_citofono(uuid) to authenticated;
