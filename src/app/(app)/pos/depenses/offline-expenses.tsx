'use client';

import { CloudOff, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useOnline, useQueue } from '@/components/app/offline-sync';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatMoney } from '@/lib/format';
import { enqueue } from '@/lib/offline/queue';

type Row = { id: string; label: string; amount: number; at: string };

export function OfflineExpenses({
  userId,
  currency,
  timeZone,
  available,
  rows,
}: {
  userId: string;
  currency: string;
  timeZone: string;
  available: boolean;
  rows: Row[];
}) {
  const online = useOnline();
  const queue = useQueue();
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const pending = queue.flatMap((i) =>
    i.userId === userId && i.kind === 'expense'
      ? [{ id: i.key, label: i.payload.label, amount: i.payload.amount, at: i.createdAt, error: i.error }]
      : [],
  );
  const money = (v: number) => formatMoney(v, currency);
  const time = (iso: string) => new Intl.DateTimeFormat('fr-FR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  const total = rows.reduce((n, r) => n + r.amount, 0) + pending.reduce((n, r) => n + r.amount, 0);

  function add(e: React.FormEvent) {
    e.preventDefault();
    const text = label.trim();
    const value = Number(amount.replace(/\s/g, ''));
    if (text.length < 2 || text.length > 120) {
      toast.error('Indiquez ce qui a été acheté (2 à 120 caractères).');
      return;
    }
    if (!Number.isInteger(value) || value <= 0 || value > 1_000_000_000) {
      toast.error('Prix invalide : nombre entier en francs.');
      return;
    }
    enqueue({ key: crypto.randomUUID(), userId, kind: 'expense', payload: { label: text, amount: value } });
    toast.success(navigator.onLine ? 'Dépense notée.' : 'Dépense gardée sur l’appareil : elle partira au retour d’internet.');
    setLabel('');
    setAmount('');
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,420px)_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>Noter une dépense</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={add} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="exp-label">Ce qui a été acheté</Label>
              <Input id="exp-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} placeholder="Ex. : sachets, transport, piment…" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="exp-amount">Prix ({currency})</Label>
              <Input id="exp-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Ex. : 15000" />
            </div>
            <Button type="submit" size="lg">
              <Plus aria-hidden /> Ajouter la dépense
            </Button>
            {!online && (
              <p className="flex items-center gap-2 text-sm font-semibold text-amber-700">
                <CloudOff className="size-4" aria-hidden /> Hors connexion : la dépense sera envoyée plus tard.
              </p>
            )}
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Aujourd’hui — {money(total)}</CardTitle>
        </CardHeader>
        <CardContent>
          {!available && <p className="mb-2 text-sm text-muted-foreground">Liste du jour indisponible pour le moment.</p>}
          {rows.length + pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune dépense aujourd’hui.</p>
          ) : (
            <ul className="divide-y">
              {pending.map((r) => (
                <li key={r.id} className="flex items-baseline gap-3 py-2">
                  <span className="flex-1">
                    <span className="font-semibold">{r.label}</span>
                    <span className={`block text-xs ${r.error ? 'text-red-700' : 'text-amber-700'}`}>
                      {r.error ? `Refusée : ${r.error}` : 'En attente d’envoi'} · {time(r.at)}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">{money(r.amount)}</span>
                </li>
              ))}
              {rows.map((r) => (
                <li key={r.id} className="flex items-baseline gap-3 py-2">
                  <span className="flex-1">
                    <span className="font-semibold">{r.label}</span>
                    <span className="block text-xs text-muted-foreground">{time(r.at)}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{money(r.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
