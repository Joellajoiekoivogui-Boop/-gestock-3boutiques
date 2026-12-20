// Scénario navigateur : import de PDF quelconques (démo, reçu, autre PDF) et
// ajout automatique à l'historique des ventes absentes.
// Lancement : E2E_SCENARIO=tests/e2e/import-scenario.mjs npm run test:e2e
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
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
const [coca] = await q(`select id, name, price::int as price from public.products where shop_id = $1 and name = 'Coca Fanta'`, [SHOP2]);
assert.ok(coca, 'Coca Fanta introuvable');

// Une vente existante (pour le PDF « quelconque » qui cite son n° de reçu).
const existing = await (async () => {
  await db.query('begin');
  await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: admin.id, role: 'authenticated' })]);
  await db.query('set local role authenticated');
  const [{ r }] = await q(`select public.create_sale($1::jsonb, 'cash', $2::uuid, 0, null, null, null, null, $3::uuid) as r`, [
    JSON.stringify([{ product_id: coca.id, quantity: 1 }]),
    randomUUID(),
    SHOP2,
  ]);
  await db.query('commit');
  return r;
})();

// Fichiers de test
const demoPdf = join(SHOTS, 'demo-ventes.pdf');
const demoJson = JSON.stringify({
  kind: 'mg-ventes-demo',
  v: 1,
  sales: [
    { no: 'MG-2026-000777', shop: 'np2', by: 'Joël Koivogui', time: '10:15', pay: 'cash', total: coca.price * 3, lines: [{ id: 'x', q: 3, name: 'Coca Fanta', price: coca.price }] },
    { no: 'MG-2026-000778', shop: 'np2', pay: 'cash', total: 1, cancelled: true, lines: [{ id: 'x', q: 1, name: 'Coca Fanta', price: coca.price }] },
    { no: 'MG-2026-000779', shop: 'np2', pay: 'cash', total: 1, lines: [{ id: 'y', q: 1, name: 'Produit inconnu', price: 1000 }] },
  ],
});
writeFileSync(demoPdf, `%PDF-1.3\n%%EOF\n${Buffer.from(demoJson).toString('base64').replace(/.{1,76}/g, (m) => `%MG-VENTES-DEMO-1:${m}\n`)}`);
const otherPdf = join(SHOTS, 'autre.pdf');
writeFileSync(otherPdf, '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const citedPdf = join(SHOTS, 'cite-un-recu.pdf');
const stream = deflateSync(Buffer.from(`BT /F1 10 Tf (Recu ${existing.receipt_number}) Tj ET`, 'latin1'));
writeFileSync(citedPdf, Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`), stream, Buffer.from('\nendstream\nendobj\n%%EOF\n')]));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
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
    await page.screenshot({ path: join(SHOTS, `import-echec-${failed}.png`) }).catch(() => {});
  }
};
const importFile = async (file) => {
  await page.goto(`${BASE}/admin/sales/import`);
  await page.waitForLoadState('networkidle'); // page prête (sinon le fichier choisi trop tôt est ignoré)
  await page.getByLabel('Choisir le fichier à importer (PDF ou Excel)').setInputFiles(file);
};
const countImported = async () => Number((await q(`select count(*) n from public.sales where note like 'Importée d’un PDF : reçu d’origine MG-2026-000777%'`))[0].n);

await step('connexion administrateur', async () => {
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Adresse e-mail').fill('admin@massagui.test');
  await page.getByLabel('Mot de passe', { exact: true }).fill(process.env.ADMIN_PASSWORD ?? 'Admin12345678');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
});

await step('PDF de la démo : la vente absente est ajoutée à l’historique, les autres expliquées', async () => {
  await importFile(demoPdf);
  await page.getByText('3 vente(s) lue(s) dans le PDF (PDF de la démo).').waitFor({ timeout: 20000 });
  await page.getByText(/1\s*ajoutée\(s\) à l’historique/).waitFor();
  await page.getByText(/MG-2026-000778 — Annulée dans le PDF/).waitFor();
  await page.getByText(/MG-2026-000779 — article\(s\) introuvable\(s\).*Produit inconnu/).waitFor();
  assert.equal(await countImported(), 1);
  const [sale] = await q(`select s.total_amount::int t, si.quantity from public.sales s join public.sale_items si on si.sale_id = s.id where s.note like 'Importée d’un PDF : reçu d’origine MG-2026-000777%'`);
  assert.deepEqual(sale, { t: coca.price * 3, quantity: 3 });
  await page.screenshot({ path: join(SHOTS, 'import-demo.png'), fullPage: true });
});

await step('ré-importer le même PDF ne crée pas de doublon', async () => {
  await importFile(demoPdf);
  await page.getByText(/0\s*ajoutée\(s\) à l’historique/).waitFor({ timeout: 20000 });
  await page.getByText(/1\s*déjà présente\(s\)/).waitFor();
  assert.equal(await countImported(), 1);
});

await step('PDF quelconque citant un n° de reçu connu : la vente est retrouvée', async () => {
  await importFile(citedPdf);
  await page.getByText('1 vente(s) lue(s) dans le PDF (retrouvées par leur n° de reçu).').waitFor({ timeout: 20000 });
  await page.getByRole('link', { name: existing.receipt_number, exact: true }).waitFor();
});

await step('autre PDF : accepté, aperçu affiché, ajout manuel possible', async () => {
  await importFile(otherPdf);
  await page.getByText('Aucune vente lisible dans ce PDF.').waitFor({ timeout: 20000 });
  await page.locator('object[type="application/pdf"]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: 'Ajouter une vente' }).waitFor();
  await page.screenshot({ path: join(SHOTS, 'import-autre.png'), fullPage: true });
});

await step('le PDF d’un reçu contient la vente (ré-importable)', async () => {
  await page.goto(`${BASE}/receipts/${existing.sale_id}?format=a4`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF', exact: true }).click()]);
  const file = join(SHOTS, 'recu.pdf');
  await dl.saveAs(file);
  assert.ok(readFileSync(file, 'latin1').includes('%MG-VENTES-1:'), 'données absentes du PDF du reçu');
  await importFile(file);
  await page.getByRole('main').getByText('1 vente(s) lue(s) dans le PDF.').waitFor({ timeout: 20000 });
  await page.getByText(/1\s*déjà présente\(s\)/).waitFor();
});

await step('reçu PDF fait par un autre logiciel : reconnu, modifié, complété puis enregistré', async () => {
  const { jsPDF } = require('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: [80, 200] });
  let y = 10;
  const pair = (a, b) => { doc.text(a, 4, y); if (b) doc.text(b, 76, y, { align: 'right' }); y += 6; };
  doc.setFontSize(9);
  pair('MASSAGUI FILS SARL.U'); pair('Nabele Plus 2'); pair('Reçu', 'MG-2026-000999'); pair('Date', '20/12/2026 21:06'); pair('Caissier', 'Mariama Sylla');
  pair('Coca Fanta'); pair(`29 x ${coca.price.toLocaleString('fr-FR').replace(/\s/g, ' ')}`, (coca.price * 29).toLocaleString('fr-FR').replace(/\s/g, ' '));
  pair('Article inconnu'); pair('2 x 10 000', '20 000');
  pair('TOTAL', 'x GNF'); pair('Paiement', 'Espèces');
  const file = join(SHOTS, 'recu-autre-logiciel.pdf');
  writeFileSync(file, Buffer.from(doc.output('arraybuffer')));
  await importFile(file);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: /Reçu MG-2026-000999 : modifier, compléter et enregistrer/ }).waitFor({ timeout: 20000 });
  await dialog.getByText(/non repris : 2 × Article inconnu/).waitFor();
  assert.equal(await dialog.getByLabel(`Quantité de ${coca.name}`).inputValue(), '29');
  await page.screenshot({ path: join(SHOTS, 'import-recu-texte.png') });
  await dialog.getByLabel(`Quantité de ${coca.name}`).fill('30');
  await dialog.getByLabel('Rechercher un article à ajouter').fill('Heine');
  await dialog.getByRole('button', { name: /Heineken/ }).first().click();
  await dialog.getByRole('button', { name: 'Enregistrer la vente' }).click();
  await dialog.waitFor({ state: 'detached' });
  const rows = await q(
    `select si.product_name, si.quantity from public.sales s join public.sale_items si on si.sale_id = s.id
     where s.note like 'Importée d’un PDF : reçu d’origine MG-2026-000999%' order by si.product_name`,
  );
  assert.deepEqual(rows, [{ product_name: 'Coca Fanta', quantity: 30 }, { product_name: 'Heineken', quantity: 1 }]);
});

await step('reçu PDF aux articles connus : mis directement dans les ventes, puis modifié', async () => {
  const { jsPDF } = require('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: [80, 160] });
  let y = 10;
  const pair = (a, b) => { doc.text(a, 4, y); if (b) doc.text(b, 76, y, { align: 'right' }); y += 6; };
  doc.setFontSize(9);
  const p = coca.price.toLocaleString('fr-FR').replace(/\s/g, ' ');
  pair('Nabele Plus 2'); pair('Reçu', 'MG-2026-000888'); pair('Date', '20/12/2026 20:00'); pair('Caissier', 'Mariama Sylla');
  pair('Coca Fanta'); pair(`4 x ${p}`, (coca.price * 4).toLocaleString('fr-FR').replace(/\s/g, ' '));
  pair('Paiement', 'Espèces');
  const file = join(SHOTS, 'recu-connu.pdf');
  writeFileSync(file, Buffer.from(doc.output('arraybuffer')));
  await importFile(file);
  await page.getByText(/1\s*ajoutée\(s\) à l’historique/).waitFor({ timeout: 20000 });
  assert.equal(await page.getByRole('dialog').count(), 0, 'aucune fenêtre ne doit s’ouvrir');
  const [added] = await q(`select receipt_number from public.sales where note like 'Importée d’un PDF : reçu d’origine MG-2026-000888%'`);
  assert.ok(added, 'reçu non ajouté aux ventes');
  await page.getByRole('link', { name: 'Voir dans l’historique des ventes' }).waitFor();
  await page.screenshot({ path: join(SHOTS, 'import-direct.png') });
  const row = page.locator('li').filter({ has: page.getByRole('link', { name: added.receipt_number, exact: true }) });
  await row.getByRole('button', { name: 'Modifier / ajouter des articles' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Rechercher un article à ajouter').fill('Heine');
  await dialog.getByRole('button', { name: /Heineken/ }).first().click();
  await dialog.getByLabel('Motif de la modification').fill('Une Heineken en plus');
  await dialog.getByRole('button', { name: 'Enregistrer la modification' }).click();
  await page.getByRole('link', { name: `${added.receipt_number}-M1`, exact: true }).waitFor();
});

await step('fichier Excel : ventes ajoutées, article inconnu signalé ; export Excel ré-importable', async () => {
  const { default: writeExcelFile } = await import('write-excel-file/universal-single-thread');
  const rows = [
    ['N° de reçu', 'Date', 'Boutique', 'Paiement', 'Article', 'Quantité', 'Prix unitaire'],
    ['XL-001', '20/12/2026 19:00', 'Nabele Plus 2', 'Espèces', 'Coca Fanta', 3, coca.price],
    ['XL-001', '20/12/2026 19:00', 'Nabele Plus 2', 'Espèces', 'Heineken', 1, 30000],
    ['XL-002', '20/12/2026 19:30', 'Nabele Plus 2', 'Espèces', 'Produit qui n’existe pas', 1, 1000],
  ];
  const file = join(SHOTS, 'ventes.xlsx');
  writeFileSync(file, Buffer.from(await writeExcelFile(rows, { sheet: 'Ventes' }).toArrayBuffer()));
  await importFile(file);
  await page.getByRole('main').getByText('2 vente(s) lue(s) dans le fichier (tableur Excel / CSV).').waitFor({ timeout: 20000 });
  await page.getByText(/1\s*ajoutée\(s\) à l’historique/).waitFor();
  await page.getByText(/XL-002 — article\(s\) introuvable\(s\)/).waitFor();
  const lines = await q(`select si.product_name, si.quantity from public.sales s join public.sale_items si on si.sale_id = s.id where s.note like 'Importée d’un PDF : reçu d’origine XL-001%' order by 1`);
  assert.deepEqual(lines, [{ product_name: 'Coca Fanta', quantity: 3 }, { product_name: 'Heineken', quantity: 1 }]);
  await page.screenshot({ path: join(SHOTS, 'import-excel.png'), fullPage: true });
  // Ré-import : pas de doublon
  await importFile(file);
  await page.getByText(/0\s*ajoutée\(s\) à l’historique/).waitFor({ timeout: 20000 });
  // Export Excel de l'historique puis ré-import : tout est « déjà présent »
  await page.goto(`${BASE}/admin/sales`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Télécharger en Excel' }).click()]);
  const out = join(SHOTS, 'historique.xlsx');
  await dl.saveAs(out);
  await importFile(out);
  const n = Number((await q(`select count(*) n from public.sales`))[0].n);
  await page.getByText(new RegExp(`${n}\\s*déjà présente\\(s\\)`)).waitFor({ timeout: 20000 });
  await page.getByText(/0\s*ajoutée\(s\) à l’historique/).waitFor();
});

assert.deepEqual(errors, []);
await browser.close();
await db.end();
process.exit(failed ? 1 : 0);
