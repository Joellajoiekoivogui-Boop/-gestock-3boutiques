import { describe, expect, it } from 'vitest';
import { navFor } from '@/components/app/nav';
import { POOL_SHOP_ID } from '@/lib/pool';

const cashier = (shop_id: string) => ({ role: 'cashier' as const, permissions: {}, is_active: true, shop_id });
const hrefs = (p: ReturnType<typeof cashier>) => navFor(p as never).flatMap((s) => s.items.map((i) => i.href));
const NP1 = '00000000-0000-4000-8000-000000000001';

describe('espace caissière', () => {
  it('« Mes crédits » pour les caissières des deux boutiques', () => {
    expect(hrefs(cashier(NP1))).toContain('/credits');
    expect(hrefs(cashier(POOL_SHOP_ID))).toContain('/credits');
  });
  it('aucune page d’administration dans son menu', () => {
    for (const shop of [NP1, POOL_SHOP_ID]) expect(hrefs(cashier(shop)).filter((h) => h.startsWith('/admin'))).toEqual([]);
  });
});
