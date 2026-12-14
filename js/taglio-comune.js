// Taglio di un comune in sottozone (solo host), pensato per il computer con il mouse.
//
// Si disegnano una o più linee che attraversano il comune, partendo e finendo FUORI dal confine.
// Dopo ogni modifica il database calcola l'anteprima dei pezzi (funzione anteprima_sottozone):
// i pezzi nascono dal confine del comune, quindi lo coprono tutto senza buchi né sovrapposizioni.
// "Salva il taglio" li salva tutti insieme (funzione salva_sottozone). Ogni pezzo tiene la sottozona
// vecchia con cui si sovrappone di più: correggere una linea non cambia nomi e assegnazioni.
//
// Comandi (computer): clic = punto, doppio clic o Invio = fine linea, Backspace = togli l'ultimo punto,
// Esc = annulla la linea. Per correggere si trascinano i punti; trascinando un tratto si aggiunge un punto;
// Alt + clic su un punto lo toglie.
// Avviso se una linea passa a meno di 8 metri da un citofono (soglia della specifica).

import { db } from './database.js';
import { crea, messaggio, chiediConferma } from './aiuti.js';
import { laMappa, geometriaComune } from './mappa.js';
import { iniziaModo, terminaModo } from './modo-mappa.js';
import { testataSemplice } from './gestione.js';
import { elencoCitofoni, ricaricaCitofoni } from './citofoni-mappa.js';
import { nascondiTemporaneamente, ricaricaSottozone, COLORI } from './sottozone-mappa.js';

const ol = window.ol;
const SOGLIA_METRI = 8;

let stato = null;   // tutto ciò che serve mentre si taglia un comune

// ---------- Stili ----------

const stileLinea = [
  new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#ffffff', width: 6 }) }),
  new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#111111', width: 3 }) }),
  // i punti della linea, da trascinare
  new ol.style.Style({
    image: new ol.style.Circle({ radius: 5, fill: new ol.style.Fill({ color: '#ffffff' }), stroke: new ol.style.Stroke({ color: '#111111', width: 2 }) }),
    geometry: (f) => new ol.geom.MultiPoint(f.getGeometry().getCoordinates()),
  }),
];

function stilePezzo(f) {
  const colore = COLORI[(f.get('n') - 1) % COLORI.length];
  const n = parseInt(colore.slice(1), 16);
  return new ol.style.Style({
    fill: new ol.style.Fill({ color: `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, 0.22)` }),
    stroke: new ol.style.Stroke({ color: colore, width: 2 }),
    text: new ol.style.Text({
      text: String(f.get('n')),
      font: '700 22px system-ui, sans-serif',
      fill: new ol.style.Fill({ color: colore }),
      stroke: new ol.style.Stroke({ color: '#ffffff', width: 4 }),
    }),
  });
}

const stileVicino = new ol.style.Style({
  image: new ol.style.Circle({ radius: 13, stroke: new ol.style.Stroke({ color: '#d62839', width: 4 }) }),
});

// ---------- Avvio e uscita ----------

