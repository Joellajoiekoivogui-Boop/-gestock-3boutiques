// Scénario navigateur : chambres (ajout, arrivée, départ + facture) et yaourt.
// Lancement : E2E_SCENARIO=tests/e2e/rooms-scenario.mjs npm run test:e2e
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import pg from 'pg';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3100';
const SHOTS = process.env.E2E_SCREENSHOTS ?? 'e2e-screenshots';
mkdirSync(SHOTS, { recursive: true });
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
await db.connect();

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
let failed = 0;
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`✔ ${name}`);
  } catch (e) {
    failed++;
    console.log(`✘ ${name}\n   ${e.message.split('\n').slice(0, 4).join('\n   ')}`);
    await page.screenshot({ path: join(SHOTS, `echec-chambres-${failed}.png`) }).catch(() => {});
  }
};
const dlg = () => page.getByRole('dialog');

await step('yaourt à 20 000 dans les deux boutiques, article Chambre (nuit)', async () => {
  const y = (await db.query(`select p.shop_id, p.price::int as price, c.name as cat from public.products p join public.categories c on c.id = p.category_id where p.name = 'Yaourt'`)).rows;
  assert.equal(y.length, 2);
  assert.ok(y.every((r) => r.price === 20000 && r.cat === 'Lait et jus'));
  const [ch] = (await db.query(`select price::int as price from public.products where name = 'Chambre (nuit)'`)).rows;
  assert.equal(ch.price, 250000);
});

await step('connexion administrateur, page Chambres vide', async () => {
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Adresse e-mail').fill('admin@massagui.test');
  await page.getByLabel('Mot de passe', { exact: true }).fill(process.env.ADMIN_PASSWORD ?? 'Admin12345678');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto(`${BASE}/pos/chambres`);
  await page.waitForLoadState('networkidle');
  await page.getByText('Aucune chambre pour l’instant.').waitFor();
});

await step('ajouter les chambres 101 et 102, renommer 102 en Suite', async () => {
  for (const n of ['101', '102']) {
    await page.getByLabel('Numéro ou nom').fill(n);
    await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await page.getByRole('heading', { name: `Chambre ${n}` }).waitFor();
  }
  await page.getByRole('button', { name: 'Renommer la chambre 102' }).click();
  await dlg().getByLabel('Nouveau nom').fill('Suite');
  await dlg().getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByRole('heading', { name: 'Chambre Suite' }).waitFor();
});

await step('arrivée : Fatou Bah, chambre 101, 2 nuits', async () => {
  await page.getByRole('button', { name: 'Arrivée d’un client dans la chambre 101' }).click();
  await dlg().getByLabel('Nom du client').fill('Fatou Bah');
  await dlg().getByLabel('Téléphone (facultatif)').fill('620 00 00 00');
  await dlg().getByLabel('Nuits prévues').fill('2');
  await dlg().getByText('500 000').first().waitFor();
  await dlg().getByRole('button', { name: 'Enregistrer l’arrivée' }).click();
  await page.getByText('Fatou Bah').first().waitFor();
  await page.getByText('Occupée', { exact: true }).waitFor();
  await page.screenshot({ path: join(SHOTS, 'chambres-occupee.png') });
  // une seule personne par chambre (la base refuse une deuxième arrivée)
  const [room] = (await db.query(`select id from public.rooms where name = '101'`)).rows;
  const again = await db.query(`select count(*)::int as n from public.room_stays where room_id = $1 and status = 'occupied'`, [room.id]);
  assert.equal(again.rows[0].n, 1);
});

