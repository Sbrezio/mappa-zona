// Collegamento unico al database (libreria supabase-js, copia locale in vendor/).
// L'accesso resta salvato sul dispositivo e il "lasciapassare" si rinnova da solo;
// la richiesta della password ogni 24 ore la gestiscono accesso.js e il database.

import { SUPABASE_URL, SUPABASE_CHIAVE_PUBBLICA } from './config.js';

export const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_CHIAVE_PUBBLICA, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'mappa-zona:accesso',
  },
});
