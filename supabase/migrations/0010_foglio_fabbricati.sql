-- 0010: foglio del catasto fabbricati sul citofono (fase 4).
-- Nell'app: F.C.T. = foglio catasto terreni (colonna "foglio"), F.C.F. = foglio catasto fabbricati
-- (colonna "foglio_fabbricati"), P = particella. Nei comuni della zona il foglio terreni è 9 per tutto
-- il comune e il foglio fabbricati è il numero della tavola della mappa (verificato con una visura).
-- La funzione scheda_citofono() legge già tutte le colonne del citofono: non serve cambiarla.

alter table public.citofoni add column foglio_fabbricati text;

comment on column public.citofoni.foglio is 'F.C.T.: foglio del catasto terreni';
comment on column public.citofoni.foglio_fabbricati is 'F.C.F.: foglio del catasto fabbricati';
comment on column public.citofoni.particella is 'P: particella';
