'use client';

import { CloudOff, Loader2, RefreshCw, Trash2, TriangleAlert, UploadCloud } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatMoney } from '@/lib/format';
import { QUEUE_EVENT, readQueue, removeFromQueue, restoreQueueFromBackup, retryItem, syncQueue, type QueueItem } from '@/lib/offline/queue';

// État de la connexion, lu sans effet (pas de rendu en cascade).
function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}
const useOnline = () =>
  useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );

// File d'attente : relue à chaque changement (instantané mis en cache pour useSyncExternalStore).
let snapshot: { raw: string | null; list: QueueItem[] } = { raw: null, list: [] };
function queueSnapshot(): QueueItem[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem('mg-offline-queue');
  } catch {
    raw = null;
  }
  if (raw !== snapshot.raw) snapshot = { raw, list: readQueue() };
  return snapshot.list;
}
const EMPTY: QueueItem[] = [];
function subscribeQueue(cb: () => void) {
  window.addEventListener(QUEUE_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(QUEUE_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}
export const useQueue = () => useSyncExternalStore(subscribeQueue, queueSnapshot, () => EMPTY);
export { useOnline };

// Dernier ticket (réimpression) : lu seulement dans le navigateur, sans écart d'hydratation.
const lastRaw = () => {
  try {
    return localStorage.getItem('mg-last-ticket');
  } catch {
    return null;
  }
};
export function useLastTicket<T>(): T | null {
  const raw = useSyncExternalStore(subscribeQueue, lastRaw, () => null);
  return useMemo(() => {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }, [raw]);
}

const KIND = { sale: 'Vente', expense: 'Dépense', purchase: 'Achat à effectuer', pool: 'Ticket piscine' } as const;

function describe(item: QueueItem, currency: string) {
  if (item.kind === 'sale') return `${KIND.sale} ${item.info.number} — ${formatMoney(item.info.total, currency)}`;
  if (item.kind === 'expense') return `${KIND.expense} : ${item.payload.label} — ${formatMoney(item.payload.amount, currency)}`;
  if (item.kind === 'pool') return `${KIND.pool} ${item.info.label} × ${item.payload.quantity} — ${formatMoney(item.info.unitPrice * item.payload.quantity, currency)}`;
  return `${KIND.purchase} : ${item.payload.label}${item.payload.quantity ? ` (${item.payload.quantity})` : ''}`;
}

/**
 * Pastille de synchronisation (toutes les pages de l'application) :
 * prépare la caisse hors connexion et envoie la file d'attente dès que possible.
 */
export function OfflineSync({ userId, currency }: { userId: string; currency: string }) {
  const router = useRouter();
  const online = useOnline();
  const all = useQueue();
  const mine = all.filter((i) => i.userId === userId);
  const waiting = mine.filter((i) => !i.error);
  const refused = mine.filter((i) => i.error);
  // Enregistrements en attente depuis plus de 24 h : à signaler.
  const [now] = useState(() => Date.now());
  const late = waiting.filter((i) => now - new Date(i.createdAt).getTime() > 24 * 3600 * 1000);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [toRemove, setToRemove] = useState<QueueItem | null>(null);

  const sync = useCallback(async () => {
    if (!navigator.onLine) return;
    setBusy(true);
    try {
      const r = await syncQueue(userId);
      if (r.sent) {
        toast.success(r.sent > 1 ? `${r.sent} enregistrements hors connexion envoyés.` : 'Enregistrement hors connexion envoyé.');
        router.refresh();
      }
      if (r.failed) toast.error('Un enregistrement hors connexion a été refusé : touchez la pastille pour voir.', { duration: 10000 });
    } finally {
      setBusy(false);
    }
  }, [userId, router]);

  // Service worker (pages de la caisse gardées sur l'appareil) + envoi régulier.
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => {
          if (!navigator.onLine) return;
          const files = performance
            .getEntriesByType('resource')
            .map((e) => new URL(e.name).pathname)
            .filter((p) => p.startsWith('/_next/static/'));
          reg.active?.postMessage({ type: 'warm', files });
        })
        .catch(() => undefined);
    }
    void restoreQueueFromBackup().then((n) => {
      if (n) toast.info(`${n} enregistrement(s) hors connexion retrouvé(s) dans la copie de secours.`);
    });
    const first = setTimeout(sync, 1500);
    const every = setInterval(sync, 30000);
    window.addEventListener('online', sync);
    window.addEventListener(QUEUE_EVENT, sync);
    return () => {
      clearTimeout(first);
      clearInterval(every);
      window.removeEventListener('online', sync);
      window.removeEventListener(QUEUE_EVENT, sync);
    };
  }, [sync]);

  // Sans internet, la navigation interne de Next.js ne peut pas charger la page
  // suivante : on ouvre la page entière, servie par le service worker.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (navigator.onLine || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target || a.origin !== location.origin) return;
      e.preventDefault();
      e.stopPropagation();
      location.href = a.href;
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  if (online && mine.length === 0) return null;

  const label = refused.length
    ? `${refused.length} refusé${refused.length > 1 ? 's' : ''}`
    : late.length
      ? `${late.length} en attente depuis plus de 24 h`
    : !online
      ? `Hors connexion${waiting.length ? ` · ${waiting.length} en attente` : ''}`
      : busy
        ? 'Envoi en cours…'
        : `${waiting.length} en attente d’envoi`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`no-print fixed bottom-24 left-3 z-40 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold shadow-lg md:bottom-4 ${
          refused.length || late.length ? 'bg-red-600 text-white' : online ? 'bg-forest text-forest-foreground' : 'bg-amber-500 text-black'
        }`}
        aria-live="polite"
      >
        {refused.length || late.length ? (
          <TriangleAlert className="size-4" aria-hidden />
        ) : !online ? (
          <CloudOff className="size-4" aria-hidden />
        ) : busy ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <UploadCloud className="size-4" aria-hidden />
        )}
        {label}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl">Enregistrements hors connexion</DialogTitle>
            {late.length > 0 && (
              <p className="rounded-lg bg-red-50 p-2 text-sm font-semibold text-red-800">
                Certains attendent depuis plus de 24 h : connectez cet appareil à internet (wifi ou données) et gardez cette page
                ouverte. S’ils ne partent toujours pas, prévenez l’administrateur.
              </p>
            )}
            <DialogDescription>
              {online
                ? 'Ils sont envoyés automatiquement. Gardez cette page ouverte jusqu’à la fin de l’envoi.'
                : 'Pas d’internet : tout est gardé sur cet appareil et partira dès le retour de la connexion. Ne videz pas les données du navigateur.'}
            </DialogDescription>
          </DialogHeader>
          {mine.length === 0 ? (
            <p className="text-sm text-muted-foreground">Rien en attente.</p>
          ) : (
            <ul className="grid gap-2">
              {mine.map((i) => (
                <li key={i.key} className={`rounded-xl border p-3 text-sm ${i.error ? 'border-red-300 bg-red-50' : ''}`}>
                  <p className="font-semibold">{describe(i, currency)}</p>
                  <p className="text-xs text-muted-foreground">Noté le {new Date(i.createdAt).toLocaleString('fr-FR')}</p>
                  {i.error && (
                    <>
                      <p className="mt-1 font-semibold text-red-800">Refusé : {i.error}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => retryItem(i.key)}>
                          <RefreshCw aria-hidden /> Réessayer
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setToRemove(i)}>
                          <Trash2 aria-hidden /> Retirer
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {online && waiting.length > 0 && (
            <Button onClick={sync} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <UploadCloud aria-hidden />} Envoyer maintenant
            </Button>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toRemove} onOpenChange={(o) => !o && setToRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retirer cet enregistrement ?</AlertDialogTitle>
            <AlertDialogDescription>
              {toRemove ? describe(toRemove, currency) : ''}. Il ne sera jamais envoyé : notez-le à la main pour l’administrateur.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Garder</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (toRemove) removeFromQueue(toRemove.key);
                setToRemove(null);
              }}
            >
              Retirer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
