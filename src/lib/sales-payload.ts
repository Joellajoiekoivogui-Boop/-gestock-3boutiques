// Ventes de la base → données des PDF de ventes (export et import).
import type { SaleRow } from '@/lib/database.types';
import { SALE_STATUS_LABELS } from '@/lib/format';
import type { PdfSale } from '@/lib/sales-pdf-data';
import type { createClient } from '@/lib/supabase/server';

type Client = Awaited<ReturnType<typeof createClient>>;

export async function salesToPdf(supabase: Client, rows: SaleRow[], shopNames: Map<string, string>): Promise<PdfSale[] | null> {
  const items = new Map<string, PdfSale['lines']>();
  for (let i = 0; i < rows.length; i += 150) {
    const ids = rows.slice(i, i + 150).map((r) => r.id);
    const { data, error } = await supabase
      .from('sale_items')
      .select('sale_id, product_id, product_name, quantity, unit_price')
      .in('sale_id', ids)
      .order('product_name');
    if (error) return null;
    for (const it of data ?? []) {
      const list = items.get(it.sale_id) ?? [];
      list.push({ productId: it.product_id ?? '', name: it.product_name, quantity: it.quantity, unitPrice: Number(it.unit_price) });
      items.set(it.sale_id, list);
    }
  }
  return rows.map((s) => ({
    id: s.id,
    receipt: s.receipt_number,
    at: s.created_at,
    shopId: s.shop_id,
    shopName: shopNames.get(s.shop_id) ?? '',
    cashier: s.cashier_name,
    method: s.payment_method,
    methodLabel: s.payment_method_label,
    status: s.sale_status,
    statusLabel: SALE_STATUS_LABELS[s.sale_status],
    discount: Number(s.discount_amount),
    total: Number(s.total_amount),
    lines: items.get(s.id) ?? [],
    note: s.note,
  }));
}
