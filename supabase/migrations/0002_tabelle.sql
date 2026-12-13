-- 0002: tabelle dei dati (vedi il modello dei dati del progetto).
-- Coordinate in WGS84 (EPSG:4326). Ogni tabella ha data di creazione e di modifica;
-- dove serve anche chi l'ha creata/modificata e il suo nome come testo,
-- così resta leggibile anche dopo l'eliminazione dell'utente.

set search_path = public, extensions;

-- ---------- Comuni (confini ISTAT) ----------
create table public.comuni (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null,
  codice_istat  text not null unique,
  geom          geometry(MultiPolygon, 4326) not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index comuni_geom_idx on public.comuni using gist (geom);

-- ---------- Sottozone (parti di un comune assegnate a un collega) ----------
create table public.sottozone (
  id              uuid primary key default gen_random_uuid(),
  comune_id       uuid not null references public.comuni (id),
  nome            text not null,
  geom            geometry(Polygon, 4326) not null,
  assegnata_a     uuid references public.profili (id),   -- NULL = non assegnata (solo host)
  linea_taglio    geometry(LineString, 4326),            -- linea usata per il taglio, modificabile
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profili (id),
  created_by_nome text,
  updated_by      uuid references public.profili (id)
);
create index sottozone_geom_idx on public.sottozone using gist (geom);
create index sottozone_comune_idx on public.sottozone (comune_id);
create index sottozone_assegnata_idx on public.sottozone (assegnata_a);

-- ---------- Micro zone (dentro una sottozona) ----------
create table public.microzone (
  id              uuid primary key default gen_random_uuid(),
  sottozona_id    uuid not null references public.sottozone (id),
  creata_da       uuid references public.profili (id),
  nome            text not null,
  giorno          date,
  avviso          boolean not null default false,
  colore          text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profili (id),
  created_by_nome text,
  updated_by      uuid references public.profili (id)
);
create index microzone_sottozona_idx on public.microzone (sottozona_id);

-- ---------- Citofoni ----------
create table public.citofoni (
  id              uuid primary key default gen_random_uuid(),
  geom            geometry(Point, 4326) not null,
  comune_id       uuid references public.comuni (id),      -- calcolato dal database
  sottozona_id    uuid references public.sottozone (id),   -- calcolato dal database
  microzona_id    uuid references public.microzone (id) on delete set null,
  via             text,
  civico          text,
  amministratore  text,
  note            text,
  foglio          text,
  particella      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profili (id),
  created_by_nome text,
  updated_by      uuid references public.profili (id)
);
create index citofoni_geom_idx on public.citofoni using gist (geom);
create index citofoni_sottozona_idx on public.citofoni (sottozona_id);
create index citofoni_comune_idx on public.citofoni (comune_id);

-- ---------- Campanelli ----------
create table public.campanelli (
  id              uuid primary key default gen_random_uuid(),
  citofono_id     uuid not null references public.citofoni (id),
  ordine          integer not null default 0,
  nome            text,
  cognome         text,
  telefono        text,
  telefono2       text,
  subalterno      text,
  stato           text check (stato in ('residente', 'villeggiante', 'in affitto', 'non abitato')),
  comproprietari  text,
  ultimo_contatto date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profili (id),
  created_by_nome text,
  updated_by      uuid references public.profili (id)
);
create index campanelli_citofono_idx on public.campanelli (citofono_id);

-- ---------- Punti (i layer) ----------
create table public.punti (
  id              uuid primary key default gen_random_uuid(),
  tipo            text not null check (tipo in (
                    'traccia', 'notizia', 'vendesi_privati', 'vendesi_agenzie', 'affittasi_privati',
                    'informatore', 'telefono', 'centro_influenza', 'banca_dati', 'cliente_passato', 'def')),
  citofono_id     uuid references public.citofoni (id),
  campanello_id   uuid references public.campanelli (id),
  geom            geometry(Point, 4326),        -- solo per i puntini singoli (non collegati)
  -- dati usati solo se il punto non è collegato a un campanello
  nome            text,
  cognome         text,
  telefono        text,
  comune_id       uuid references public.comuni (id),
  via             text,
  civico          text,
  campi           jsonb not null default '{}'::jsonb,  -- campi specifici del tipo
  info            text,
  da_ricontattare date,
  ultimo_contatto date,
  sottozona_id    uuid references public.sottozone (id),  -- calcolato dal database
  microzona_id    uuid references public.microzone (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profili (id),
  created_by_nome text,
  updated_by      uuid references public.profili (id),
  -- un punto collegato ha il citofono; un puntino singolo ha la sua posizione
  check (campanello_id is null or citofono_id is not null),
  check (citofono_id is not null or geom is not null)
);
-- un campanello ha al massimo un punto per tipo
create unique index punti_campanello_tipo_unico on public.punti (campanello_id, tipo) where campanello_id is not null;
create index punti_geom_idx on public.punti using gist (geom);
create index punti_sottozona_idx on public.punti (sottozona_id);
create index punti_citofono_idx on public.punti (citofono_id);

-- ---------- Posizione del puntino di gruppo accanto al citofono ----------
create table public.posizioni_gruppo (
  citofono_id uuid not null references public.citofoni (id),
  tipo        text not null,
  geom        geometry(Point, 4326) not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profili (id),
  primary key (citofono_id, tipo)
);

-- ---------- Aggiornamenti (storico) ----------
create table public.aggiornamenti (
  id              uuid primary key default gen_random_uuid(),
  campanello_id   uuid references public.campanelli (id),
  punto_id        uuid references public.punti (id),
  testo           text not null default '',
  data            date not null default current_date,
  conta_contatto  boolean not null default true,
  autore_id       uuid references public.profili (id),
  autore_nome     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.profili (id),
  -- riguarda un campanello oppure un punto, mai entrambi
  check ((campanello_id is null) <> (punto_id is null))
);
create index aggiornamenti_campanello_idx on public.aggiornamenti (campanello_id);
create index aggiornamenti_punto_idx on public.aggiornamenti (punto_id);

-- ---------- Contatti (al massimo uno al giorno per persona) ----------
create table public.contatti (
  id              uuid primary key default gen_random_uuid(),
  data            date not null,
  utente_id       uuid references public.profili (id),
  utente_nome     text,
  campanello_id   uuid references public.campanelli (id),
  punto_id        uuid references public.punti (id),
  created_at      timestamptz not null default now(),
  check ((campanello_id is null) <> (punto_id is null))
);
create unique index contatti_giorno_campanello on public.contatti (data, campanello_id) where campanello_id is not null;
create unique index contatti_giorno_punto on public.contatti (data, punto_id) where punto_id is not null;
create index contatti_utente_idx on public.contatti (utente_id, data);

-- ---------- Obiettivi mensili ----------
create table public.obiettivi (
  utente_id     uuid not null references public.profili (id),
  mese          text not null check (mese ~ '^\d{4}-(0[1-9]|1[0-2])$'),   -- es. 2027-01
  obiettivo     integer not null default 0 check (obiettivo >= 0),
  giorni_ferie  date[] not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (utente_id, mese)
);

-- ---------- Impostazioni generali (una sola riga) ----------
create table public.impostazioni (
  id          boolean primary key default true check (id),
  opzioni     jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);
insert into public.impostazioni (id) values (true);

-- ---------- Registro delle copie notturne ----------
create table public.registro_copie (
  id          uuid primary key default gen_random_uuid(),
  data        timestamptz not null default now(),
  tipo        text not null,              -- es. fogli_google, copia_tecnica
  righe       jsonb not null default '{}'::jsonb,  -- numero di righe per tabella
  esito       text not null,
  note        text
);
