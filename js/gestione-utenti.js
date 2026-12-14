// Sezione "Utenti" (solo host): crea collega, cambia password, sospendi, riattiva, elimina,
// livello sui punti delle zone altrui (nascosti, lettura, modifica), contatti degli altri.
// Le operazioni sull'account (crea, password, sospendi, riattiva, elimina) passano dalla
// Edge Function "gestione-utenti", che controlla che chi chiama sia l'host.
// Livelli e nome mostrato si salvano direttamente nel profilo (le regole del database lo permettono solo all'host).

import { db } from './database.js';
import { crea, messaggio, chiediConferma, formattaData } from './aiuti.js';
import { testataGestione } from './gestione.js';
import { profilo } from './accesso.js';
import { coloreDi } from './sottozone-mappa.js';
import { ricaricaSottozone } from './sottozone-mappa.js';

const LIVELLI = [
  ['nascosti', 'Nascosti', 'non vede i punti dei colleghi'],
  ['lettura', 'Lettura', 'vede i punti dei colleghi, non li modifica'],
  ['modifica', 'Modifica', 'vede, aggiunge e modifica anche nelle zone dei colleghi'],
];

// Chiamata alla Edge Function. Restituisce { ok, errore, proposta }
async function funzione(corpo) {
  if (!navigator.onLine) return { errore: 'Senza internet non si può fare.' };
  const { data, error } = await db.functions.invoke('gestione-utenti', { body: corpo });
  if (!error) return data || { ok: true };
  try {
    const risposta = await error.context.json();
    return { errore: risposta.errore || 'Operazione non riuscita.', proposta: risposta.proposta };
  } catch {
    return { errore: 'Operazione non riuscita: il server non ha risposto.' };
  }
}

// Proposta di password: 10 caratteri senza quelli che si confondono (0/O, 1/l/I)
function proponiPassword() {
  const caratteri = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const numeri = crypto.getRandomValues(new Uint32Array(10));
  return Array.from(numeri, (n) => caratteri[n % caratteri.length]).join('');
}

// "Mario Rossi" -> "mario.r"
function proponiNomeUtente(nome) {
  const parti = nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').trim().split(/\s+/);
  if (!parti[0]) return '';
  return parti.length > 1 ? `${parti[0]}.${parti[parti.length - 1][0]}` : parti[0];
}

function campo(etichetta, input, nota) {
  return crea('label', { className: 'campo' }, [crea('span', { textContent: etichetta }), input, nota ? crea('span', { className: 'nota', textContent: nota }) : null]);
}

function selezioneLivello(valore) {
  const sel = crea('select', { className: 'scelta' });
  for (const [v, nome, spiega] of LIVELLI) sel.append(crea('option', { value: v, textContent: `${nome}: ${spiega}`, selected: v === valore }));
  return sel;
}

let cache = { profili: [], sottozone: [] };

export async function disegnaUtenti() {
  const corpo = testataGestione('Gestione', 'Colleghi e permessi');
  corpo.append(crea('p', { className: 'scheda-carico', textContent: 'Carico i colleghi…' }));
  const [p, s] = await Promise.all([
    db.from('profili').select('*').order('created_at').order('id'),
    db.from('sottozone').select('id, nome, assegnata_a, comuni(nome)').order('nome'),
  ]);
  if (p.error || s.error) {
    corpo.replaceChildren(crea('p', { className: 'avviso-lettura', textContent: 'Non riesco a leggere i colleghi dal database. Riprova.' }));
    return;
  }
  // numero di colore come sulla mappa: ordine di creazione
  cache = { profili: p.data.map((x, i) => ({ ...x, colore_n: i })), sottozone: s.data };
  // "Nuovo collega" in fondo: si usa poche volte l'anno
  corpo.replaceChildren(...elencoUtenti(), moduloNuovo());
}

// ---------- Nuovo collega ----------

