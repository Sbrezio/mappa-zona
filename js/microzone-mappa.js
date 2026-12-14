// Micro zone sulla mappa: aree colorate con nome e numero di campanelli, avviso "Oggi" in alto,
// e i due modi per correggere i confini (specifica, sezione 7):
//   - "Modifica confini": si sceglie una micro zona e si tocca la mappa: il citofono più vicino
//     (o, con la spunta "Tutta la via", tutta la sua via) passa in quella zona;
//   - "Disegna un'area": i citofoni dentro il contorno passano alla zona scelta, o formano una zona nuova.
// I confini li ricalcola il database (a metà tra citofoni di zone diverse): niente buchi né sovrapposizioni.
// Tutti i testi con textContent.

import { crea, messaggio, oggi, testoErrore } from './aiuti.js';
import { laMappa } from './mappa.js';
import { iniziaModo, terminaModo, modoCorrente, mostraSuggerimento } from './modo-mappa.js';
import { elencoCitofoni, ricaricaCitofoni, mostraCitofoni, citofoniVisibili, dopoOgniLettura } from './citofoni-mappa.js';
import { geometriaSottozona } from './sottozone-mappa.js';
import { leggiMicrozone, assegna, creaMicrozona, COLORI_MICRO, chiaveVia } from './microzone.js';

const ol = window.ol;
const CHIAVE_VISIBILE = 'mappa-zona:microzone-visibili';
const CHIAVE_AVVISO_CHIUSO = 'mappa-zona:avviso-oggi-chiuso';
const CHIAVE_ETICHETTE = 'mappa-zona:etichette-microzone';

// Etichette "Zona 3 · 212" accese o spente dal pannello Layer, salvato sul dispositivo
let etichette = localStorage.getItem(CHIAVE_ETICHETTE) !== 'no';

let strato;
let elenco = [];          // micro zone lette: { id, nome, colore, giorno, avviso, sottozona_id, campanelli, ... }
let evidenziata = null;   // micro zona scelta in "Modifica confini"
let avvisi = [];          // chi vuole sapere quando le micro zone cambiano (il pannello Zone)

// ---------- Stile ----------

