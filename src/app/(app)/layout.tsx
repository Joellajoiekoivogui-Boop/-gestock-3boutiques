import { AppShell } from '@/components/app/app-shell';
import { OfflineSync } from '@/components/app/offline-sync';
import { getSettings, requireUser } from '@/lib/auth';
import { isAdmin } from '@/lib/permissions';
import { getCashierScreens } from '@/lib/screens';
import { getShopScope } from '@/lib/shop';
import { createClient } from '@/lib/supabase/server';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireUser();
  const admin = isAdmin(session.profile);
  const urgentQuery = async () => {
    if (!admin) return 0;
    const supabase = await createClient();
    const { count, error } = await supabase
      .from('purchase_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .eq('urgent', true);
    return error ? 0 : (count ?? 0);
  };
  const [settings, scope, screens, urgentCount] = await Promise.all([
    getSettings(),
    getShopScope(),
    admin ? Promise.resolve(null) : getCashierScreens(session.userId),
    urgentQuery(),
  ]);
  return (
    <AppShell
      profile={session.profile}
      screens={screens}
      urgentCount={urgentCount}
      brand={{ name: settings?.name ?? 'MassaGui Fils SARL.U', logoUrl: settings?.logo_url ?? null }}
      shop={{
        choices: scope.canChoose ? scope.shops.map(({ id, name }) => ({ id, name })) : [],
        currentId: scope.current?.id ?? null,
        label: scope.current?.name ?? null,
      }}
    >
      {children}
      <OfflineSync userId={session.userId} currency={settings?.currency ?? 'GNF'} />
    </AppShell>
  );
}
