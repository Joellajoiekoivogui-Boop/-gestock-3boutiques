import { Printer } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/app/page-header';
import { SaleStatusBadge } from '@/components/app/status-badge';
import { AmendSaleButton } from '@/components/sales/amend-sale-button';
import { CancelSaleButton, RefundSaleButton } from '@/components/sales/sale-actions';
import type { EditorPayment, EditorProduct } from '@/components/sales/sale-editor';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { ProfileRow } from '@/lib/database.types';
import { formatAmount, formatDateTime, formatMoney } from '@/lib/format';
import { can } from '@/lib/permissions';
import type { ReceiptData } from '@/lib/sales';

export function SaleDetail({
  data,
  profile,
  backHref,
  amend,
  links,
}: {
  data: ReceiptData;
  profile: Pick<ProfileRow, 'role' | 'permissions' | 'is_active'>;
  backHref: string;
  /** Produits et modes de paiement pour « Modifier la vente » (administrateur). */
  amend?: { products: EditorProduct[]; payments: EditorPayment[] };
  /** Lien entre une vente modifiée et sa version corrigée. */
  links?: { replacedBy?: { id: string; receipt: string } | null; amendedFrom?: { id: string; receipt: string } | null };
}) {
  const { sale, items, refunds, settings } = data;
  const money = (v: number) => formatMoney(v, settings.currency);
  const remaining = Number(sale.total_amount) - Number(sale.refunded_amount);
  const canCancel = can(profile, 'cancel_sales') && sale.sale_status === 'completed';
  const canAmend =
    !!amend && profile.role === 'admin' && sale.sale_status === 'completed' && !(sale.payment_method === 'credit' && sale.paid_at);
  const canRefund =
    can(profile, 'refund_sales') && (sale.sale_status === 'completed' || sale.sale_status === 'partially_refunded') && remaining > 0;

  return (
    <div>
      <PageHeader
        title={`Vente ${sale.receipt_number}`}
        description={formatDateTime(sale.created_at, settings.timezone)}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={backHref}>Retour à la liste</Link>
            </Button>
            {canRefund && (
              <RefundSaleButton saleId={sale.id} receiptNumber={sale.receipt_number} remaining={remaining} currency={settings.currency} />
            )}
            {canAmend && amend && (
              <AmendSaleButton
                saleId={sale.id}
                receiptNumber={sale.receipt_number}
                method={sale.payment_method}
                lines={items.map((i) => ({
                  productId: i.product_id,
                  name: i.product_name,
                  quantity: i.quantity,
                  unitPrice: Number(i.unit_price),
                  originalPrice: Number(i.unit_price),
                }))}
                products={amend.products}
                payments={
                  // Crédit : seulement si la vente avait déjà un client.
                  amend.payments.filter((p) => p.code !== 'credit' || !!sale.customer_id)
                }
                currency={settings.currency}
              />
            )}
            {canCancel && <CancelSaleButton saleId={sale.id} receiptNumber={sale.receipt_number} />}
            <Button asChild>
              <Link href={`/receipts/${sale.id}`}>
                <Printer /> Reçu
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="py-0">
          <CardHeader className="pt-5">
            <CardTitle>Articles</CardTitle>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Désignation</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Qté</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Prix unitaire</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <p className="font-medium">{item.product_name}</p>
                      {item.category_name && <p className="hidden text-xs text-muted-foreground sm:block">{item.category_name}</p>}
                      <p className="text-xs text-muted-foreground tabular-nums sm:hidden">
                        {item.quantity} × {formatAmount(item.unit_price)}
                      </p>
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{item.quantity}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{formatAmount(item.unit_price)}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap tabular-nums">{money(item.line_total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Récapitulatif</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Statut</dt>
                <dd className="text-right">
                  <SaleStatusBadge status={sale.sale_status} unpaid={sale.payment_status === 'pending'} />
                </dd>
                {data.shopName && (
                  <>
                    <dt className="text-muted-foreground">Boutique</dt>
                    <dd className="text-right">{data.shopName}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Caissier</dt>
                <dd className="text-right">{sale.cashier_name}</dd>
                <dt className="text-muted-foreground">Paiement</dt>
                <dd className="text-right">
                  {sale.payment_method_label}
                  {sale.settled_payment_label && <span className="block text-sm text-muted-foreground">réglé en {sale.settled_payment_label}</span>}
                </dd>
                {sale.customer_name && (
                  <>
                    <dt className="text-muted-foreground">Client</dt>
                    <dd className="text-right">
                      {sale.customer_name}
                      {sale.customer_phone && <span className="block text-sm text-muted-foreground">{sale.customer_phone}</span>}
                    </dd>
                  </>
                )}
                <dt className="text-muted-foreground">Articles</dt>
                <dd className="text-right tabular-nums">{sale.item_count}</dd>
                <dt className="text-muted-foreground">Sous-total</dt>
                <dd className="text-right tabular-nums">{money(sale.subtotal)}</dd>
                <dt className="text-muted-foreground">Remise</dt>
                <dd className="text-right tabular-nums">{money(sale.discount_amount)}</dd>
                <dt className="font-semibold">Total</dt>
                <dd className="text-right text-lg font-bold tabular-nums">{money(sale.total_amount)}</dd>
                {Number(sale.refunded_amount) > 0 && (
                  <>
                    <dt className="text-muted-foreground">Remboursé</dt>
                    <dd className="text-right tabular-nums text-destructive">−{money(sale.refunded_amount)}</dd>
                  </>
                )}
              </dl>
            </CardContent>
          </Card>

          {(links?.replacedBy || links?.amendedFrom) && (
            <Card className="border-primary/30">
              <CardHeader>
                <CardTitle>{links.replacedBy ? 'Vente modifiée' : 'Vente corrigée'}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {links.replacedBy && (
                  <p>
                    Remplacée par la vente{' '}
                    <Link className="font-medium underline" href={`${backHref}/${links.replacedBy.id}`}>
                      {links.replacedBy.receipt}
                    </Link>
                  </p>
                )}
                {links.amendedFrom && (
                  <p>
                    Remplace la vente{' '}
                    <Link className="font-medium underline" href={`${backHref}/${links.amendedFrom.id}`}>
                      {links.amendedFrom.receipt}
                    </Link>{' '}
                    (annulée).
                  </p>
                )}
                {sale.note && <p className="text-muted-foreground">{sale.note}</p>}
              </CardContent>
            </Card>
          )}

          {sale.sale_status === 'cancelled' && (
            <Card className="border-destructive/30">
              <CardHeader>
                <CardTitle className="text-destructive">Vente annulée</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {sale.cancelled_at && <p>Le {formatDateTime(sale.cancelled_at, settings.timezone)}</p>}
                <p>Motif : {sale.cancel_reason}</p>
              </CardContent>
            </Card>
          )}

          {refunds.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Remboursements</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3 text-sm">
                  {refunds.map((r) => (
                    <li key={r.id} className="border-b pb-2 last:border-0 last:pb-0">
                      <p className="flex justify-between font-medium">
                        <span>{formatDateTime(r.created_at, settings.timezone)}</span>
                        <span className="tabular-nums">−{money(r.amount)}</span>
                      </p>
                      <p className="text-muted-foreground">{r.reason}</p>
                      {r.user_name && <p className="text-xs text-muted-foreground">Par {r.user_name}</p>}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
