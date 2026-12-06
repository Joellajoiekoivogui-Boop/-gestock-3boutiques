// File d'attente hors connexion de la caisse : ventes, dépenses et achats
// notés sans internet sont gardés sur l'appareil, puis envoyés dès le retour
// de la connexion. Chaque élément a une clé unique : un renvoi (réponse perdue)
// ne crée jamais de doublon côté serveur.
import type { SaleInput } from '@/lib/validation';

export type QueuedSale = {
  kind: 'sale';
  payload: SaleInput;
  /** Pour l'affichage et le ticket provisoire. */
  info: { total: number; count: number; number: string };
};
export type QueuedExpense = { kind: 'expense'; payload: { label: string; amount: number } };
export type QueuedPurchase = { kind: 'purchase'; payload: { label: string; quantity: string | null; note: string | null; urgent?: boolean } };

export type QueuedPool = {
  kind: 'pool';
  payload: { kind: 'journee' | 'nuitee'; quantity: number; payment: 'cash' | 'orange_money' };
  /** Pour l'affichage (le prix est recalculé par la base). */
  info: { label: string; unitPrice: number };
};

export type QueueItem = (QueuedSale | QueuedExpense | QueuedPurchase | QueuedPool) & {
  key: string;
  userId: string;
  createdAt: string;
  tries: number;
  /** Refus du serveur (ex. stock insuffisant) : l'élément attend une décision. */
  error: string | null;
};

const STORE = 'mg-offline-queue';
export const QUEUE_EVENT = 'mg-offline-queue-change';

export function readQueue(): QueueItem[] {
  try {
    const raw = localStorage.getItem(STORE);
    const list = raw ? (JSON.parse(raw) as QueueItem[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeQueue(list: QueueItem[]) {
  const raw = JSON.stringify(list);
  localStorage.setItem(STORE, raw);
  void backupPut(raw);
  window.dispatchEvent(new CustomEvent(QUEUE_EVENT));
}

// ───────── Copie de secours dans IndexedDB ─────────
// Si le stockage principal est vidé (nettoyage du navigateur, manque de place),
// la file est reprise de cette copie au prochain démarrage.
const DB = 'mg-caisse';
function idb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
async function backupPut(raw: string) {
  const db = await idb();
  if (!db) return;
  try {
    db.transaction('kv', 'readwrite').objectStore('kv').put(raw, STORE);
  } catch {
    // copie impossible : la file principale reste valable
  }
}
async function backupGet(): Promise<string | null> {
  const db = await idb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction('kv', 'readonly').objectStore('kv').get(STORE);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Au démarrage : reprend les éléments de la copie de secours absents de la file. */
export async function restoreQueueFromBackup(): Promise<number> {
  const raw = await backupGet();
  if (!raw) return 0;
  let saved: QueueItem[] = [];
  try {
    saved = JSON.parse(raw) as QueueItem[];
  } catch {
    return 0;
  }
  const current = readQueue();
  const keys = new Set(current.map((i) => i.key));
  const missing = Array.isArray(saved) ? saved.filter((i) => i && i.key && !keys.has(i.key)) : [];
  // Seulement si la file principale a été perdue (vide) : sinon la copie peut
  // contenir des éléments déjà envoyés.
  if (current.length > 0 || missing.length === 0) return 0;
  writeQueue(missing);
  return missing.length;
}

/** Quantités des ventes pas encore envoyées, par produit (stock tenu à jour hors connexion). */
export function pendingQuantities(list: QueueItem[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const i of list) {
    if (i.kind !== 'sale') continue;
    for (const it of i.payload.items ?? []) m.set(it.productId, (m.get(it.productId) ?? 0) + Number(it.quantity));
  }
  return m;
}

// ───────── Dernier ticket imprimé (réimpression, même sans internet) ─────────
const LAST = 'mg-last-ticket';
export function saveLastTicket(ticket: unknown) {
  try {
    localStorage.setItem(LAST, JSON.stringify(ticket));
    window.dispatchEvent(new CustomEvent(QUEUE_EVENT));
  } catch {
    // stockage plein : pas de réimpression possible, la vente reste valable
  }
}
export function readLastTicket<T>(): T | null {
  try {
    const raw = localStorage.getItem(LAST);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export type NewQueueItem = (QueuedSale | QueuedExpense | QueuedPurchase | QueuedPool) & { key: string; userId: string; createdAt?: string };

export function enqueue(item: NewQueueItem): QueueItem {
  const full = { createdAt: new Date().toISOString(), ...item, tries: 0, error: null } as QueueItem;
  const list = readQueue().filter((i) => i.key !== full.key);
  list.push(full);
  writeQueue(list);
  return full;
}

export function removeFromQueue(key: string) {
  writeQueue(readQueue().filter((i) => i.key !== key));
}

function patch(key: string, change: Partial<QueueItem>) {
  writeQueue(readQueue().map((i) => (i.key === key ? ({ ...i, ...change } as QueueItem) : i)));
}

/** Remet un élément refusé dans la file (après correction du stock, par exemple). */
export function retryItem(key: string) {
  patch(key, { error: null });
}

/** Numéro provisoire imprimé sur un ticket hors connexion (le vrai numéro arrive à l'envoi). */
export function provisionalNumber(key: string): string {
  return `HL-${key.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

type SyncAnswer = { ok: true } | { ok: false; error: string; retry: boolean };

let running: Promise<{ sent: number; failed: number }> | null = null;

/**
 * Envoie les éléments en attente de l'utilisateur connecté.
 * S'arrête à la première coupure ; un refus du serveur est noté sur l'élément.
 */
export function syncQueue(userId: string): Promise<{ sent: number; failed: number }> {
  if (running) return running;
  running = (async () => {
    let sent = 0;
    let failed = 0;
    for (const item of readQueue()) {
      if (item.userId !== userId || item.error) continue;
      let answer: SyncAnswer;
      try {
        const res = await fetch('/api/caisse/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          cache: 'no-store',
          body: JSON.stringify({ key: item.key, kind: item.kind, payload: item.payload, createdAt: item.createdAt }),
        });
        if (res.status === 401) break; // session expirée : on réessaiera après reconnexion
        if (!res.ok && res.status >= 500) break;
        answer = (await res.json()) as SyncAnswer;
      } catch {
        break; // pas de connexion
      }
      if (answer.ok) {
        removeFromQueue(item.key);
        sent++;
      } else if (answer.retry) {
        patch(item.key, { tries: item.tries + 1 });
        break;
      } else {
        patch(item.key, { tries: item.tries + 1, error: answer.error });
        failed++;
      }
    }
    return { sent, failed };
  })().finally(() => {
    running = null;
  });
  return running;
}
