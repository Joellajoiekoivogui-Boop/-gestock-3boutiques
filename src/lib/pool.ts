// Tickets de piscine : vendus à Nabele Plus 2, à part des ventes du restaurant.
export const POOL_SHOP_ID = '00000000-0000-4000-8000-000000000002';

export type PoolKind = 'journee' | 'nuitee';
export type PoolPayment = 'cash' | 'orange_money';
export type PoolPrice = { kind: PoolKind; label: string; price: number };

// Prix de départ (les mêmes que la migration) : utilisés seulement tant que la
// table des prix n'est pas encore créée. La base refait toujours le calcul.
export const POOL_DEFAULT_PRICES: PoolPrice[] = [
  { kind: 'journee', label: 'Journée', price: 50000 },
  { kind: 'nuitee', label: 'Nuitée', price: 70000 },
];

// Horaires d'accès imprimés sur le ticket.
export const POOL_HOURS: Record<PoolKind, string> = { journee: 'de 12h à 18h', nuitee: 'de 20h à minuit' };

export const POOL_PAYMENT_LABELS: Record<PoolPayment, string> = { cash: 'Espèces', orange_money: 'Orange Money' };

export function canUsePool(profile: { role: string; shop_id?: string | null }): boolean {
  return profile.role === 'admin' || profile.shop_id === POOL_SHOP_ID;
}

/** Numéro du ticket, le même avant et après l'envoi (tiré de la clé de la vente). */
export function poolTicketNumber(key: string): string {
  return `PS-${key.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}
