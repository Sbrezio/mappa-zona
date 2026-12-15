// Edge Function "esporta-copia": dati per la copia notturna leggibile (Fogli Google).
// La chiama solo lo script Google, non l'app.
//
// Sicurezza:
// - risponde solo se la richiesta porta nell'intestazione "x-copia-segreto" il segreto lungo
//   salvato nei segreti delle funzioni di Supabase (SEGRETO_COPIA). Il segreto non è scritto
//   qui né in nessun file: sta solo nel pannello di Supabase e nelle proprietà dello script;
// - le funzioni del database che usa (copia_elenco_comuni, copia_dati_comune, copia_registra)
//   sono eseguibili solo con la chiave segreta del progetto, che Supabase dà alla funzione.
//
// Azioni (POST, corpo JSON):
//   { "azione": "elenco" }                         -> comuni con il numero di elementi
//   { "azione": "comune", "id": "<id o null>" }    -> tutti i dati del comune, una voce per scheda
//   { "azione": "registra", "esito": "...", "righe": {...}, "note": "..." } -> esito nel registro

const URL_PROGETTO = Deno.env.get('SUPABASE_URL') ?? '';
const SEGRETO = Deno.env.get('SEGRETO_COPIA') ?? '';
const ESITI = ['ok', 'spazio', 'bloccata', 'errore'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function chiaveSegreta(): string {
  try {
    const chiavi = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    if (chiavi.default) return chiavi.default;
  } catch { /* variabile assente o non leggibile: si prova la chiave vecchia */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

// Confronto a tempo costante: non fa capire "quanto" del segreto è giusto.
function stessoSegreto(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function risposta(stato: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status: stato,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// Chiama una funzione del database con la chiave segreta.
async function rpc(nome: string, argomenti: Record<string, unknown>): Promise<{ ok: boolean; dati: any }> {
  const chiave = chiaveSegreta();
  const intest: Record<string, string> = { apikey: chiave, 'Content-Type': 'application/json' };
  if (chiave.startsWith('eyJ')) intest.Authorization = `Bearer ${chiave}`;
  const r = await fetch(`${URL_PROGETTO}/rest/v1/rpc/${nome}`, {
    method: 'POST',
    headers: intest,
    body: JSON.stringify(argomenti),
    signal: AbortSignal.timeout(60000),
  });
  let dati: any = null;
  try { dati = await r.json(); } catch { /* risposta vuota */ }
  return { ok: r.ok, dati };
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return risposta(405, { errore: 'metodo non ammesso' });
  // senza segreto configurato la funzione non risponde a nessuno
  if (SEGRETO.length < 32 || !stessoSegreto(req.headers.get('x-copia-segreto') ?? '', SEGRETO)) {
    return risposta(401, { errore: 'non autorizzato' });
  }

  let corpo: any;
  try { corpo = await req.json(); } catch { return risposta(400, { errore: 'richiesta non leggibile' }); }

  try {
    if (corpo?.azione === 'elenco') {
      const r = await rpc('copia_elenco_comuni', {});
      return r.ok ? risposta(200, { comuni: r.dati }) : risposta(500, { errore: 'lettura elenco non riuscita' });
    }

    if (corpo?.azione === 'comune') {
      const id = corpo.id ?? null;
      if (id !== null && !UUID.test(String(id))) return risposta(400, { errore: 'id non valido' });
      const r = await rpc('copia_dati_comune', { id_comune: id });
      return r.ok ? risposta(200, { schede: r.dati }) : risposta(500, { errore: 'lettura dati non riuscita' });
    }

    if (corpo?.azione === 'registra') {
      if (!ESITI.includes(corpo.esito)) return risposta(400, { errore: 'esito non valido' });
      const r = await rpc('copia_registra', {
        tipo_copia: 'fogli_google',
        esito_copia: corpo.esito,
        righe_copia: typeof corpo.righe === 'object' && corpo.righe ? corpo.righe : {},
        note_copia: typeof corpo.note === 'string' ? corpo.note : null,
      });
      return r.ok ? risposta(200, { fatto: true }) : risposta(500, { errore: 'registrazione non riuscita' });
    }

    return risposta(400, { errore: 'azione sconosciuta' });
  } catch {
    return risposta(500, { errore: 'errore interno' });
  }
});
