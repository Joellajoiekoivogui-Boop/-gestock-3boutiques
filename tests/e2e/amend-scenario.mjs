// Scénario navigateur : modifier une vente encaissée, télécharger les ventes
// en PDF, ré-importer ce PDF, y modifier une vente et en ajouter une.
// Lancement : E2E_SCENARIO=tests/e2e/amend-scenario.mjs npm run test:e2e
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import pg from 'pg';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3100';
const SHOTS = process.env.E2E_SCREENSHOTS ?? 'e2e-screenshots';
const SHOP2 = '00000000-0000-4000-8000-000000000002';
mkdirSync(SHOTS, { recursive: true });

const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
await db.connect();
const q = async (text, params = []) => (await db.query(text, params)).rows;

const [admin] = await q(`select id from public.profiles where role = 'admin' limit 1`);
const drinks = await q(
  `select id, name, price::int as price from public.products where shop_id = $1 and is_available and not is_archived
   and name in ('Coca Fanta', 'Heineken') order by name`,
  [SHOP2],
);
const by = (n) => drinks.find((d) => d.name === n) ?? assert.fail(`produit manquant : ${n} (trouvés : ${drinks.map((d) => d.name)})`);
const coca = by('Coca Fanta');
const heineken = by('Heineken');

// Vente de départ : 3 Coca, faite par l'administrateur dans Nabele Plus 2.
const sale = await (async () => {
  await db.query('begin');
  await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: admin.id, role: 'authenticated' })]);
  await db.query('set local role authenticated');
  const [{ r }] = await q(`select public.create_sale($1::jsonb, 'cash', $2::uuid, 0, null, null, null, null, $3::uuid) as r`, [
    JSON.stringify([{ product_id: coca.id, quantity: 3 }]),
    randomUUID(),
    SHOP2,
  ]);
  await db.query('commit');
  return r;
})();

function readPdfData(file) {
  const text = readFileSync(file).toString('latin1');
  const b64 = [...text.matchAll(/%MG-VENTES-1:(\S+)/g)].map((m) => m[1]).join('');
  return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
}

