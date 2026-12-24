// Chambres (hôtel) de Nabele Plus 2 : arrivée, départ, facture des nuits.
import { POOL_SHOP_ID } from '@/lib/pool';

export const ROOMS_SHOP_ID = POOL_SHOP_ID;
/** Prix de départ d'une nuit (le vrai prix est celui de l'article « Chambre (nuit) »). */
export const ROOM_DEFAULT_PRICE = 250000;

export function canUseRooms(profile: { role: string; shop_id?: string | null }): boolean {
  return profile.role === 'admin' || profile.shop_id === ROOMS_SHOP_ID;
}

/** Nuits écoulées depuis l'arrivée (au moins 1) : une nuit par date de calendrier passée. */
export function nightsSince(checkInIso: string, now = new Date(), timeZone = 'Africa/Conakry'): number {
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const a = Date.parse(day(new Date(checkInIso)) + 'T00:00:00Z');
  const b = Date.parse(day(now) + 'T00:00:00Z');
  return Math.max(1, Math.round((b - a) / 86400000));
}
