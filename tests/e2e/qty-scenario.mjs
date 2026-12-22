// Scénario navigateur : à la caisse, taper directement la quantité (ex. : Coca × 20).
// Lancement : E2E_SCENARIO=tests/e2e/qty-scenario.mjs npm run test:e2e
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
// Stock suivi et limité à 30 pour vérifier la limite.
const [coca] = (
  await db.query(
    `update public.products set track_stock = true, stock_quantity = 30
     where name = 'Coca Fanta' and shop_id = '00000000-0000-4000-8000-000000000002' returning id, name, price::int as price`,
  )
).rows;
assert.ok(coca, 'produit Coca Fanta introuvable');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`✔ ${name}`);
  } catch (e) {
    failed++;
    console.log(`✘ ${name}\n   ${e.message.split('\n').slice(0, 4).join('\n   ')}`);
    await page.screenshot({ path: join(SHOTS, `echec-${failed}.png`) }).catch(() => {});
  }
};
const money = (n) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, '\u00a0')}\u00a0GNF`;

await step('connexion administrateur, caisse Nabele Plus 2', async () => {
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Adresse e-mail').fill('admin@massagui.test');
  await page.getByLabel('Mot de passe', { exact: true }).fill(process.env.ADMIN_PASSWORD ?? 'Admin12345678');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto(`${BASE}/pos`);
  await page.getByRole('main').getByRole('button', { name: 'Nabele Plus 2' }).click();
  await page.getByRole('button', { name: new RegExp(`Ajouter ${coca.name}`) }).first().waitFor({ timeout: 15000 });
});

const field = () => page.getByLabel(`Quantité de ${coca.name} (tapez le nombre)`);
await step('taper 20 : le panier passe à 20 Coca', async () => {
  await page.getByRole('button', { name: new RegExp(`Ajouter ${coca.name}`) }).first().click();
  await field().click();
  await page.keyboard.type('20');
  assert.equal(await field().inputValue(), '20');
  await page.getByRole('complementary', { name: 'Panier' }).getByText(money(coca.price * 20)).first().waitFor();
  await page.screenshot({ path: join(SHOTS, 'qty-20.png') });
  await page.keyboard.press('Enter');
});

await step('effacer le champ ne retire pas l’article', async () => {
  await field().click(); // le champ sélectionne tout à la prise de focus
  await page.keyboard.press('Backspace');
  assert.equal(await field().inputValue(), '');
  await page.keyboard.type('5');
  assert.equal(await field().inputValue(), '5');
  await page.keyboard.press('Enter');
});

await step('taper 50 avec 30 en stock : limité à 30', async () => {
  await field().click();
  await page.keyboard.type('50');
  assert.equal(await field().inputValue(), '30');
  await page.keyboard.press('Enter');
});

await step('taper 0 puis Entrée : l’article est retiré', async () => {
  await field().click();
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');
  await field().waitFor({ state: 'detached' });
});

await step('vente avec 12 tapé au clavier', async () => {
  await page.getByRole('button', { name: new RegExp(`Ajouter ${coca.name}`) }).first().click();
  await field().click();
  await page.keyboard.type('12');
  const cart = page.getByRole('complementary', { name: 'Panier' });
  await cart.getByRole('button', { name: /Encaisser/ }).click();
  await page.getByRole('dialog', { name: 'Vente enregistrée' }).waitFor();
  const [r] = (
    await db.query(`select si.quantity from public.sale_items si join public.sales s on s.id = si.sale_id where si.product_id = $1 order by s.created_at desc limit 1`, [coca.id])
  ).rows;
  assert.equal(Number(r.quantity), 12);
});

await step('piscine sur le même reçu : 15 × journée + 13 × nuit + 2 Coca', async () => {
  await page.getByRole('button', { name: /Nouvelle vente/ }).click();
  const add = async (name, q) => {
    await page.getByRole('button', { name: new RegExp(`Ajouter ${name}`) }).first().click();
    const f = page.getByLabel(`Quantité de ${name} (tapez le nombre)`);
    await f.click();
    await page.keyboard.type(String(q));
    await page.keyboard.press('Enter');
  };
  await add('Piscine journée', 15);
  await add('Piscine nuit', 13);
  await add(coca.name, 2);
  const cart = page.getByRole('complementary', { name: 'Panier' });
  const total = 15 * 50000 + 13 * 70000 + 2 * coca.price;
  await cart.getByText(money(total)).first().waitFor();
  await page.screenshot({ path: join(SHOTS, 'piscine-recu.png') });
  await cart.getByRole('button', { name: /Encaisser/ }).click();
  await page.getByRole('dialog', { name: 'Vente enregistrée' }).waitFor();
  await page.screenshot({ path: join(SHOTS, 'piscine-recu-ok.png') });
  const rows = (
    await db.query(
      `select p.name, si.quantity::int as q, si.unit_price::int as price, s.total_amount::int as total
         from public.sale_items si join public.sales s on s.id = si.sale_id join public.products p on p.id = si.product_id
        where s.id = (select id from public.sales order by created_at desc limit 1) order by p.name`,
    )
  ).rows;
  assert.deepEqual(
    rows.map((r) => `${r.q} × ${r.name} ${r.price}`),
    [`2 × ${coca.name} ${coca.price}`, '15 × Piscine journée 50000', '13 × Piscine nuit 70000'],
  );
  assert.equal(rows[0].total, total);
});

await step('QR du reçu : tous les noms affichés, total lisible sur téléphone', async () => {
  const [last] = (await db.query(`select id from public.sales order by created_at desc limit 1`)).rows;
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await phone.goto(`${BASE}/r/${last.id}`);
  const main = phone.getByRole('main');
  for (const n of [coca.name, 'Piscine journée', 'Piscine nuit']) await main.getByText(n, { exact: true }).first().waitFor();
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, 'la page déborde');
  const clipped = await phone.evaluate(() => [...document.querySelectorAll('p')].some((p) => p.scrollWidth > p.clientWidth + 1));
  assert.equal(clipped, false, 'un texte est coupé');
  await phone.screenshot({ path: join(SHOTS, 'qr-recu-app.png'), fullPage: true });
  await phone.close();
});

await step('modification : piscine ajoutée, reçu regroupé (boissons / piscine)', async () => {
  const [last] = (await db.query(`select id, receipt_number from public.sales order by created_at desc limit 1`)).rows;
  await page.goto(`${BASE}/admin/sales/${last.id}`);
  await page.getByRole('button', { name: 'Modifier la vente' }).click();
  const dlg = page.getByRole('dialog');
  // bouton direct « Piscine » de la fenêtre de modification
  await dlg.getByRole('group', { name: 'Ajouter la piscine' }).getByRole('button', { name: 'Ajouter une entrée Piscine nuit' }).click();
  const [{ n }] = (await db.query(`select count(*)::int as n from public.products where name in ('Piscine journée', 'Piscine nuit') and not is_archived`)).rows;
  assert.equal(n, 4, 'piscine dans les deux boutiques');
  await dlg.getByLabel('Motif de la modification').fill('Une entrée de nuit en plus');
  await dlg.getByRole('button', { name: 'Enregistrer la modification' }).click();
  await page.getByRole('heading', { name: `Vente ${last.receipt_number}-M1` }).waitFor();
  const [m1] = (await db.query(`select id, total_amount::int as total from public.sales where receipt_number = $1`, [`${last.receipt_number}-M1`])).rows;
  assert.equal(m1.total, 15 * 50000 + 14 * 70000 + 2 * coca.price);
  await page.goto(`${BASE}/receipts/${m1.id}`);
  const r = page.locator('#receipt');
  await r.getByText('Sous-total Piscine').waitFor();
  await r.getByText('Sous-total Boissons').waitFor();
  const text = await r.innerText();
  assert.ok(text.indexOf('BOISSONS') < text.indexOf('PISCINE'), 'boissons avant piscine');
  assert.ok(text.includes(new Intl.NumberFormat('fr-FR').format(15 * 50000 + 14 * 70000).replace(/\s/g, '\u202f')) || /1[\s\u202f\u00a0]730[\s\u202f\u00a0]000/.test(text), 'sous-total piscine 1 730 000');
  await r.screenshot({ path: join(SHOTS, 'recu-groupe.png') });
});

assert.deepEqual(errors, []);
await browser.close();
await db.end();
process.exit(failed ? 1 : 0);
