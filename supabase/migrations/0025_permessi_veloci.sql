-- 0025: regole di lettura e scrittura più veloci (fase 12, dopo l'importazione dei dati veri).
-- Prima ogni riga richiamava privato.livello_su(), che ricontrollava ogni volta utente attivo, host,
-- lasciapassare e sottozona: con migliaia di citofoni e campanelli la mappa superava il tempo massimo.
-- Ora l'elenco delle sottozone leggibili e modificabili si calcola UNA volta per richiesta
-- (le chiamate tra parentesi "(select ...)" il database le esegue una sola volta) e ogni riga
-- controlla solo se la sua sottozona è nell'elenco. Le regole sono le stesse di prima:
-- host = tutto (anche fuori dalle sottozone); collega attivo = livello_su() della sottozona.

-- Sottozone in cui l'utente può leggere (livello lettura o modifica)
create or replace function privato.sottozone_leggibili()
returns uuid[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(s.id), '{}'::uuid[])
  from public.sottozone s
  where privato.livello_su(s.id) in ('lettura', 'modifica');
$$;

-- Sottozone in cui l'utente può modificare
create or replace function privato.sottozone_modificabili()
returns uuid[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(s.id), '{}'::uuid[])
  from public.sottozone s
  where privato.livello_su(s.id) = 'modifica';
$$;

revoke execute on function privato.sottozone_leggibili() from public, anon;
revoke execute on function privato.sottozone_modificabili() from public, anon;
grant execute on function privato.sottozone_leggibili() to authenticated;
grant execute on function privato.sottozone_modificabili() to authenticated;

-- Citofono leggibile o modificabile (per campanelli, posizioni e storico): una ricerca per chiave
create or replace function privato.citofono_in(id_citofono uuid, sottozone uuid[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.citofoni c where c.id = id_citofono and c.sottozona_id = any (sottozone));
$$;

create or replace function privato.campanello_in(id_campanello uuid, sottozone uuid[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.campanelli b join public.citofoni c on c.id = b.citofono_id
    where b.id = id_campanello and c.sottozona_id = any (sottozone));
$$;

create or replace function privato.punto_in(id_punto uuid, sottozone uuid[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.punti p where p.id = id_punto and p.sottozona_id = any (sottozone));
$$;

revoke execute on function privato.citofono_in(uuid, uuid[]) from public, anon;
revoke execute on function privato.campanello_in(uuid, uuid[]) from public, anon;
revoke execute on function privato.punto_in(uuid, uuid[]) from public, anon;
grant execute on function privato.citofono_in(uuid, uuid[]) to authenticated;
grant execute on function privato.campanello_in(uuid, uuid[]) to authenticated;
grant execute on function privato.punto_in(uuid, uuid[]) to authenticated;

-- ---------- citofoni ----------
drop policy if exists citofoni_leggi on public.citofoni;
drop policy if exists citofoni_inserisci on public.citofoni;
drop policy if exists citofoni_modifica on public.citofoni;
drop policy if exists citofoni_cancella on public.citofoni;
create policy citofoni_leggi on public.citofoni for select to authenticated
  using ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_leggibili())::uuid[]));
create policy citofoni_inserisci on public.citofoni for insert to authenticated
  with check ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_modificabili())::uuid[]));
create policy citofoni_modifica on public.citofoni for update to authenticated
  using ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_modificabili())::uuid[]))
  with check ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_modificabili())::uuid[]));
create policy citofoni_cancella on public.citofoni for delete to authenticated
  using ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_modificabili())::uuid[]));

-- ---------- punti ----------
drop policy if exists punti_leggi on public.punti;
drop policy if exists punti_inserisci on public.punti;
drop policy if exists punti_modifica on public.punti;
drop policy if exists punti_cancella on public.punti;
create policy punti_leggi on public.punti for select to authenticated
  using ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_leggibili())::uuid[]));
create policy punti_inserisci on public.punti for insert to authenticated
  with check ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_modificabili())::uuid[]));
create policy punti_modifica on public.punti for update to authenticated
  using ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_modificabili())::uuid[]))
  with check ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_modificabili())::uuid[]));
create policy punti_cancella on public.punti for delete to authenticated
  using ((select privato.e_host()) or sottozona_id = any ((select privato.sottozone_modificabili())::uuid[]));

