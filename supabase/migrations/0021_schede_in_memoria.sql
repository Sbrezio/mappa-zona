-- Fase 10: schede in memoria per quando la linea cade ad app aperta.
-- Con una sola richiesta l'app legge le schede dei citofoni inquadrati sulla mappa e dei loro layer
-- (più i puntini singoli inquadrati) e le tiene in memoria finché resta aperta (niente sul disco).
-- Usa le stesse funzioni delle schede (security invoker): le regole di accesso valgono come sempre.
-- Al massimo 400 citofoni e 400 puntini per richiesta.

create or replace function public.schede_zona(id_citofoni uuid[], id_punti uuid[])
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object(
    'citofoni', coalesce((
      select jsonb_object_agg(x.id, public.scheda_citofono(x.id))
      from (select distinct unnest(id_citofoni[1:400]) as id) x
      where public.scheda_citofono(x.id) is not null), '{}'::jsonb),
    'punti', coalesce((
      select jsonb_object_agg(p.id, public.scheda_punto(p.id))
      from public.punti p
      where p.citofono_id = any (id_citofoni[1:400]) or p.id = any (id_punti[1:400])), '{}'::jsonb)
  );
$$;

revoke execute on function public.schede_zona(uuid[], uuid[]) from public, anon;
grant execute on function public.schede_zona(uuid[], uuid[]) to authenticated;
