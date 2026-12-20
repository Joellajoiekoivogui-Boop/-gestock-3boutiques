'use client';

// Import d'un PDF de ventes exporté par l'application : les ventes qu'il
// contient sont affichées, on peut les modifier (administrateur), en ajouter,
// puis télécharger le PDF mis à jour.
import { FileDown, FileUp, Loader2, PencilLine, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { addSaleAction, amendSaleAction } from '@/app/actions/sale-edit';
import { SaleEditor, type EditorPayment, type EditorProduct } from '@/components/sales/sale-editor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { NativeSelect } from '@/components/ui/native-select';
import { formatMoney } from '@/lib/format';
import { buildSalesPdf, downloadBytes } from '@/lib/sales-pdf';
import { extractSalesData, type PdfSale, type PdfSalesPayload } from '@/lib/sales-pdf-data';

type Shop = { id: string; name: string };

export function SalesImport({
  products,
  payments,
  shops,
  currency,
  cashierName,
}: {
  products: EditorProduct[];
  payments: EditorPayment[];
  shops: Shop[];
  currency: string;
  cashierName: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState<PdfSalesPayload | null>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [addShop, setAddShop] = useState(shops[0]?.id ?? '');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);

  const money = (v: number) => formatMoney(v, currency);
  const sales = payload?.sales ?? [];
  const shopProducts = (shopId: string) => products.filter((p) => p.shopId === shopId);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    const data = extractSalesData(await file.arrayBuffer());
    if (!data) {
      setPayload(null);
      setError(
        'Ce PDF ne peut pas être importé : seuls les PDF téléchargés depuis « Historique des ventes › Télécharger en PDF » contiennent les ventes à relire.',
      );
      return;
    }
    setFileName(file.name);
    setPayload(data);
    toast.success(`${data.sales.length} vente(s) importée(s).`);
  }

  function replaceSale(index: number, next: PdfSale, old?: Partial<PdfSale>) {
    setPayload((p) => {
      if (!p) return p;
      const list = [...p.sales];
      if (old) list[index] = { ...list[index]!, ...old };
      list.splice(old ? index + 1 : list.length, 0, next);
      return { ...p, sales: list };
    });
  }

  async function downloadUpdated() {
    if (!payload) return;
    setBusy(true);
    try {
      const bytes = await buildSalesPdf({ ...payload, exportedAt: new Date().toISOString() });
      downloadBytes(bytes, (fileName || 'ventes.pdf').replace(/\.pdf$/i, '') + '-modifie.pdf');
    } catch {
      toast.error('Le PDF n’a pas pu être généré.');
    } finally {
      setBusy(false);
    }
  }

  const current = editing !== null ? sales[editing] : null;

  return (
    <div className="grid gap-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3">
          <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} aria-label="Choisir le PDF des ventes" />
          <Button onClick={() => input.current?.click()}>
            <FileUp /> Choisir un PDF de ventes
          </Button>
          {payload && (
            <>
              <span className="text-sm text-muted-foreground">
                {fileName} · {sales.length} vente(s)
              </span>
              <div className="ml-auto flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => { setKey(crypto.randomUUID()); setAdding(true); }} disabled={!shops.length}>
                  <Plus /> Ajouter une vente
                </Button>
                <Button variant="outline" onClick={downloadUpdated} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <FileDown />} Télécharger le PDF mis à jour
                </Button>
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="w-full text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          {!payload && !error && (
            <p className="w-full text-sm text-muted-foreground">
              Choisissez un PDF téléchargé depuis l’historique des ventes. Ses ventes s’affichent ici : vous pouvez les modifier,
              en ajouter, puis télécharger le PDF à jour. Chaque modification est enregistrée dans l’application.
            </p>
          )}
        </CardContent>
      </Card>

      {payload && (
        <Card className="py-0">
          <CardContent className="px-0">
            <ul className="divide-y">
              {sales.map((s, i) => {
                const editable = !!s.id && s.status === 'completed';
                return (
                  <li key={`${s.receipt}-${i}`} className="grid gap-2 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        {s.id ? (
                          <Link href={`/admin/sales/${s.id}`} className="font-semibold underline-offset-2 hover:underline">
                            {s.receipt}
                          </Link>
                        ) : (
                          <b>{s.receipt}</b>
                        )}
                        <Badge variant={s.status === 'completed' ? 'secondary' : 'outline'}>{s.statusLabel}</Badge>
                        <span className="text-sm text-muted-foreground">
                          {new Date(s.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {s.shopName} · {s.cashier} · {s.methodLabel}
                        </span>
                      </p>
                      <p className={`text-sm ${s.status === 'cancelled' ? 'text-muted-foreground line-through' : ''}`}>
                        {s.lines.map((l) => `${l.quantity} × ${l.name}`).join(', ') || '—'}
                      </p>
                      {s.note && <p className="text-xs text-muted-foreground">{s.note}</p>}
                    </div>
                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <b className="tabular-nums">{money(s.total)}</b>
                      {editable && (
                        <Button size="sm" variant="outline" onClick={() => { setKey(crypto.randomUUID()); setEditing(i); }}>
                          <PencilLine /> Modifier
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Modifier une vente du PDF */}
      <Dialog open={current !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          {current && editing !== null && (
            <>
              <DialogHeader>
                <DialogTitle>Modifier la vente {current.receipt}</DialogTitle>
                <DialogDescription>
                  La vente est remplacée dans l’application par une vente corrigée (même date, même caissier) ; le stock est
                  corrigé et la modification reste dans l’historique.
                </DialogDescription>
              </DialogHeader>
              <SaleEditor
                initialLines={current.lines.map((l) => ({ ...l, originalPrice: l.unitPrice }))}
                initialMethod={current.method}
                products={shopProducts(current.shopId)}
                payments={payments.filter((p) => p.code !== 'credit' || current.method === 'credit')}
                currency={currency}
                canEditPrice
                reasonLabel="Motif de la modification"
                submitLabel="Enregistrer la modification"
                onCancel={() => setEditing(null)}
                onSubmit={async (r) => {
                  const res = await amendSaleAction({ saleId: current.id!, key, lines: r.lines, method: r.method, reason: r.reason });
                  if (!res.ok) return res.error;
                  const label = payments.find((p) => p.code === r.method)?.label ?? r.method;
                  replaceSale(
                    editing,
                    {
                      ...current,
                      id: res.data.saleId,
                      receipt: res.data.receiptNumber,
                      method: r.method,
                      methodLabel: label,
                      status: 'completed',
                      statusLabel: 'Payée',
                      total: res.data.total,
                      lines: r.lines.map((l) => {
                        const old = current.lines.find((x) => x.productId === l.productId);
                        const p = products.find((x) => x.id === l.productId);
                        return { productId: l.productId, name: old?.name ?? p?.name ?? '', quantity: l.quantity, unitPrice: l.unitPrice ?? old?.unitPrice ?? p?.price ?? 0 };
                      }),
                      note: `Modification de ${current.receipt} : ${r.reason}`,
                    },
                    { status: 'cancelled', statusLabel: `Modifiée → ${res.data.receiptNumber}` },
                  );
                  toast.success(`Vente modifiée : nouveau reçu ${res.data.receiptNumber}.`);
                  setEditing(null);
                  return null;
                }}
              />
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Ajouter une vente */}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Ajouter une vente</DialogTitle>
            <DialogDescription>La vente est enregistrée maintenant, comme à la caisse (stock et chiffre du jour), puis ajoutée au PDF.</DialogDescription>
          </DialogHeader>
          {shops.length > 1 && (
            <Field label="Boutique" htmlFor="add-shop">
              <NativeSelect id="add-shop" value={addShop} onChange={(e) => setAddShop(e.target.value)}>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          {adding && (
            <SaleEditor
              key={addShop}
              initialLines={[]}
              initialMethod="cash"
              products={shopProducts(addShop)}
              payments={payments.filter((p) => p.code !== 'credit')}
              currency={currency}
              canEditPrice={false}
              reasonLabel={null}
              submitLabel="Enregistrer la vente"
              onCancel={() => setAdding(false)}
              onSubmit={async (r) => {
                const res = await addSaleAction({ shopId: addShop, key, lines: r.lines.map(({ productId, quantity }) => ({ productId, quantity })), method: r.method });
                if (!res.ok) return res.error;
                replaceSale(sales.length, {
                  id: res.data.saleId,
                  receipt: res.data.receiptNumber,
                  at: new Date().toISOString(),
                  shopId: addShop,
                  shopName: shops.find((s) => s.id === addShop)?.name ?? '',
                  cashier: cashierName,
                  method: r.method,
                  methodLabel: payments.find((p) => p.code === r.method)?.label ?? r.method,
                  status: 'completed',
                  statusLabel: 'Payée',
                  discount: 0,
                  total: res.data.total,
                  lines: r.lines.map((l) => {
                    const p = products.find((x) => x.id === l.productId);
                    return { productId: l.productId, name: p?.name ?? '', quantity: l.quantity, unitPrice: p?.price ?? 0 };
                  }),
                  note: 'Ajoutée depuis un PDF importé',
                });
                toast.success(`Vente ${res.data.receiptNumber} ajoutée.`);
                setAdding(false);
                return null;
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
