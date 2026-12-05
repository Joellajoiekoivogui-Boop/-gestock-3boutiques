import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { getSettings, requireUser } from '@/lib/auth';
import { isAdmin } from '@/lib/permissions';
import { getShopScope, shopNames } from '@/lib/shop';
import { createClient } from '@/lib/supabase/server';
import { PurchaseList } from './purchase-list';

export const metadata: Metadata = { title: 'Achats à effectuer' };

// Liste des achats à effectuer de la boutique : la caissière note ce qui
// manque (même sans internet), on coche quand c'est acheté.
export default async function PurchasesPage() {
  const session = await requireUser();
  const admin = isAdmin(session.profile);
  const [settings, scope] = await Promise.all([getSettings(), getShopScope()]);
  const supabase = await createClient();

  const base = () => {
    let q = supabase
      .from('purchase_requests')
      .select('id, client_key, shop_id, label, quantity, note, status, created_by_name, created_at, done_at, done_by_name');
    // RLS limite déjà le caissier à sa boutique ; l'administrateur filtre sur la boutique choisie.
    if (admin && scope.current) q = q.eq('shop_id', scope.current.id);
    return q;
  };
  const [open, done, names] = await Promise.all([
    base().eq('status', 'pending').order('created_at', { ascending: false }).limit(300),
    base().neq('status', 'pending').order('done_at', { ascending: false }).limit(30),
    admin ? shopNames() : Promise.resolve(null),
  ]);

  return (
    <>
      <PageHeader
        title="Achats à effectuer"
        description="Notez ce qui manque à la boutique. Sans internet, l’achat est gardé et envoyé au retour de la connexion."
      />
      <PurchaseList
        userId={session.userId}
        timeZone={settings?.timezone ?? 'Africa/Conakry'}
        available={!open.error}
        canAdd={!admin || !!session.profile.shop_id}
        open={open.data ?? []}
        done={done.data ?? []}
        shopNames={names ? Object.fromEntries(names) : null}
      />
    </>
  );
}
