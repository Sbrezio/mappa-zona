-- 0013: eliminare un layer collegato senza perdere i suoi dati.
-- Dalle prove della fase 5: eliminando un layer collegato a un campanello, i dati propri
-- del layer (campi del tipo, informazioni, data da ricontattare) si scrivono nello storico del campanello.
-- Il testo del riepilogo lo prepara l'app (con le etichette dei campi); qui nota ed eliminazione
-- avvengono insieme: o tutte e due o nessuna. Per i puntini singoli si elimina e basta.

create or replace function public.elimina_punto(id_punto uuid, riepilogo text default '')
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  id_campanello uuid;
  eliminati int;
begin
  if privato.livello_punto(id_punto) is distinct from 'modifica' then
    raise exception 'Non hai il permesso di modificare in questa zona' using errcode = '42501';
  end if;
  select campanello_id into id_campanello from public.punti where id = id_punto;

  if id_campanello is not null and coalesce(trim(riepilogo), '') <> '' then
    insert into public.aggiornamenti (campanello_id, testo, conta_contatto)
    values (id_campanello, left(trim(riepilogo), 4000), false);
  end if;

  delete from public.punti where id = id_punto;
  get diagnostics eliminati = row_count;
  if eliminati = 0 then
    raise exception 'Non hai il permesso di modificare in questa zona' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.elimina_punto(uuid, text) from public, anon;
grant execute on function public.elimina_punto(uuid, text) to authenticated;
