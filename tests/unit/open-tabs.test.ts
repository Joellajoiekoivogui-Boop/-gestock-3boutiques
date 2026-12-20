import { beforeEach, describe, expect, it } from 'vitest';
import { readTabs, removeTab, saleNoteFor, saveTab, tabTotal, ticketLines } from '@/lib/open-tabs';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
});

const line = (productId: string, unitPrice: number, quantity: number) => ({ productId, name: productId, unitPrice, quantity, maxQuantity: null });

describe('notes ouvertes', () => {
  beforeEach(() => mem.clear());

  it('crée, complète puis retire une note, par caissier', () => {
    saveTab({ id: 't1', label: 'Table 3', lines: [line('heineken', 30000, 2)], userId: 'u1', printedAt: null, previous: null });
    saveTab({ id: 't2', label: 'Bar', lines: [line('coca', 15000, 1)], userId: 'u2', printedAt: null, previous: null });
    const first = readTabs('u1')[0]!;
    saveTab({ ...first, lines: [...first.lines, line('coca', 15000, 1)] });
    const tabs = readTabs('u1');
    expect(tabs).toHaveLength(1);
    expect(tabs[0]!.createdAt).toBe(first.createdAt);
    expect(tabTotal(tabs[0]!)).toBe(75000);
    removeTab('t1');
    expect(readTabs('u1')).toHaveLength(0);
    expect(readTabs('u2')).toHaveLength(1);
  });

  it('note du reçu : addition ou complément', () => {
    expect(saleNoteFor(null)).toBeUndefined();
    expect(saleNoteFor({ label: 'Table 3', previous: null })).toBe('Addition : Table 3');
    expect(saleNoteFor({ label: 'x', previous: { receiptNumber: 'MG-2026-000022', lines: [], total: 1 } })).toBe('Complément du reçu MG-2026-000022');
  });

  it('lignes de ticket', () => {
    expect(ticketLines([line('a', 1000, 3)])).toEqual([{ name: 'a', quantity: 3, unitPrice: 1000, lineTotal: 3000 }]);
  });

  it('stockage illisible : aucune note, pas d’erreur', () => {
    mem.set('mg-open-tabs', '{oups');
    expect(readTabs()).toEqual([]);
  });
});
