-- 0004: regole di accesso (Row Level Security) su tutte le tabelle, senza eccezioni.
-- Ogni regola passa da e_attivo() (direttamente o tramite e_host() / livello_su()):
-- un utente sospeso, eliminato o con la password più vecchia di 24 ore non legge e non scrive nulla.
-- Chi non ha fatto l'accesso (ruolo "anon") non ha nessuna regola, quindi non vede niente.

set search_path = public, extensions;

do $$
declare t text;
begin
  foreach t in array array['profili', 'comuni', 'sottozone', 'microzone', 'citofoni', 'campanelli', 'punti',
                           'posizioni_gruppo', 'aggiornamenti', 'contatti', 'obiettivi', 'impostazioni', 'registro_copie']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- ---------- profili ----------
-- Ognuno legge sempre il proprio profilo (anche da sospeso: così l'app può dirgli "account sospeso").
create policy profili_leggi_proprio on public.profili for select to authenticated
  using (id = auth.uid());
create policy profili_host_tutto on public.profili for all to authenticated
  using (public.e_host()) with check (public.e_host());

-- ---------- comuni ----------
create policy comuni_leggi on public.comuni for select to authenticated
  using (public.e_attivo());
create policy comuni_host_tutto on public.comuni for all to authenticated
  using (public.e_host()) with check (public.e_host());

-- ---------- sottozone ----------
-- Il collega vede le sue e quelle altrui assegnate, se il suo livello lo permette. Scrive solo l'host.
create policy sottozone_leggi on public.sottozone for select to authenticated
  using (public.livello_su(id) in ('lettura', 'modifica'));
create policy sottozone_host_tutto on public.sottozone for all to authenticated
  using (public.e_host()) with check (public.e_host());

-- ---------- microzone ----------
-- Chi ha la sottozona (e l'host su tutte).
create policy microzone_tutto on public.microzone for all to authenticated
  using (public.e_host() or (public.e_attivo() and exists (
    select 1 from public.sottozone s where s.id = sottozona_id and s.assegnata_a = auth.uid())))
  with check (public.e_host() or (public.e_attivo() and exists (
    select 1 from public.sottozone s where s.id = sottozona_id and s.assegnata_a = auth.uid())));

-- ---------- citofoni ----------
create policy citofoni_leggi on public.citofoni for select to authenticated
  using (public.livello_su(sottozona_id) in ('lettura', 'modifica'));
create policy citofoni_inserisci on public.citofoni for insert to authenticated
  with check (public.livello_su(sottozona_id) = 'modifica');
create policy citofoni_modifica on public.citofoni for update to authenticated
  using (public.livello_su(sottozona_id) = 'modifica')
  with check (public.livello_su(sottozona_id) = 'modifica');
create policy citofoni_cancella on public.citofoni for delete to authenticated
  using (public.livello_su(sottozona_id) = 'modifica');

-- ---------- campanelli (livello del citofono) ----------
create policy campanelli_leggi on public.campanelli for select to authenticated
  using (public.livello_citofono(citofono_id) in ('lettura', 'modifica'));
create policy campanelli_inserisci on public.campanelli for insert to authenticated
  with check (public.livello_citofono(citofono_id) = 'modifica');
create policy campanelli_modifica on public.campanelli for update to authenticated
  using (public.livello_citofono(citofono_id) = 'modifica')
  with check (public.livello_citofono(citofono_id) = 'modifica');
create policy campanelli_cancella on public.campanelli for delete to authenticated
  using (public.livello_citofono(citofono_id) = 'modifica');

-- ---------- punti ----------
create policy punti_leggi on public.punti for select to authenticated
  using (public.livello_su(sottozona_id) in ('lettura', 'modifica'));
create policy punti_inserisci on public.punti for insert to authenticated
  with check (public.livello_su(sottozona_id) = 'modifica');
create policy punti_modifica on public.punti for update to authenticated
  using (public.livello_su(sottozona_id) = 'modifica')
  with check (public.livello_su(sottozona_id) = 'modifica');
create policy punti_cancella on public.punti for delete to authenticated
  using (public.livello_su(sottozona_id) = 'modifica');

-- ---------- posizioni dei puntini di gruppo (livello del citofono) ----------
create policy posizioni_leggi on public.posizioni_gruppo for select to authenticated
  using (public.livello_citofono(citofono_id) in ('lettura', 'modifica'));
create policy posizioni_scrivi on public.posizioni_gruppo for all to authenticated
  using (public.livello_citofono(citofono_id) = 'modifica')
  with check (public.livello_citofono(citofono_id) = 'modifica');

-- ---------- aggiornamenti (livello del campanello o del punto) ----------
create policy aggiornamenti_leggi on public.aggiornamenti for select to authenticated
  using (case when campanello_id is not null then public.livello_campanello(campanello_id)
              else public.livello_punto(punto_id) end in ('lettura', 'modifica'));
create policy aggiornamenti_scrivi on public.aggiornamenti for all to authenticated
  using (case when campanello_id is not null then public.livello_campanello(campanello_id)
              else public.livello_punto(punto_id) end = 'modifica')
  with check (case when campanello_id is not null then public.livello_campanello(campanello_id)
                   else public.livello_punto(punto_id) end = 'modifica');

-- ---------- contatti ----------
-- Ognuno legge i propri; tutti se l'host gli ha dato "vede i contatti degli altri".
-- Li scrive solo il database (quando si salva un aggiornamento) o l'host.
create policy contatti_leggi on public.contatti for select to authenticated
  using (public.e_attivo() and (
    utente_id = auth.uid()
    or exists (select 1 from public.profili p where p.id = auth.uid() and p.vede_contatti_altri)));
create policy contatti_host_tutto on public.contatti for all to authenticated
  using (public.e_host()) with check (public.e_host());

-- ---------- obiettivi ----------
create policy obiettivi_leggi_propri on public.obiettivi for select to authenticated
  using (public.e_attivo() and utente_id = auth.uid());
create policy obiettivi_host_tutto on public.obiettivi for all to authenticated
  using (public.e_host()) with check (public.e_host());

-- ---------- impostazioni ----------
create policy impostazioni_leggi on public.impostazioni for select to authenticated
  using (public.e_attivo());
create policy impostazioni_host_modifica on public.impostazioni for update to authenticated
  using (public.e_host()) with check (public.e_host());

-- ---------- registro delle copie (solo host; lo scrivono le copie notturne con la chiave segreta) ----------
create policy registro_copie_host_legge on public.registro_copie for select to authenticated
  using (public.e_host());

-- ---------------------------------------------------------------------------
-- Confini dei comuni per la mappa, in formato GeoJSON (rispetta le regole qui sopra).
-- ---------------------------------------------------------------------------
create or replace function public.confini_comuni()
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'id', c.id,
      'properties', jsonb_build_object('nome', c.nome, 'codice_istat', c.codice_istat),
      'geometry', st_asgeojson(c.geom, 6)::jsonb
    ) order by c.nome), '[]'::jsonb)
  )
  from public.comuni c;
$$;

-- Chi non ha fatto l'accesso non può chiamare nessuna funzione dell'app
revoke execute on function public.confini_comuni(), public.scadenza_accesso(), public.e_attivo(), public.e_host(),
  public.ultimo_accesso_password(), public.livello_su(uuid), public.livello_citofono(uuid),
  public.livello_campanello(uuid), public.livello_punto(uuid)
  from public, anon;
grant execute on function public.confini_comuni(), public.scadenza_accesso(), public.e_attivo(), public.e_host(),
  public.ultimo_accesso_password(), public.livello_su(uuid), public.livello_citofono(uuid),
  public.livello_campanello(uuid), public.livello_punto(uuid)
  to authenticated;
