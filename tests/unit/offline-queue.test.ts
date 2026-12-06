import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enqueue, pendingQuantities, provisionalNumber, readQueue, removeFromQueue, syncQueue, type QueueItem } from '@/lib/offline/queue';

// Navigateur simulé : stockage local et événements (IndexedDB absent : la copie de secours est ignorée).
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal('window', { dispatchEvent: () => true });
  vi.stubGlobal('CustomEvent', class {});
  vi.stubGlobal('indexedDB', undefined);
});

const sale = (key: string, userId = 'u1', items = [{ productId: 'riz', quantity: 2 }]) => ({
  key,
  userId,
  kind: 'sale' as const,
  payload: { items, paymentMethod: 'cash', discount: 0, idempotencyKey: key },
  info: { total: 1, count: 1, number: provisionalNumber(key) },
});

describe('file hors connexion', () => {
  it('numéro provisoire stable et lisible', () => {
    expect(provisionalNumber('1a2b3c4d-0000-4000-8000-000000000000')).toBe('HL-1A2B3C4D');
  });

  it('garde un seul élément par clé (pas de doublon)', () => {
    enqueue(sale('11111111-1111-4111-8111-111111111111'));
    enqueue(sale('11111111-1111-4111-8111-111111111111'));
    expect(readQueue()).toHaveLength(1);
    removeFromQueue('11111111-1111-4111-8111-111111111111');
    expect(readQueue()).toHaveLength(0);
  });

  it('additionne les quantités des ventes en attente (stock tenu à jour)', () => {
    const list = [
      sale('a', 'u1', [{ productId: 'riz', quantity: 2 }]),
      sale('b', 'u1', [
        { productId: 'riz', quantity: 1 },
        { productId: 'huile', quantity: 3 },
      ]),
      { key: 'c', userId: 'u1', kind: 'expense', payload: { label: 'x', amount: 1 } },
    ] as unknown as QueueItem[];
    const m = pendingQuantities(list);
    expect(m.get('riz')).toBe(3);
    expect(m.get('huile')).toBe(3);
  });

  it('envoie, garde les refus et ne touche pas aux éléments d’un autre utilisateur', async () => {
    enqueue(sale('22222222-2222-4222-8222-222222222222'));
    enqueue({ key: '33333333-3333-4333-8333-333333333333', userId: 'u1', kind: 'expense', payload: { label: 'Sachets', amount: 5000 } });
    enqueue({ key: '44444444-4444-4444-8444-444444444444', userId: 'u2', kind: 'purchase', payload: { label: 'Riz', quantity: null, note: null } });
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as { kind: string };
        calls.push(body.kind);
        const answer = body.kind === 'expense' ? { ok: false, error: 'Refusé', retry: false } : { ok: true };
        return { status: 200, ok: true, json: async () => answer };
      }),
    );
    const r = await syncQueue('u1');
    expect(r).toEqual({ sent: 1, failed: 1 });
    expect(calls).toEqual(['sale', 'expense']);
    const left = readQueue();
    expect(left.map((i) => i.userId + ':' + (i.error ?? 'attente'))).toEqual(['u1:Refusé', 'u2:attente']);
  });

  it('s’arrête sans rien perdre quand le réseau est coupé', async () => {
    enqueue(sale('55555555-5555-4555-8555-555555555555'));
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await syncQueue('u1')).toEqual({ sent: 0, failed: 0 });
    expect(readQueue()).toHaveLength(1);
  });
});
