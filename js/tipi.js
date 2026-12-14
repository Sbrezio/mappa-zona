// Tipi di puntino (layer): nome, nome breve (etichette e pulsante sotto il "+"), colore e campi, come nella specifica e nel prototipo.
// Le chiavi sono quelle del database (punti.tipo). L'ordine conta: è anche la direzione
// del puntino di gruppo accanto al citofono (lo stesso ordine è nel database, funzione angolo_tipo).

export const TIPI = {
  traccia:           { nome: 'Traccia', breve: 'Traccia',               plurale: 'Tracce',                colore: '#f2c200' },
  notizia:           { nome: 'Notizia', breve: 'Notizia',               plurale: 'Notizie',               colore: '#f07f13' },
  vendesi_privati:   { nome: 'Vendesi privati', breve: 'Vend. privati',       plurale: 'Vendesi privati',       colore: '#7b3fb5' },
  vendesi_agenzie:   { nome: 'Vendesi altre agenzie', breve: 'Vend. agenzie', plurale: 'Vendesi altre agenzie', colore: '#d62839' },
  affittasi_privati: { nome: 'Affittasi privati', breve: 'Affitto privati',     plurale: 'Affittasi privati',     colore: '#f49ac1' },
  informatore:       { nome: 'Informatore', breve: 'Informatore',           plurale: 'Informatori',           colore: '#1f5fbf' },
  telefono:          { nome: 'Numero di telefono', breve: 'n. tel',    plurale: 'Numeri di telefono',    colore: '#2e9e4f' },
  centro_influenza:  { nome: 'Centro di influenza', breve: 'Centro influenza',   plurale: 'Centri di influenza',   colore: '#35b6e6' },
  banca_dati:        { nome: 'Banca dati', breve: 'Banca dati',            plurale: 'Banca dati',            colore: '#8a5a2b' },
  cliente_passato:   { nome: 'Cliente passato', breve: 'Cliente passato',       plurale: 'Clienti passati',       colore: '#e0119d' },
  def:               { nome: 'Def', breve: 'Def',                   plurale: 'Def',                   colore: '#111111' },
};

export const ELENCO_TIPI = Object.keys(TIPI);

// Sui colori chiari il testo va scuro
export function testoScuro(colore) {
  return ['#ffffff', '#f2c200', '#f49ac1', '#35b6e6'].includes(colore);
}

// Direzione del puntino di gruppo (radianti, in senso orario dall'alto)
export function angoloTipo(tipo) {
  return ELENCO_TIPI.indexOf(tipo) * 2 * Math.PI / ELENCO_TIPI.length;
}

// Campi specifici di ogni tipo: [chiave, etichetta, genere].
// "info" è la colonna di testo propria del layer (con un'etichetta diversa per tipo);
// le altre chiavi stanno nel campo "campi" del database.
// Generi: testo (predefinito), area, data, scelta, link, email.
// Nome, cognome, cellulare, via, civico e comune sono in comune con il campanello (vedi scheda-punto.js);
// "Da ricontattare il", chi ha creato e quando, ultima modifica valgono per tutti i tipi.
export const CAMPI = {
  traccia: [
    ['informatore', 'Informatore'],
    ['info', 'Info utili', 'area'],
  ],
  notizia: [
    ['informatore', 'Informatore'],
    ['tipologia', 'Tipologia immobile'],
    ['prezzo', 'Prezzo o valutazione'],
    ['stato', 'Stato', 'scelta'],
    ['info', 'Info utili', 'area'],
  ],
  vendesi_privati: [
    ['tipologia', 'Tipologia immobile'],
    ['prezzo', 'Prezzo richiesto'],
    ['data_annuncio', 'Data annuncio', 'data'],
    ['link', 'Link annuncio', 'link'],
    ['info', 'Altre info', 'area'],
  ],
  vendesi_agenzie: [
    ['agenzia', 'Agenzia'],
    ['tipologia', 'Tipologia immobile'],
    ['prezzo', 'Prezzo'],
    ['data_annuncio', 'Data annuncio', 'data'],
    ['link', 'Link annuncio', 'link'],
    ['info', 'Altre info', 'area'],
  ],
  affittasi_privati: [
    ['tipologia', 'Tipologia immobile'],
    ['tipo_affitto', 'Tipo di affitto', 'scelta'],
    ['canone', 'Canone'],
    ['link', 'Link annuncio', 'link'],
    ['info', 'Altre info', 'area'],
  ],
  informatore: [
    ['attivita', 'Attività o dove trovarlo'],
    ['info', 'Altre info', 'area'],
  ],
  telefono: [
    ['info', 'Info cliente', 'area'],
  ],
  centro_influenza: [
    ['nome_attivita', 'Nome attività'],
    ['info_personali', 'Info personali', 'area'],
    ['info', 'Info utili', 'area'],
  ],
  banca_dati: [
    ['motivo', 'Motivo', 'scelta'],
    ['tipologia', 'Tipologia immobile'],
    ['prezzo_max', 'Prezzo massimo'],
    ['mq', 'Metri quadri'],
    ['zona', 'Zona cercata'],
    ['email', 'Email', 'email'],
    ['info', 'Altro', 'area'],
  ],
  cliente_passato: [
    ['data_vendita', 'Data vendita', 'data'],
    ['info', 'Informazioni personali', 'area'],
  ],
  def: [
    ['data_evento', 'Data evento', 'data'],
    ['riferimenti', 'Persone di riferimento'],
    ['fonte', 'Fonte'],
    ['info', 'Informazioni', 'area'],
  ],
};

export const SCELTE = {
  stato: ['aperta', 'incarico preso', 'venduto da noi', 'venduto da altri', 'non vende più'],
  tipo_affitto: ['breve', 'stagionale', 'annuale', 'pluriannuale'],
  motivo: ['acquisto', 'locazione'],
};

// Etichette dei dati che un puntino può portarsi dietro senza che siano campi del suo tipo:
// dati del campanello eliminato, campi di un tipo precedente dopo una trasformazione.
export const ETICHETTE_ALTRE = {
  telefono2: 'Secondo cellulare',
  subalterno: 'Subalterno',
  stato_campanello: 'Stato (dal campanello)',
  comproprietari: 'Comproprietari',
  info_notizia: 'Info utili (dalla notizia)',
  data_info: 'Data info utili',
};

export function etichettaCampo(chiave) {
  if (ETICHETTE_ALTRE[chiave]) return ETICHETTE_ALTRE[chiave];
  for (const campi of Object.values(CAMPI)) {
    const c = campi.find(([k]) => k === chiave);
    if (c) return c[1];
  }
  return chiave.replace(/_/g, ' ');
}
