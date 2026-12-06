import type { Metadata } from 'next';
import { createAdminClient } from '@/lib/supabase/admin';
import { formatAmount, formatDateTime, formatMoney } from '@/lib/format';
import { RECEIPT_STATUS_LABELS } from '@/lib/receipt';
import { VerifyNotice, VerifyShell } from '@/components/verify/verify-ui';
import { ReceiptView, type ReceiptRow, type ReceiptVerdict } from '../receipt-view';

// Page PUBLIQUE de vérification d'un reçu, ouverte en scannant le QR code du ticket.
// Elle ne montre que ce reçu (pas la caisse, aucun lien vers l'application) et
// fonctionne sur n'importe quel téléphone, sans compte.
// Lecture côté serveur avec la clé de service (le navigateur ne la voit jamais),
// UNIQUEMENT par l'identifiant du reçu : un identifiant aléatoire de 36 caractères,
// impossible à deviner, imprimé dans le QR code.
export const metadata: Metadata = { title: 'Vérification du reçu', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// Le client n'est pas forcément d'accord pour que son nom complet soit lisible par
// quiconque trouve le ticket : on n'affiche que le prénom et l'initiale du nom.
function maskName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts[parts.length - 1]?.[0] ?? ''}.`;
}

function Invalid({ title = 'Reçu introuvable', message, wait = false }: { title?: string; message: string; wait?: boolean }) {
  return (
    <VerifyShell eyebrow="Vérification de reçu">
      <VerifyNotice tone={wait ? 'wait' : 'bad'} title={title} text={message} />
    </VerifyShell>
  );
}

export default async function VerifyReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return <Invalid title="QR code inconnu" message="Ce QR code ne correspond à aucun reçu de Massagui et Fils." />;

  const db = createAdminClient();
  if (!db) return <Invalid wait title="Vérification indisponible" message="La vérification des reçus n’est pas disponible pour le moment. Réessayez plus tard." />;

  const columns =
    'id, receipt_number, cashier_name, subtotal, discount_amount, total_amount, refunded_amount, payment_method_label, payment_status, sale_status, created_at, customer_name, paid_at, settled_payment_label, shop_id';
  // Ticket imprimé hors connexion : le QR porte la clé de la vente (son
  // identifiant n'existait pas encore), retrouvée ici une fois la vente envoyée.
  const [firstSale, settingsRes] = await Promise.all([
    db.from('sales').select(columns).eq('id', id).maybeSingle(),
    db.from('restaurant_settings').select('name, currency, timezone').eq('id', 1).maybeSingle(),
  ]);
  const saleRes =
    !firstSale.error && !firstSale.data ? await db.from('sales').select(columns).eq('idempotency_key', id).maybeSingle() : firstSale;
  const saleId = saleRes.data?.id ?? id;
  const itemsRes = await db
    .from('sale_items')
    .select('id, product_name, quantity, unit_price, line_total')
    .eq('sale_id', saleId)
    .order('product_name');
  const sale = saleRes.data;
  if (saleRes.error || itemsRes.error) {
    console.error('[verification recu]', saleRes.error ?? itemsRes.error);
  }
  if (saleRes.error || itemsRes.error) return <Invalid wait title="Vérification impossible" message="La vérification a échoué. Réessayez dans un instant." />;
  if (!sale)
    return (
      <Invalid
        wait
        title="Pas encore enregistré"
        message="Ce reçu n’est pas (encore) enregistré. Si la vente a été faite sans internet, elle apparaîtra ici dès que la caisse aura retrouvé la connexion." />
    );

  const shop = sale.shop_id ? (await db.from('shops').select('name').eq('id', sale.shop_id).maybeSingle()).data : null;
  const name = settingsRes.data?.name ?? 'MassaGui Fils SARL.U';
  const currency = settingsRes.data?.currency ?? 'GNF';
  const tz = settingsRes.data?.timezone ?? 'Africa/Conakry';
  const money = (v: number) => formatMoney(v, currency);
  const items = itemsRes.data ?? [];
  const [date, time] = formatDateTime(sale.created_at, tz).split(' ');
  const cancelled = sale.sale_status === 'cancelled';
  const pending = sale.payment_status === 'pending' && !cancelled;
  const owed = Number(sale.total_amount) - Number(sale.refunded_amount);
  const verdict: ReceiptVerdict = cancelled ? 'cancelled' : pending ? 'credit' : sale.sale_status === 'refunded' ? 'refunded' : 'ok';
  const issuer = `${name}${shop?.name ? ` — ${shop.name.replace(/ /g, '\u00a0')}` : ''}`;
  const verdictText = {
    ok: `Émis par ${issuer}`,
    credit: `Authentique · reste ${money(owed)} à payer`,
    refunded: 'Authentique · la vente a été remboursée',
    cancelled: 'Ce reçu n’est plus valable',
  }[verdict];

  const rows: ReceiptRow[] = [];
  if (Number(sale.discount_amount) > 0) {
    rows.push({ label: 'Sous-total', value: money(sale.subtotal) }, { label: 'Remise', value: `−${money(sale.discount_amount)}` });
  }
  rows.push({ label: 'Total', value: money(sale.total_amount), strong: true });
  if (Number(sale.refunded_amount) > 0) rows.push({ label: 'Remboursé', value: `−${money(sale.refunded_amount)}` });
  rows.push({ label: 'Paiement', value: sale.payment_method_label });
  if (sale.customer_name) rows.push({ label: 'Client', value: maskName(sale.customer_name) });
  if (pending) rows.push({ label: 'Reste à payer', value: money(owed), strong: true, tone: 'warn' });
  else if (sale.settled_payment_label && sale.paid_at)
    rows.push({ label: 'Crédit réglé', value: `le ${formatDateTime(sale.paid_at, tz).split(' ')[0]} (${sale.settled_payment_label})`, tone: 'ok' });
  else rows.push({ label: 'Statut', value: RECEIPT_STATUS_LABELS[sale.sale_status], tone: cancelled ? undefined : 'ok' });

  return (
    <VerifyShell
      eyebrow="Vérification de reçu"
      footnote={`Vérifié le ${formatDateTime(new Date().toISOString(), tz)} — lu en direct dans le registre des ventes.`}
    >
      <ReceiptView
        verdict={verdict}
        verdictText={verdictText}
        number={sale.receipt_number}
        total={money(sale.total_amount)}
        date={date ?? ''}
        time={time ?? ''}
        shop={shop?.name}
        cashier={sale.cashier_name}
        lines={items.map((i) => ({
          key: i.id,
          name: i.product_name,
          detail: `${i.quantity} × ${formatAmount(i.unit_price)}`,
          amount: formatAmount(i.line_total),
        }))}
        rows={rows}
      />
    </VerifyShell>
  );
}
