import type { Metadata } from 'next';
import { createAdminClient } from '@/lib/supabase/admin';
import { formatAmount, formatDateTime, formatMoney } from '@/lib/format';
import { RECEIPT_STATUS_LABELS } from '@/lib/receipt';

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

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-background px-4 py-8 text-foreground">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-massagui.jpg" alt="Massagui et Fils" className="mx-auto mb-4 h-auto w-56" />
      {children}
    </main>
  );
}

function Invalid({ message }: { message: string }) {
  return (
    <Shell>
      <h1 className="mb-3 font-serif text-2xl font-semibold">Reçu introuvable</h1>
      <p className="rounded-xl bg-red-50 p-4 font-semibold text-red-800">{message}</p>
    </Shell>
  );
}

function Row({ a, b, strong }: { a: React.ReactNode; b: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? 'font-bold' : ''}`}>
      <span>{a}</span>
      <span className="text-right tabular-nums">{b}</span>
    </div>
  );
}

function Rule() {
  return <hr className="my-3 border-0 border-t border-dashed border-black/40" />;
}

export default async function VerifyReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return <Invalid message="Ce QR code ne correspond à aucun reçu de Massagui et Fils." />;

  const db = createAdminClient();
  if (!db) return <Invalid message="La vérification des reçus n’est pas disponible pour le moment. Réessayez plus tard." />;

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
  if (saleRes.error || itemsRes.error) return <Invalid message="La vérification a échoué. Réessayez dans un instant." />;
  if (!sale)
    return (
      <Invalid message="Ce reçu n’est pas (encore) enregistré. Si la vente a été faite sans internet, elle apparaîtra ici dès que la caisse aura retrouvé la connexion." />
    );

  const shop = sale.shop_id ? (await db.from('shops').select('name').eq('id', sale.shop_id).maybeSingle()).data : null;
  const name = settingsRes.data?.name ?? 'MassaGui Fils SARL.U';
  const currency = settingsRes.data?.currency ?? 'GNF';
  const tz = settingsRes.data?.timezone ?? 'Africa/Conakry';
  const money = (v: number) => formatMoney(v, currency);
  const items = itemsRes.data ?? [];
  const count = items.reduce((n, i) => n + Number(i.quantity), 0);
  const [date, time] = formatDateTime(sale.created_at, tz).split(' ');
  const cancelled = sale.sale_status === 'cancelled';
  const pending = sale.payment_status === 'pending' && !cancelled;

  return (
    <Shell>
      {cancelled ? (
        <p className="mb-4 rounded-xl bg-red-50 p-3 font-semibold text-red-800">⚠ Ce reçu a été ANNULÉ. Il n’est plus valable.</p>
      ) : (
        <p className="mb-4 rounded-xl bg-emerald-50 p-3 font-semibold text-emerald-900">
          ✓ Reçu authentique émis par {name}
          {shop?.name ? ` — ${shop.name}` : ''}
        </p>
      )}
      <article className="rounded-2xl border bg-white p-4 font-mono text-sm leading-relaxed text-black shadow-xs">
        <Row a="Reçu" b={<b>{sale.receipt_number}</b>} />
        <Row a="Date" b={<b>{date}</b>} />
        <Row a="Heure" b={<b>{time}</b>} />
        <Row a="Caissier" b={sale.cashier_name} />
        <Rule />
        <p className="mb-1 font-bold">
          Achats ({count} article{count > 1 ? 's' : ''})
        </p>
        <ul className="space-y-1.5">
          {items.map((i) => (
            <li key={i.id}>
              <p className="break-words">{i.product_name}</p>
              <Row a={`${i.quantity} x ${formatAmount(i.unit_price)}`} b={formatAmount(i.line_total)} />
            </li>
          ))}
        </ul>
        <Rule />
        {Number(sale.discount_amount) > 0 && (
          <>
            <Row a="Sous-total" b={money(sale.subtotal)} />
            <Row a="Remise" b={`−${money(sale.discount_amount)}`} />
          </>
        )}
        <Row a="TOTAL" b={money(sale.total_amount)} strong />
        {Number(sale.refunded_amount) > 0 && <Row a="Remboursé" b={`−${money(sale.refunded_amount)}`} />}
        <Row a="Paiement" b={sale.payment_method_label} />
        {sale.customer_name && <Row a="Client" b={maskName(sale.customer_name)} />}
        <Rule />
        {pending ? (
          <Row a="Reste à payer (crédit)" b={money(Number(sale.total_amount) - Number(sale.refunded_amount))} strong />
        ) : sale.settled_payment_label && sale.paid_at ? (
          <Row a="Crédit réglé" b={`le ${formatDateTime(sale.paid_at, tz).split(' ')[0]} (${sale.settled_payment_label})`} strong />
        ) : (
          <Row a="Statut" b={RECEIPT_STATUS_LABELS[sale.sale_status]} strong />
        )}
      </article>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        Informations lues en direct dans le registre des ventes de {name}.
      </p>
    </Shell>
  );
}
