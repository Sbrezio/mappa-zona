// Edge Function "gestione-utenti": operazioni da amministratore, solo per l'host.
// Azioni: crea, password, sospendi, riattiva, elimina.
//
// Sicurezza:
// - prima di tutto chiede al database, con il lasciapassare di chi chiama, se è l'host
//   (attivo, password delle ultime 24 ore, codice a 6 cifre): funzione public.sono_host();
// - solo dopo usa la chiave segreta del progetto, che Supabase dà alla funzione come variabile
//   d'ambiente (SUPABASE_SECRET_KEYS). La chiave non è scritta qui né in nessun file dell'app;
// - non agisce mai su un account host (né su sé stessi).
//
// Eliminare un utente non cancella nessun dato: si elimina l'account di accesso; un trigger del database
// (migrazione 0008) marca il profilo come eliminato e rende "non assegnate" le sue sottozone.

const ORIGINI_AMMESSE = ['https://sbrezio.github.io'];
// server di prova sul computer, su qualsiasi porta (es. http://localhost:8124)
const PROVA_LOCALE = /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/;
const DOMINIO_INTERNO = 'utenti.mappa-zona.invalid';
// sospensione: blocco lunghissimo (circa 100 anni), tolto con "riattiva"
const BLOCCO_SOSPENSIONE = '876000h';

const URL_PROGETTO = Deno.env.get('SUPABASE_URL') ?? '';