function trasparente(colore, alfa) {
  const n = parseInt((colore || '#6b6f6c').slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alfa})`;
}

function stile(f, risoluzione) {
  if (f.get('libera')) {
    return new ol.style.Style({
      fill: new ol.style.Fill({ color: 'rgba(107,111,108,0.10)' }),
      stroke: new ol.style.Stroke({ color: 'rgba(107,111,108,0.9)', width: 1.5, lineDash: [4, 5] }),
    });
  }
  const colore = f.get('colore') || COLORI_MICRO[0];
  const scelta = evidenziata === f.getId();
  const stili = [
    new ol.style.Style({
      fill: new ol.style.Fill({ color: trasparente(colore, scelta ? 0.38 : 0.18) }),
      stroke: new ol.style.Stroke({ color: colore, width: scelta ? 4 : 2 }),
    }),
  ];
  const punto = f.get('punto');
  if (etichette && punto && risoluzione < 30) {
    stili.push(new ol.style.Style({
      geometry: new ol.geom.Point(ol.proj.fromLonLat(punto, laMappa().getView().getProjection())),
      text: new ol.style.Text({
        text: `${f.get('nome')} · ${f.get('campanelli')}`,
        font: '700 13px system-ui, sans-serif',
        fill: new ol.style.Fill({ color: '#ffffff' }),
        backgroundFill: new ol.style.Fill({ color: colore }),
        padding: [2, 6, 2, 6],
        overflow: true,
      }),
      zIndex: 2,
    }));
  }
  return stili;
}

// ---------- Avvio e lettura ----------

export function attivaMicrozone() {
  strato = new ol.layer.Vector({ source: new ol.source.Vector(), style: stile, zIndex: 12 });
  strato.setVisible(localStorage.getItem(CHIAVE_VISIBILE) !== 'no');
  laMappa().addLayer(strato);
  // ogni volta che si rileggono i citofoni si rileggono anche le micro zone
  dopoOgniLettura(ricaricaMicrozone);
  // tocchi sulla mappa: li gestisce questo modulo solo durante "Modifica confini"
  laMappa().on('singleclick', (e) => {
    if (modoCorrente() === 'microzone' && modifica) toccoModifica(e.coordinate);
  });
}

export async function ricaricaMicrozone() {
  if (!strato) return;
  const { data, error } = await leggiMicrozone();
  if (error) { messaggio('Non riesco a leggere le micro zone dal database', 4000); return; }
  const proiezione = laMappa().getView().getProjection();
  const elementi = new ol.format.GeoJSON().readFeatures(data, { featureProjection: proiezione });
  strato.getSource().clear();
  strato.getSource().addFeatures(elementi.filter((f) => f.getGeometry()));
  elenco = (data.features || []).filter((f) => !f.properties.libera).map((f) => ({ id: f.id, ...f.properties }));
  aggiornaAvvisoOggi();
  if (modifica && barra && !barra.hidden) disegnaBarra();
  avvisi.forEach((a) => a());
}

export function microzoneLette() { return elenco; }
export function quandoCambiano(azione) { avvisi.push(azione); }

export function etichetteVisibili() { return etichette; }
export function mostraEtichette(visibili) {
  etichette = visibili;
  localStorage.setItem(CHIAVE_ETICHETTE, visibili ? 'si' : 'no');
  strato?.changed();
}

export function microzoneVisibili() { return strato ? strato.getVisible() : true; }
export function mostraMicrozone(visibili) {
  if (!strato) return;
  strato.setVisible(visibili);
  localStorage.setItem(CHIAVE_VISIBILE, visibili ? 'si' : 'no');
}

// Centra la mappa sulla micro zona (lasciando libero lo spazio della scheda)
export function mostraZona(id) {
  const f = strato?.getSource().getFeatureById(id);
  if (!f) { messaggio('Questa micro zona non ha citofoni'); return; }
  if (!strato.getVisible()) mostraMicrozone(true);
  const computer = window.innerWidth >= 900;
  laMappa().getView().fit(f.getGeometry(), {
    padding: computer ? [40, 480, 40, 40] : [60, 30, window.innerHeight * 0.66 + 10, 30], duration: 400, maxZoom: 19,
  });
}

// ---------- Avviso "Oggi: Zona 3 (212 campanelli)" ----------

let avvisoOggi;
function aggiornaAvvisoOggi() {
  if (!avvisoOggi) {
    avvisoOggi = crea('div', { className: 'avviso-oggi', role: 'status', hidden: true });
    document.querySelector('.area-mappa').append(avvisoOggi);
  }
  const giorno = oggi();
  const zone = elenco.filter((z) => z.mia && z.avviso && z.giorno === giorno);
  if (!zone.length || localStorage.getItem(CHIAVE_AVVISO_CHIUSO) === giorno) { avvisoOggi.hidden = true; return; }
  const testo = crea('button', {
    type: 'button', className: 'avviso-oggi-testo',
    textContent: `Oggi: ${zone.map((z) => `${z.nome} (${z.campanelli} campanelli)`).join(', ')}`,
    title: 'Mostra sulla mappa',
  });
  testo.addEventListener('click', () => mostraZona(zone[0].id));
  const chiudi = crea('button', { type: 'button', className: 'avviso-oggi-chiudi', textContent: '×', 'aria-label': 'Nascondi l\'avviso per oggi' });
  chiudi.addEventListener('click', () => { localStorage.setItem(CHIAVE_AVVISO_CHIUSO, giorno); avvisoOggi.hidden = true; });
  avvisoOggi.replaceChildren(testo, chiudi);
  avvisoOggi.hidden = false;
}

// ---------- Citofoni di una sottozona (nella proiezione della mappa) ----------

function citofoniDi(idSottozona) {
  const proiezione = laMappa().getView().getProjection();
  return elencoCitofoni()
    .filter((c) => c.sottozona_id === idSottozona)
    .map((c) => ({ ...c, punto: ol.proj.fromLonLat([c.lon, c.lat], proiezione) }));
}

function vicinoA(coordinata, citofoni) {
  let meglio = null, distanza = Infinity;
  for (const c of citofoni) {
    const d = (c.punto[0] - coordinata[0]) ** 2 + (c.punto[1] - coordinata[1]) ** 2;
    if (d < distanza) { distanza = d; meglio = c; }
  }
  return meglio;
}

const nomeCitofono = (c) => [c.via, c.civico].filter(Boolean).join(' ') || 'Citofono senza via';

// si rileggono i citofoni; le micro zone seguono da sole (e il pannello e la barra si aggiornano)
async function dopoModifica() {
  await ricaricaCitofoni();
}

// ---------- Modifica confini ----------
// "alFinire" riapre il pannello Zone quando si tocca "Fatto".

let barra;
let modifica = null;   // { idSottozona, idZona, via, alFinire }

export function avviaModificaConfini(idSottozona, idZona, alFinire) {
  if (!strato.getVisible()) mostraMicrozone(true);
  if (!citofoniVisibili()) mostraCitofoni(true);
  modifica = { idSottozona, idZona, via: false, alFinire };
  evidenziata = idZona;
  strato.changed();
  iniziaModo('microzone', {}, () => {
    barra.hidden = true;
    evidenziata = null;
    strato.changed();
    const fine = modifica?.alFinire;
    modifica = null;
    if (fine) fine();
  });
  disegnaBarra();
}

function disegnaBarra() {
  if (!barra) {
    barra = crea('div', { className: 'barra-zone', role: 'toolbar', 'aria-label': 'Modifica confini' });
    document.querySelector('.area-mappa').append(barra);
  }
  const zone = elenco.filter((z) => z.sottozona_id === modifica.idSottozona);
  const scelte = crea('div', { className: 'scelte-zone' });
  for (const z of zone) {
    const b = crea('button', {
      type: 'button', className: 'scelta-zona', textContent: `${z.nome} · ${z.campanelli}`,
      'aria-pressed': String(z.id === modifica.idZona),
    });
    b.style.borderColor = z.colore;
    if (z.id === modifica.idZona) { b.style.background = z.colore; b.style.color = '#fff'; }
    b.addEventListener('click', () => { modifica.idZona = z.id; evidenziata = z.id; strato.changed(); disegnaBarra(); });
    scelte.append(b);
  }
  const via = crea('input', { type: 'checkbox', checked: modifica.via });
  via.addEventListener('change', () => { modifica.via = via.checked; disegnaBarra(); });
  const area = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Disegna un\'area' });
  area.addEventListener('click', () => {
    const { idSottozona, idZona, alFinire } = modifica;
    modifica.alFinire = null;   // si torna qui, non al pannello
    terminaModo();
    avviaDisegnoArea(idSottozona, idZona, () => avviaModificaConfini(idSottozona, idZona, alFinire));
  });
  const fatto = crea('button', { type: 'button', className: 'pulsante piccolo principale', textContent: 'Fatto' });
  fatto.addEventListener('click', () => terminaModo());

  barra.replaceChildren(
    crea('p', { className: 'barra-zone-testo' }, [
      crea('strong', { textContent: 'Modifica confini. ' }),
      crea('span', { textContent: `Scegli la zona, poi tocca la mappa: ${modifica.via ? 'tutta la via del citofono più vicino passa' : 'il citofono più vicino passa'} in quella zona.` }),
    ]),
    scelte,
    crea('div', { className: 'riga-pulsanti' }, [
      crea('label', { className: 'spunta' }, [via, crea('span', { textContent: 'Tutta la via' })]),
      area, fatto,
    ]),
  );
  barra.hidden = false;
}

// Tocco sulla mappa durante "Modifica confini"
async function toccoModifica(coordinata) {
  const { idSottozona, idZona } = modifica;
  const confine = geometriaSottozona(idSottozona);
  if (confine && !confine.intersectsCoordinate(coordinata)) { messaggio('Tocca dentro la sottozona'); return; }
  const citofoni = citofoniDi(idSottozona);
  const c = vicinoA(coordinata, citofoni);
  if (!c) { messaggio('In questa sottozona non ci sono citofoni'); return; }
  const k = modifica.via ? chiaveVia(c) : null;
  const scelti = k ? citofoni.filter((x) => chiaveVia(x) === k) : [c];
  const zona = elenco.find((z) => z.id === idZona);
  const { error } = await assegna(idZona, scelti.map((x) => x.id));
  if (error) { messaggio(testoErrore(error), 4000); return; }
  messaggio(`${k ? c.via : nomeCitofono(c)} ora in ${zona?.nome || 'questa zona'}`);
  await dopoModifica();
}

// ---------- Disegno di un'area ----------
// idZona = null: i citofoni dentro formano una micro zona nuova.

export function avviaDisegnoArea(idSottozona, idZona, alFinire) {
  const mappa = laMappa();
  if (!strato.getVisible()) mostraMicrozone(true);
  if (!citofoniVisibili()) mostraCitofoni(true);
  const sorgente = new ol.source.Vector();
  const disegno = new ol.interaction.Draw({ source: sorgente, type: 'Polygon' });
  const traccia = new ol.layer.Vector({ source: sorgente, zIndex: 40 });
  mappa.addLayer(traccia);
  mappa.addInteraction(disegno);
  let finito = false;
  iniziaModo('disegno-zona', {}, () => {
    mappa.removeInteraction(disegno);
    mappa.removeLayer(traccia);
    if (alFinire) alFinire(finito);
  });
  const testo = idZona ? 'Disegna l\'area da spostare: tocca i vertici e chiudi sul primo punto'
    : 'Disegna la nuova micro zona: tocca i vertici e chiudi sul primo punto';
  mostraSuggerimento(testo, [
    ['Chiudi l\'area', () => disegno.finishDrawing(), true],
    ['Annulla', () => terminaModo()],
  ]);
  disegno.on('drawend', (e) => {
    const area = e.feature.getGeometry();
    // dopo il disegno (fuori dall'evento, così OpenLayers finisce il suo lavoro)
    setTimeout(async () => {
      const dentro = citofoniDi(idSottozona).filter((c) => area.intersectsCoordinate(c.punto));
      const campanelli = dentro.reduce((a, c) => a + c.campanelli, 0);
      if (!dentro.length) {
        messaggio('Nell\'area non ci sono citofoni di questa sottozona: riprova', 4000);
        sorgente.clear();
        return;
      }
      let nomeZona;
      if (idZona) {
        const { error } = await assegna(idZona, dentro.map((c) => c.id));
        if (error) { messaggio(testoErrore(error), 4000); terminaModo(); return; }
        nomeZona = elenco.find((z) => z.id === idZona)?.nome;
      } else {
        const zone = elenco.filter((z) => z.sottozona_id === idSottozona);
        nomeZona = nomeLibero(zone);
        const colore = COLORI_MICRO[zone.length % COLORI_MICRO.length];
        const { error } = await creaMicrozona(idSottozona, nomeZona, colore, dentro.map((c) => c.id));
        if (error) { messaggio(testoErrore(error), 4000); terminaModo(); return; }
      }
      finito = true;
      await dopoModifica();
      terminaModo();
      messaggio(`${campanelli} campanelli ora in ${nomeZona || 'questa zona'}`, 3000);
    }, 0);
  });
}

// "Zona N" con il primo numero non usato
export function nomeLibero(zone) {
  const usati = new Set(zone.map((z) => z.nome));
  let i = zone.length + 1;
  while (usati.has(`Zona ${i}`)) i++;
  return `Zona ${i}`;
}
