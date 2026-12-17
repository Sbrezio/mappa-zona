-- 0023: funzione temporanea per l'importazione una tantum dei dati di partenza (fase 12).
-- La chiama solo la chiave segreta (ruolo service_role), mai l'app: senza utente i trigger
-- lasciano autore e date forniti. Riceve un blocco con citofoni, campanelli, aggiornamenti
-- e puntini singoli e li inserisce tutti insieme (tutto o niente). Si elimina a fine importazione (0024).

create or replace function public.importa_blocco(j jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  n_cit int; n_camp int; n_agg int; n_punti int;
begin
  if auth.uid() is not null then
    raise exception 'Solo per l''importazione con la chiave segreta' using errcode = '42501';
  end if;

  insert into public.citofoni (id, geom, civico, amministratore, note, created_by, created_by_nome)
  select (x->>'id')::uuid, st_setsrid(st_makepoint((x->>'lon')::float8, (x->>'lat')::float8), 4326),
    x->>'civico', x->>'amministratore', x->>'note', (x->>'created_by')::uuid, x->>'created_by_nome'
  from jsonb_array_elements(coalesce(j->'citofoni', '[]')) x;
  get diagnostics n_cit = row_count;

  insert into public.campanelli (id, citofono_id, ordine, cognome, ultimo_contatto, created_by, created_by_nome)
  select (x->>'id')::uuid, (x->>'citofono_id')::uuid, (x->>'ordine')::int, x->>'cognome', (x->>'ultimo_contatto')::date,
    (x->>'created_by')::uuid, x->>'created_by_nome'
  from jsonb_array_elements(coalesce(j->'campanelli', '[]')) x;
  get diagnostics n_camp = row_count;

  insert into public.aggiornamenti (campanello_id, testo, data, conta_contatto, autore_id, autore_nome)
  select (x->>'campanello_id')::uuid, x->>'testo', (x->>'data')::date, false, (x->>'autore_id')::uuid, x->>'autore_nome'
  from jsonb_array_elements(coalesce(j->'aggiornamenti', '[]')) x;
  get diagnostics n_agg = row_count;

  insert into public.punti (tipo, geom, cognome, telefono, via, campi, info, ultimo_contatto, created_by, created_by_nome)
  select x->>'tipo', st_setsrid(st_makepoint((x->>'lon')::float8, (x->>'lat')::float8), 4326), x->>'cognome', x->>'telefono',
    x->>'via', coalesce(x->'campi', '{}'::jsonb), x->>'info', (x->>'ultimo_contatto')::date,
    (x->>'created_by')::uuid, x->>'created_by_nome'
  from jsonb_array_elements(coalesce(j->'punti', '[]')) x;
  get diagnostics n_punti = row_count;

  return jsonb_build_object('citofoni', n_cit, 'campanelli', n_camp, 'aggiornamenti', n_agg, 'punti', n_punti);
end;
$$;

revoke execute on function public.importa_blocco(jsonb) from public, anon, authenticated;
grant execute on function public.importa_blocco(jsonb) to service_role;