function chiaveSegreta(): string {
  try {
    const chiavi = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    if (chiavi.default) return chiavi.default;
  } catch { /* variabile assente o non leggibile: si prova la chiave vecchia */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

function ammessa(origine: string): boolean {
  return ORIGINI_AMMESSE.includes(origine) || PROVA_LOCALE.test(origine);
}

function intestazioni(origine: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': ammessa(origine) ? origine : ORIGINI_AMMESSE[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

// Chiamata con la chiave segreta (la nuova chiave va solo nell'intestazione "apikey").
async function admin(percorso: string, metodo: string, corpo?: unknown): Promise<{ ok: boolean; stato: number; dati: any }> {
  const chiave = chiaveSegreta();
  const intest: Record<string, string> = { apikey: chiave, 'Content-Type': 'application/json' };
  // la chiave vecchia (service_role) è un JWT e va anche in Authorization
  if (chiave.startsWith('eyJ')) intest.Authorization = `Bearer ${chiave}`;
  const r = await fetch(`${URL_PROGETTO}${percorso}`, {
    method: metodo,
    headers: { ...intest, Prefer: 'return=representation' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(10000),
  });
  let dati: any = null;
  try { dati = await r.json(); } catch { /* risposta vuota */ }
  return { ok: r.ok, stato: r.status, dati };
}

async function leggiProfilo(id: string) {
  const r = await admin(`/rest/v1/profili?id=eq.${encodeURIComponent(id)}&select=id,nome_utente,ruolo,eliminato`, 'GET');
  return r.ok && Array.isArray(r.dati) ? r.dati[0] ?? null : null;
}

async function aggiornaProfilo(id: string, valori: Record<string, unknown>) {
  return admin(`/rest/v1/profili?id=eq.${encodeURIComponent(id)}`, 'PATCH', valori);
}

// Primo nome utente libero partendo da quello chiesto: mario.r -> mario.r2, mario.r3...
async function nomeLibero(nome: string): Promise<string> {
  for (let i = 2; i < 100; i++) {
    const proposta = `${nome}${i}`;
    const r = await admin(`/rest/v1/profili?nome_utente=eq.${encodeURIComponent(proposta)}&select=id`, 'GET');
    if (r.ok && Array.isArray(r.dati) && r.dati.length === 0) return proposta;
  }
  return '';
}

const NOME_UTENTE = /^[a-z0-9._-]{2,40}$/;
const MIN_PASSWORD = 8;

Deno.serve(async (richiesta: Request) => {
  const cors = intestazioni(richiesta.headers.get('Origin') ?? '');
  const rispondi = (dati: unknown, stato = 200) =>
    new Response(JSON.stringify(dati), { status: stato, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (richiesta.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (richiesta.method !== 'POST') return rispondi({ errore: 'Metodo non ammesso' }, 405);

  // 1. Chi chiama è l'host? Lo chiede al database con il suo stesso lasciapassare.
  const autorizzazione = richiesta.headers.get('Authorization') ?? '';
  const chiavePubblica = richiesta.headers.get('apikey') ?? '';
  if (!autorizzazione.startsWith('Bearer ') || !chiavePubblica) return rispondi({ errore: 'Accesso richiesto' }, 401);
  let idHost = '';
  try {
    const controllo = await fetch(`${URL_PROGETTO}/rest/v1/rpc/sono_host`, {
      method: 'POST',
      headers: { apikey: chiavePubblica, Authorization: autorizzazione, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(5000),
    });
    if (!controllo.ok || (await controllo.json()) !== true) return rispondi({ errore: 'Solo l\'host può gestire gli utenti' }, 403);
    // id dell'host, letto dal lasciapassare già verificato dal database
    const parte = autorizzazione.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    idHost = JSON.parse(atob(parte)).sub ?? '';
  } catch {
    return rispondi({ errore: 'Controllo dell\'accesso non riuscito' }, 503);
  }
  if (!chiaveSegreta()) return rispondi({ errore: 'Funzione non configurata (manca la chiave segreta)' }, 500);

  // 2. Richiesta
  let corpo: any;
  try { corpo = await richiesta.json(); } catch { return rispondi({ errore: 'Richiesta non valida' }, 400); }
  const azione = String(corpo?.azione ?? '');

  // ---------- Crea collega ----------
  if (azione === 'crea') {
    const nomeUtente = String(corpo.nome_utente ?? '').trim().toLowerCase();
    const nome = String(corpo.nome ?? '').trim().slice(0, 60);
    const password = String(corpo.password ?? '');
    if (!NOME_UTENTE.test(nomeUtente)) {
      return rispondi({ errore: 'Nome utente non valido: da 2 a 40 caratteri, solo lettere minuscole, numeri, punto, trattino.' }, 400);
    }
    if (!nome) return rispondi({ errore: 'Manca il nome da mostrare.' }, 400);
    if (password.length < MIN_PASSWORD) return rispondi({ errore: `La password deve avere almeno ${MIN_PASSWORD} caratteri.` }, 400);

    // nome utente già usato (anche da un collega eliminato, il cui profilo resta per lo storico)
    const esistente = await admin(`/rest/v1/profili?nome_utente=eq.${encodeURIComponent(nomeUtente)}&select=eliminato`, 'GET');
    if (esistente.ok && Array.isArray(esistente.dati) && esistente.dati.length) {
      const proposta = await nomeLibero(nomeUtente);
      const chi = esistente.dati[0].eliminato ? 'da un collega eliminato' : 'da un altro collega';
      return rispondi({ errore: `Nome utente già usato ${chi}.`, proposta }, 409);
    }

    const creato = await admin('/auth/v1/admin/users', 'POST', {
      email: `${nomeUtente}@${DOMINIO_INTERNO}`,
      password,
      email_confirm: true,
      user_metadata: { nome },
    });
    if (!creato.ok) {
      const msg = String(creato.dati?.msg ?? creato.dati?.message ?? creato.dati?.error_description ?? '');
      if (/password/i.test(msg)) return rispondi({ errore: 'Password non accettata: scegline una più lunga o meno semplice.' }, 400);
      if (creato.stato === 422 && /already/i.test(msg)) return rispondi({ errore: 'Nome utente già usato.', proposta: await nomeLibero(nomeUtente) }, 409);
      return rispondi({ errore: 'Creazione non riuscita.', dettaglio: msg }, 502);
    }
    const id = creato.dati?.id ?? creato.dati?.user?.id;
    // il profilo nasce sospeso (regola di sicurezza): l'host lo crea, quindi si attiva subito
    const attivato = await aggiornaProfilo(id, {
      attivo: true,
      nome_visualizzato: nome,
      vede_altri: ['nascosti', 'lettura', 'modifica'].includes(corpo.vede_altri) ? corpo.vede_altri : 'nascosti',
    });
    if (!attivato.ok) return rispondi({ errore: 'Account creato ma non attivato: riprova con "Riattiva".', id }, 502);
    return rispondi({ ok: true, id });
  }

  // ---------- Azioni su un collega esistente ----------
  const id = String(corpo?.id ?? '');
  if (!/^[0-9a-f-]{36}$/.test(id)) return rispondi({ errore: 'Utente non indicato' }, 400);
  if (id === idHost) return rispondi({ errore: 'Non puoi farlo sul tuo account.' }, 400);
  const profilo = await leggiProfilo(id);
  if (!profilo) return rispondi({ errore: 'Utente non trovato' }, 404);
  if (profilo.ruolo === 'host') return rispondi({ errore: 'Operazione non ammessa su un host.' }, 400);
  if (profilo.eliminato) return rispondi({ errore: 'Questo collega è già stato eliminato.' }, 400);

  if (azione === 'password') {
    const password = String(corpo.password ?? '');
    if (password.length < MIN_PASSWORD) return rispondi({ errore: `La password deve avere almeno ${MIN_PASSWORD} caratteri.` }, 400);
    const r = await admin(`/auth/v1/admin/users/${id}`, 'PUT', { password });
    if (!r.ok) return rispondi({ errore: 'Password non cambiata: scegline una più lunga o meno semplice.' }, 400);
    return rispondi({ ok: true });
  }

  if (azione === 'sospendi') {
    // prima il profilo (vale subito per tutte le regole del database), poi il blocco dell'accesso
    const p = await aggiornaProfilo(id, { attivo: false });
    if (!p.ok) return rispondi({ errore: 'Sospensione non riuscita' }, 502);
    await admin(`/auth/v1/admin/users/${id}`, 'PUT', { ban_duration: BLOCCO_SOSPENSIONE });
    return rispondi({ ok: true });
  }

  if (azione === 'riattiva') {
    const r = await admin(`/auth/v1/admin/users/${id}`, 'PUT', { ban_duration: 'none' });
    if (!r.ok) return rispondi({ errore: 'Riattivazione non riuscita' }, 502);
    const p = await aggiornaProfilo(id, { attivo: true });
    if (!p.ok) return rispondi({ errore: 'Riattivazione non riuscita' }, 502);
    return rispondi({ ok: true });
  }

  if (azione === 'elimina') {
    // eliminazione definitiva dell'account di accesso; i dati restano (vedi in alto)
    const r = await admin(`/auth/v1/admin/users/${id}`, 'DELETE');
    if (!r.ok) return rispondi({ errore: 'Eliminazione non riuscita' }, 502);
    return rispondi({ ok: true });
  }

  return rispondi({ errore: 'Azione sconosciuta' }, 400);
});
