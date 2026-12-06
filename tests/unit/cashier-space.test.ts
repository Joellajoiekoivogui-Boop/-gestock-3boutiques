import { describe, expect, it } from 'vitest';
import { navFor } from '@/components/app/nav';
import { POOL_SHOP_ID } from '@/lib/pool';
import { changeOwnPasswordSchema } from '@/lib/validation';

const cashier = (shop_id: string) => ({ role: 'cashier' as const, permissions: {}, is_active: true, shop_id });
const hrefs = (p: ReturnType<typeof cashier>) => navFor(p as never).flatMap((s) => s.items.map((i) => i.href));
const NP1 = '00000000-0000-4000-8000-000000000001';

describe('espace caissière', () => {
  it('« Mes crédits » pour les caissières des deux boutiques', () => {
    expect(hrefs(cashier(NP1))).toContain('/credits');
    expect(hrefs(cashier(POOL_SHOP_ID))).toContain('/credits');
  });
  it('« Mon mot de passe » pour chaque caissière', () => {
    for (const shop of [NP1, POOL_SHOP_ID]) expect(hrefs(cashier(shop))).toContain('/pos/mot-de-passe');
  });
  it('aucune page d’administration dans son menu', () => {
    for (const shop of [NP1, POOL_SHOP_ID]) expect(hrefs(cashier(shop)).filter((h) => h.startsWith('/admin'))).toEqual([]);
  });
});

describe('changer mon mot de passe', () => {
  const ok = { current: 'AncienMotDePasse1', password: 'Nouveau2026abc', confirm: 'Nouveau2026abc' };
  it('accepte un nouveau mot de passe valable et confirmé', () => {
    expect(changeOwnPasswordSchema.safeParse(ok).success).toBe(true);
  });
  it('refuse une confirmation différente, un mot de passe trop court ou identique à l’actuel', () => {
    expect(changeOwnPasswordSchema.safeParse({ ...ok, confirm: 'Autre2026abcd' }).success).toBe(false);
    expect(changeOwnPasswordSchema.safeParse({ ...ok, password: 'court1', confirm: 'court1' }).success).toBe(false);
    expect(changeOwnPasswordSchema.safeParse({ ...ok, password: ok.current, confirm: ok.current }).success).toBe(false);
    expect(changeOwnPasswordSchema.safeParse({ ...ok, current: '' }).success).toBe(false);
  });
});
