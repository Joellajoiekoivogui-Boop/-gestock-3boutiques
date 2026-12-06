import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { requireAdmin } from '@/lib/auth';
import { getShopScope } from '@/lib/shop';
import { createClient } from '@/lib/supabase/server';
import { CashierScreens } from './cashier-screens';
import { UsersManager } from './users-manager';

export const metadata: Metadata = { title: 'Utilisateurs' };

export default async function UsersPage() {
  const session = await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.from('profiles').select('*').order('is_active', { ascending: false }).order('full_name');
  if (error) throw new Error(error.message);
  const { shops } = await getShopScope();
  const screens = await supabase.from('cashier_screens').select('user_id, screens');
  const screensOf = new Map((screens.data ?? []).map((r) => [r.user_id, r.screens as string[]]));
  const shopName = new Map(shops.map((s) => [s.id, s.name]));
  const cashiers = (data ?? [])
    .filter((u) => u.role !== 'admin' && u.is_active)
    .map((u) => ({
      id: u.id,
      name: u.full_name || u.email || 'Caissier',
      shop: u.shop_id ? (shopName.get(u.shop_id) ?? null) : null,
      screens: screensOf.get(u.id) ?? null,
    }));

  return (
    <div>
      <PageHeader title="Utilisateurs" description="Comptes, rôles, boutiques et permissions du personnel." />
      <UsersManager
        users={data ?? []}
        currentUserId={session.userId}
        canManageAuth={Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)}
        shops={shops.map(({ id, name }) => ({ id, name }))}
      />
      <CashierScreens cashiers={cashiers} available={!screens.error} />
    </div>
  );
}