export async function avviaTaglio(comune, alFinire) {
  const mappa = laMappa();
  const confine = geometriaComune(comune.id);
  if (!confine) { messaggio('Confine del comune non trovato'); return; }

  const linee = new ol.source.Vector();
  const pezzi = new ol.source.Vector();
  const vicini = new ol.source.Vector();
  const strati = [
    new ol.layer.Vector({ source: pezzi, style: stilePezzo, zIndex: 11 }),
    new ol.layer.Vector({ source: vicini, style: stileVicino, zIndex: 31 }),
    new ol.layer.Vector({ source: linee, style: stileLinea, zIndex: 30 }),
  ];
  strati.forEach((s) => mappa.addLayer(s));

  const modifica = new ol.interaction.Modify({ source: linee, pixelTolerance: 12 });
  modifica.on('modifyend', () => cambiato());
  mappa.addInteraction(modifica);

  stato = { comune, alFinire, confine, linee, pezzi, vicini, strati, modifica, disegno: null, timer: null, ultima: null, salvato: false };
  document.querySelector('.area-mappa').classList.add('taglio-attivo');
  nascondiTemporaneamente(true);
  document.addEventListener('keydown', tasti);

  // modo "taglio": i tocchi sulla mappa non aprono citofoni e non chiudono il pannello
  iniziaModo('taglio', {}, pulisci);

  const computer = window.innerWidth >= 900;
  mappa.getView().fit(confine, { padding: computer ? [30, 470, 30, 30] : [30, 30, window.innerHeight * 0.66, 30], duration: 400 });

  // sottozone che ci sono adesso (per avvisare se qualcuna sparirebbe salvando)
  const { data: esistenti } = await db.from('sottozone').select('id, nome').eq('comune_id', comune.id);
  if (stato) stato.esistenti = esistenti || [];

  // linee già salvate
  const { data } = await db.rpc('linee_taglio', { id_comune: comune.id });
  const proiezione = mappa.getView().getProjection();
  for (const coordinate of data || []) {
    linee.addFeature(new ol.Feature(new ol.geom.LineString(coordinate.map((c) => ol.proj.fromLonLat(c, proiezione)))));
  }
  disegnaPannello();
  cambiato(0);
}

// Toglie strati, interazioni e tasti (chiamata da terminaModo)
function pulisci() {
  if (!stato) return;
  const mappa = laMappa();
  if (stato.disegno) mappa.removeInteraction(stato.disegno);
  mappa.removeInteraction(stato.modifica);
  stato.strati.forEach((s) => mappa.removeLayer(s));
  clearTimeout(stato.timer);
  document.removeEventListener('keydown', tasti);
  document.querySelector('.area-mappa').classList.remove('taglio-attivo');
  nascondiTemporaneamente(false);
  const { alFinire } = stato;
  stato = null;
  alFinire();
}

// ---------- Disegno di una nuova linea ----------

function nuovaLinea() {
  if (!stato || stato.disegno) return;
  // mentre si disegna: la linea come le altre, il puntatore come un pallino
  const puntatore = new ol.style.Style({
    image: new ol.style.Circle({ radius: 6, fill: new ol.style.Fill({ color: '#111111' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 2 }) }),
  });
  const disegno = new ol.interaction.Draw({
    source: stato.linee,
    type: 'LineString',
    style: (f) => (f.getGeometry().getType() === 'Point' ? puntatore : stileLinea),
  });
  disegno.on('drawend', () => {
    // la linea è aggiunta alla sorgente subito dopo questo evento
    setTimeout(() => { fineDisegno(); cambiato(); }, 0);
  });
  stato.disegno = disegno;
  stato.modifica.setActive(false);
  laMappa().addInteraction(disegno);
  disegnaPannello();
}

function fineDisegno() {
  if (!stato?.disegno) return;
  laMappa().removeInteraction(stato.disegno);
  stato.disegno = null;
  stato.modifica.setActive(true);
  disegnaPannello();
}

function tasti(e) {
  if (!stato?.disegno) return;
  if (e.target.closest && e.target.closest('input, textarea, select')) return;
  if (e.key === 'Escape') { stato.disegno.abortDrawing(); fineDisegno(); }
  else if (e.key === 'Backspace') { e.preventDefault(); stato.disegno.removeLastPoint(); }
  else if (e.key === 'Enter') { e.preventDefault(); stato.disegno.finishDrawing(); }
}

// ---------- Anteprima e controllo dei citofoni vicini ----------

function lineeLonLat() {
  const proiezione = laMappa().getView().getProjection();
  return stato.linee.getFeatures()
    .map((f) => f.getGeometry().getCoordinates())
    .filter((c) => c.length >= 2)
    .map((c) => c.map((p) => ol.proj.toLonLat(p, proiezione).map((x) => Math.round(x * 1e7) / 1e7)));
}

