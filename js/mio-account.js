// Menu del proprio account: si apre toccando il proprio nome nella barra in alto.
// Ognuno può cambiarsi la password da solo (specifica, sezione 10). Per l'host anche "Gestione".

import { db } from './database.js';
import { crea, messaggio } from './aiuti.js';
import { apriGestione } from './gestione.js';

let menu = null;

function chiudi() {
  if (menu) { menu.remove(); menu = null; }
}

function campo(etichetta, input) {
  return crea('label', { className: 'campo' }, [crea('span', { textContent: etichetta }), input]);
}

function apri(pulsante, profilo) {
  if (menu) { chiudi(); return; }
  menu = crea('div', { className: 'menu-account', role: 'dialog', 'aria-label': 'Il mio account' });

  const voci = crea('div', { className: 'menu-pulsanti' });
  if (profilo.ruolo === 'host') {
    for (const [testo, sezione] of [['Utenti', 'utenti'], ['Sottozone', 'sottozone']]) {
      const b = crea('button', { type: 'button', className: 'pulsante', textContent: testo });
      b.addEventListener('click', () => { chiudi(); apriGestione(sezione); });
      voci.append(b);
    }
  }
  const cambia = crea('button', { type: 'button', className: 'pulsante', textContent: 'Cambia la mia password' });
  cambia.addEventListener('click', () => { moduloPassword(); });
  voci.append(cambia);

  menu.append(
    crea('p', { className: 'menu-nome' }, [crea('strong', { textContent: profilo.nome_visualizzato }), crea('span', { className: 'nota', textContent: ` · ${profilo.nome_utente}` })]),
    voci,
  );
  document.body.append(menu);
  const r = pulsante.getBoundingClientRect();
  menu.style.top = `${r.bottom + 6}px`;
  // allineato al nome, ma sempre dentro lo schermo
  const larghezza = menu.offsetWidth;
  menu.style.left = `${Math.max(8, Math.min(r.right - larghezza, window.innerWidth - larghezza - 8))}px`;
}

async function moduloPassword() {
  const nuova = crea('input', { type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
  const ripeti = crea('input', { type: 'password', autocomplete: 'new-password', required: true, minLength: 8 });
  const errore = crea('p', { className: 'errore-accesso', role: 'alert' });
  const salva = crea('button', { type: 'submit', className: 'pulsante principale', textContent: 'Salva la nuova password' });
  const annulla = crea('button', { type: 'button', className: 'pulsante', textContent: 'Annulla' });
  annulla.addEventListener('click', chiudi);
  // Chi ha la verifica in due passaggi (l'host) conferma con il codice a 6 cifre dell'app dei codici
  // Il codice si controlla con Supabase prima di cambiare la password.
  const { data: fattori } = await db.auth.mfa.listFactors();
  const fattore = (fattori?.totp || []).find((x) => x.status === 'verified');
  if (!menu) return;   // menu chiuso nel frattempo
  const codice = crea('input', { type: 'text', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, pattern: '[0-9]{6}', className: 'codice' });
  const modulo = crea('form', { className: 'modulo-gestione' }, [
    campo('Nuova password (almeno 8 caratteri)', nuova),
    campo('Ripeti la nuova password', ripeti),
    fattore ? campo('Codice a 6 cifre dall\'app dei codici (Google Authenticator)', codice) : null,
    errore,
    crea('div', { className: 'riga-pulsanti' }, [salva, annulla]),
  ]);
  modulo.addEventListener('submit', async (e) => {
    e.preventDefault();
    errore.textContent = '';
    if (nuova.value.length < 8) { errore.textContent = 'Almeno 8 caratteri.'; return; }
    if (nuova.value !== ripeti.value) { errore.textContent = 'Le due password non sono uguali.'; return; }
    if (!navigator.onLine) { errore.textContent = 'Senza internet non si può cambiare.'; return; }
    if (fattore && !/^[0-9]{6}$/.test(codice.value.trim())) { errore.textContent = 'Scrivi il codice a 6 cifre.'; codice.focus(); return; }
    salva.disabled = true;
    if (fattore) {
      const { error: e2 } = await db.auth.mfa.challengeAndVerify({ factorId: fattore.id, code: codice.value.trim() });
      if (e2) {
        salva.disabled = false;
        errore.textContent = 'Codice non valido o scaduto: password non cambiata. Scrivi il codice nuovo.';
        codice.value = '';
        codice.focus();
        return;
      }
    }
    const { error } = await db.auth.updateUser({ password: nuova.value });
    salva.disabled = false;
    if (error) {
      errore.textContent = /same|different/i.test(error.message || '')
        ? 'La nuova password deve essere diversa da quella attuale.'
        : 'Password non accettata: scegline una più lunga o meno semplice.';
      return;
    }
    chiudi();
    messaggio('Password cambiata', 3000);
  });
  menu.querySelector('.menu-pulsanti').replaceWith(modulo);
  nuova.focus();
}

export function attivaMioAccount(profilo) {
  const nome = document.getElementById('utente-corrente');
  nome.addEventListener('click', () => apri(nome, profilo));
  // tocco fuori dal menu: si chiude
  document.addEventListener('pointerdown', (e) => {
    if (menu && !menu.contains(e.target) && !nome.contains(e.target)) chiudi();
  });
  if (profilo.ruolo === 'host') {
    const g = document.getElementById('pulsante-gestione');
    g.hidden = false;
    g.addEventListener('click', () => apriGestione());
  }
}
