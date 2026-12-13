-- 0007: un account appena creato nasce sospeso (attivo = false).
-- Lo attiva l'host (dalla sezione Utenti, fase 6). Così, anche se per errore qualcuno
-- riuscisse a registrarsi da solo, non vedrebbe nulla finché l'host non lo attiva.

alter table public.profili alter column attivo set default false;