// Dopo ogni modifica: anteprima dal database (con una piccola attesa, se si fanno più modifiche di fila)
function cambiato(attesa = 350) {
  if (!stato) return;
  clearTimeout(stato.timer);
  controllaVicini();
  stato.timer = setTimeout(anteprima, attesa);
}

async function anteprima() {
  if (!stato) return;
  const richiesta = JSON.stringify(lineeLonLat());
  stato.ultima = richiesta;
  stato.inCorso = true;
  disegnaPannello();
  const { data, error } = await db.rpc('anteprima_sottozone', { id_comune: stato.comune.id, linee: JSON.parse(richiesta) });
  if (!stato || stato.ultima !== richiesta) return;   // nel frattempo è cambiato qualcosa
  stato.inCorso = false;
  if (error) { stato.risultato = null; stato.erroreAnteprima = 'Anteprima non disponibile: riprova.'; disegnaPannello(); return; }
  stato.erroreAnteprima = null;
  stato.risultato = data.features.map((f) => f.properties);
  stato.pezzi.clear();
  stato.pezzi.addFeatures(new ol.format.GeoJSON().readFeatures(data, { featureProjection: laMappa().getView().getProjection() }));
  disegnaPannello();
}

// Citofoni del comune a meno di 8 metri da una linea
function controllaVicini() {
  const proiezione = laMappa().getView().getProjection();
  const linee = stato.linee.getFeatures().map((f) => f.getGeometry());
  const trovati = [];
  for (const c of elencoCitofoni()) {
    const punto = ol.proj.fromLonLat([c.lon, c.lat], proiezione);
    if (!stato.confine.intersectsCoordinate(punto)) continue;
    for (const l of linee) {
      const vicino = l.getClosestPoint(punto);
      const metri = ol.sphere.getDistance([c.lon, c.lat], ol.proj.toLonLat(vicino, proiezione));
      if (metri < SOGLIA_METRI) { trovati.push({ ...c, metri, punto }); break; }
    }
  }
  stato.vicini.clear();
  stato.vicini.addFeatures(trovati.map((t) => new ol.Feature(new ol.geom.Point(t.punto))));
  stato.elencoVicini = trovati;
}

// ---------- Salvataggio ----------

// Sottozone di oggi che nessun pezzo eredita: salvando verrebbero eliminate
function cheSparirebbero() {
  if (!stato?.risultato || !stato.esistenti) return [];
  const restano = new Set(stato.risultato.map((p) => p.sottozona_id).filter(Boolean));
  return stato.esistenti.filter((z) => !restano.has(z.id));
}

async function salva(pulsante) {
  if (!stato || stato.disegno) return;
  if (stato.inCorso || !stato.risultato) { messaggio('Aspetta che l\'anteprima sia pronta'); return; }
  const sparite = cheSparirebbero();
  if (sparite.length) {
    const ok = await chiediConferma(pulsante.parentElement,
      `Salvando, ${sparite.length === 1 ? 'la sottozona' : 'le sottozone'} ${sparite.map((z) => z.nome).join(', ')} ${sparite.length === 1 ? 'viene eliminata' : 'vengono eliminate'}. I punti non si perdono: passano alla sottozona in cui si trovano. Salvo lo stesso?`,
      'Sì, salva');
    if (!ok) return;
  }
  if (stato.elencoVicini?.length) {
    const ok = await chiediConferma(pulsante.parentElement,
      `${stato.elencoVicini.length === 1 ? 'Un citofono è' : `${stato.elencoVicini.length} citofoni sono`} a meno di ${SOGLIA_METRI} metri da una linea: potrebbe finire nella sottozona sbagliata. Salvo lo stesso?`,
      'Sì, salva');
    if (!ok) return;
  }
  pulsante.disabled = true;
  pulsante.textContent = 'Salvo…';
  const { data, error } = await db.rpc('salva_sottozone', { id_comune: stato.comune.id, linee: lineeLonLat() });
  if (!stato) return;
  pulsante.disabled = false;
  pulsante.textContent = 'Salva il taglio';
  if (error) { messaggio(error.message || 'Non salvato: riprova.', 7000); return; }
  messaggio(`${stato.comune.nome}: ${data.sottozone} sottozon${data.sottozone === 1 ? 'a' : 'e'} salvat${data.sottozone === 1 ? 'a' : 'e'}`, 4000);
  terminaModo();
  await Promise.all([ricaricaSottozone(), ricaricaCitofoni()]);
}

