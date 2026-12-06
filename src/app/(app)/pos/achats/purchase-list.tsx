'use client';

import { Boxes, Check, CloudOff, Loader2, Plus, RotateCcw, TriangleAlert, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { useOnline, useQueue } from '@/components/app/offline-sync';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/native-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { PurchaseRequestRow } from '@/lib/database.types';
import { enqueue } from '@/lib/offline/queue';
import { restockPurchaseAction, setPurchaseStatusAction } from './actions';

type Row = Omit<PurchaseRequestRow, 'created_by'>;
type Product = { id: string; name: string; shop_id: string };

export function PurchaseList({
  userId,
  timeZone,
  available,
  canAdd,
  open,
  done,
  shopNames,
  products = [],
}: {
  userId: string;
  timeZone: string;
  available: boolean;
  canAdd: boolean;
  open: Row[];
  done: Row[];
  shopNames: Record<string, string> | null;
  /** Administrateur : produits suivis en stock. */
  products?: Product[];
}) {
  const router = useRouter();
  const online = useOnline();
  const queue = useQueue();
  const [label, setLabel] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [restock, setRestock] = useState<Row | null>(null);
  const [restockProduct, setRestockProduct] = useState('');
  const [restockQty, setRestockQty] = useState('');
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
      payload: { label: text, quantity: quantity.trim() || null, note: note.trim() || null, urgent },
    });
    toast.success(navigator.onLine ? 'Achat ajouté à la liste.' : 'Achat gardé sur l’appareil : il partira au retour d’internet.');
    setLabel('');
    setQuantity('');
    setNote('');
    setUrgent(false);
  }

  function confirmRestock() {
    if (!restock) return;
    const qty = Number(restockQty);
    if (!restockProduct || !Number.isInteger(qty) || qty < 1) {
      toast.error('Choisissez le produit et une quantité (nombre entier).');
      return;
    }
    const id = restock.id;
    setBusyId(id);
    startTransition(async () => {
      try {
        const r = await restockPurchaseAction(id, restockProduct, qty);
        if (!r.ok) toast.error(r.error);
        else {
          toast.success('Stock mis à jour et achat coché.');
          setRestock(null);
          router.refresh();
        }
      } catch {
        toast.error('Connexion perdue. Réessayez.');
      } finally {
        setBusyId(null);
      }
    });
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
              <label className="flex items-center gap-2 text-sm font-semibold">
                <Checkbox checked={urgent} onCheckedChange={(v) => setUrgent(v === true)} /> Urgent (l’administrateur est prévenu)
              </label>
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
                      {p.urgent && <Badge variant="destructive" className="mr-2">Urgent</Badge>}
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
                  <li key={r.id} className={`flex flex-wrap items-center gap-2 py-2 ${r.urgent ? 'rounded-lg bg-red-50 px-2' : ''}`}>
                    <div className="min-w-48 flex-1">
                      <p className="font-semibold">
                        {r.urgent && (
                          <Badge variant="destructive" className="mr-2">
                            <TriangleAlert aria-hidden /> Urgent
                          </Badge>
                        )}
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
                    {products.some((p) => p.shop_id === r.shop_id) && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setRestock(r);
                          setRestockProduct('');
                          setRestockQty(String(parseInt(r.quantity ?? '', 10) || ''));
                        }}
                        disabled={busyId === r.id}
                      >
                        <Boxes aria-hidden /> Acheté → stock
                      </Button>
                    )}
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
      <Dialog open={!!restock} onOpenChange={(o) => !o && setRestock(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remettre en stock</DialogTitle>
            <DialogDescription>
              « {restock?.label} » : choisissez le produit reçu et la quantité. Le stock augmente et l’achat est coché « acheté ».
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="rs-product">Produit</Label>
              <NativeSelect id="rs-product" value={restockProduct} onChange={(e) => setRestockProduct(e.target.value)}>
                <option value="">— Choisir —</option>
                {products
                  .filter((p) => p.shop_id === restock?.shop_id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rs-qty">Quantité reçue</Label>
              <Input id="rs-qty" inputMode="numeric" value={restockQty} onChange={(e) => setRestockQty(e.target.value.replace(/\D/g, ''))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRestock(null)}>
              Annuler
            </Button>
            <Button onClick={confirmRestock} disabled={!!busyId}>
              {busyId ? <Loader2 className="animate-spin" aria-hidden /> : <Boxes aria-hidden />} Mettre en stock
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
