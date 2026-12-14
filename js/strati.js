// Strati (layer) della mappa: sfondi e strati sovrapponibili.
// Indirizzi dei servizi verificati in fase 2 (dicembre 2026).

const ol = window.ol;

// Il catasto si vede solo da vicino (il servizio disegna le particelle da scala 1:5.000).
// Risoluzione della mappa oltre la quale lo strato non si disegna (metri per pixel in EPSG:3857).
export const RISOLUZIONE_MAX_CATASTO = 2.0;

// ---------- Sfondi ----------

// Foto aerea 2024 della Regione Lombardia (servizio WMTS, coordinate EPSG:7791)
function fotoLombardia2024() {
  const origine = [-5120900.0, 9998100.0];
  const risoluzioni = [];
  const livelli = [];
  // fino al livello 20 (circa 15 cm per pixel): oltre, il servizio ha dei buchi
  // e la foto non ha più dettaglio; OpenLayers ingrandisce l'ultimo livello.
  for (let z = 0; z <= 20; z++) {
    risoluzioni.push(156543.03392804097 / 2 ** z);
    livelli.push(String(z));
  }
  return new ol.layer.Tile({
    source: new ol.source.WMTS({
      url: 'https://www.cartografia.servizirl.it/arcgis5/rest/services/BaseMap/Ortofoto2024/ImageServer/WMTS/tile/1.0.0/BaseMap_Ortofoto2024/{Style}/{TileMatrixSet}/{TileMatrix}/{TileRow}/{TileCol}.png',
      requestEncoding: 'REST',
      layer: 'BaseMap_Ortofoto2024',
      style: 'default',
      matrixSet: 'default028mm',
      format: 'image/png',
      projection: 'EPSG:7791',
      crossOrigin: 'anonymous',
      tileLoadFunction: caricaTassello,
      tileGrid: new ol.tilegrid.WMTS({
        origin: origine,
        resolutions: risoluzioni,
        matrixIds: livelli,
        // area coperta dal servizio (Lombardia), per non chiedere immagini inutili
        extent: [457329.9, 4946679.9, 693849.9, 5167040.1],
      }),
      attributions: 'Foto aerea AGEA 2024 © Regione Lombardia',
    }),
  });
}

// Caricamento di un tassello della foto della Regione, con un secondo tentativo.
// Il servizio autorizza ogni immagine solo per l'indirizzo che l'ha chiesta. Se il browser ha in memoria
// la stessa immagine chiesta da un altro indirizzo (il sito pubblicato e la prova in locale, o due prove
// in locale), la rifiuta e resta un riquadro grigio. In quel caso la si richiede scavalcando la memoria.
function caricaTassello(tassello, indirizzo) {
  const immagine = tassello.getImage();
  const mostra = (risposta) => {
    if (!risposta.ok) throw new Error(`HTTP ${risposta.status}`);
    return risposta.blob().then((dati) => {
      const locale = URL.createObjectURL(dati);
      immagine.addEventListener('load', () => URL.revokeObjectURL(locale), { once: true });
      immagine.src = locale;
    });
  };
  fetch(indirizzo, { mode: 'cors' })
    .then(mostra)
    .catch(() => fetch(indirizzo, { mode: 'cors', cache: 'reload' }).then(mostra))
    .catch(() => { immagine.src = indirizzo; });   // ultimo tentativo normale: se fallisce, il tassello resta vuoto
}

// Foto aerea 2021 della Regione Lombardia (già nel sistema della mappa, EPSG:3857).
// Il servizio a tasselli arriva solo al livello 17: più da vicino si chiede
// un'immagine intera al servizio della Regione, che resta nitida.
function fotoLombardia2021() {
  const attribuzione = 'Foto aerea AGEA 2021 © Regione Lombardia';
  return new ol.layer.Group({
    layers: [
      new ol.layer.Tile({
        maxZoom: 17.5,
        source: new ol.source.XYZ({
          url: 'https://www.cartografia.servizirl.it/arcgis5/rest/services/BaseMap/Ortofoto2021/ImageServer/WMTS/tile/1.0.0/BaseMap_Ortofoto2021/default/GoogleMapsCompatible/{z}/{y}/{x}.png',
          maxZoom: 17,
          crossOrigin: 'anonymous',
          tileLoadFunction: caricaTassello,
          attributions: attribuzione,
        }),
      }),
      new ol.layer.Image({
        minZoom: 17.5,
        source: new ol.source.ImageArcGISRest({
          url: 'https://www.cartografia.servizirl.it/arcgis5/rest/services/BaseMap/Ortofoto2021/ImageServer',
          params: { FORMAT: 'jpg' },
          ratio: 1.2,
          crossOrigin: 'anonymous',
          attributions: attribuzione,
        }),
      }),
    ],
  });
}

