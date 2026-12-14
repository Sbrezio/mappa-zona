// Micro zone: lettura e scrittura nel database e divisione automatica (algoritmo del prototipo).
// I confini delle micro zone non si salvano: li calcola il database a metà tra citofoni vicini
// (funzione microzone_mappa). Qui si decide solo a quale micro zona appartiene ogni citofono.

import { db } from './database.js';

// Colori delle micro zone (gli stessi del prototipo approvato)
export const COLORI_MICRO = ['#1d7a46', '#1f5fbf', '#b3261e', '#7b3fb5', '#c27c0e', '#0f8b8d', '#8a5a2b', '#e0119d', '#4a5a52', '#5b8c00'];

// Tutte le micro zone visibili (GeoJSON con confini, conteggi, giorno, avviso)
export function leggiMicrozone() {
  return db.rpc('microzone_mappa');
}

// Citofoni di una sottozona con posizione in metri e coppie di citofoni vicini
export function datiDivisione(idSottozona) {
  return db.rpc('dati_divisione', { id_sottozona: idSottozona });
}

// zone = [{ nome, colore, citofoni: [id...] }]: sostituisce tutte le micro zone della sottozona
export function salvaDivisione(idSottozona, zone) {
  return db.rpc('salva_divisione', { id_sottozona: idSottozona, zone });
}

// Sposta i citofoni indicati nella micro zona; restituisce quanti campanelli sono passati
export function assegna(idMicrozona, citofoni) {
  return db.rpc('assegna_microzona', { id_microzona: idMicrozona, citofoni });
}

export function creaMicrozona(idSottozona, nome, colore, citofoni) {
  return db.rpc('crea_microzona', { id_sottozona: idSottozona, nome, colore, citofoni });
}

// campi: { nome } | { giorno } | { avviso } | { colore }
export function modificaMicrozona(id, campi) {
  return db.from('microzone').update(campi).eq('id', id).select('id').single();
}

// I citofoni della micro zona eliminata restano senza micro zona (si riassegnano con "Modifica confini")
export function eliminaMicrozona(id) {
  return db.from('microzone').delete().eq('id', id).select('id');
}

export function eliminaTutte(idSottozona) {
  return db.from('microzone').delete().eq('sottozona_id', idSottozona).select('id');
}

