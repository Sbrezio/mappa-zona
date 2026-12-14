// Sezione "Sottozone" (solo host): elenco dei comuni con le loro sottozone, assegnazione ai colleghi,
// nome, e taglio del comune (vedi taglio-comune.js).

import { db } from './database.js';
import { crea, messaggio } from './aiuti.js';
import { testataGestione } from './gestione.js';
import { colleghiAttivi } from './gestione-utenti.js';
import { coloreDi, ricaricaSottozone } from './sottozone-mappa.js';
import { avviaTaglio } from './taglio-comune.js';
import { laMappa } from './mappa.js';
import { ricaricaCitofoni } from './citofoni-mappa.js';

const ol = window.ol;

export async function disegnaSottozone() {
  const corpo = testataGestione('Gestione', 'Sottozone e assegnazioni');
  corpo.append(crea('p', { className: 'scheda-carico', textContent: 'Carico i comuni…' }));
  const [c, s, colleghi] = await Promise.all([
    db.from('comuni').select('id, nome').order('nome'),
    db.from('sottozone').select('id, nome, comune_id, assegnata_a').order('nome'),
    colleghiAttivi(),
  ]);
  if (c.error || s.error) {
    corpo.replaceChildren(crea('p', { className: 'avviso-lettura', textContent: 'Non riesco a leggere le sottozone dal database. Riprova.' }));
    return;
  }
  // i colleghi sospesi restano assegnabili (la sottozona torna attiva quando li riattivi)
  const colore = new Map(colleghi.map((x) => [x.id, x.colore_n]));

  corpo.replaceChildren(
    crea('p', { className: 'nota', textContent: 'Ogni punto appartiene alla sottozona in cui si trova. Le sottozone non assegnate le gestisci solo tu; nei comuni non divisi i punti li vedi solo tu.' }),
    ...c.data.map((comune) => bloccoComune(comune, s.data.filter((z) => z.comune_id === comune.id), colleghi, colore)),
  );
}

function bloccoComune(comune, zone, colleghi, colore) {
  const mostra = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Mostra' });
  mostra.addEventListener('click', () => centraComune(comune.id));
  const taglia = crea('button', { type: 'button', className: 'pulsante piccolo principale', textContent: zone.length > 1 ? 'Correggi il taglio' : 'Dividi' });
  taglia.addEventListener('click', () => avviaTaglio(comune, disegnaSottozone));

  const blocco = crea('div', { className: 'blocco comune-gestione' }, [
    crea('div', { className: 'utente-testa' }, [
      crea('strong', { textContent: comune.nome }),
      crea('span', { className: 'nota', textContent: zone.length ? `${zone.length} sottozon${zone.length === 1 ? 'a' : 'e'}` : 'non diviso' }),
    ]),
  ]);

  if (!zone.length) {
    const intero = crea('button', { type: 'button', className: 'pulsante piccolo', textContent: 'Una sola sottozona' });
    intero.title = 'Il comune intero diventa una sottozona, da assegnare a un collega';
    intero.addEventListener('click', async () => {
      intero.disabled = true;
      const { error } = await db.rpc('salva_sottozone', { id_comune: comune.id, linee: [] });
      intero.disabled = false;
      if (error) { messaggio(error.message || 'Non salvato', 5000); return; }
      messaggio(`${comune.nome}: creata una sottozona`);
      await aggiornaDopoModifica();
    });
    blocco.append(crea('div', { className: 'riga-pulsanti' }, [taglia, intero, mostra]));
    return blocco;
  }

  for (const z of zone) blocco.append(rigaSottozona(z, colleghi, colore));
  blocco.append(crea('div', { className: 'riga-pulsanti' }, [taglia, mostra]));
  return blocco;
}

function rigaSottozona(z, colleghi, colore) {
  const pallino = crea('span', { className: 'pallino' });
  const colora = () => { pallino.style.background = coloreDi(colore.get(z.assegnata_a), !!z.assegnata_a); };
  colora();

  const nome = crea('input', { type: 'text', value: z.nome, 'aria-label': 'Nome della sottozona' });
  nome.addEventListener('change', async () => {
    const valore = nome.value.trim();
    if (!valore) { nome.value = z.nome; return; }
    const { error } = await db.from('sottozone').update({ nome: valore }).eq('id', z.id);
    if (error) { nome.value = z.nome; messaggio('Nome non salvato'); return; }
    z.nome = valore;
    messaggio('Nome salvato');
    ricaricaSottozone();
  });

  const chi = crea('select', { className: 'scelta', 'aria-label': `Collega assegnato a ${z.nome}` });
  chi.append(crea('option', { value: '', textContent: 'Non assegnata (solo host)' }));
  for (const c of colleghi) {
    chi.append(crea('option', { value: c.id, textContent: c.attivo ? c.nome_visualizzato : `${c.nome_visualizzato} (sospeso)`, selected: c.id === z.assegnata_a }));
  }
  chi.addEventListener('change', async () => {
    chi.disabled = true;
    const { error } = await db.from('sottozone').update({ assegnata_a: chi.value || null }).eq('id', z.id);
    chi.disabled = false;
    if (error) { chi.value = z.assegnata_a || ''; messaggio('Assegnazione non salvata'); return; }
    z.assegnata_a = chi.value || null;
    colora();
    messaggio(z.assegnata_a ? 'Assegnata: vale da subito' : 'Ora non assegnata', 3000);
    await aggiornaDopoModifica(false);
  });

  return crea('div', { className: 'riga-sottozona' }, [pallino, nome, chi]);
}

async function aggiornaDopoModifica(ridisegna = true) {
  await Promise.all([ricaricaSottozone(), ricaricaCitofoni()]);
  if (ridisegna) disegnaSottozone();
}

async function centraComune(idComune) {
  const { data } = await db.rpc('confini_comuni');
  const f = (data?.features || []).find((x) => x.id === idComune);
  if (!f) return;
  const geom = new ol.format.GeoJSON().readGeometry(f.geometry, { featureProjection: laMappa().getView().getProjection() });
  const computer = window.innerWidth >= 900;
  laMappa().getView().fit(geom, { padding: computer ? [30, 470, 30, 30] : [30, 30, window.innerHeight * 0.66, 30], duration: 400 });
}
