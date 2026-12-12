// Sistemi di coordinate usati dai servizi esterni, registrati in OpenLayers tramite proj4js.
// La mappa lavora in EPSG:3857 (quello di OpenStreetMap); gli altri vengono convertiti al volo.

const proj4 = window.proj4;
const ol = window.ol;

export function registraProiezioni() {
  // UTM fuso 32 Nord su ETRS89: usato dal catasto dell'Agenzia delle Entrate
  proj4.defs('EPSG:25832', '+proj=utm +zone=32 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
  // UTM fuso 32 Nord su RDN2008: usato dalla foto aerea 2024 della Regione Lombardia
  proj4.defs('EPSG:7791', '+proj=utm +zone=32 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
  ol.proj.proj4.register(proj4);
}