// Chiave di una via per "tenere insieme le vie": stesso comune, stesso nome (maiuscole e spazi non contano)
export function chiaveVia(c) {
  const via = (c.via || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return via ? `${c.comune_id}|${via}` : null;
}

// Quante "unità" (vie o tratti di via) ci sono: il numero massimo di micro zone sensato
export function unitaMassime(citofoni, n) {
  return creaUnita(citofoni, n).length;
}

// ---------------------------------------------------------------------------
// Divisione automatica (dal prototipo):
// 1. unità = via, spezzata in tratti consecutivi per numero civico se supera circa il 15% della media;
// 2. divisione geografica ricorsiva: si taglia lungo il lato più lungo con metà dei campanelli per parte;
// 3. ribilanciamento: si spostano unità di confine tra micro zone vicine finché migliora.
// citofoni: [{ id, x, y, via, civico, n, comune_id }] con x, y in metri; vicini: [[idA, idB], ...]
// Restituisce un elenco di n gruppi di id di citofoni.
// ---------------------------------------------------------------------------

function creaUnita(citofoni, n) {
  const totale = citofoni.reduce((a, c) => a + c.n, 0);
  const media = totale / n;
  const tetto = Math.max(6, media * 0.15);
  const vie = new Map();
  for (const c of citofoni) {
    const k = chiaveVia(c) || c.id;   // senza via: il citofono fa unità da solo
    if (!vie.has(k)) vie.set(k, []);
    vie.get(k).push(c);
  }
  const unita = [];
  const nuova = (cs) => {
    let peso = 0, x = 0, y = 0;
    for (const c of cs) { peso += c.n; x += c.x; y += c.y; }
    return { cs, peso, x: x / cs.length, y: y / cs.length };
  };
  for (const cs of vie.values()) {
    cs.sort((a, b) => (parseInt(a.civico, 10) || 0) - (parseInt(b.civico, 10) || 0));
    const peso = cs.reduce((a, c) => a + c.n, 0);
    const pezzi = Math.max(1, Math.ceil(peso / tetto));
    const perPezzo = peso / pezzi;
    let tratto = [], pesoTratto = 0, fatti = 0;
    for (const c of cs) {
      tratto.push(c);
      pesoTratto += c.n;
      if (pesoTratto >= perPezzo && fatti < pezzi - 1) { unita.push(nuova(tratto)); tratto = []; pesoTratto = 0; fatti++; }
    }
    if (tratto.length) unita.push(nuova(tratto));
  }
  return unita;
}

export function dividi(citofoni, vicini, nRichiesto) {
  let unita = creaUnita(citofoni, nRichiesto);
  const n = Math.min(nRichiesto, unita.length);
  if (n !== nRichiesto) unita = creaUnita(citofoni, n);
  const totale = unita.reduce((a, u) => a + u.peso, 0);
  const obiettivo = totale / n;

  // 2. divisione geografica ricorsiva
  const zonaDi = new Array(unita.length);
  let contatore = 0;
  (function ricorsiva(indici, k) {
    if (k === 1) { indici.forEach((i) => { zonaDi[i] = contatore; }); contatore++; return; }
    const xs = indici.map((i) => unita[i].x), ys = indici.map((i) => unita[i].y);
    const asse = (Math.max(...xs) - Math.min(...xs)) >= (Math.max(...ys) - Math.min(...ys)) ? 'x' : 'y';
    indici.sort((a, b) => unita[a][asse] - unita[b][asse]);
    const pesoTot = indici.reduce((a, i) => a + unita[i].peso, 0);
    const k1 = Math.floor(k / 2);
    const bersaglio = pesoTot * k1 / k;
    let somma = 0, taglio = 0;
    for (; taglio < indici.length - 1; taglio++) {
      if (somma + unita[indici[taglio]].peso / 2 >= bersaglio) break;
      somma += unita[indici[taglio]].peso;
    }
    // ogni parte deve avere almeno tante unità quante micro zone deve formare
    taglio = Math.max(k1, Math.min(indici.length - (k - k1), taglio));
    ricorsiva(indici.slice(0, taglio), k1);
    ricorsiva(indici.slice(taglio), k - k1);
  })(unita.map((u, i) => i), n);

  // vicinanza tra unità (da quella tra citofoni)
  const unitaDi = new Map();
  unita.forEach((u, i) => u.cs.forEach((c) => unitaDi.set(c.id, i)));
  const vicine = unita.map(() => new Set());
  for (const [a, b] of vicini) {
    const ua = unitaDi.get(a), ub = unitaDi.get(b);
    if (ua === undefined || ub === undefined || ua === ub) continue;
    vicine[ua].add(ub);
    vicine[ub].add(ua);
  }

  // 3. ribilanciamento: si sposta l'unità di confine che più avvicina le zone alla media
  const peso = new Array(n).fill(0), quante = new Array(n).fill(0);
  unita.forEach((u, i) => { peso[zonaDi[i]] += u.peso; quante[zonaDi[i]]++; });
  for (let giro = 0; giro < 800; giro++) {
    let meglio = 0, uScelta = -1, zScelta = -1;
    unita.forEach((u, i) => {
      const a = zonaDi[i];
      if (quante[a] <= 1) return;
      for (const j of vicine[i]) {
        const b = zonaDi[j];
        if (b === a) continue;
        const guadagno = (peso[a] - obiettivo) ** 2 + (peso[b] - obiettivo) ** 2
          - (peso[a] - u.peso - obiettivo) ** 2 - (peso[b] + u.peso - obiettivo) ** 2;
        if (guadagno > meglio) { meglio = guadagno; uScelta = i; zScelta = b; }
      }
    });
    if (uScelta < 0) break;
    const a = zonaDi[uScelta];
    peso[a] -= unita[uScelta].peso; peso[zScelta] += unita[uScelta].peso;
    quante[a]--; quante[zScelta]++;
    zonaDi[uScelta] = zScelta;
  }

  const gruppi = Array.from({ length: n }, () => []);
  unita.forEach((u, i) => u.cs.forEach((c) => gruppi[zonaDi[i]].push(c.id)));
  return gruppi;
}