await step('départ : 3 nuits facturées, facture dans les ventes, chambre libre', async () => {
  await page.getByRole('button', { name: 'Départ du client de la chambre 101' }).click();
  await dlg().getByLabel('Nuits à facturer').fill('3');
  await dlg().getByText('750 000').first().waitFor();
  await dlg().getByRole('button', { name: 'Encaisser et imprimer la facture' }).click();
  await page.waitForURL(/\/receipts\//, { timeout: 20000 });
  const r = page.locator('#receipt');
  await r.getByText('Chambre (nuit)').waitFor();
  await page.screenshot({ path: join(SHOTS, 'chambres-facture.png') });
  const [sale] = (
    await db.query(
      `select s.total_amount::int as total, s.note, si.quantity::int as q, si.product_name from public.room_stays st join public.sales s on s.id = st.sale_id join public.sale_items si on si.sale_id = s.id where st.status = 'checked_out'`,
    )
  ).rows;
  assert.equal(sale.total, 750000);
  assert.equal(sale.q, 3);
  assert.equal(sale.product_name, 'Chambre (nuit)');
  assert.match(sale.note, /Chambre 101 — Fatou Bah/);
  await page.goto(`${BASE}/pos/chambres`);
  await page.getByText('Derniers départs').waitFor();
  const free = await page.getByText('Libre', { exact: true }).count();
  assert.equal(free, 2);
});

await step('facture avec chambre + yaourt : groupes Boissons et Chambres', async () => {
  // Modifier la facture du séjour : ajouter un yaourt
  const [st] = (await db.query(`select sale_id from public.room_stays where status = 'checked_out'`)).rows;
  await page.goto(`${BASE}/admin/sales/${st.sale_id}`);
  await page.getByRole('button', { name: 'Modifier la vente' }).click();
  await dlg().getByLabel('Rechercher un article à ajouter').fill('Yaourt');
  await dlg().getByRole('button', { name: /^Yaourt/ }).first().click();
  await dlg().getByLabel('Motif de la modification').fill('Un yaourt pris au restaurant');
  await dlg().getByRole('button', { name: 'Enregistrer la modification' }).click();
  await page.getByRole('heading', { name: /-M1$/ }).waitFor();
  const [m1] = (await db.query(`select id, total_amount::int as total from public.sales where receipt_number like '%-M1'`)).rows;
  assert.equal(m1.total, 770000);
  await page.goto(`${BASE}/receipts/${m1.id}`);
  await page.locator('#receipt').getByText('Sous-total Chambres').waitFor();
  await page.locator('#receipt').getByText('Sous-total Boissons').waitFor();
  await page.locator('#receipt').screenshot({ path: join(SHOTS, 'chambres-facture-groupes.png') });
});

await step('chambre avec accès piscine : 2 nuits à 350 000', async () => {
  await page.goto(`${BASE}/pos/chambres`);
  await page.getByRole('button', { name: 'Arrivée d’un client dans la chambre Suite' }).click();
  await dlg().getByLabel('Nom du client').fill('Moussa Camara');
  await dlg().getByRole('radio', { name: /Chambre avec accès piscine/ }).check();
  await dlg().getByLabel('Nuits prévues').fill('2');
  await dlg().getByText('700 000').first().waitFor();
  await dlg().getByRole('button', { name: 'Enregistrer l’arrivée' }).click();
  await page.getByText('Chambre avec accès piscine (nuit) · 350 000').first().waitFor();
  await page.getByRole('button', { name: 'Départ du client de la chambre Suite' }).click();
  assert.ok(await dlg().getByRole('radio', { name: /Chambre avec accès piscine/ }).isChecked());
  await dlg().getByLabel('Nuits à facturer').fill('2');
  await dlg().getByText('700 000').first().waitFor();
  await page.screenshot({ path: join(SHOTS, 'chambres-piscine-depart.png') });
  await dlg().getByRole('button', { name: 'Encaisser et imprimer la facture' }).click();
  await page.waitForURL(/\/receipts\//, { timeout: 20000 });
  await page.locator('#receipt').getByText('Chambre avec accès piscine (nuit)').waitFor();
  const [sale] = (
    await db.query(
      `select s.total_amount::int as total, si.product_name, si.quantity::int as q from public.room_stays st join public.sales s on s.id = st.sale_id join public.sale_items si on si.sale_id = s.id where st.guest_name = 'Moussa Camara'`,
    )
  ).rows;
  assert.deepEqual(sale, { total: 700000, product_name: 'Chambre avec accès piscine (nuit)', q: 2 });
});

await step('annulation d’une arrivée par l’administrateur', async () => {
  await page.goto(`${BASE}/pos/chambres`);
  await page.getByRole('button', { name: 'Arrivée d’un client dans la chambre Suite' }).click();
  await dlg().getByLabel('Nom du client').fill('Erreur de saisie');
  await dlg().getByRole('button', { name: 'Enregistrer l’arrivée' }).click();
  await page.getByRole('button', { name: 'Annuler l’arrivée de la chambre Suite' }).click();
  await dlg().getByLabel('Motif').fill('Mauvaise chambre');
  await dlg().getByRole('button', { name: 'Annuler l’arrivée' }).click();
  await page.getByText('Arrivée annulée : Mauvaise chambre').waitFor();
});

assert.deepEqual(errors, []);
await browser.close();
await db.end();
process.exit(failed ? 1 : 0);
