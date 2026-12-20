import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, createProduct, createSale, createUser, n, pool, sql, stockOf, SHOP2 } from './helpers';

let admin: string;
let cashier: string;

beforeAll(async () => {
  admin = await createUser({ role: 'admin', name: 'Admin Test' });
  cashier = await createUser({ name: 'Joël Koivogui' });
  await sql(`update public.restaurant_settings set stock_enabled = true where id = 1`);
});

afterAll(async () => {
  await pool.end();
});

type Amended = { sale_id: string; receipt_number: string; total_amount: number; replayed: boolean };

function amend(
  uid: string,
  saleId: string,
  items: { product_id: string; quantity: number; unit_price?: number }[],
  options: { method?: string; reason?: string; key?: string; discount?: number | null } = {},
): Promise<Amended> {
  return as(uid, async (client) => {
    const { rows } = await client.query<{ r: Amended }>(
      `select public.amend_sale($1::uuid, $2::jsonb, $3, $4, $5::uuid, $6) as r`,
      [saleId, JSON.stringify(items), options.method ?? 'cash', options.reason ?? 'Erreur de saisie', options.key ?? randomUUID(), options.discount ?? null],
    );
    return rows[0].r;
  });
}

describe('amend_sale — modifier une vente encaissée', () => {
  it('remplace la vente : ancienne annulée, nouvelle -M1 à la même date, stock corrigé', async () => {
    const coca = await createProduct({ name: 'Coca-Cola', price: 15000, trackStock: true, stock: 20 });
    const eau = await createProduct({ name: 'Eau', price: 5000, trackStock: true, stock: 10 });
    const sale = await createSale(cashier, [{ product_id: coca, quantity: 3 }]);
    expect(await stockOf(coca)).toBe(17);

    const r = await amend(admin, sale.sale_id, [
      { product_id: coca, quantity: 1 },
      { product_id: eau, quantity: 2 },
    ], { method: 'orange_money', reason: 'Le client a pris 1 Coca et 2 eaux' });

    expect(r.receipt_number).toBe(`${sale.receipt_number}-M1`);
    expect(n(r.total_amount)).toBe(25000);
    expect(await stockOf(coca)).toBe(19);
    expect(await stockOf(eau)).toBe(8);

    const [old] = await sql(`select * from public.sales where id = $1`, [sale.sale_id]);
    const [neu] = await sql(`select * from public.sales where id = $1`, [r.sale_id]);
    expect(old.sale_status).toBe('cancelled');
    expect(old.cancel_reason).toContain(`${sale.receipt_number}-M1`);
    expect(neu.amended_from).toBe(sale.sale_id);
    expect(neu.cashier_id).toBe(cashier);
    expect(neu.cashier_name).toBe('Joël Koivogui');
    expect(new Date(neu.created_at).getTime()).toBe(new Date(old.created_at).getTime());
    expect(neu.payment_method).toBe('orange_money');
    expect(neu.item_count).toBe(3);

    const [log] = await sql(`select * from public.audit_logs where action = 'sale.amended' and entity_id = $1`, [r.sale_id]);
    expect(log).toBeTruthy();
  });

  it('garde le prix de la vente d’origine, accepte un prix donné, et numérote -M2 ensuite', async () => {
    const plat = await createProduct({ price: 40000 });
    const sale = await createSale(cashier, [{ product_id: plat, quantity: 1 }]);
    await sql(`update public.products set price = 50000 where id = $1`, [plat]);
    const m1 = await amend(admin, sale.sale_id, [{ product_id: plat, quantity: 2 }]);
    expect(n(m1.total_amount)).toBe(80000);
    const m2 = await amend(admin, m1.sale_id, [{ product_id: plat, quantity: 2, unit_price: 35000 }]);
    expect(m2.receipt_number).toBe(`${sale.receipt_number}-M2`);
    expect(n(m2.total_amount)).toBe(70000);
    await expect(amend(admin, m1.sale_id, [{ product_id: plat, quantity: 1 }])).rejects.toThrow(/annulée/);
  });

  it('refuse un caissier, un motif vide, un produit d’une autre boutique et un stock insuffisant', async () => {
    const p = await createProduct({ price: 10000, trackStock: true, stock: 2 });
    const other = await createProduct({ price: 10000, shop: SHOP2 });
    const sale = await createSale(cashier, [{ product_id: p, quantity: 1 }]);
    await expect(amend(cashier, sale.sale_id, [{ product_id: p, quantity: 1 }])).rejects.toThrow(/administrateur/);
    await expect(amend(admin, sale.sale_id, [{ product_id: p, quantity: 1 }], { reason: ' ' })).rejects.toThrow(/motif/);
    await expect(amend(admin, sale.sale_id, [{ product_id: other, quantity: 1 }])).rejects.toThrow(/boutique/);
    await expect(amend(admin, sale.sale_id, [{ product_id: p, quantity: 5 }])).rejects.toThrow(/Stock insuffisant/);
    // Rien n'a changé après les refus.
    const [row] = await sql(`select sale_status from public.sales where id = $1`, [sale.sale_id]);
    expect(row.sale_status).toBe('completed');
    expect(await stockOf(p)).toBe(1);
  });

  it('rejoue la même demande sans créer deux ventes', async () => {
    const p = await createProduct({ price: 10000 });
    const sale = await createSale(cashier, [{ product_id: p, quantity: 1 }]);
    const key = randomUUID();
    const a = await amend(admin, sale.sale_id, [{ product_id: p, quantity: 2 }], { key });
    const b = await amend(admin, sale.sale_id, [{ product_id: p, quantity: 2 }], { key });
    expect(b.replayed).toBe(true);
    expect(b.sale_id).toBe(a.sale_id);
  });
});
