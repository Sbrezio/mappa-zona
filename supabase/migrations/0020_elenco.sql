-- 0020: Elenco (fase 9, specifica sezione 9).
-- Una sola lettura per la tabella dell'Elenco: campanelli, citofoni oppure i layer di un tipo.
-- Security invoker: ognuno riceve solo le righe che le regole delle tabelle gli fanno vedere
-- (le proprie zone e quelle altrui con livello "lettura" o "modifica").
-- Per ogni riga dice anche se si può esportare: solo le righe delle sottozone che l'utente
-- gestisce (assegnate a lui), tutte per l'host.
-- I puntini singoli non hanno micro zona: qui prendono quella del citofono più vicino
-- della stessa sottozona (solo per i filtri dell'Elenco, nel database non cambia nulla).

set search_path = public, extensions;

create or replace function public.elenco_dati(cosa text)
returns table (id uuid, citofono_id uuid, lon double precision, lat double precision,
               comune_id uuid, sottozona_id uuid, microzona_id uuid, esportabile boolean, dati jsonb)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  host boolean := privato.e_host();
begin
  if cosa = 'campanelli' then
    return query
    select b.id, c.id, st_x(c.geom), st_y(c.geom), c.comune_id, c.sottozona_id, c.microzona_id,
      host or coalesce(s.assegnata_a = auth.uid(), false),
      jsonb_build_object(
        'cognome', b.cognome, 'nome', b.nome, 'telefono', b.telefono, 'telefono2', b.telefono2,
        'subalterno', b.subalterno, 'stato', b.stato, 'comproprietari', b.comproprietari,
        'ultimo_contatto', b.ultimo_contatto,
        'via', c.via, 'civico', c.civico, 'amministratore', c.amministratore, 'note', c.note,
        'foglio', c.foglio, 'foglio_fabbricati', c.foglio_fabbricati, 'particella', c.particella,
        'ultimo_aggiornamento', ua.testo, 'data_aggiornamento', ua.data, 'autore_aggiornamento', ua.autore_nome,
        'layer', coalesce((select jsonb_agg(p.tipo order by privato.angolo_tipo(p.tipo))
                           from public.punti p where p.campanello_id = b.id), '[]'::jsonb),
        'creato_il', (b.created_at at time zone 'Europe/Rome')::date,
        'modificato_il', (b.updated_at at time zone 'Europe/Rome')::date)
    from public.campanelli b
    join public.citofoni c on c.id = b.citofono_id
    left join public.sottozone s on s.id = c.sottozona_id
    left join lateral (
      select a.testo, a.data, a.autore_nome from public.aggiornamenti a
      where a.campanello_id = b.id order by a.created_at desc limit 1) ua on true;

  elsif cosa = 'citofoni' then
    return query
    select c.id, c.id, st_x(c.geom), st_y(c.geom), c.comune_id, c.sottozona_id, c.microzona_id,
      host or coalesce(s.assegnata_a = auth.uid(), false),
      jsonb_build_object(
        'via', c.via, 'civico', c.civico, 'amministratore', c.amministratore, 'note', c.note,
        'foglio', c.foglio, 'foglio_fabbricati', c.foglio_fabbricati, 'particella', c.particella,
        'campanelli', (select count(*) from public.campanelli b where b.citofono_id = c.id),
        'ultimo_contatto', (select max(b.ultimo_contatto) from public.campanelli b where b.citofono_id = c.id),
        'creato_il', (c.created_at at time zone 'Europe/Rome')::date,
        'modificato_il', (c.updated_at at time zone 'Europe/Rome')::date)
    from public.citofoni c
    left join public.sottozone s on s.id = c.sottozona_id;

  else
    -- i layer di un tipo: per i collegati nome, cognome, cellulare, via e civico
    -- sono quelli del campanello e del citofono (dati in comune)
    return query
    select p.id, c.id, st_x(coalesce(p.geom, c.geom)), st_y(coalesce(p.geom, c.geom)),
      coalesce(c.comune_id, p.comune_id), coalesce(c.sottozona_id, p.sottozona_id),
      coalesce(c.microzona_id, vicino.microzona_id),
      host or coalesce(s.assegnata_a = auth.uid(), false),
      coalesce(p.campi, '{}'::jsonb) || jsonb_build_object(
        'cognome', case when b.id is null then p.cognome else b.cognome end,
        'nome', case when b.id is null then p.nome else b.nome end,
        'telefono', case when b.id is null then p.telefono else b.telefono end,
        'via', case when c.id is null then p.via else c.via end,
        'civico', case when c.id is null then p.civico else c.civico end,
        'info', p.info,
        'da_ricontattare', p.da_ricontattare,
        'ultimo_contatto', case when b.id is null then p.ultimo_contatto else b.ultimo_contatto end,
        'collegato', b.id is not null,
        'ultimo_aggiornamento', ua.testo, 'data_aggiornamento', ua.data, 'autore_aggiornamento', ua.autore_nome,
        'creato_da', p.created_by_nome,
        'creato_il', (p.created_at at time zone 'Europe/Rome')::date,
        'modificato_il', (p.updated_at at time zone 'Europe/Rome')::date)
    from public.punti p
    left join public.campanelli b on b.id = p.campanello_id
    left join public.citofoni c on c.id = coalesce(p.citofono_id, b.citofono_id)
    left join public.sottozone s on s.id = coalesce(c.sottozona_id, p.sottozona_id)
    -- micro zona del citofono più vicino della stessa sottozona, per i puntini singoli
    left join lateral (
      select v.microzona_id from public.citofoni v
      where c.id is null and p.geom is not null and v.sottozona_id = p.sottozona_id and v.microzona_id is not null
      order by v.geom <-> p.geom limit 1) vicino on true
    left join lateral (
      select a.testo, a.data, a.autore_nome from public.aggiornamenti a
      where (b.id is not null and a.campanello_id = b.id) or (b.id is null and a.punto_id = p.id)
      order by a.created_at desc limit 1) ua on true
    where p.tipo = cosa;
  end if;
end;
$$;

revoke execute on function public.elenco_dati(text) from public, anon;
grant execute on function public.elenco_dati(text) to authenticated;