const steps = [];
async function step(name, fn) {
  process.stdout.write(`• ${name} … `);
  await fn();
  steps.push(name);
  process.stdout.write('ok\n');
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'fr-FR', acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = (name) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
const dialog = () => page.getByRole('dialog');
const toast = (text) => page.locator('[data-sonner-toast]').filter({ hasText: text }).first();

try {
  await step('connexion administrateur', async () => {
    await page.goto(`${BASE}/login`);
    await page.getByLabel('Adresse e-mail').fill('admin@massagui.test');
    await page.getByLabel('Mot de passe', { exact: true }).fill(process.env.ADMIN_PASSWORD ?? 'Admin12345678');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  });

  let m1;
  await step('modifier une vente encaissée (quantité, article ajouté, paiement, motif)', async () => {
    await page.goto(`${BASE}/admin/sales/${sale.sale_id}`);
    await page.getByRole('button', { name: 'Modifier la vente' }).click();
    await dialog().getByRole('button', { name: `Retirer 1 ${coca.name}` }).click();
    await dialog().getByLabel('Rechercher un article à ajouter').fill('Heine');
    await dialog().getByRole('button', { name: new RegExp(heineken.name) }).click();
    await dialog().getByLabel('Mode de paiement').selectOption('orange_money');
    await shot('m1-editeur');
    await dialog().getByRole('button', { name: 'Enregistrer la modification' }).click();
    await dialog().getByText('Indiquez le motif').waitFor();
    await dialog().getByLabel('Motif de la modification').fill('Le client a pris 2 Coca et 1 Heineken');
    await dialog().getByRole('button', { name: 'Enregistrer la modification' }).click();
    await page.waitForURL((u) => u.pathname !== `/admin/sales/${sale.sale_id}` && u.pathname.startsWith('/admin/sales/'));
    await page.getByRole('heading', { name: `Vente ${sale.receipt_number}-M1` }).waitFor();
    await page.getByText('Remplace la vente').waitFor();
    await shot('m2-vente-corrigee');
    [m1] = await q(`select * from public.sales where receipt_number = $1`, [`${sale.receipt_number}-M1`]);
    assert.equal(Number(m1.total_amount), 2 * coca.price + heineken.price);
    assert.equal(m1.payment_method, 'orange_money');
    const [old] = await q(`select sale_status from public.sales where id = $1`, [sale.sale_id]);
    assert.equal(old.sale_status, 'cancelled');
    await page.getByRole('link', { name: sale.receipt_number, exact: true }).click();
    await page.getByText('Remplacée par la vente').waitFor();
  });

  const pdf1 = join(SHOTS, 'ventes.pdf');
  await step('télécharger la liste des ventes en PDF', async () => {
    await page.goto(`${BASE}/admin/sales`);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Télécharger en PDF' }).click()]);
    await dl.saveAs(pdf1);
    assert.equal(readFileSync(pdf1).subarray(0, 5).toString(), '%PDF-');
    const data = readPdfData(pdf1);
    const receipts = data.sales.map((s) => s.receipt);
    assert.ok(receipts.includes(`${sale.receipt_number}-M1`) && receipts.includes(sale.receipt_number), receipts.join(', '));
    await shot('m3-historique');
  });

  let added;
  await step('importer le PDF, modifier une vente et en ajouter une', async () => {
    await page.goto(`${BASE}/admin/sales/import`);
    await page.waitForLoadState('networkidle'); // page prête (sinon le fichier choisi trop tôt est ignoré)
    await page.locator('input[type=file]').setInputFiles(pdf1);
    await page.getByRole('link', { name: `${sale.receipt_number}-M1` }).waitFor();
    await shot('m4-import');
    const row = page.locator('li').filter({ has: page.getByRole('link', { name: `${sale.receipt_number}-M1`, exact: true }) });
    await row.getByRole('button', { name: 'Modifier' }).click();
    await dialog().getByRole('button', { name: `Ajouter 1 ${heineken.name}` }).click();
    await dialog().getByLabel('Motif de la modification').fill('Une Heineken en plus');
    await dialog().getByRole('button', { name: 'Enregistrer la modification' }).click();
    await toast(`${sale.receipt_number}-M2`).waitFor();

    await page.getByRole('button', { name: 'Ajouter une vente' }).click();
    await dialog().getByLabel('Boutique').selectOption(SHOP2);
    await dialog().getByLabel('Rechercher un article à ajouter').fill('Coca');
    await dialog().getByRole('button', { name: new RegExp(coca.name) }).first().click();
    await dialog().getByRole('button', { name: 'Enregistrer la vente' }).click();
    await toast('ajoutée').waitFor();
    await shot('m5-import-apres');
    [added] = await q(`select * from public.sales where note = 'Ajoutée depuis un PDF importé'`);
    assert.ok(added, 'vente ajoutée introuvable');
    assert.equal(added.shop_id, SHOP2);
  });

  await step('télécharger le PDF mis à jour', async () => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Télécharger le PDF mis à jour' }).click()]);
    const file = join(SHOTS, 'ventes-modifie.pdf');
    await dl.saveAs(file);
    const receipts = readPdfData(file).sales.map((s) => s.receipt);
    assert.ok(receipts.includes(`${sale.receipt_number}-M2`), receipts.join(', '));
    assert.ok(receipts.includes(added.receipt_number), receipts.join(', '));
  });

  await step('un PDF ordinaire est accepté (aperçu, ventes à saisir)', async () => {
    await page.locator('input[type=file]').setInputFiles({ name: 'autre.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await page.getByText('Aucune vente lisible dans ce PDF.').waitFor();
  });

  assert.deepEqual(errors, []);
  console.log(`\n✔ ${steps.length} étapes réussies`);
} catch (error) {
  console.error(`\n✖ Échec : ${error.message}\n  URL : ${page.url()}`);
  await shot('echec').catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  await db.end();
}