// ---------- Pannello ----------

function disegnaPannello() {
  if (!stato) return;
  const corpo = testataSemplice(`Taglio: ${stato.comune.nome}`, 'Le linee dividono il comune in sottozone');
  const computer = window.innerWidth >= 900;

  if (stato.disegno) {
    const fine = crea('button', { type: 'button', className: 'pulsante principale', textContent: 'Fine linea' });
    fine.addEventListener('click', () => stato.disegno.finishDrawing());
    const togli = crea('button', { type: 'button', className: 'pulsante', textContent: 'Togli ultimo punto' });
    togli.addEventListener('click', () => stato.disegno.removeLastPoint());
    const annulla = crea('button', { type: 'button', className: 'pulsante', textContent: 'Annulla linea' });
    annulla.addEventListener('click', () => { stato.disegno.abortDrawing(); fineDisegno(); });
    corpo.append(
      crea('div', { className: 'istruzioni' }, [
        crea('p', { textContent: computer
          ? 'Clicca sulla mappa per mettere i punti, seguendo le strade. Parti e finisci fuori dal confine del comune.'
          : 'Tocca la mappa per mettere i punti. Parti e finisci fuori dal confine del comune.' }),
        crea('p', { className: 'nota', textContent: computer
          ? 'Doppio clic o Invio: fine linea. Backspace: togli l\'ultimo punto. Esc: annulla la linea.'
          : 'Per finire tocca di nuovo l\'ultimo punto oppure "Fine linea".' }),
      ]),
      crea('div', { className: 'riga-pulsanti' }, [fine, togli, annulla]),
    );
    return;
  }

  const nuova = crea('button', { type: 'button', className: 'pulsante principale', textContent: '+ Nuova linea' });
  nuova.addEventListener('click', nuovaLinea);
  corpo.append(
    crea('div', { className: 'istruzioni' }, [
      crea('p', { textContent: 'Per dividere il comune disegna una linea che lo attraversa da un confine all\'altro (per 3 parti, due linee).' }),
      crea('p', { className: 'nota', textContent: computer
        ? 'Per correggere: trascina i punti neri della linea; trascinando un tratto aggiungi un punto; Alt + clic su un punto lo toglie.'
        : 'Per correggere trascina i punti della linea. Sul computer è più comodo.' }),
    ]),
    crea('div', { className: 'riga-pulsanti' }, [nuova]),
  );

  // Linee disegnate
  const elenco = stato.linee.getFeatures();
  if (elenco.length) {
    const ul = crea('ul', { className: 'elenco-linee' });
    elenco.forEach((f, i) => {
      const mostra = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Mostra' });
      mostra.addEventListener('click', () => laMappa().getView().fit(f.getGeometry(), { padding: computer ? [60, 500, 60, 60] : [40, 40, window.innerHeight * 0.66, 40], duration: 300 }));
      const togli = crea('button', { type: 'button', className: 'pulsante piccolo pericolo', textContent: 'Elimina' });
      togli.addEventListener('click', () => { stato.linee.removeFeature(f); disegnaPannello(); cambiato(); });
      ul.append(crea('li', {}, [crea('span', { textContent: `Linea ${i + 1} (${f.getGeometry().getCoordinates().length} punti)` }), mostra, togli]));
    });
    corpo.append(ul);
  }

  // Avviso citofoni vicini
  if (stato.elencoVicini?.length) {
    const avviso = crea('div', { className: 'avviso-taglio' }, [
      crea('strong', { textContent: `Attenzione: ${stato.elencoVicini.length === 1 ? 'un citofono è' : `${stato.elencoVicini.length} citofoni sono`} a meno di ${SOGLIA_METRI} m da una linea (cerchiati in rosso).` }),
    ]);
    for (const v of stato.elencoVicini) {
      const b = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: `${[v.via, v.civico].filter(Boolean).join(' ') || 'Citofono senza via'} · ${v.metri.toFixed(1)} m` });
      b.addEventListener('click', () => laMappa().getView().animate({ center: v.punto, zoom: Math.max(laMappa().getView().getZoom(), 19), duration: 300 }));
      avviso.append(b);
    }
    corpo.append(avviso);
  }

  // Risultato (anteprima)
  corpo.append(crea('div', { className: 'gruppo-titolo', textContent: 'Risultato' }));
  if (stato.inCorso && !stato.risultato) corpo.append(crea('p', { className: 'nota', textContent: 'Calcolo…' }));
  else if (stato.erroreAnteprima) corpo.append(crea('p', { className: 'avviso-lettura', textContent: stato.erroreAnteprima }));
  else if (stato.risultato) {
    const n = stato.risultato.length;
    corpo.append(crea('p', { textContent: n === 1
      ? 'Il comune resta intero: una sola sottozona.'
      : `Il comune viene diviso in ${n} sottozone.` }));
    const ul = crea('ul', { className: 'elenco-pezzi' });
    for (const p of stato.risultato) {
      const pallino = crea('span', { className: 'pallino' });
      pallino.style.background = COLORI[(p.n - 1) % COLORI.length];
      const chi = p.nome ? `${p.nome} (${p.assegnata || 'non assegnata'})` : 'nuova sottozona, non assegnata';
      ul.append(crea('li', {}, [
        pallino,
        crea('span', { textContent: `${p.n}. ${chi}` }),
        crea('span', { className: 'nota', textContent: ` · ${p.citofoni} citofon${p.citofoni === 1 ? 'o' : 'i'} · ${(p.area / 1e6).toLocaleString('it-IT', { maximumFractionDigits: 2 })} km²` }),
      ]));
    }
    corpo.append(ul);
    const sparite = cheSparirebbero();
    if (sparite.length) {
      corpo.append(crea('p', { className: 'avviso-taglio', textContent:
        `Attenzione: ${sparite.length === 1 ? 'la sottozona' : 'le sottozone'} ${sparite.map((z) => z.nome).join(', ')} ${sparite.length === 1 ? 'sparirebbe' : 'sparirebbero'} (nessun pezzo le occupa). Aggiungi una linea se vuoi tenerle.` }));
    }
    if (stato.risultato.some((p) => p.area < 500)) {
      corpo.append(crea('p', { className: 'avviso-lettura', textContent: 'Un pezzo è minuscolo: una linea passa troppo vicino al confine. Allungala oltre il confine.' }));
    }
    if (stato.inCorso) corpo.append(crea('p', { className: 'nota', textContent: 'Aggiorno…' }));
  }

  const salvaB = crea('button', { type: 'button', className: 'pulsante principale', textContent: 'Salva il taglio' });
  salvaB.addEventListener('click', () => salva(salvaB));
  const esci = crea('button', { type: 'button', className: 'pulsante', textContent: 'Annulla' });
  esci.addEventListener('click', () => terminaModo());
  corpo.append(
    crea('p', { className: 'nota', textContent: 'Ogni pezzo tiene il nome e il collega della sottozona che occupava di più. Nomi e colleghi si cambiano dopo, dall\'elenco.' }),
    crea('div', { className: 'riga-pulsanti' }, [salvaB, esci]),
  );
}