// Mappa stradale OpenStreetMap
function mappaStradale() {
  return new ol.layer.Tile({
    source: new ol.source.OSM({
      attributions: '© i contributori di <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }),
  });
}

export const SFONDI = [
  { id: 'foto2024', nome: 'Foto aerea 2024', crea: fotoLombardia2024, foto: true },
  { id: 'foto2021', nome: 'Foto aerea 2021', crea: fotoLombardia2021, foto: true },
  { id: 'stradale', nome: 'Mappa stradale', crea: mappaStradale, foto: false },
];

// ---------- Catasto ----------

// Stile personalizzato: solo i bordi delle particelle, senza lo sfondo beige del servizio,
// così sotto si vede la foto. Il colore cambia in base allo sfondo.
function stileCatasto(colore) {
  return '<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">'
    + '<NamedLayer><Name>CP.CadastralParcel</Name><UserStyle><FeatureTypeStyle><Rule><LineSymbolizer><Stroke>'
    + `<CssParameter name="stroke">${colore}</CssParameter><CssParameter name="stroke-width">1.4</CssParameter>`
    + '</Stroke></LineSymbolizer></Rule></FeatureTypeStyle></UserStyle></NamedLayer></StyledLayerDescriptor>';
}
const COLORE_CATASTO_FOTO = '#ffe100';
const COLORE_CATASTO_STRADALE = '#b3261e';

export function creaCatasto() {
  return new ol.layer.Image({
    maxResolution: RISOLUZIONE_MAX_CATASTO,
    source: new ol.source.ImageWMS({
      url: 'https://wms.cartografia.agenziaentrate.gov.it/inspire/wms/ows01.php',
      // particelle (bordi) + numeri di particella (il servizio li disegna da 1:2.000)
      params: {
        LAYERS: 'CP.CadastralParcel,codice_plla',
        FORMAT: 'image/png',
        TRANSPARENT: true,
        VERSION: '1.3.0',
        SLD_BODY: stileCatasto(COLORE_CATASTO_FOTO),
      },
      projection: 'EPSG:25832',
      ratio: 1.2,
      attributions: 'Catasto © Agenzia delle Entrate (CC BY 4.0)',
    }),
  });
}

export function coloraCatasto(strato, sfondoFoto) {
  strato.getSource().updateParams({
    SLD_BODY: stileCatasto(sfondoFoto ? COLORE_CATASTO_FOTO : COLORE_CATASTO_STRADALE),
  });
}

// ---------- Confini dei comuni ----------
// I confini arrivano dal database dopo l'accesso (vedi caricaConfini in mappa.js).

export function creaConfini() {
  const aloneBianco = new ol.style.Stroke({ color: 'rgba(255,255,255,0.9)', width: 4 });
  const nomeComune = (nome) => new ol.style.Text({
    text: nome,
    font: '600 14px system-ui, sans-serif',
    fill: new ol.style.Fill({ color: '#17201b' }),
    stroke: aloneBianco,
    overflow: true,
  });
  const lineaChiara = new ol.style.Style({ stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,0.85)', width: 5 }) });
  const lineaScura = new ol.style.Stroke({ color: '#6b2fa0', width: 2.2, lineDash: [10, 6] });

  return new ol.layer.Vector({
    source: new ol.source.Vector({
      attributions: 'Confini dei comuni © ISTAT',
    }),
    style: (elemento, risoluzione) => {
      const stili = [lineaChiara, new ol.style.Style({ stroke: lineaScura })];
      // il nome del comune solo a ingrandimento medio, per non coprire la mappa
      if (risoluzione < 40 && risoluzione > 1.5) {
        stili.push(new ol.style.Style({ text: nomeComune(elemento.get('nome')) }));
      }
      return stili;
    },
  });
}
