// Collegamento unico al database (libreria supabase-js, copia locale in vendor/).
// L'accesso resta salvato sul dispositivo e il "lasciapassare" si rinnova da solo;
// la richiesta della password ogni 24 ore la gestiscono accesso.js e il database.

import { SUPABASE_URL, SUPABASE_CHIAVE_PUBBLICA } from './config.js';

// Con il campo debole una richiesta può restare appesa a lungo: dopo 20 secondi si lascia perdere,
// così un salvataggio diventa una modifica "da inviare" invece di restare su "Salvo…".
const ATTESA_MASSIMA_MS = 20000;
function fetchConLimite(indirizzo, opzioni = {}) {
  const controllo = new AbortController();
  const timer = setTimeout(() => controllo.abort(), ATTESA_MASSIMA_MS);
  opzioni.signal?.addEventListener('abort', () => controllo.abort());
  return fetch(indirizzo, { ...opzioni, signal: controllo.signal }).finally(() => clearTimeout(timer));
}

export const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_CHIAVE_PUBBLICA, {
  global: { fetch: fetchConLimite },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'mappa-zona:accesso',
  },
});
