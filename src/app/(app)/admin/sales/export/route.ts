import { getSession, getSettings } from '@/lib/auth';
import { csvResponse, toCsv } from '@/lib/csv';
import type { SaleRow } from '@/lib/database.types';
import { formatDateTime, SALE_STATUS_LABELS } from '@/lib/format';
import { can } from '@/lib/permissions';
import { listSales, parseSalesFilters } from '@/lib/sales-query';
import { getShopScope } from '@/lib/shop';
import type { PdfSalesPayload } from '@/lib/sales-pdf-data';
import { createClient } from '@/lib/supabase/server';

const MAX_ROWS = 10_000;
const MAX_PDF_ROWS = 2_000;

export async function GET(request: Request) {
  const session = await getSession();
  if (!session || !can(session.profile, 'view_all_sales')) {
    return new Response('Accès refusé', { status: 403 });
  }

  const url = new URL(request.url);
  const filters = parseSalesFilters(Object.fromEntries(url.searchParams));
  const settings = await getSettings();
  const tz = settings?.timezone ?? 'Africa/Conakry';
  const supabase = await createClient();
  const scope = await getShopScope();
  const names = new Map(scope.shops.map((s) => [s.id, s.name]));
  const { rows } = await listSales(supabase, filters, tz, { offset: 0, limit: url.searchParams.get('format') === 'json' ? MAX_PDF_ROWS : MAX_ROWS, shopId: scope.current?.id });

  // Données du PDF (liste des ventes avec leurs articles, ré-importable).
  if (url.searchParams.get('format') === 'json') {
    const items = new Map<string, PdfSalesPayload['sales'][number]['lines']>();
    for (let i = 0; i < rows.length; i += 150) {
      const ids = rows.slice(i, i + 150).map((r) => r.id);
      const { data, error } = await supabase
        .from('sale_items')
        .select('sale_id, product_id, product_name, quantity, unit_price')
        .in('sale_id', ids)
        .order('product_name');
      if (error) return new Response('Erreur de lecture des articles.', { status: 500 });
      for (const it of data ?? []) {
        const list = items.get(it.sale_id) ?? [];
        list.push({ productId: it.product_id ?? '', name: it.product_name, quantity: it.quantity, unitPrice: Number(it.unit_price) });
        items.set(it.sale_id, list);
      }
    }
    const payload: PdfSalesPayload = {
      kind: 'mg-ventes',
      v: 1,
      exportedAt: new Date().toISOString(),
      currency: settings?.currency ?? 'GNF',
      title: `Ventes — ${settings?.name ?? 'MassaGui Fils'}${scope.current ? ` — ${scope.current.name}` : ''}`,
      sales: rows.map((s) => ({
        id: s.id,
        receipt: s.receipt_number,
        at: s.created_at,
        shopId: s.shop_id,
        shopName: names.get(s.shop_id) ?? '',
        cashier: s.cashier_name,
        method: s.payment_method,
        methodLabel: s.payment_method_label,
        status: s.sale_status,
        statusLabel: SALE_STATUS_LABELS[s.sale_status],
        discount: Number(s.discount_amount),
        total: Number(s.total_amount),
        lines: items.get(s.id) ?? [],
        note: s.note,
      })),
    };
    return Response.json(payload, { headers: { 'Cache-Control': 'no-store' } });
  }

  const csv = toCsv<SaleRow>(rows, [
    { header: 'N° de reçu', value: (s) => s.receipt_number },
    { header: 'Date', value: (s) => formatDateTime(s.created_at, tz) },
    ...(names.size ? [{ header: 'Boutique', value: (s: SaleRow) => names.get(s.shop_id) ?? '' }] : []),
    { header: 'Caissier', value: (s) => s.cashier_name },
    { header: 'Articles', value: (s) => s.item_count },
    { header: 'Sous-total', value: (s) => Number(s.subtotal) },
    { header: 'Remise', value: (s) => Number(s.discount_amount) },
    { header: 'Total', value: (s) => Number(s.total_amount) },
    { header: 'Remboursé', value: (s) => Number(s.refunded_amount) },
    { header: 'Mode de paiement', value: (s) => s.payment_method_label },
    { header: 'Statut', value: (s) => SALE_STATUS_LABELS[s.sale_status] },
    { header: 'Motif annulation', value: (s) => s.cancel_reason },
    { header: 'Devise', value: () => settings?.currency ?? 'GNF' },
  ]);

  const stamp = new Date().toISOString().slice(0, 10);
  return csvResponse(csv, `ventes-${stamp}.csv`);
}
