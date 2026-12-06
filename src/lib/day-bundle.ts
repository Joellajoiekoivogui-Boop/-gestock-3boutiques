import 'server-only';
import type { PurchaseRequestRow, SaleRow } from '@/lib/database.types';
import { dayRangeUtc } from '@/lib/dates';
import type { createClient } from '@/lib/supabase/server';

type Client = Awaited<ReturnType<typeof createClient>>;

export type DaySale = Pick<
  SaleRow,
  | 'id'
  | 'receipt_number'
  | 'created_at'
  | 'cashier_id'
  | 'cashier_name'
  | 'total_amount'
  | 'refunded_amount'
  | 'discount_amount'
  | 'payment_method'
  | 'payment_method_label'
  | 'payment_status'
  | 'sale_status'
  | 'customer_name'
  | 'note'
  | 'shop_id'
> & { items: { name: string; quantity: number; unitPrice: number; lineTotal: number }[] };

export type DayBundle = {
  day: string;
  sales: DaySale[];
  expenses: { id: string; label: string; amount: number; created_at: string; created_by: string; created_by_name: string; shop_id: string }[];
  purchases: Pick<PurchaseRequestRow, 'id' | 'label' | 'quantity' | 'note' | 'status' | 'created_at' | 'created_by_name' | 'shop_id'>[];
  purchasesAvailable: boolean;
  byMethod: { label: string; count: number; amount: number }[];
  totals: {
    count: number;
    /** Ventes non annulées, remboursements déduits. */
    net: number;
    /** Ventes à crédit faites ce jour-là, pas encore payées. */
    creditUnpaid: number;
    cashSales: number;
    expenses: number;
    /** Espèces attendues dans le tiroir : ventes en espèces − dépenses. */
    cashExpected: number;
  };
};

/**
 * Tout ce qui s'est passé un jour de vente (de 7h à 7h) : ventes avec leurs
 * articles, dépenses, achats à effectuer notés ce jour-là. RLS limite déjà ce
 * que l'utilisateur voit ; on filtre en plus sur la boutique ou le caissier.
 */
export async function getDayBundle(
  supabase: Client,
  day: string,
  timeZone: string,
  filter: { shopId?: string | null; cashierId?: string } = {},
): Promise<DayBundle> {
  const { start, end } = dayRangeUtc(day, day, timeZone);
  let salesQ = supabase
    .from('sales')
    .select(
      'id, receipt_number, created_at, cashier_id, cashier_name, total_amount, refunded_amount, discount_amount, payment_method, payment_method_label, payment_status, sale_status, customer_name, note, shop_id',
    )
    .gte('created_at', start)
    .lt('created_at', end)
    .order('created_at')
    .limit(5000);
  let expQ = supabase
    .from('expenses')
    .select('id, label, amount, created_at, created_by_name, shop_id, created_by')
    .eq('business_date', day)
    .order('created_at')
    .limit(2000);
  let purQ = supabase
    .from('purchase_requests')
    .select('id, label, quantity, note, status, created_at, created_by_name, shop_id, created_by')
    .gte('created_at', start)
    .lt('created_at', end)
    .order('created_at')
    .limit(2000);
  if (filter.shopId) {
    salesQ = salesQ.eq('shop_id', filter.shopId);
    expQ = expQ.eq('shop_id', filter.shopId);
    purQ = purQ.eq('shop_id', filter.shopId);
  }
  if (filter.cashierId) {
    salesQ = salesQ.eq('cashier_id', filter.cashierId);
    expQ = expQ.eq('created_by', filter.cashierId);
    purQ = purQ.eq('created_by', filter.cashierId);
  }
  const [salesRes, expRes, purRes] = await Promise.all([salesQ, expQ, purQ]);
  if (salesRes.error) throw new Error(salesRes.error.message);
  const rows = salesRes.data ?? [];

  const items = new Map<string, DaySale['items']>();
  const ids = rows.map((s) => s.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase
      .from('sale_items')
      .select('sale_id, product_name, quantity, unit_price, line_total')
      .in('sale_id', ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const it of data ?? []) {
      const list = items.get(it.sale_id) ?? [];
      list.push({ name: it.product_name, quantity: Number(it.quantity), unitPrice: Number(it.unit_price), lineTotal: Number(it.line_total) });
      items.set(it.sale_id, list);
    }
  }
  const sales: DaySale[] = rows.map((s) => ({ ...s, items: items.get(s.id) ?? [] }));

  const methods = new Map<string, { label: string; count: number; amount: number }>();
  let net = 0;
  let creditUnpaid = 0;
  let cashSales = 0;
  let count = 0;
  for (const s of sales) {
    if (s.sale_status === 'cancelled') continue;
    const v = Number(s.total_amount) - Number(s.refunded_amount);
    count++;
    net += v;
    if (s.payment_method === 'credit' && s.payment_status === 'pending') creditUnpaid += v;
    if (s.payment_method === 'cash') cashSales += v;
    const m = methods.get(s.payment_method) ?? { label: s.payment_method_label, count: 0, amount: 0 };
    m.count++;
    m.amount += v;
    methods.set(s.payment_method, m);
  }
  const expenses = (expRes.data ?? []).map((e) => ({ ...e, amount: Number(e.amount) }));
  const expTotal = expenses.reduce((n, e) => n + e.amount, 0);

  return {
    day,
    sales,
    expenses,
    purchases: purRes.error ? [] : (purRes.data ?? []),
    purchasesAvailable: !purRes.error,
    byMethod: [...methods.values()].sort((a, b) => b.amount - a.amount),
    totals: { count, net, creditUnpaid, cashSales, expenses: expTotal, cashExpected: cashSales - expTotal },
  };
}

export const PURCHASE_STATUS_LABELS = { pending: 'À acheter', bought: 'Acheté', cancelled: 'Annulé' } as const;