-- ---------- campanelli ----------
drop policy if exists campanelli_leggi on public.campanelli;
drop policy if exists campanelli_inserisci on public.campanelli;
drop policy if exists campanelli_modifica on public.campanelli;
drop policy if exists campanelli_cancella on public.campanelli;
create policy campanelli_leggi on public.campanelli for select to authenticated
  using ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_leggibili())));
create policy campanelli_inserisci on public.campanelli for insert to authenticated
  with check ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_modificabili())));
create policy campanelli_modifica on public.campanelli for update to authenticated
  using ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_modificabili())))
  with check ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_modificabili())));
create policy campanelli_cancella on public.campanelli for delete to authenticated
  using ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_modificabili())));

-- Le vecchie regole "scrivi" valevano per tutto (for all), quindi anche per la lettura:
-- il database le controllava riga per riga anche solo per leggere. Ora sono divise in
-- aggiungere, modificare e cancellare, con gli stessi permessi di prima.

-- ---------- posizioni dei puntini di gruppo ----------
drop policy if exists posizioni_leggi on public.posizioni_gruppo;
drop policy if exists posizioni_scrivi on public.posizioni_gruppo;
create policy posizioni_leggi on public.posizioni_gruppo for select to authenticated
  using ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_leggibili())));
create policy posizioni_inserisci on public.posizioni_gruppo for insert to authenticated
  with check ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_modificabili())));
create policy posizioni_modifica on public.posizioni_gruppo for update to authenticated
  using ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_modificabili())))
  with check ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_modificabili())));
create policy posizioni_cancella on public.posizioni_gruppo for delete to authenticated
  using ((select privato.e_host()) or privato.citofono_in(citofono_id, (select privato.sottozone_modificabili())));

-- ---------- aggiornamenti (storico) ----------
-- Un aggiornamento appartiene a un campanello oppure a un punto: si guarda quello.
create or replace function privato.aggiornamento_in(id_campanello uuid, id_punto uuid, sottozone uuid[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when id_campanello is not null
    then privato.campanello_in(id_campanello, sottozone)
    else privato.punto_in(id_punto, sottozone) end;
$$;
revoke execute on function privato.aggiornamento_in(uuid, uuid, uuid[]) from public, anon;
grant execute on function privato.aggiornamento_in(uuid, uuid, uuid[]) to authenticated;

drop policy if exists aggiornamenti_leggi on public.aggiornamenti;
drop policy if exists aggiornamenti_scrivi on public.aggiornamenti;
create policy aggiornamenti_leggi on public.aggiornamenti for select to authenticated
  using ((select privato.e_host()) or privato.aggiornamento_in(campanello_id, punto_id, (select privato.sottozone_leggibili())));
create policy aggiornamenti_inserisci on public.aggiornamenti for insert to authenticated
  with check ((select privato.e_host()) or privato.aggiornamento_in(campanello_id, punto_id, (select privato.sottozone_modificabili())));
create policy aggiornamenti_modifica on public.aggiornamenti for update to authenticated
  using ((select privato.e_host()) or privato.aggiornamento_in(campanello_id, punto_id, (select privato.sottozone_modificabili())))
  with check ((select privato.e_host()) or privato.aggiornamento_in(campanello_id, punto_id, (select privato.sottozone_modificabili())));
create policy aggiornamenti_cancella on public.aggiornamenti for delete to authenticated
  using ((select privato.e_host()) or privato.aggiornamento_in(campanello_id, punto_id, (select privato.sottozone_modificabili())));

-- Numero di campanelli per la mappa: un conteggio solo, non uno per citofono
create or replace function public.citofoni_mappa()
returns table(id uuid, lon double precision, lat double precision, via text, civico text, campanelli integer,
              sottozona_id uuid, microzona_id uuid, comune_id uuid)
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  select c.id, st_x(c.geom), st_y(c.geom), c.via, c.civico, coalesce(b.n, 0)::integer,
         c.sottozona_id, c.microzona_id, c.comune_id
  from public.citofoni c
  left join (select x.citofono_id, count(*) as n from public.campanelli x group by x.citofono_id) b
    on b.citofono_id = c.id;
$$;
