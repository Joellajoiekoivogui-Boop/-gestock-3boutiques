'use client';

import { Loader2, Lock } from 'lucide-react';
import { useMemo, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { RecapPrintButton } from '@/components/receipt/recap-print-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { CashClosingRow } from '@/lib/database.types';
import { formatMoney } from '@/lib/format';
import type { Recap } from '@/lib/thermal/recap';
import { closeCashAction } from './actions';

export type Preview = { business_date: string; cash_sales: number; credit_settled_cash: number; expenses: number; expected_without_float: number };

// Billets et pièces en francs guinéens, pour compter le tiroir plus vite.
const NOTES = [20000, 10000, 5000, 2000, 1000, 500, 100];

function closingRecap(c: CashClosingRow, meta: { name: string; who: string; shop: string | null }, currency: string, timeZone: string): Recap {
  const money = (v: number) => formatMoney(Number(v), currency);
  const diff = Number(c.difference);
  return {
    name: meta.name,
    title: 'Clôture de caisse',
    lines: [
      c.business_date.split('-').reverse().join('/'),
      ...(meta.shop ? [meta.shop] : []),
      c.user_name,
      new Intl.DateTimeFormat('fr-FR', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(c.created_at)),
    ],
    sections: [
      {
        rows: [
          { a: 'Fond de caisse', b: money(c.opening_float) },
          { a: 'Ventes en espèces', b: money(c.cash_sales) },
          { a: 'Crédits réglés en espèces', b: money(c.credit_settled_cash) },
          { a: 'Dépenses', b: `-${money(c.expenses)}` },
          { a: 'Attendu dans le tiroir', b: money(c.expected), bold: true },
          { a: 'Compté', b: money(c.counted), bold: true },
          { a: diff === 0 ? 'Écart' : diff > 0 ? 'Excédent' : 'Manque', b: money(Math.abs(diff)), bold: true },
        ],
      },
      ...(c.note ? [{ title: 'Remarque', rows: [{ a: c.note }] }] : []),
      { rows: [{ a: 'Signature caissier :' }, { a: ' ' }, { a: 'Signature responsable :' }, { a: ' ' }] },
    ],
  };
}

export function ClosingForm({
  available,
  preview,
  history,
  currency,
  meta,
  timeZone,
}: {
  available: boolean;
  preview: Preview | null;
  history: CashClosingRow[];
  currency: string;
  meta: { name: string; who: string; shop: string | null };
  printedAtLabel: string;
  timeZone: string;
}) {
  const money = (v: number) => formatMoney(Number(v), currency);
  const [opening, setOpening] = useState('');
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [countedDirect, setCountedDirect] = useState('');
  const [note, setNote] = useState('');
  const [done, setDone] = useState<CashClosingRow | null>(null);
  const [pending, start] = useTransition();
  const keyRef = useRef<string>('');

  const fromNotes = useMemo(() => NOTES.reduce((n, v) => n + v * (Number(counts[v]) || 0), 0), [counts]);
  const counted = countedDirect.trim() ? Number(countedDirect.replace(/\s/g, '')) : fromNotes;
  const openingN = Number(opening.replace(/\s/g, '')) || 0;
  const expected = openingN + Number(preview?.expected_without_float ?? 0);
  const diff = counted - expected;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!navigator.onLine) {
      toast.error('La clôture a besoin d’internet (la base calcule les montants). Réessayez quand la connexion revient.');
      return;
    }
    if (!Number.isInteger(openingN) || openingN < 0 || !Number.isInteger(counted) || counted < 0) {
      toast.error('Montants invalides : nombres entiers en francs.');
      return;
    }
    if (!keyRef.current) keyRef.current = crypto.randomUUID();
    start(async () => {
      try {
        const r = await closeCashAction({ key: keyRef.current, opening: openingN, counted, note: note.trim() || undefined });
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        keyRef.current = '';
        setDone(r.data);
        toast.success('Caisse clôturée.');
      } catch {
        toast.error('Connexion perdue. Réessayez : aucun doublon ne sera créé.');
      }
    });
  }

  if (!available) {
    return (
      <p className="rounded-xl bg-amber-50 p-4 font-semibold text-amber-900">
        La clôture de caisse n’est pas encore activée sur le serveur : l’administrateur doit lancer la migration dans Supabase.
      </p>
    );
  }

  const shown = done ?? null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,480px)_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>Compter le tiroir</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="cl-open">Fond de caisse du matin ({currency})</Label>
              <Input id="cl-open" inputMode="numeric" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="Ex. : 50000" />
            </div>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Billets et pièces (facultatif)</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {NOTES.map((v) => (
                  <label key={v} className="flex items-center gap-2 text-sm">
                    <span className="w-16 text-right tabular-nums">{v.toLocaleString('fr-FR')} ×</span>
                    <Input
                      inputMode="numeric"
                      className="h-9"
                      value={counts[v] ?? ''}
                      onChange={(e) => setCounts((c) => ({ ...c, [v]: e.target.value.replace(/\D/g, '') }))}
                      aria-label={`Nombre de ${v} francs`}
                    />
                  </label>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">Total des billets : {money(fromNotes)}</p>
            </fieldset>
            <div className="grid gap-1.5">
              <Label htmlFor="cl-count">
                Ou montant compté directement <span className="font-normal text-muted-foreground">(remplace les billets)</span>
              </Label>
              <Input id="cl-count" inputMode="numeric" value={countedDirect} onChange={(e) => setCountedDirect(e.target.value)} placeholder="Ex. : 1250000" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cl-note">Remarque (facultatif)</Label>
              <Input id="cl-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Ex. : billet abîmé, monnaie rendue…" />
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-muted/50 p-3 text-sm">
              <dt>Ventes en espèces</dt>
              <dd className="text-right tabular-nums">{money(preview?.cash_sales ?? 0)}</dd>
              <dt>Crédits réglés en espèces</dt>
              <dd className="text-right tabular-nums">{money(preview?.credit_settled_cash ?? 0)}</dd>
              <dt>Dépenses</dt>
              <dd className="text-right tabular-nums">− {money(preview?.expenses ?? 0)}</dd>
              <dt className="font-bold">Attendu (avec le fond)</dt>
              <dd className="text-right font-bold tabular-nums">{money(expected)}</dd>
              <dt className="font-bold">Compté</dt>
              <dd className="text-right font-bold tabular-nums">{money(counted || 0)}</dd>
              <dt className={`font-bold ${diff < 0 ? 'text-red-700' : diff > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {diff === 0 ? 'Écart' : diff > 0 ? 'Excédent' : 'Manque'}
              </dt>
              <dd className={`text-right font-bold tabular-nums ${diff < 0 ? 'text-red-700' : diff > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {money(Math.abs(diff))}
              </dd>
            </dl>
            <p className="text-xs text-muted-foreground">
              Montants recalculés par le serveur au moment de valider (les ventes envoyées entre-temps sont comptées). Les ventes hors
              connexion pas encore envoyées ne sont pas comptées : envoyez-les d’abord.
            </p>
            <Button type="submit" size="lg" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Lock aria-hidden />} Clôturer la caisse
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid content-start gap-4">
        {shown && (
          <Card className="border-forest">
            <CardHeader>
              <CardTitle>Clôture enregistrée</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2">
              <p>
                Attendu {money(shown.expected)} · compté {money(shown.counted)} ·{' '}
                <b>
                  {Number(shown.difference) === 0 ? 'aucun écart' : `${Number(shown.difference) > 0 ? 'excédent' : 'manque'} de ${money(Math.abs(Number(shown.difference)))}`}
                </b>
              </p>
              <RecapPrintButton recap={closingRecap(shown, meta, currency, timeZone)} label="Imprimer le ticket de clôture" />
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Mes dernières clôtures</CardTitle>
          </CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune clôture pour le moment.</p>
            ) : (
              <ul className="divide-y">
                {history.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="flex-1">
                      <b>{c.business_date.split('-').reverse().join('/')}</b> — attendu {money(c.expected)}, compté {money(c.counted)}
                      <span className={`block font-semibold ${Number(c.difference) < 0 ? 'text-red-700' : ''}`}>
                        {Number(c.difference) === 0 ? 'Aucun écart' : `${Number(c.difference) > 0 ? 'Excédent' : 'Manque'} ${money(Math.abs(Number(c.difference)))}`}
                      </span>
                    </span>
                    <RecapPrintButton recap={closingRecap(c, meta, currency, timeZone)} label="Ticket" />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

