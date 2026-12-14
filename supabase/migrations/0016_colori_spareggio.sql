-- 0016 (fase 6): colore fisso per collega anche se due colleghi sono stati creati nello stesso istante
-- (in ordine di creazione, a parità di istante decide l'identificativo).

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
      'colore_n', (select count(*) from public.profili q where (q.created_at, q.id) < (p.created_at, p.id)),
      'mia', s.assegnata_a = auth.uid()),
    'geometry', st_asgeojson(s.geom, 7)::jsonb) order by c.nome, s.nome), '[]'::jsonb))
  from public.sottozone s
  join public.comuni c on c.id = s.comune_id
  left join public.profili p on p.id = s.assegnata_a
  where privato.e_attivo() and privato.livello_su(s.id) in ('lettura', 'modifica');
$$;

