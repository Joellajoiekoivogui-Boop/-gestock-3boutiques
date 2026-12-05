'use client';

import { Check, CloudOff, Loader2, Plus, RotateCcw, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { useOnline, useQueue } from '@/components/app/offline-sync';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { PurchaseRequestRow } from '@/lib/database.types';
import { enqueue } from '@/lib/offline/queue';
import { setPurchaseStatusAction } from './actions';

type Row = Omit<PurchaseRequestRow, 'created_by'>;

export function PurchaseList({
  userId,
  timeZone,
  available,
  canAdd,
  open,
  done,
  shopNames,
}: {
  userId: string;
  timeZone: string;
  available: boolean;
  canAdd: boolean;
  open: Row[];
  done: Row[];
  shopNames: Record<string, string> | null;
}) {
  const router = useRouter();
  const online = useOnline();
  const queue = useQueue();
  const [label, setLabel] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Achats notés sur cet appareil et pas encore reçus par le serveur.
  const sentKeys = new Set([...open, ...done].map((r) => r.client_key));
  const pending = queue.flatMap((i) =>
    i.userId === userId && i.kind === 'purchase' && !sentKeys.has(i.key) ? [{ key: i.key, ...i.payload, at: i.createdAt, error: i.error }] : [],
  );
  const when = (iso: string) =>
    new Intl.DateTimeFormat('fr-FR', { timeZone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

  function add(e: React.FormEvent) {
    e.preventDefault();
    const text = label.trim();
    if (text.length < 2 || text.length > 120) {
      toast.error('Indiquez ce qu’il faut acheter (2 à 120 caractères).');
      return;
    }
    enqueue({
      key: crypto.randomUUID(),
      userId,
      kind: 'purchase',
      payload: { label: text, quantity: quantity.trim() || null, note: note.trim() || null },
    });
    toast.success(navigator.onLine ? 'Achat ajouté à la liste.' : 'Achat gardé sur l’appareil : il partira au retour d’internet.');
    setLabel('');
    setQuantity('');
    setNote('');
  }

  function setStatus(id: string, status: 'pending' | 'bought' | 'cancelled') {
    if (!navigator.onLine) {
      toast.error('Pas de connexion : cochez l’achat quand internet sera revenu.');
      return;
    }
    setBusyId(id);
    startTransition(async () => {
      try {
        const r = await setPurchaseStatusAction(id, status);
        if (!r.ok) toast.error(r.error);
        else router.refresh();
      } catch {
        toast.error('Connexion perdue. Réessayez.');
      } finally {
        setBusyId(null);
      }
    });
  }

  const shop = (id: string) => (shopNames ? (shopNames[id] ?? '') : '');

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,420px)_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>Ajouter un achat</CardTitle>
        </CardHeader>
        <CardContent>
          {canAdd ? (
            <form onSubmit={add} className="grid gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="pr-label">Quoi acheter</Label>
                <Input id="pr-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} placeholder="Ex. : sacs de riz 25 kg" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pr-qty">
                  Quantité <span className="font-normal text-muted-foreground">(facultatif)</span>
                </Label>
                <Input id="pr-qty" value={quantity} onChange={(e) => setQuantity(e.target.value)} maxLength={40} placeholder="Ex. : 10 sacs" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pr-note">
                  Remarque <span className="font-normal text-muted-foreground">(facultatif)</span>
                </Label>
                <Input id="pr-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Ex. : urgent, marque…" />
              </div>
              <Button type="submit" size="lg">
                <Plus aria-hidden /> Ajouter à la liste
              </Button>
              {!online && (
                <p className="flex items-center gap-2 text-sm font-semibold text-amber-700">
                  <CloudOff className="size-4" aria-hidden /> Hors connexion : l’achat sera envoyé plus tard.
                </p>
              )}
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">Seuls les comptes rattachés à une boutique ajoutent des achats.</p>
          )}
        </CardContent>
      </Card>

      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle>À acheter ({open.length + pending.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {!available && (
              <p className="mb-2 text-sm font-semibold text-amber-700">
                La liste des achats n’est pas encore activée sur le serveur. Les achats notés sont gardés sur cet appareil.
              </p>
            )}
            {open.length + pending.length === 0 ? (
              <p className="text-sm text-muted-foreground">Rien à acheter pour le moment.</p>
            ) : (
              <ul className="divide-y">
                {pending.map((p) => (
                  <li key={p.key} className="py-2">
                    <p className="font-semibold">
                      {p.label}
                      {p.quantity && <span className="font-normal"> — {p.quantity}</span>}
                    </p>
                    {p.note && <p className="text-sm">{p.note}</p>}
                    <p className={`text-xs ${p.error ? 'text-red-700' : 'text-amber-700'}`}>
                      {p.error ? `Refusé : ${p.error}` : 'En attente d’envoi'} · {when(p.at)}
                    </p>
                  </li>
                ))}
                {open.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                    <div className="min-w-48 flex-1">
                      <p className="font-semibold">
                        {r.label}
                        {r.quantity && <span className="font-normal"> — {r.quantity}</span>}
                      </p>
                      {r.note && <p className="text-sm">{r.note}</p>}
                      <p className="text-xs text-muted-foreground">
                        {shop(r.shop_id) && `${shop(r.shop_id)} · `}
                        {r.created_by_name} · {when(r.created_at)}
                      </p>
                    </div>
                    <Button size="sm" onClick={() => setStatus(r.id, 'bought')} disabled={busyId === r.id}>
                      {busyId === r.id ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Acheté
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setStatus(r.id, 'cancelled')} disabled={busyId === r.id} aria-label={`Annuler « ${r.label} »`}>
                      <X aria-hidden /> Annuler
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        {done.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Derniers achats cochés</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {done.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                    <div className="min-w-48 flex-1">
                      <p className={`font-semibold ${r.status === 'cancelled' ? 'line-through opacity-60' : ''}`}>
                        {r.label}
                        {r.quantity && <span className="font-normal"> — {r.quantity}</span>}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {shop(r.shop_id) && `${shop(r.shop_id)} · `}
                        {r.done_by_name} · {r.done_at ? when(r.done_at) : ''}
                      </p>
                    </div>
                    <Badge variant={r.status === 'bought' ? 'default' : 'secondary'}>{r.status === 'bought' ? 'Acheté' : 'Annulé'}</Badge>
                    <Button size="sm" variant="ghost" onClick={() => setStatus(r.id, 'pending')} disabled={busyId === r.id}>
                      <RotateCcw aria-hidden /> Remettre
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
