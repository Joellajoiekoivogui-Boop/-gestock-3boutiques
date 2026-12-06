import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { DayPicker, parseDay } from '@/components/app/day-picker';
import { PageHeader } from '@/components/app/page-header';
import { getSettings, requireUser } from '@/lib/auth';
import { todayIn } from '@/lib/dates';
import { isAdmin } from '@/lib/permissions';
import { canUsePool, POOL_DEFAULT_PRICES, POOL_SHOP_ID, type PoolPrice } from '@/lib/pool';
import { createClient } from '@/lib/supabase/server';
import { PoolDesk } from './pool-desk';

export const metadata: Metadata = { title: 'Piscine' };

// Tickets de piscine de Nabele Plus 2 : vente à part (pas dans les ventes du
// restaurant), un ticket imprimé par personne, utilisable sans internet.
export default async function PoolPage({ searchParams }: PageProps<'/pos/piscine'>) {
  const session = await requireUser();
  if (!canUsePool(session.profile)) redirect('/pos');
  const admin = isAdmin(session.profile);
  const params = await searchParams;
  const settings = await getSettings();
  const tz = settings?.timezone ?? 'Africa/Conakry';
  const today = todayIn(tz);
  // La caissière voit sa journée ; l'administrateur peut revoir un autre jour.
  const day = admin ? parseDay(params.jour, today) : today;
  const supabase = await createClient();

  const [pricesRes, salesRes, shopRes] = await Promise.all([
    supabase.from('pool_prices').select('kind, label, price'),
    supabase
      .from('pool_sales')
      .select('id, client_key, ticket_number, kind, label, unit_price, quantity, total, payment_method, user_name, sold_at, business_date, cancelled_at, cancel_reason')
      .eq('business_date', day)
      .order('sold_at', { ascending: false })
      .limit(1000),
    supabase.from('shops').select('name').eq('id', POOL_SHOP_ID).maybeSingle(),
  ]);
  const available = !pricesRes.error && !salesRes.error;
  const prices: PoolPrice[] = POOL_DEFAULT_PRICES.map((d) => {
    const row = pricesRes.data?.find((p) => p.kind === d.kind);
    return row ? { kind: d.kind, label: row.label, price: Number(row.price) } : d;
  });

  return (
    <>
      <PageHeader
        title="Piscine"
        description="Tickets de piscine de Nabele Plus 2, vendus à part du restaurant. Un ticket par personne, même sans internet."
        actions={admin ? <DayPicker basePath="/pos/piscine" day={day} today={today} /> : undefined}
      />
      <PoolDesk
        userId={session.userId}
        isAdmin={admin}
        available={available}
        prices={prices}
        currency={settings?.currency ?? 'GNF'}
        timeZone={tz}
        shopName={shopRes.data?.name ?? 'Nabele Plus 2'}
        brandName={settings?.name ?? 'MassaGui Fils SARL.U'}
        cashierName={session.profile.full_name || session.profile.email || 'Caissier'}
        day={day}
        isToday={day === today}
        rows={(salesRes.data ?? []).map((r) => ({ ...r, unit_price: Number(r.unit_price), total: Number(r.total) }))}
      />
    </>
  );
}