function moduloNuovo() {
  const nome = crea('input', { type: 'text', autocomplete: 'off', placeholder: 'es. Mario Rossi' });
  const nomeUtente = crea('input', { type: 'text', autocomplete: 'off', placeholder: 'es. mario.r' });
  nomeUtente.setAttribute('autocapitalize', 'none');
  nomeUtente.setAttribute('spellcheck', 'false');
  const password = crea('input', { type: 'text', autocomplete: 'off', value: proponiPassword() });
  password.setAttribute('autocapitalize', 'none');
  password.setAttribute('spellcheck', 'false');
  const altra = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Proponi un\'altra' });
  altra.addEventListener('click', () => { password.value = proponiPassword(); });
  const livello = selezioneLivello('nascosti');
  const errore = crea('p', { className: 'errore-accesso', role: 'alert' });
  const crea_ = crea('button', { type: 'submit', className: 'pulsante principale', textContent: 'Crea collega' });

  let nomeUtenteToccato = false;
  nomeUtente.addEventListener('input', () => { nomeUtenteToccato = true; });
  nome.addEventListener('input', () => { if (!nomeUtenteToccato) nomeUtente.value = proponiNomeUtente(nome.value); });

  const modulo = crea('form', { className: 'modulo-gestione' }, [
    campo('Nome e cognome (come si vede nell\'app)', nome),
    campo('Nome utente (per entrare)', nomeUtente, 'Solo lettere minuscole, numeri e punto.'),
    campo('Password', password, 'Almeno 8 caratteri. Copiala e dalla al collega: dopo non si vede più.'),
    altra,
    campo('Punti delle zone dei colleghi', livello),
    errore,
    crea_,
  ]);
  modulo.addEventListener('submit', async (e) => {
    e.preventDefault();
    errore.textContent = '';
    crea_.disabled = true;
    crea_.textContent = 'Creo…';
    const r = await funzione({
      azione: 'crea', nome: nome.value.trim(), nome_utente: nomeUtente.value.trim().toLowerCase(),
      password: password.value, vede_altri: livello.value,
    });
    crea_.disabled = false;
    crea_.textContent = 'Crea collega';
    if (!r.ok) {
      errore.textContent = r.errore + (r.proposta ? ` Proposta: ${r.proposta}` : '');
      if (r.proposta) { nomeUtente.value = r.proposta; nomeUtenteToccato = true; }
      return;
    }
    messaggio(`Collega creato: ${nomeUtente.value.trim().toLowerCase()}`, 4000);
    disegnaUtenti();
  });

  return crea('details', { className: 'blocco nuovo-collega' }, [crea('summary', { textContent: '+ Nuovo collega' }), modulo]);
}

// ---------- Elenco ----------

function elencoUtenti() {
  const mio = profilo()?.id;
  const attivi = cache.profili.filter((p) => !p.eliminato);
  const eliminati = cache.profili.filter((p) => p.eliminato);
  const blocchi = attivi.map((p) => schedaUtente(p, p.id === mio));
  if (eliminati.length) {
    blocchi.push(crea('details', { className: 'blocco' }, [
      crea('summary', { textContent: `Colleghi eliminati (${eliminati.length})` }),
      crea('p', { className: 'nota', textContent: 'I loro dati e i loro aggiornamenti restano nell\'app, con il loro nome.' }),
      crea('ul', { className: 'elenco-semplice' }, eliminati.map((p) => crea('li', {
        textContent: `${p.nome_visualizzato} (${p.nome_utente}) · eliminato il ${formattaData((p.eliminato_il || '').slice(0, 10))}`,
      }))),
    ]));
  }
  return blocchi;
}

function stato(p) {
  if (p.ruolo === 'host') return ['Host', 'host'];
  return p.attivo ? ['Attivo', 'attivo'] : ['Sospeso', 'sospeso'];
}

function schedaUtente(p, sonoIo) {
  const [testoStato, classeStato] = stato(p);
  const pallino = crea('span', { className: 'pallino' });
  pallino.style.background = coloreDi(p.colore_n);
  const titolo = crea('div', { className: 'utente-testa' }, [
    p.ruolo === 'host' ? null : pallino,
    crea('strong', { textContent: p.nome_visualizzato }),
    crea('span', { className: 'nota', textContent: p.nome_utente }),
    crea('span', { className: `stato-utente ${classeStato}`, textContent: testoStato }),
  ]);
  const blocco = crea('div', { className: 'blocco utente-gestione' }, [titolo]);
  if (p.ruolo === 'host') {
    blocco.append(crea('p', { className: 'nota', textContent: sonoIo
      ? 'Sei tu: vedi e modifichi tutto. La tua password si cambia toccando il tuo nome in alto.'
      : 'Host: vede e modifica tutto.' }));
    return blocco;
  }

  // Sottozone assegnate (si cambiano nella sezione Sottozone)
  const sue = cache.sottozone.filter((s) => s.assegnata_a === p.id);
  blocco.append(crea('p', { className: 'riga-info', textContent: sue.length
    ? `Sottozone: ${sue.map((s) => s.nome).join(', ')}`
    : 'Nessuna sottozona assegnata' }));

  // Nome mostrato
  const nome = crea('input', { type: 'text', value: p.nome_visualizzato });
  nome.addEventListener('change', async () => {
    const valore = nome.value.trim();
    if (!valore) { nome.value = p.nome_visualizzato; return; }
    const { error } = await db.from('profili').update({ nome_visualizzato: valore }).eq('id', p.id);
    messaggio(error ? 'Nome non salvato' : 'Nome salvato');
    if (!error) { p.nome_visualizzato = valore; ricaricaSottozone(); }
  });

  // Livello sui punti delle zone altrui
  const livello = selezioneLivello(p.vede_altri);
  livello.addEventListener('change', async () => {
    const { error } = await db.from('profili').update({ vede_altri: livello.value }).eq('id', p.id);
    if (error) { livello.value = p.vede_altri; messaggio('Non salvato'); return; }
    p.vede_altri = livello.value;
    messaggio('Livello salvato: vale da subito');
  });

  // Contatti degli altri nel cruscotto
  const contatti = crea('input', { type: 'checkbox', checked: p.vede_contatti_altri });
  contatti.addEventListener('change', async () => {
    const { error } = await db.from('profili').update({ vede_contatti_altri: contatti.checked }).eq('id', p.id);
    if (error) { contatti.checked = p.vede_contatti_altri; messaggio('Non salvato'); return; }
    p.vede_contatti_altri = contatti.checked;
    messaggio('Salvato');
  });

  // Obiettivo dei contatti: può cambiarlo da solo? (fase 8; lo controlla anche il database)
  const obiettivo = crea('input', { type: 'checkbox', checked: p.modifica_obiettivo });
  obiettivo.addEventListener('change', async () => {
    const { error } = await db.from('profili').update({ modifica_obiettivo: obiettivo.checked }).eq('id', p.id);
    if (error) { obiettivo.checked = p.modifica_obiettivo; messaggio('Non salvato'); return; }
    p.modifica_obiettivo = obiettivo.checked;
    messaggio('Salvato');
  });

  blocco.append(
    campo('Nome mostrato', nome),
    campo('Punti delle zone dei colleghi', livello),
    crea('label', { className: 'riga-layer' }, [contatti, crea('span', { textContent: 'Vede i contatti degli altri nel cruscotto' })]),
    crea('label', { className: 'riga-layer' }, [obiettivo, crea('span', { textContent: 'Può cambiare da solo il proprio obiettivo di contatti' })]),
    azioniAccount(p),
  );
  return blocco;
}

