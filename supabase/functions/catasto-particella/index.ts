// Edge Function "catasto-particella": propone foglio e particella catastale di un punto.
// Il servizio del catasto dell'Agenzia delle Entrate non permette la lettura diretta
// da altri siti (CORS): questa funzione fa da intermediaria.
// Riceve { lat, lon } in gradi e risponde con il codice letto dal catasto, già diviso nelle sue parti.
// Solo per utenti dell'app attivi (stessa verifica delle regole del database).
// Nessuna chiave segreta: usa solo il lasciapassare dell'utente che chiama.

const ORIGINI_AMMESSE = ['https://sbrezio.github.io'];
// server di prova sul computer, su qualsiasi porta (es. http://localhost:8124)
const PROVA_LOCALE = /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/;

function ammessa(origine: string): boolean {
  return ORIGINI_AMMESSE.includes(origine) || PROVA_LOCALE.test(origine);
}

const SERVIZIO_CATASTO = 'https://wms.cartografia.agenziaentrate.gov.it/inspire/wms/ows01.php';

// Codice nazionale della particella, es. D604_090900.1212:
// comune (4 caratteri), sezione (1, "_" = nessuna), foglio (4), allegato (1), sviluppo (1), "." particella
const FORMATO_CODICE = /^([A-Z]\d{3})(.)([0-9A-Z]{4})([0-9A-Z])([0-9A-Z])\.(.+)$/;

function intestazioni(origine: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': ammessa(origine) ? origine : ORIGINI_AMMESSE[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

Deno.serve(async (richiesta: Request) => {
  const cors = intestazioni(richiesta.headers.get('Origin') ?? '');
  const rispondi = (dati: unknown, stato = 200) =>
    new Response(JSON.stringify(dati), { status: stato, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (richiesta.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (richiesta.method !== 'POST') return rispondi({ errore: 'Metodo non ammesso' }, 405);

  // 1. Chi chiama è un utente attivo? Lo chiede al database con il suo stesso lasciapassare.
  const autorizzazione = richiesta.headers.get('Authorization') ?? '';
  const chiavePubblica = richiesta.headers.get('apikey') ?? '';
  if (!autorizzazione.startsWith('Bearer ') || !chiavePubblica) return rispondi({ errore: 'Accesso richiesto' }, 401);
  try {
    const controllo = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/posso_entrare`, {
      method: 'POST',
      headers: { apikey: chiavePubblica, Authorization: autorizzazione, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(5000),
    });
    if (!controllo.ok || (await controllo.json()) !== true) return rispondi({ errore: 'Accesso non consentito' }, 403);
  } catch {
    return rispondi({ errore: 'Controllo dell\'accesso non riuscito' }, 503);
  }

  // 2. Coordinate valide (solo Italia)
  let lat: number, lon: number;
  try {
    ({ lat, lon } = await richiesta.json());
  } catch {
    return rispondi({ errore: 'Richiesta non valida' }, 400);
  }
  if (typeof lat !== 'number' || typeof lon !== 'number' || lat < 35 || lat > 48 || lon < 6 || lon > 19) {
    return rispondi({ errore: 'Coordinate non valide' }, 400);
  }

  // 3. Domanda al catasto: un riquadro di circa 10 metri attorno al punto, si legge il pixel centrale.
  //    Coordinate EPSG:4258 (ETRS89, in pratica uguali alle GPS); in WMS 1.3.0 l'ordine è latitudine, longitudine.
  const d = 0.00005;
  const parametri = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetFeatureInfo',
    LAYERS: 'CP.CadastralParcel', QUERY_LAYERS: 'CP.CadastralParcel', STYLES: '',
    CRS: 'EPSG:4258', BBOX: [lat - d, lon - d, lat + d, lon + d].join(','),
    WIDTH: '11', HEIGHT: '11', I: '5', J: '5',
    INFO_FORMAT: 'text/html', FEATURE_COUNT: '1',
  });
  let testo: string;
  try {
    const risposta = await fetch(`${SERVIZIO_CATASTO}?${parametri}`, { signal: AbortSignal.timeout(8000) });
    if (!risposta.ok) return rispondi({ errore: 'Il catasto non risponde' }, 502);
    testo = await risposta.text();
  } catch {
    return rispondi({ errore: 'Il catasto non risponde' }, 502);
  }

  const trovato = testo.match(/NationalCadastralReference<\/th>\s*<td>([^<]+)<\/td>/);
  if (!trovato) return rispondi({ trovato: false });   // strade, acque o punto fuori mappa: nessun numero

  const codice = trovato[1].trim();
  const parti = codice.match(FORMATO_CODICE);
  if (!parti) return rispondi({ trovato: true, codice });

  const [, comune, sezione, foglio, allegato, sviluppo, particella] = parti;
  // Nei comuni con la mappa del vecchio catasto (es. alta Val Seriana) il codice del foglio è "09" + due cifre:
  // il foglio del catasto terreni (F.C.T.) è il 9 per tutto il comune, le due cifre sono il foglio
  // del catasto fabbricati (F.C.F.). Verificato in fase 4 con una visura di Fino del Monte:
  // codice D604_09080A.846 = F.C.T. 9, F.C.F. 8, particella 846.
  // A Milano e Bergamo i fogli sono invece numeri normali (es. 0698 = foglio 698) e il F.C.F. non si ricava.
  const vecchioCatasto = foglio.match(/^09(\d\d)$/);
  return rispondi({
    trovato: true,
    codice,
    comune_catastale: comune,
    sezione: sezione === '_' ? '' : sezione,
    foglio: vecchioCatasto ? '9' : foglio.replace(/^0+(?=.)/, ''),   // F.C.T., senza gli zeri davanti
    foglio_fabbricati: vecchioCatasto ? String(Number(vecchioCatasto[1])) : '',   // F.C.F.
    allegato,
    sviluppo,
    particella,
  });
});
