import { getSession, getSettings } from '@/lib/auth';
import { getDayBundle, PURCHASE_STATUS_LABELS } from '@/lib/day-bundle';
import { isDay, todayIn } from '@/lib/dates';
import { formatDateTime, SALE_STATUS_LABELS } from '@/lib/format';
import { isAdmin } from '@/lib/permissions';
import { getShopScope } from '@/lib/shop';
import { createClient } from '@/lib/supabase/server';
import { buildXlsx } from '@/lib/xlsx';

export const dynamic = 'force-dynamic';

// Journée en Excel : résumé, ventes, articles vendus, dépenses, achats à effectuer.
// Caissier : ses propres ventes et dépenses. Administrateur : la boutique
// choisie (ou toutes), éventuellement un seul caissier (?caissier=).
export async function GET(request: Request) {
  const session = await getSession();
  if (!session || !session.profile.is_active) return new Response('Accès refusé', { status: 403 });
  const url = new URL(request.url);
  const settings = await getSettings();
  const tz = settings?.timezone ?? 'Africa/Conakry';
  const jour = url.searchParams.get('jour');
  const day = isDay(jour) ? jour : todayIn(tz);
  const admin = isAdmin(session.profile);
  const scope = await getShopScope();
  const names = new Map(scope.shops.map((s) => [s.id, s.name]));
  const wanted = url.searchParams.get('caissier');
  const cashierId = admin ? (wanted && /^[0-9a-f-]{36}$/i.test(wanted) ? wanted : undefined) : session.userId;
  const supabase = await createClient();
  const b = await getDayBundle(supabase, day, tz, { shopId: admin ? (scope.current?.id ?? null) : null, cashierId });
  const time = (iso: string) => formatDateTime(iso, tz);
  const shop = (id: string) => names.get(id) ?? '';
  const currency = settings?.currency ?? 'GNF';

  const bytes = buildXlsx([
    {
      name: 'Résumé',
      title: `Journée du ${day.split('-').reverse().join('/')}${cashierId ? ` — ${b.sales[0]?.cashier_name ?? session.profile.full_name}` : ''}`,
      headers: ['Indicateur', `Montant (${currency})`],
      rows: [
        ['Nombre de ventes', b.totals.count],
        ['Ventes (annulations exclues, remboursements déduits)', b.totals.net],
        ['Dont à crédit non payé', b.totals.creditUnpaid],
        ['Dont espèces', b.totals.cashSales],
        ['Dépenses', b.totals.expenses],
        ['Espèces attendues (espèces − dépenses)', b.totals.cashExpected],
        [],
        ...b.byMethod.map((m) => [`Paiement : ${m.label} (${m.count})`, m.amount]),
      ],
    },
    {
      name: 'Ventes',
      headers: ['Heure', 'N° de reçu', 'Boutique', 'Caissier', 'Articles', 'Remise', 'Total', 'Remboursé', 'Paiement', 'Statut', 'Client', 'Remarque'],
      rows: b.sales.map((s) => [
        time(s.created_at),
        s.receipt_number,
        shop(s.shop_id),
        s.cashier_name,
        s.items.reduce((n, i) => n + i.quantity, 0),
        Number(s.discount_amount),
        Number(s.total_amount),
        Number(s.refunded_amount),
        s.payment_method_label,
        s.payment_status === 'pending' && s.sale_status !== 'cancelled' ? 'À payer (crédit)' : SALE_STATUS_LABELS[s.sale_status],
        s.customer_name ?? '',
        s.note ?? '',
      ]),
    },
    {
      name: 'Articles vendus',
      headers: ['Heure', 'N° de reçu', 'Produit', 'Quantité', 'Prix unitaire', 'Total ligne', 'Statut de la vente'],
      rows: b.sales.flatMap((s) =>
        s.items.map((i) => [time(s.created_at), s.receipt_number, i.name, i.quantity, i.unitPrice, i.lineTotal, SALE_STATUS_LABELS[s.sale_status]]),
      ),
    },
    {
      name: 'Dépenses',
      headers: ['Heure', 'Boutique', 'Ce qui a été acheté', 'Montant', 'Noté par'],
      rows: b.expenses.map((e) => [time(e.created_at), shop(e.shop_id), e.label, e.amount, e.created_by_name]),
    },
    {
      name: 'Achats à effectuer',
      headers: ['Heure', 'Boutique', 'Quoi acheter', 'Quantité', 'Remarque', 'Statut', 'Noté par'],
      rows: b.purchases.map((p) => [time(p.created_at), shop(p.shop_id), p.label, p.quantity ?? '', p.note ?? '', PURCHASE_STATUS_LABELS[p.status], p.created_by_name]),
    },
  ]);
  return new Response(new Blob([bytes as BlobPart]), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="journee-${day}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
