// Stampa in PDF ed esportazione Excel dell'Elenco, con le colonne scelte e le righe filtrate.
// PDF: si usa la stampa del browser ("Salva come PDF"), con una pagina preparata apposta
// (nessuna libreria, funziona anche senza internet).
// Excel: un vero file .xlsx creato da js/excel.js.
// Tutti i testi con textContent: nessun testo degli utenti inserito come HTML.

import { crea, oggi, formattaData } from './aiuti.js';
import { testoCella } from './elenco-colonne.js';
import { scaricaExcel } from './excel.js';

// Pagina di stampa: titolo, filtri usati, tabella
export function stampaPdf({ titolo, descrizione, colonne, righe }) {
  document.getElementById('area-stampa')?.remove();
  const tabella = crea('table', { className: 'tabella-stampa' }, [
    crea('thead', {}, [crea('tr', {}, colonne.map((c) => crea('th', { textContent: c.nome })))]),
    crea('tbody', {}, righe.map((r) => crea('tr', {}, colonne.map((c) => crea('td', { textContent: testoCella(r.v[c.k], c.tipo) }))))),
  ]);
  const area = crea('div', { id: 'area-stampa', className: 'area-stampa' }, [
    crea('h1', { textContent: titolo }),
    crea('p', { textContent: `${descrizione} · ${righe.length} righe · stampato il ${formattaData(oggi())}` }),
    tabella,
  ]);
  document.body.append(area);
  document.body.classList.add('stampa-elenco');
  const pulisci = () => {
    document.body.classList.remove('stampa-elenco');
    area.remove();
    window.removeEventListener('afterprint', pulisci);
  };
  window.addEventListener('afterprint', pulisci);
  // un attimo di tempo per disegnare la pagina prima di aprire la stampa
  setTimeout(() => window.print(), 50);
}

export function esportaExcel({ cosa, nomeFoglio, colonne, righe }) {
  const intestazioni = colonne.map((c) => c.nome);
  const valori = righe.map((r) => colonne.map((c) => r.v[c.k] ?? ''));
  const tipi = colonne.map((c) => c.tipo);
  scaricaExcel(`elenco-${cosa.replace(/_/g, '-')}-${oggi()}.xlsx`, nomeFoglio, intestazioni, valori, tipi);
}
