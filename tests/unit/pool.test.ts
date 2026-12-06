import { describe, expect, it } from 'vitest';
import { navFor } from '@/components/app/nav';
import { canUsePool, POOL_SHOP_ID, poolTicketNumber } from '@/lib/pool';
import { poolDateParts } from '@/lib/thermal/pool-ticket';

const cashier = (shop_id: string | null) => ({ role: 'cashier' as const, permissions: {}, is_active: true, shop_id });
const hrefs = (p: ReturnType<typeof cashier>) => navFor(p as never).flatMap((s) => s.items.map((i) => i.href));

describe('piscine', () => {
  it('seuls les caissiers de Nabele Plus 2 (et l’admin) voient la piscine', () => {
    expect(hrefs(cashier(POOL_SHOP_ID))).toContain('/pos/piscine');
    expect(hrefs(cashier('00000000-0000-4000-8000-000000000001'))).not.toContain('/pos/piscine');
    expect(canUsePool({ role: 'admin', shop_id: null })).toBe(true);
    expect(canUsePool({ role: 'cashier', shop_id: null })).toBe(false);
  });
  it('numéro de ticket stable, tiré de la clé', () => {
    expect(poolTicketNumber('ab12cd34-0000-4000-8000-000000000000')).toBe('PS-AB12CD34');
  });
  it('date du ticket et nuit suivante, sans décalage horaire', () => {
    expect(poolDateParts('2026-12-31')).toEqual({ short: '31/12/2026', weekday: 'jeudi', next: '01/01/2027' });
  });
});
