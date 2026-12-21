'use client';

// Éditeur des articles d'une vente (modification par l'administrateur, ou
// vente ajoutée depuis un PDF importé) : quantités, prix, articles ajoutés ou
// retirés, mode de paiement et motif.
import { Loader2, Minus, Plus, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { formatAmount, formatMoney } from '@/lib/format';

export type EditorProduct = { id: string; name: string; price: number; shopId: string };
export type EditorLine = { productId: string; name: string; quantity: number; unitPrice: number; originalPrice: number };
export type EditorPayment = { code: string; label: string };
export type EditorResult = {
  lines: { productId: string; quantity: number; unitPrice: number | null }[];
  method: string;
  reason: string;
};

export function SaleEditor({
  initialLines,
  initialMethod,
  products,
  payments,
  currency,
  canEditPrice,
  reasonLabel,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initialLines: EditorLine[];
  initialMethod: string;
  products: EditorProduct[];
  payments: EditorPayment[];
  currency: string;
  canEditPrice: boolean;
  /** null : pas de motif demandé. */
  reasonLabel: string | null;
  submitLabel: string;
  onSubmit: (result: EditorResult) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [lines, setLines] = useState<EditorLine[]>(initialLines);
  const [method, setMethod] = useState(initialMethod || payments[0]?.code || 'cash');
  const [reason, setReason] = useState('');
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const total = lines.reduce((n, l) => n + l.quantity * l.unitPrice, 0);
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return products.filter((p) => p.name.toLowerCase().includes(s)).slice(0, 8);
  }, [q, products]);

  // Entrées piscine : ajout en un geste sur la facture (le nombre se tape ensuite).
  const pool = useMemo(() => products.filter((p) => /^piscine\b/i.test(p.name.trim())), [products]);

  const setLine = (i: number, patch: Partial<EditorLine>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  function addProduct(p: EditorProduct) {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id);
      if (i !== -1) return ls.map((l, j) => (j === i ? { ...l, quantity: l.quantity + 1 } : l));
      return [...ls, { productId: p.id, name: p.name, quantity: 1, unitPrice: p.price, originalPrice: p.price }];
    });
    setQ('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!lines.length) return setError('Gardez au moins un article.');
    if (reasonLabel && reason.trim().length < 3) return setError('Indiquez le motif (3 caractères minimum).');
    setBusy(true);
    setError(null);
    const err = await onSubmit({
      lines: lines.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        unitPrice: canEditPrice && l.unitPrice !== l.originalPrice ? l.unitPrice : null,
      })),
      method,
      reason: reason.trim(),
    });
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <ul className="divide-y rounded-lg border">
        {lines.length === 0 && <li className="p-4 text-sm text-muted-foreground">Aucun article : ajoutez-en ci-dessous.</li>}
        {lines.map((l, i) => (
          <li key={l.productId} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
            <div className="min-w-0">
              <p className="truncate font-medium">{l.name}</p>
              <p className="text-sm text-muted-foreground tabular-nums">{formatMoney(l.quantity * l.unitPrice, currency)}</p>
            </div>
            <div className="flex items-center gap-1">
              <Button type="button" size="icon" variant="outline" aria-label={`Retirer 1 ${l.name}`} onClick={() => (l.quantity > 1 ? setLine(i, { quantity: l.quantity - 1 }) : setLines((ls) => ls.filter((_, j) => j !== i)))}>
                <Minus />
              </Button>
              <Input
                className="w-16 text-center tabular-nums"
                inputMode="numeric"
                aria-label={`Quantité de ${l.name}`}
                value={l.quantity}
                onChange={(e) => {
                  const v = Number(e.target.value.replace(/\D/g, ''));
                  if (v >= 1 && v <= 10000) setLine(i, { quantity: v });
                }}
              />
              <Button type="button" size="icon" variant="outline" aria-label={`Ajouter 1 ${l.name}`} onClick={() => setLine(i, { quantity: Math.min(10000, l.quantity + 1) })}>
                <Plus />
              </Button>
            </div>
            <div className="flex items-center gap-1">
              {canEditPrice ? (
                <Input
                  className="w-28 text-right tabular-nums"
                  inputMode="numeric"
                  aria-label={`Prix unitaire de ${l.name}`}
                  value={formatAmount(l.unitPrice)}
                  onChange={(e) => setLine(i, { unitPrice: Number(e.target.value.replace(/\D/g, '')) || 0 })}
                />
              ) : (
                <span className="w-28 text-right text-sm tabular-nums">{formatAmount(l.unitPrice)}</span>
              )}
              <Button type="button" size="icon" variant="ghost" className="text-destructive" aria-label={`Supprimer ${l.name}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-9" placeholder="Ajouter un article : tapez son nom…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un article à ajouter" />
        {found.length > 0 && (
          <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border bg-popover shadow-md">
            {found.map((p) => (
              <li key={p.id}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted" onClick={() => addProduct(p)}>
                  <span className="truncate">{p.name}</span>
                  <span className="text-sm text-muted-foreground tabular-nums">{formatAmount(p.price)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {pool.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Ajouter la piscine">
          <span className="text-sm font-medium">Piscine :</span>
          {pool.map((p) => (
            <Button key={p.id} type="button" variant="outline" size="sm" onClick={() => addProduct(p)} aria-label={`Ajouter une entrée ${p.name}`}>
              <Plus /> {p.name} <span className="text-muted-foreground tabular-nums">{formatAmount(p.price)}</span>
            </Button>
          ))}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mode de paiement" htmlFor="edit-method">
          <NativeSelect id="edit-method" value={method} onChange={(e) => setMethod(e.target.value)}>
            {payments.map((p) => (
              <option key={p.code} value={p.code}>
                {p.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <div className="flex items-end justify-between rounded-lg bg-muted px-4 py-2">
          <span className="text-sm text-muted-foreground">Nouveau total</span>
          <b className="text-xl tabular-nums">{formatMoney(total, currency)}</b>
        </div>
      </div>

      {reasonLabel && (
        <Field label={reasonLabel} htmlFor="edit-reason">
          <Textarea id="edit-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. : le client a pris 2 Coca au lieu de 3" />
        </Field>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Retour
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} {submitLabel}
        </Button>
      </div>
    </form>
  );
}
