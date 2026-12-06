import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { getSettings, requireUser } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import { getShopScope } from '@/lib/shop';
import { requireScreen } from '@/lib/screens';
import { createClient } from '@/lib/supabase/server';
import { ClosingForm, type Preview } from './closing-form';

export const metadata: Metadata = { title: 'Clôture de caisse' };

export default async function CashClosingPage() {
  const session = await requireUser();
  await requireScreen(session, 'cloture');
  const settings = await getSettings();
  const tz = settings?.timezone ?? 'Africa/Conakry';
  const supabase = await createClient();
  const scope = await getShopScope();
  const [preview, closings] = await Promise.all([
    supabase.rpc('cash_closing_preview'),
    supabase.from('cash_closings').select('*').eq('user_id', session.userId).order('created_at', { ascending: false }).limit(10),
  ]);
  const p = (preview.data ?? null) as Preview | null;

  return (
    <>
      <PageHeader
        title="Clôture de caisse"
        description="En fin de journée : comptez l’argent du tiroir. L’application calcule ce qui devrait s’y trouver et l’écart."
      />
      <ClosingForm
        available={!preview.error && !!p}
        preview={p}
        history={closings.data ?? []}
        currency={settings?.currency ?? 'GNF'}
        meta={{
          name: settings?.name ?? 'MassaGui Fils SARL.U',
          who: session.profile.full_name || session.profile.email || 'Caissier',
          shop: scope.current?.name ?? null,
        }}
        printedAtLabel={formatDateTime(new Date().toISOString(), tz)}
        timeZone={tz}
      />
    </>
  );
}
