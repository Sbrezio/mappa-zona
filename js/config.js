// Collegamento al database Supabase.
// La chiave qui sotto è quella PUBBLICA (publishable): può stare nel codice.
// Da sola non dà accesso a nessun dato: decidono le regole di accesso del database.
// Le chiavi segrete non vanno MAI in questo file né in nessun altro file dell'app.

export const SUPABASE_URL = 'https://xoalkbgnfqhpoejocjsl.supabase.co';
export const SUPABASE_CHIAVE_PUBBLICA = 'sb_publishable_V_MvlIk6LVChnr9iMZ--6A_VBcNHC8V';

// Supabase vuole un indirizzo email per ogni account: l'app ne crea uno interno
// dal nome utente (es. mario.r -> mario.r@utenti.mappa-zona.invalid).
// Il dominio ".invalid" è riservato e non esiste: nessuna email viene mai inviata.
export const DOMINIO_INTERNO = 'utenti.mappa-zona.invalid';

// Ogni quante ore l'app chiede di nuovo la password (lo controlla anche il database).
export const ORE_VALIDITA_PASSWORD = 24;
