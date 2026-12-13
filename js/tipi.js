// Tipi di puntino (layer): nome e colore, come nella specifica e nel prototipo.
// Le chiavi sono quelle del database (punti.tipo).

export const TIPI = {
  traccia:           { nome: 'Traccia',               colore: '#f2c200' },
  notizia:           { nome: 'Notizia',               colore: '#f07f13' },
  vendesi_privati:   { nome: 'Vendesi privati',       colore: '#7b3fb5' },
  vendesi_agenzie:   { nome: 'Vendesi altre agenzie', colore: '#d62839' },
  affittasi_privati: { nome: 'Affittasi privati',     colore: '#f49ac1' },
  informatore:       { nome: 'Informatore',           colore: '#1f5fbf' },
  telefono:          { nome: 'Numero di telefono',    colore: '#2e9e4f' },
  centro_influenza:  { nome: 'Centro di influenza',   colore: '#35b6e6' },
  banca_dati:        { nome: 'Banca dati',            colore: '#8a5a2b' },
  cliente_passato:   { nome: 'Cliente passato',       colore: '#e0119d' },
  def:               { nome: 'Def',                   colore: '#111111' },
};

// Sui colori chiari il testo va scuro
export function testoScuro(colore) {
  return ['#ffffff', '#f2c200', '#f49ac1', '#35b6e6'].includes(colore);
}
