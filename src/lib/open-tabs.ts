// Notes ouvertes (additions) de la caisse, gardées sur l'appareil.
// - Addition ouverte : on imprime une note provisoire, le client recommande,
//   on complète la même note, puis on encaisse une seule fois.
// - Complément : une vente déjà encaissée est « rouverte » ; seules les
//   nouvelles lignes sont encaissées, le ticket reprend tout.
// Gardées dans le navigateur : elles marchent sans internet. Une note ne
// réserve pas de stock ; la vente est validée par le serveur à l'encaissement.
import type { ReceiptGroup } from '@/lib/receipt-groups';
import type { CartLine } from '@/lib/cart';

export type TicketLine = { name: string; quantity: number; unitPrice: number; lineTotal: number; group?: ReceiptGroup };

/** Vente déjà encaissée que l'on complète. */
export type PreviousSale = { receiptNumber: string; lines: TicketLine[]; total: number };

export type OpenTab = {
  id: string;
  /** Table, client… (« Table 3 »). */
  label: string;
  lines: CartLine[];
  userId: string;
  createdAt: string;
  updatedAt: string;
  /** Dernière impression de la note. */
  printedAt: string | null;
  previous: PreviousSale | null;
};

const STORE = 'mg-open-tabs';
export const TABS_EVENT = 'mg-open-tabs-change';

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readTabs(userId?: string): OpenTab[] {
  const s = storage();
  if (!s) return [];
  try {
    const list = JSON.parse(s.getItem(STORE) ?? '[]') as OpenTab[];
    const ok = Array.isArray(list) ? list.filter((t) => t && t.id && Array.isArray(t.lines)) : [];
    return userId ? ok.filter((t) => t.userId === userId) : ok;
  } catch {
    return [];
  }
}

function writeTabs(list: OpenTab[]) {
  const s = storage();
  if (!s) return;
  s.setItem(STORE, JSON.stringify(list));
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(TABS_EVENT));
}

/** Crée ou met à jour une note (même id = même note). */
export function saveTab(tab: Omit<OpenTab, 'createdAt' | 'updatedAt'> & { createdAt?: string }): OpenTab {
  const now = new Date().toISOString();
  const list = readTabs();
  const old = list.find((t) => t.id === tab.id);
  const full: OpenTab = { ...tab, createdAt: old?.createdAt ?? tab.createdAt ?? now, updatedAt: now };
  writeTabs([...list.filter((t) => t.id !== tab.id), full]);
  return full;
}

export function removeTab(id: string) {
  writeTabs(readTabs().filter((t) => t.id !== id));
}

export function tabTotal(tab: Pick<OpenTab, 'lines'>): number {
  return tab.lines.reduce((n, l) => n + l.unitPrice * l.quantity, 0);
}

/** Note libre du reçu enregistrée avec la vente (500 caractères au plus). */
export function saleNoteFor(tab: Pick<OpenTab, 'label' | 'previous'> | null): string | undefined {
  if (!tab) return undefined;
  const text = tab.previous ? `Complément du reçu ${tab.previous.receiptNumber}` : `Addition : ${tab.label}`;
  return text.slice(0, 500);
}

/** Lignes du panier en lignes de ticket. */
export function ticketLines(lines: CartLine[], groupFor?: (productId: string) => ReceiptGroup): TicketLine[] {
  return lines.map((l) => ({ name: l.name, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.unitPrice * l.quantity, group: groupFor?.(l.productId) }));
}
