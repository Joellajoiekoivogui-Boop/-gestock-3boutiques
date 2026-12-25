'use client';

import { BedDouble, DoorOpen, Loader2, LogOut, Pencil, Plus, Trash2, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import type { RoomStayRow } from '@/lib/database.types';
import { formatDateTime, formatMoney } from '@/lib/format';
import { nightsSince } from '@/lib/rooms';
import { cn } from '@/lib/utils';
import { addRoomAction, cancelStayAction, checkInAction, checkOutAction, updateRoomAction } from './actions';

type Room = { id: string; name: string };
type Recent = RoomStayRow & { room_name: string };
type Rate = { id: string; name: string; price: number };

const digits = (v: string, max = 365) => {
  const n = Number(v.replace(/\D/g, '').slice(0, 3));
  return Number.isFinite(n) ? Math.min(n, max) : 0;
};

export function RoomsDesk({
  isAdmin,
  available,
  rates,
  currency,
  timeZone,
  rooms,
  stays,
  recent,
  methods,
}: {
  isAdmin: boolean;
  available: boolean;
  rates: Rate[];
  currency: string;
  timeZone: string;
  rooms: Room[];
  stays: RoomStayRow[];
  recent: Recent[];
  methods: { code: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const money = (v: number) => formatMoney(v, currency);
  const stayOf = new Map(stays.map((s) => [s.room_id, s] as const));
  const busy = stays.length;
  const hasProduct = rates.length > 0;
  // Tarif du séjour : celui choisi à l'arrivée, sinon « Chambre (nuit) », sinon le moins cher.
  const defaultRate = rates.find((r) => /^chambre \(nuit\)$/i.test(r.name.trim())) ?? rates[0];
  const rateOf = (id?: string | null) => rates.find((r) => r.id === id) ?? defaultRate;
  const priceOf = (id?: string | null) => rateOf(id)?.price ?? 0;

  // Fenêtres
  const [inRoom, setInRoom] = useState<Room | null>(null);
  const [guest, setGuest] = useState('');
  const [phone, setPhone] = useState('');
  const [nights, setNights] = useState('1');
  const [note, setNote] = useState('');
  const [rate, setRate] = useState<string | undefined>(undefined);
  const [outRate, setOutRate] = useState<string | undefined>(undefined);
  const [outStay, setOutStay] = useState<{ stay: RoomStayRow; room: Room } | null>(null);
  const [outNights, setOutNights] = useState('1');
  const [method, setMethod] = useState(methods[0]?.code ?? 'cash');
  const [cancel, setCancel] = useState<{ stay: RoomStayRow; room: Room } | null>(null);
  const [reason, setReason] = useState('');
  const [newRoom, setNewRoom] = useState('');
  const [edit, setEdit] = useState<{ room: Room; name: string } | null>(null);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        toast.error(r.error ?? 'Échec. Réessayez.');
        return;
      }
      toast.success(success);
      after?.();
      router.refresh();
    });

  if (!available) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">
          La gestion des chambres n’est pas encore activée : l’administrateur doit lancer la migration « chambres » dans Supabase.
        </CardContent>
      </Card>
    );
  }

  function openIn(room: Room) {
    setInRoom(room);
    setGuest('');
    setPhone('');
    setNights('1');
    setNote('');
    setRate(defaultRate?.id);
  }
  function openOut(stay: RoomStayRow, room: Room) {
    setOutStay({ stay, room });
    // Par défaut : les nuits réellement passées (au moins 1) ; modifiable.
    setOutNights(String(nightsSince(stay.check_in_at, new Date(), timeZone)));
    setOutRate(rateOf(stay.product_id)?.id);
    setMethod(methods[0]?.code ?? 'cash');
  }

  return (
    <div className="grid gap-6">
      {!hasProduct && (
        <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Aucun tarif de chambre (articles de la catégorie Chambres, Nabele Plus 2) : la facture du départ ne pourra pas être faite. Lancez la migration ou recréez-le dans Produits.
        </p>
      )}

      <div className="grid grid-cols-3 gap-3 sm:max-w-xl">
        <Stat label="Chambres" value={String(rooms.length)} />
        <Stat label="Occupées" value={String(busy)} tone="warn" />
        <Stat label="Libres" value={String(rooms.length - busy)} tone="ok" />
      </div>

      {rooms.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            Aucune chambre pour l’instant.{isAdmin ? ' Ajoutez vos chambres ci-dessous (numéro ou nom).' : ' L’administrateur doit les ajouter.'}
          </CardContent>
        </Card>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Chambres">
          {rooms.map((room) => {
            const stay = stayOf.get(room.id);
            const sofar = stay ? nightsSince(stay.check_in_at, new Date(), timeZone) : 0;
            return (
              <li key={room.id}>
                <Card className={cn('h-full border-2', stay ? 'border-amber-300 bg-amber-50/40' : 'border-emerald-200')}>
                  <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
                    <CardTitle className="flex items-center gap-2 text-xl">
                      <BedDouble className="size-5" aria-hidden /> Chambre {room.name}
                    </CardTitle>
                    <span className={cn('rounded-full px-3 py-1 text-xs font-bold', stay ? 'bg-amber-200 text-amber-900' : 'bg-emerald-100 text-emerald-800')}>
                      {stay ? 'Occupée' : 'Libre'}
                    </span>
                  </CardHeader>
                  <CardContent className="grid gap-3">
                    {stay ? (
                      <>
                        <div className="text-sm">
                          <p className="text-base font-semibold">{stay.guest_name}</p>
                          {stay.guest_phone && <p className="text-muted-foreground">{stay.guest_phone}</p>}
                          <p className="text-muted-foreground">
                            Arrivé le {formatDateTime(stay.check_in_at, timeZone)} · {stay.nights} nuit{stay.nights > 1 ? 's' : ''} prévue{stay.nights > 1 ? 's' : ''}
                          </p>
                          {rateOf(stay.product_id) && (
                            <p className="font-medium text-sky-800">
                              {rateOf(stay.product_id)?.name} · {money(priceOf(stay.product_id))}
                            </p>
                          )}
                          <p className="text-muted-foreground">
                            Nuits passées : {sofar} · à payer aujourd’hui : <b className="text-foreground">{money(Math.max(sofar, 1) * priceOf(stay.product_id))}</b>
                          </p>
                          {stay.note && <p className="text-muted-foreground">Note : {stay.note}</p>}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button onClick={() => openOut(stay, room)} aria-label={`Départ du client de la chambre ${room.name}`}>
                            <LogOut /> Départ et facture
                          </Button>
                          {isAdmin && (
                            <Button variant="ghost" className="text-destructive" onClick={() => { setCancel({ stay, room }); setReason(''); }} aria-label={`Annuler l’arrivée de la chambre ${room.name}`}>
                              <XCircle /> Annuler l’arrivée
                            </Button>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => openIn(room)} aria-label={`Arrivée d’un client dans la chambre ${room.name}`}>
                          <DoorOpen /> Arrivée d’un client
                        </Button>
                        {isAdmin && (
                          <>
                            <Button variant="ghost" size="icon" onClick={() => setEdit({ room, name: room.name })} aria-label={`Renommer la chambre ${room.name}`}>
                              <Pencil />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive"
                              aria-label={`Retirer la chambre ${room.name}`}
                              onClick={() => {
                                if (window.confirm(`Retirer la chambre ${room.name} de la liste ?`)) run(() => updateRoomAction(room.id, { remove: true }), `Chambre ${room.name} retirée.`);
                              }}
                            >
                              <Trash2 />
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {isAdmin && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Ajouter une chambre</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = newRoom.trim();
                if (name) run(() => addRoomAction(name), `Chambre ${name} ajoutée.`, () => setNewRoom(''));
              }}
            >
              <div className="grid gap-1">
                <Label htmlFor="room-name">Numéro ou nom</Label>
                <Input id="room-name" className="w-48" maxLength={40} placeholder="Ex. : 101" value={newRoom} onChange={(e) => setNewRoom(e.target.value)} />
              </div>
              <Button type="submit" disabled={pending || !newRoom.trim()}>
                {pending ? <Loader2 className="animate-spin" /> : <Plus />} Ajouter
              </Button>
              <p className="w-full text-sm text-muted-foreground">Tarifs : {rates.map((r) => `${r.name} ${money(r.price)}`).join(' · ') || '—'} (catégorie Chambres, modifiables dans Produits).</p>
            </form>
          </CardContent>
        </Card>
      )}

      {recent.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Derniers départs</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {recent.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <b>Chambre {s.room_name}</b> · {s.guest_name}
                    <span className="block text-muted-foreground">
                      {s.status === 'cancelled'
                        ? `Arrivée annulée${s.cancel_reason ? ` : ${s.cancel_reason}` : ''}`
                        : `${s.nights_billed ?? s.nights} nuit(s) · parti le ${s.checked_out_at ? formatDateTime(s.checked_out_at, timeZone) : '—'}`}
                      {s.closed_by_name ? ` · ${s.closed_by_name}` : ''}
                    </span>
                  </span>
                  {s.sale_id && (
                    <Button variant="outline" size="sm" onClick={() => router.push(`/receipts/${s.sale_id}`)}>
                      Voir la facture
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Arrivée */}
      <Dialog open={!!inRoom} onOpenChange={(o) => !o && setInRoom(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Arrivée · chambre {inRoom?.name}</DialogTitle>
            <DialogDescription>Le client paie à son départ : la facture compte les nuits passées.</DialogDescription>
          </DialogHeader>
          <form
            id="checkin"
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!inRoom) return;
              const room = inRoom;
              run(
                () => checkInAction({ roomId: room.id, guest, phone, nights: digits(nights) || 1, note, productId: rate }),
                `${guest.trim()} est dans la chambre ${room.name}.`,
                () => setInRoom(null),
              );
            }}
          >
            <div className="grid gap-1">
              <Label htmlFor="guest">Nom du client</Label>
              <Input id="guest" required minLength={2} maxLength={80} value={guest} onChange={(e) => setGuest(e.target.value)} autoComplete="off" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="guest-phone">Téléphone (facultatif)</Label>
              <Input id="guest-phone" inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
            </div>
            <RatePicker rates={rates} value={rate} onChange={setRate} money={money} name="rate-in" />
            <div className="grid gap-1">
              <Label htmlFor="nights">Nuits prévues</Label>
              <Input id="nights" className="w-28" inputMode="numeric" value={nights} onChange={(e) => setNights(e.target.value.replace(/\D/g, '').slice(0, 3))} />
              <p className="text-sm text-muted-foreground">
                {digits(nights) || 1} × {money(priceOf(rate))} = <b>{money((digits(nights) || 1) * priceOf(rate))}</b>
              </p>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="stay-note">Note (facultatif)</Label>
              <Input id="stay-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : pièce d’identité vue" />
            </div>
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInRoom(null)} disabled={pending}>
              Retour
            </Button>
            <Button type="submit" form="checkin" disabled={pending || guest.trim().length < 2}>
              {pending && <Loader2 className="animate-spin" />} Enregistrer l’arrivée
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Départ */}
      <Dialog open={!!outStay} onOpenChange={(o) => !o && setOutStay(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Départ · chambre {outStay?.room.name}</DialogTitle>
            <DialogDescription>
              {outStay?.stay.guest_name} · arrivé le {outStay ? formatDateTime(outStay.stay.check_in_at, timeZone) : ''}. La facture est enregistrée dans les ventes et la chambre devient libre.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <RatePicker rates={rates} value={outRate} onChange={setOutRate} money={money} name="rate-out" />
            <div className="grid gap-1">
              <Label htmlFor="out-nights">Nuits à facturer</Label>
              <Input id="out-nights" className="w-28" inputMode="numeric" value={outNights} onChange={(e) => setOutNights(e.target.value.replace(/\D/g, '').slice(0, 3))} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="out-method">Mode de paiement</Label>
              <NativeSelect id="out-method" value={method} onChange={(e) => setMethod(e.target.value)}>
                {methods.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.code === 'credit' ? `${m.label} (au nom de ${outStay?.stay.guest_name ?? 'client'})` : m.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <p className="rounded-xl bg-muted px-4 py-3 text-lg">
              {digits(outNights) || 0} × {rateOf(outRate)?.name ?? 'Chambre (nuit)'} {money(priceOf(outRate))} = <b>{money((digits(outNights) || 0) * priceOf(outRate))}</b>
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOutStay(null)} disabled={pending}>
              Retour
            </Button>
            <Button
              disabled={pending || !digits(outNights) || !hasProduct}
              onClick={() => {
                if (!outStay) return;
                const { stay, room } = outStay;
                start(async () => {
                  const r = await checkOutAction(stay.id, digits(outNights), method, outRate);
                  if (!r.ok) {
                    toast.error(r.error);
                    return;
                  }
                  toast.success(`Départ enregistré : chambre ${room.name} libre.`);
                  setOutStay(null);
                  router.push(`/receipts/${r.data.saleId}`);
                });
              }}
            >
              {pending && <Loader2 className="animate-spin" />} Encaisser et imprimer la facture
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Annulation (administrateur) */}
      <Dialog open={!!cancel} onOpenChange={(o) => !o && setCancel(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Annuler l’arrivée · chambre {cancel?.room.name}</DialogTitle>
            <DialogDescription>Pour une arrivée saisie par erreur : rien n’est facturé, la chambre redevient libre. Le motif est gardé.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1">
            <Label htmlFor="cancel-reason">Motif</Label>
            <Input id="cancel-reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancel(null)} disabled={pending}>
              Retour
            </Button>
            <Button
              variant="destructive"
              disabled={pending || reason.trim().length < 3}
              onClick={() => cancel && run(() => cancelStayAction(cancel.stay.id, reason), 'Arrivée annulée.', () => setCancel(null))}
            >
              Annuler l’arrivée
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Renommer (administrateur) */}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Renommer la chambre {edit?.room.name}</DialogTitle>
            <DialogDescription>Numéro ou nom affiché sur la page et sur la facture.</DialogDescription>
          </DialogHeader>
          <Input aria-label="Nouveau nom" maxLength={40} value={edit?.name ?? ''} onChange={(e) => edit && setEdit({ ...edit, name: e.target.value })} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)} disabled={pending}>
              Retour
            </Button>
            <Button
              disabled={pending || !edit?.name.trim()}
              onClick={() => edit && run(() => updateRoomAction(edit.room.id, { name: edit.name }), 'Chambre renommée.', () => setEdit(null))}
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'ok' | 'warn' }) {
  return (
    <div className={cn('rounded-2xl bg-muted px-4 py-3', tone === 'ok' && 'bg-emerald-50', tone === 'warn' && 'bg-amber-50')}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

function RatePicker({ rates, value, onChange, money, name }: { rates: Rate[]; value?: string; onChange: (v: string) => void; money: (v: number) => string; name: string }) {
  if (rates.length < 2) return null;
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">Tarif</legend>
      {rates.map((r) => (
        <label key={r.id} className={cn('flex cursor-pointer items-center justify-between gap-3 rounded-xl border-2 px-4 py-3', value === r.id ? 'border-sky-500 bg-sky-50' : 'border-border')}>
          <span className="flex items-center gap-3">
            <input type="radio" name={name} value={r.id} checked={value === r.id} onChange={() => onChange(r.id)} className="size-4" />
            {r.name}
          </span>
          <b className="tabular-nums">{money(r.price)}</b>
        </label>
      ))}
    </fieldset>
  );
}