function azioniAccount(p) {
  const riga = crea('div', { className: 'riga-pulsanti' });

  const password = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Cambia password' });
  password.addEventListener('click', () => {
    document.querySelectorAll('.cambio-password').forEach((x) => x.remove());
    const nuova = crea('input', { type: 'text', autocomplete: 'off', value: proponiPassword() });
    nuova.setAttribute('autocapitalize', 'none');
    const salva = crea('button', { type: 'button', className: 'pulsante principale piccolo', textContent: 'Salva password' });
    const annulla = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Annulla' });
    const box = crea('div', { className: 'conferma cambio-password' }, [
      campo(`Nuova password per ${p.nome_utente}`, nuova, 'Almeno 8 caratteri. Copiala e dalla al collega.'),
      crea('div', { className: 'riga-pulsanti' }, [salva, annulla]),
    ]);
    annulla.addEventListener('click', () => box.remove());
    salva.addEventListener('click', async () => {
      salva.disabled = true;
      const r = await funzione({ azione: 'password', id: p.id, password: nuova.value });
      salva.disabled = false;
      if (!r.ok) { messaggio(r.errore, 5000); return; }
      box.remove();
      messaggio('Password cambiata', 3000);
    });
    riga.after(box);
    nuova.select();
  });

  const sospendi = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: p.attivo ? 'Sospendi' : 'Riattiva' });
  sospendi.addEventListener('click', async () => {
    if (p.attivo) {
      const ok = await chiediConferma(riga, `Sospendere ${p.nome_visualizzato}? Da subito non vede e non modifica più nulla, anche se ha l'app aperta. Si può riattivare quando vuoi.`, 'Sì, sospendi');
      if (!ok) return;
    }
    sospendi.disabled = true;
    const r = await funzione({ azione: p.attivo ? 'sospendi' : 'riattiva', id: p.id });
    sospendi.disabled = false;
    if (!r.ok) { messaggio(r.errore, 5000); return; }
    messaggio(p.attivo ? 'Collega sospeso' : 'Collega riattivato', 3000);
    disegnaUtenti();
  });

  const elimina = crea('button', { type: 'button', className: 'pulsante piccolo pericolo', textContent: 'Elimina utenza' });
  elimina.addEventListener('click', async () => {
    const sue = cache.sottozone.filter((s) => s.assegnata_a === p.id).map((s) => s.nome);
    const zone = sue.length ? ` Le sue sottozone (${sue.join(', ')}) diventano "Non assegnate": le gestisci tu finché non le dai a un altro collega.` : '';
    const ok = await chiediConferma(riga,
      `Eliminare l'utenza di ${p.nome_visualizzato}? Non potrà più entrare e l'operazione non si annulla. Nessun dato viene cancellato: citofoni, campanelli, layer e aggiornamenti restano, con il suo nome.${zone}`,
      'Sì, elimina utenza');
    if (!ok) return;
    elimina.disabled = true;
    const r = await funzione({ azione: 'elimina', id: p.id });
    elimina.disabled = false;
    if (!r.ok) { messaggio(r.errore, 5000); return; }
    messaggio(`Utenza di ${p.nome_visualizzato} eliminata`, 4000);
    await ricaricaSottozone();
    disegnaUtenti();
  });

  riga.append(password, sospendi, elimina);
  return riga;
}

// Colleghi attivi (per le assegnazioni nella sezione Sottozone)
export async function colleghiAttivi() {
  const { data } = await db.from('profili').select('id, nome_visualizzato, nome_utente, ruolo, attivo, eliminato, created_at').order('created_at').order('id');
  return (data || []).map((x, i) => ({ ...x, colore_n: i })).filter((x) => !x.eliminato && x.ruolo !== 'host');
}
