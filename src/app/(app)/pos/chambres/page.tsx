import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/app/page-header';
import { getSettings, requireUser } from '@/lib/auth';
import { isAdmin } from '@/lib/permissions';
import { canUseRooms, ROOM_DEFAULT_PRICE, ROOMS_SHOP_ID } from '@/lib/rooms';
import { createClient } from '@/lib/supabase/server';
import { RoomsDesk } from './rooms-desk';

export const metadata: Metadata = { title: 'Chambres' };

// Chambres de Nabele Plus 2 : libres / occupées, arrivée, départ et facture des nuits.
export default async function RoomsPage() {
  const session = await requireUser();
  if (!canUseRooms(session.profile)) redirect('/pos');
  const admin = isAdmin(session.profile);
  const settings = await getSettings();
  const supabase = await createClient();

  const [roomsRes, staysRes, recentRes, methodsRes, productRes] = await Promise.all([
    supabase.from('rooms').select('id, name, sort_order').eq('is_active', true).order('sort_order').order('name'),
    supabase.from('room_stays').select('*').eq('status', 'occupied'),
    supabase.from('room_stays').select('*').neq('status', 'occupied').order('checked_out_at', { ascending: false }).limit(15),
    supabase.from('payment_methods').select('code, label').eq('is_active', true).order('sort_order'),
    supabase
      .from('products')
      .select('price, categories(name)')
      .eq('shop_id', ROOMS_SHOP_ID)
      .eq('is_archived', false)
      .ilike('name', 'chambre%')
      .limit(5),
  ]);
  const available = !roomsRes.error && !staysRes.error;
  const roomProduct = (productRes.data ?? []).find((p) => /chambre/i.test((p.categories as { name: string } | null)?.name ?? ''));
  const names = new Map((roomsRes.data ?? []).map((r) => [r.id, r.name] as const));

  return (
    <>
      <PageHeader
        title="Chambres"
        description="Nabele Plus 2 · chambres libres et occupées, arrivée des clients, départ et facture des nuits."
      />
      <RoomsDesk
        isAdmin={admin}
        available={available}
        hasProduct={!!roomProduct}
        price={roomProduct ? Number(roomProduct.price) : ROOM_DEFAULT_PRICE}
        currency={settings?.currency ?? 'GNF'}
        timeZone={settings?.timezone ?? 'Africa/Conakry'}
        rooms={roomsRes.data ?? []}
        stays={staysRes.data ?? []}
        recent={(recentRes.data ?? []).map((s) => ({ ...s, room_name: names.get(s.room_id) ?? '—' }))}
        methods={(methodsRes.data ?? []).filter((m) => m.code !== 'other')}
      />
    </>
  );
}
