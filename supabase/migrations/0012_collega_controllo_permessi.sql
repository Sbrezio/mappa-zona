-- 0012: collega_punto controlla subito i permessi.
-- Le regole di accesso già impedivano le modifiche, ma senza permesso la funzione finiva
-- "senza errori" senza aver fatto nulla: ora risponde chiaramente che non si può.

create or replace function public.collega_punto_controllo(id_punto uuid, id_campanello uuid)
returns void
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
begin
  if privato.livello_punto(id_punto) is distinct from 'modifica'
     or privato.livello_campanello(id_campanello) is distinct from 'modifica' then
    raise exception 'Non hai il permesso di modificare in questa zona' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.collega_punto_controllo(uuid, uuid) from public, anon;
grant execute on function public.collega_punto_controllo(uuid, uuid) to authenticated;

-- collega_punto (0011) con il controllo all'inizio
do $$
declare
  testo text;
begin
  testo := pg_get_functiondef('public.collega_punto(uuid, uuid)'::regprocedure);
  testo := replace(testo,
    E'begin\n  select * into p from public.punti where id = id_punto;',
    E'begin\n  perform public.collega_punto_controllo(id_punto, id_campanello);\n  select * into p from public.punti where id = id_punto;');
  if position('collega_punto_controllo' in testo) = 0 then
    raise exception 'Testo di collega_punto non riconosciuto: modifica non applicata';
  end if;
  execute testo;
end $$;
