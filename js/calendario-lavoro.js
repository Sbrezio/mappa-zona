// Giorni lavorativi e obiettivi (specifica, sezione 8). Solo calcoli, niente database.
// Giorno lavorativo: da lunedì a venerdì, esclusi i festivi nazionali italiani e le ferie della persona.
// Il patrono non si toglie. L'obiettivo del mese si divide in parti uguali sui giorni lavorativi del mese.
// Le date sono testi "2026-12-14", come nel database.

// "2026-12-14" -> oggetto Date a mezzogiorno (così l'ora legale non sposta il giorno)
export function daTesto(iso) {
  return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 12);
}

// oggetto Date -> "2026-12-14"
export function aTesto(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const g = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${g}`;
}

export function aggiungiGiorni(iso, n) {
  const d = daTesto(iso);
  d.setDate(d.getDate() + n);
  return aTesto(d);
}

// Tutti i giorni da "dal" ad "al" compresi
export function giorniTra(dal, al) {
  const giorni = [];
  for (let g = dal; g <= al; g = aggiungiGiorni(g, 1)) giorni.push(g);
  return giorni;
}

// Domenica di Pasqua (calcolo gregoriano)
function pasqua(anno) {
  const a = anno % 19, b = Math.floor(anno / 100), c = anno % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mese = Math.floor((h + l - 7 * m + 114) / 31), giorno = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(anno, mese - 1, giorno, 12);
}

const festiviPerAnno = new Map();
// Festivi nazionali: 1 e 6 gennaio, Pasquetta, 25 aprile, 1 maggio, 2 giugno, 15 agosto, 1 novembre, 8, 25 e 26 dicembre
export function festivi(anno) {
  if (!festiviPerAnno.has(anno)) {
    const pasquetta = pasqua(anno);
    pasquetta.setDate(pasquetta.getDate() + 1);
    festiviPerAnno.set(anno, new Set([
      `${anno}-01-01`, `${anno}-01-06`, aTesto(pasquetta), `${anno}-04-25`, `${anno}-05-01`, `${anno}-06-02`,
      `${anno}-08-15`, `${anno}-11-01`, `${anno}-12-08`, `${anno}-12-25`, `${anno}-12-26`,
    ]));
  }
  return festiviPerAnno.get(anno);
}

// Sabato, domenica o festivo (vale per tutti, a prescindere dalle ferie)
export function nonLavorativo(iso) {
  const w = daTesto(iso).getDay();
  return w === 0 || w === 6 || festivi(Number(iso.slice(0, 4))).has(iso);
}

export function ultimoDelMese(mese) {   // "2026-12" -> "2026-12-31"
  const d = new Date(Number(mese.slice(0, 4)), Number(mese.slice(5, 7)), 0, 12);
  return aTesto(d);
}

export function giorniDelMese(mese) {
  return giorniTra(`${mese}-01`, ultimoDelMese(mese));
}

// Lunedì e domenica della settimana di un giorno
export function settimanaDi(iso) {
  const w = (daTesto(iso).getDay() + 6) % 7;   // 0 = lunedì
  const lun = aggiungiGiorni(iso, -w);
  return [lun, aggiungiGiorni(lun, 6)];
}

// Mesi toccati da un periodo: ["2026-11", "2026-12"]
export function mesiTra(dal, al) {
  const mesi = [];
  let m = dal.slice(0, 7);
  while (m <= al.slice(0, 7)) {
    mesi.push(m);
    const [a, n] = m.split('-').map(Number);
    m = n === 12 ? `${a + 1}-01` : `${a}-${String(n + 1).padStart(2, '0')}`;
  }
  return mesi;
}

// Obiettivo di una persona in un mese: { obiettivo, ferie: Set, extra: Set, lavorativi: [...], alGiorno }
// "riga" è la riga della tabella obiettivi (o null se non c'è).
// ferie = giorni lavorativi in cui non si lavora; extra = sabati, domeniche o festivi in cui si lavora.
export function datiMese(mese, riga) {
  const ferie = new Set(riga?.giorni_ferie || []);
  const extra = new Set(riga?.giorni_extra || []);
  const lavorativi = giorniDelMese(mese).filter((g) => (nonLavorativo(g) ? extra.has(g) : !ferie.has(g)));
  const obiettivo = riga?.obiettivo || 0;
  return { mese, obiettivo, ferie, extra, lavorativi, alGiorno: lavorativi.length ? obiettivo / lavorativi.length : 0 };
}

// Obiettivo di una persona in un periodo (somma delle quote giornaliere dei giorni lavorativi).
// righe: mappa mese -> riga della tabella obiettivi. "fino" limita il conto (per "dove dovresti essere").
export function obiettivoPeriodo(dal, al, righe, fino = al) {
  const limite = fino < al ? fino : al;
  if (limite < dal) return 0;
  let totale = 0;
  for (const mese of mesiTra(dal, limite)) {
    const dm = datiMese(mese, righe.get(mese));
    totale += dm.lavorativi.filter((g) => g >= dal && g <= limite).length * dm.alGiorno;
  }
  return totale;
}

// Numeri di una persona in un periodo:
// fatti, obiettivo del periodo, atteso ("dove dovresti essere" oggi), con obiettivo sì o no.
// perGiorno: Map(giorno -> contatti); righe: Map(mese -> riga obiettivi); oggi: "2026-12-14"
export function riepilogo(dal, al, perGiorno, righe, oggi) {
  let fatti = 0;
  for (const [g, n] of perGiorno || []) if (g >= dal && g <= al) fatti += n;
  return {
    fatti,
    obiettivo: obiettivoPeriodo(dal, al, righe),
    atteso: obiettivoPeriodo(dal, al, righe, oggi),
    conObiettivo: haObiettivo(dal, al, righe),
  };
}

// C'è un obiettivo fissato in almeno uno dei mesi del periodo?
export function haObiettivo(dal, al, righe) {
  return mesiTra(dal, al).some((m) => (righe.get(m)?.obiettivo || 0) > 0);
}

// Nome del mese: "2026-12" -> "dicembre 2026"
export function nomeMese(mese) {
  return daTesto(`${mese}-01`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
}

export function meseVicino(mese, passo) {
  const [a, n] = mese.split('-').map(Number);
  const d = new Date(a, n - 1 + passo, 1, 12);
  return aTesto(d).slice(0, 7);
}
