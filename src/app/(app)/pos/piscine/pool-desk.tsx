'use client';

import { CloudOff, Loader2, Minus, Plus, Printer, Waves, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { useOnline, useQueue } from '@/components/app/offline-sync';
import { RecapPrintButton } from '@/components/receipt/recap-print-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { todayIn } from '@/lib/dates';
import { formatMoney } from '@/lib/format';
import { enqueue } from '@/lib/offline/queue';
import { POOL_HOURS, POOL_PAYMENT_LABELS, poolTicketNumber, type PoolKind, type PoolPayment, type PoolPrice } from '@/lib/pool';
import { printCanvases, printErrorMessage } from '@/lib/thermal/printers';
import { poolDateParts, poolTicketCanvas, poolVerifyUrl, type PoolTicket } from '@/lib/thermal/pool-ticket';
import type { Recap } from '@/lib/thermal/recap';
import { loadSettings } from '@/lib/thermal/settings';
import { cn } from '@/lib/utils';
import { cancelPoolSaleAction, setPoolPriceAction } from './actions';

type Row = {
  id: string;
  client_key: string;
  ticket_number: string;
  kind: PoolKind;
  label: string;
  unit_price: number;
  quantity: number;
  total: number;
  payment_method: PoolPayment;
  user_name: string;
  sold_at: string;
  business_date: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
};

/** Une vente (envoyée ou en attente), de quoi réimprimer ses tickets. */
type Sale = {
  key: string;
  kind: PoolKind;
  label: string;
  unitPrice: number;
  quantity: number;
  payment: PoolPayment;
  day: string;
  at: string;
  cashier: string;
  number: string;
  pending: boolean;
  error?: string | null;
  id?: string;
  cancelled?: boolean;
};

export function PoolDesk({
  userId,
  isAdmin,
  available,
  prices,
  currency,
  timeZone,
  shopName,
  brandName,
  cashierName,
  day,
  isToday,
  rows,
}: {
  userId: string;
  isAdmin: boolean;
  available: boolean;
  prices: PoolPrice[];
  currency: string;
  timeZone: string;
  shopName: string;
  brandName: string;
  cashierName: string;
  day: string;
  isToday: boolean;
  rows: Row[];
}) {
  const router = useRouter();
  const online = useOnline();
  const queue = useQueue();
  const [kind, setKind] = useState<PoolKind>('journee');
  const [quantity, setQuantity] = useState(1);
  const [payment, setPayment] = useState<PoolPayment>('cash');
  const [busy, setBusy] = useState(false);
  const [cancel, setCancel] = useState<Sale | null>(null);
  const [reason, setReason] = useState('');
  const [pending, startTransition] = useTransition();
  const money = (v: number) => formatMoney(v, currency);
  const time = (iso: string) => new Intl.DateTimeFormat('fr-FR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  const price = prices.find((p) => p.kind === kind) ?? prices[0]!;

  // Ventes de cet appareil pas encore reçues par le serveur.
  const sent = new Set(rows.map((r) => r.client_key));
  const waiting: Sale[] = isToday
    ? queue.flatMap((i) =>
        i.userId === userId && i.kind === 'pool' && !sent.has(i.key)
          ? [
              {
                key: i.key,
                kind: i.payload.kind,
                label: i.info.label,
                unitPrice: i.info.unitPrice,
                quantity: i.payload.quantity,
                payment: i.payload.payment,
                day: todayIn(timeZone, new Date(i.createdAt)),
                at: i.createdAt,
                cashier: cashierName,
                number: poolTicketNumber(i.key),
                pending: true,
                error: i.error,
              },
            ]
          : [],
      )
    : [];
  const done: Sale[] = rows.map((r) => ({
    key: r.client_key,
    id: r.id,
    kind: r.kind,
    label: r.label,
    unitPrice: r.unit_price,
    quantity: r.quantity,
    payment: r.payment_method,
    day: r.business_date,
    at: r.sold_at,
    cashier: r.user_name,
    number: r.ticket_number,
    pending: false,
    cancelled: !!r.cancelled_at,
  }));
  const all = [...waiting, ...done];
  const valid = all.filter((s) => !s.cancelled);

  // Totaux du jour (tickets annulés exclus ; tickets en attente compris).
  const byKind = prices.map((p) => {
    const list = valid.filter((s) => s.kind === p.kind);
    return { ...p, people: list.reduce((n, s) => n + s.quantity, 0), total: list.reduce((n, s) => n + s.quantity * s.unitPrice, 0) };
  });
  const byPay = (Object.keys(POOL_PAYMENT_LABELS) as PoolPayment[]).map((m) => ({
    label: POOL_PAYMENT_LABELS[m],
    total: valid.filter((s) => s.payment === m).reduce((n, s) => n + s.quantity * s.unitPrice, 0),
  }));
  const people = byKind.reduce((n, k) => n + k.people, 0);
  const total = byKind.reduce((n, k) => n + k.total, 0);
  const d = poolDateParts(day);
  const recap: Recap = {
    name: brandName,
    title: 'PISCINE — RÉCAP DU JOUR',
    lines: [shopName, `Journée du ${d.short}`, isAdmin ? 'Tous les caissiers' : cashierName],
    sections: [
      { title: 'Formules', rows: byKind.map((k) => ({ a: `${k.label} × ${k.people}`, b: money(k.total) })) },
      { title: 'Paiements', rows: byPay.map((p) => ({ a: p.label, b: money(p.total) })) },
      { rows: [{ a: `TOTAL (${people} personne${people > 1 ? 's' : ''})`, b: money(total), bold: true }] },
    ],
    footer: waiting.length ? `${waiting.length} vente(s) pas encore envoyée(s)` : null,
  };

  async function printSale(s: Sale) {
    const saved = loadSettings();
    // Une seule copie : un ticket par personne.
    const S = { ...(saved.printer === 'page' ? { ...saved, printer: 'image' as const } : saved), copies: 1 };
    const list: HTMLCanvasElement[] = [];
    for (let i = 1; i <= s.quantity; i++) {
      const t: PoolTicket = {
        shopName,
        label: s.label,
        kind: s.kind,
        unitPrice: s.unitPrice,
        currency,
        day: s.day,
        time: time(s.at),
        number: s.number,
        index: i,
        count: s.quantity,
        cashier: s.cashier,
        payment: POOL_PAYMENT_LABELS[s.payment],
        verifyUrl: poolVerifyUrl(s.key),
      };
      list.push(await poolTicketCanvas(t, S));
    }
    await printCanvases(list, S);
  }

  async function sell() {
    if (!available && navigator.onLine) {
      toast.error('La vente des tickets de piscine n’est pas encore activée (migration à lancer).');
      return;
    }
    const key = crypto.randomUUID();
    const at = new Date().toISOString();
    // Gardée d'abord sur l'appareil : rien n'est perdu si la connexion coupe.
    enqueue({
      key,
      userId,
      createdAt: at,
      kind: 'pool',
      payload: { kind, quantity, payment },
      info: { label: price.label, unitPrice: price.price },
    });
    const sale: Sale = {
      key,
      kind,
      label: price.label,
      unitPrice: price.price,
      quantity,
      payment,
      day: todayIn(timeZone),
      at,
      cashier: cashierName,
      number: poolTicketNumber(key),
      pending: true,
    };
    setBusy(true);
    try {
      await printSale(sale);
      toast.success(`${quantity} ticket${quantity > 1 ? 's' : ''} ${price.label} — ${money(price.price * quantity)}`);
    } catch (e) {
      const msg = printErrorMessage(e);
      toast.error(`Vente enregistrée, mais impression impossible${msg ? ` : ${msg}` : ''}. Réimprimez depuis la liste.`, { duration: 9000 });
    } finally {
      setBusy(false);
      setQuantity(1);
    }
  }

  async function reprint(s: Sale) {
    setBusy(true);
    try {
      await printSale(s);
    } catch (e) {
      const msg = printErrorMessage(e);
      if (msg) toast.error(msg, { duration: 8000 });
    } finally {
      setBusy(false);
    }
  }

  function savePrice(k: PoolKind, value: string) {
    const v = Number(value.replace(/\s/g, ''));
    startTransition(async () => {
      const r = await setPoolPriceAction(k, v);
      if (r.ok) {
        toast.success('Prix enregistré.');
        router.refresh();
      } else toast.error(r.error);
    });
  }

  function confirmCancel() {
    if (!cancel?.id) return;
    startTransition(async () => {
      const r = await cancelPoolSaleAction(cancel.id!, reason);
      if (r.ok) {
        toast.success('Ticket annulé.');
        setCancel(null);
        setReason('');
        router.refresh();
      } else toast.error(r.error);
    });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,460px)_1fr]">
      <div className="grid content-start gap-4">
        {isToday && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Waves className="size-5 text-primary-strong" aria-hidden /> Vendre des tickets
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Formule">
                {prices.map((p) => (
                  <button
                    key={p.kind}
                    type="button"
                    role="radio"
                    aria-checked={kind === p.kind}
                    onClick={() => setKind(p.kind)}
                    className={cn(
                      'grid min-h-28 place-content-center gap-1 rounded-2xl border-2 p-3 text-center transition-colors',
                      kind === p.kind ? 'border-forest bg-forest text-forest-foreground' : 'border-border bg-card hover:border-forest/50',
                    )}
                  >
                    <span className="font-serif text-2xl font-bold">{p.label}</span>
                    <span className="text-lg font-semibold tabular-nums">{money(p.price)}</span>
                    <span className="text-sm opacity-80">{POOL_HOURS[p.kind]}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">Personnes</span>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="icon" className="size-12" onClick={() => setQuantity((q) => Math.max(1, q - 1))} aria-label="Une personne de moins">
                    <Minus aria-hidden />
                  </Button>
                  <span className="w-12 text-center text-3xl font-bold tabular-nums" aria-live="polite">
                    {quantity}
                  </span>
                  <Button type="button" variant="outline" size="icon" className="size-12" onClick={() => setQuantity((q) => Math.min(50, q + 1))} aria-label="Une personne de plus">
                    <Plus aria-hidden />
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Paiement">
                {(Object.keys(POOL_PAYMENT_LABELS) as PoolPayment[]).map((m) => (
                  <Button key={m} type="button" role="radio" aria-checked={payment === m} variant={payment === m ? 'default' : 'outline'} size="lg" onClick={() => setPayment(m)}>
                    {POOL_PAYMENT_LABELS[m]}
                  </Button>
                ))}
              </div>
              <Button type="button" size="lg" className="h-16 text-lg" onClick={sell} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Printer aria-hidden />}
                Encaisser {money(price.price * quantity)} et imprimer {quantity} ticket{quantity > 1 ? 's' : ''}
              </Button>
              {!online && (
                <p className="flex items-center gap-2 text-sm font-semibold text-amber-700">
                  <CloudOff className="size-4" aria-hidden /> Hors connexion : la vente sera envoyée au retour d’internet.
                </p>
              )}
              {!available && online && (
                <p className="text-sm font-semibold text-red-700">La vente des tickets de piscine n’est pas encore activée : la migration Supabase doit être lancée.</p>
              )}
            </CardContent>
          </Card>
        )}

        {isAdmin && (
          <Card>
            <CardHeader>
              <CardTitle>Prix des tickets</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {prices.map((p) => (
                <form
                  key={p.kind}
                  className="flex items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    savePrice(p.kind, String(new FormData(e.currentTarget).get('price') ?? ''));
                  }}
                >
                  <div className="grid flex-1 gap-1.5">
                    <Label htmlFor={`price-${p.kind}`}>
                      {p.label} ({currency})
                    </Label>
                    <Input id={`price-${p.kind}`} name="price" inputMode="numeric" defaultValue={String(p.price)} />
                  </div>
                  <Button type="submit" variant="outline" size="lg" disabled={pending}>
                    Enregistrer
                  </Button>
                </form>
              ))}
            </CardContent>
          </Card>
        )}
      </div>

      <div className="grid content-start gap-4">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>
              {isToday ? 'Aujourd’hui' : `Journée du ${d.short}`} — {money(total)}
            </CardTitle>
            <RecapPrintButton recap={recap} label="Récap du jour" />
          </CardHeader>
          <CardContent>
            <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {byKind.map((k) => (
                <div key={k.kind} className="rounded-xl bg-muted p-3">
                  <dt className="text-sm text-muted-foreground">{k.label}</dt>
                  <dd className="text-xl font-bold tabular-nums">
                    {k.people} <span className="text-sm font-medium">pers.</span>
                  </dd>
                  <dd className="text-sm tabular-nums">{money(k.total)}</dd>
                </div>
              ))}
              {byPay.map((p) => (
                <div key={p.label} className="rounded-xl bg-muted p-3">
                  <dt className="text-sm text-muted-foreground">{p.label}</dt>
                  <dd className="text-xl font-bold tabular-nums">{money(p.total)}</dd>
                </div>
              ))}
            </dl>
            {all.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucun ticket vendu {isToday ? 'aujourd’hui' : 'ce jour-là'}.</p>
            ) : (
              <ul className="divide-y">
                {all.map((s) => (
                  <li key={s.key} className={cn('flex flex-wrap items-center gap-3 py-2.5', s.cancelled && 'opacity-60')}>
                    <span className="min-w-40 flex-1">
                      <span className={cn('font-semibold', s.cancelled && 'line-through')}>
                        {s.label} × {s.quantity}
                      </span>{' '}
                      <span className="tabular-nums">— {money(s.unitPrice * s.quantity)}</span>
                      <span className={cn('block text-xs', s.error ? 'text-red-700' : s.pending ? 'text-amber-700' : 'text-muted-foreground')}>
                        {time(s.at)} · {s.number} · {POOL_PAYMENT_LABELS[s.payment]}
                        {isAdmin && ` · ${s.cashier}`}
                        {s.error ? ` · Refusée : ${s.error}` : s.pending ? ' · En attente d’envoi' : ''}
                        {s.cancelled && ' · ANNULÉ'}
                      </span>
                    </span>
                    {!s.cancelled && (
                      <Button type="button" variant="outline" onClick={() => reprint(s)} disabled={busy} aria-label={`Réimprimer les tickets ${s.number}`}>
                        <Printer aria-hidden /> Réimprimer
                      </Button>
                    )}
                    {isAdmin && s.id && !s.cancelled && (
                      <Button type="button" variant="ghost" onClick={() => setCancel(s)} aria-label={`Annuler le ticket ${s.number}`}>
                        <XCircle aria-hidden /> Annuler
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!cancel} onOpenChange={(o) => !o && setCancel(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Annuler le ticket {cancel?.number}</DialogTitle>
            <DialogDescription>
              {cancel ? `${cancel.label} × ${cancel.quantity} — ${money(cancel.unitPrice * cancel.quantity)}. ` : ''}Le ticket reste visible, barré, avec le motif.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="pool-cancel-reason">Motif</Label>
            <Input id="pool-cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Ex. : erreur de formule" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCancel(null)}>
              Retour
            </Button>
            <Button type="button" variant="destructive" onClick={confirmCancel} disabled={pending}>
              Annuler le ticket
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
