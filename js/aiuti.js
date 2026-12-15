// Piccoli aiuti usati in più parti dell'app.
// Tutti i testi vanno inseriti con textContent: mai testi degli utenti come HTML.

// Crea un elemento: crea('button', { className: 'pulsante', textContent: 'Salva' }, [figli...])
export function crea(tag, proprieta = {}, figli = []) {
  const el = document.createElement(tag);
  for (const [chiave, valore] of Object.entries(proprieta)) {
    if (valore === undefined || valore === null) continue;
    if (chiave === 'dataset') Object.assign(el.dataset, valore);
    else if (chiave.startsWith('aria-') || chiave === 'role' || chiave === 'for' || chiave === 'list') el.setAttribute(chiave, valore);
    else el[chiave] = valore;
  }
  for (const f of figli) if (f !== null && f !== undefined && f !== false) el.append(f);
  return el;
}

// Data di oggi in Italia, nel formato del database (2026-12-13)
export function oggi() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
}

// 2026-12-13 -> 13/12/2026
export function formattaData(iso) {
  if (!iso) return '';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

// Nome da mostrare: "Cognome Nome", oppure "Senza nome"
export function nomePersona(o) {
  return [o.cognome, o.nome].filter((x) => x && x.trim()).join(' ') || 'Senza nome';
}

// Messaggio breve in basso al centro, sparisce da solo
let timerMessaggio;
export function messaggio(testo, durataMs = 2600) {
  const el = document.getElementById('messaggio');
  el.textContent = testo;
  el.hidden = false;
  clearTimeout(timerMessaggio);
  timerMessaggio = setTimeout(() => { el.hidden = true; }, durataMs);
}

// Riquadro di conferma inserito subito dopo l'elemento indicato.
// Restituisce una promessa: true se si conferma, false se si annulla.
export function chiediConferma(dopoElemento, testo, etichettaSi = 'Sì, elimina') {
  document.querySelectorAll('.conferma').forEach((c) => c.remove());
  return new Promise((risolvi) => {
    const si = crea('button', { type: 'button', className: 'pulsante pericolo', textContent: etichettaSi });
    const no = crea('button', { type: 'button', className: 'pulsante', textContent: 'Annulla' });
    const box = crea('div', { className: 'conferma', role: 'alertdialog' }, [
      crea('p', { textContent: testo }),
      crea('div', { className: 'riga-pulsanti' }, [si, no]),
    ]);
    si.addEventListener('click', () => { box.remove(); risolvi(true); });
    no.addEventListener('click', () => { box.remove(); risolvi(false); });
    dopoElemento.after(box);
    box.scrollIntoView({ block: 'nearest' });
  });
}

// Messaggio comprensibile per un errore del database
export function testoErrore(errore) {
  if (errore?.code === 'NON_IN_MEMORIA') return 'Senza internet: questa scheda non è stata letta prima. Si apre quando torna il campo.';
  if (!navigator.onLine) return 'Senza internet: non salvato. Riprova quando c\'è campo.';
  const m = String(errore?.message || '');
  if (errore?.code === '42501' || m.includes('row-level security')) return 'Non hai il permesso di modificare in questa zona.';
  if (m.includes('foreign key') || errore?.code === '23503') return 'Non eliminato: ci sono dati collegati. Ricarica la pagina e riprova.';
  return 'Non salvato: il database non ha risposto. Riprova.';
}

// Nomi dei colleghi eliminati: accanto ai loro aggiornamenti si scrive "ex collega".
// L'elenco arriva dal database dopo l'accesso (funzione ex_colleghi).
let exColleghi = new Set();
export function impostaExColleghi(nomi) {
  exColleghi = new Set(nomi || []);
}
export function nomeAutore(nome) {
  if (!nome) return 'utente eliminato';
  return exColleghi.has(nome) ? `${nome}, ex collega` : nome;
}
