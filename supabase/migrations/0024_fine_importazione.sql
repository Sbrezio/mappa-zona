-- 0024: importazione dei dati di partenza conclusa (fase 12): si toglie la funzione temporanea della 0023.
drop function if exists public.importa_blocco(jsonb);
