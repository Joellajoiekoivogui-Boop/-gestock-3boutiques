import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { getSettings, requireUser } from '@/lib/auth';
import { isAdmin } from '@/lib/permissions';
import { getShopScope, shopNames } from '@/lib/shop';
import { requireScreen } from '@/lib/screens';
import { createClient } from '@/lib/supabase/server';
import { PurchaseList } from './purchase-list';

export const metadata: Metadata = { title: 'Achats à effectuer' };

// Liste des achats à effectuer de la boutique : la caissière note ce qui
// manque (même sans internet), on coche quand c'est acheté.
export default async function PurchasesPage() {
  const session = await requireUser();
  await requireScreen(session, 'achats');
  const admin = isAdmin(session.profile);
  const [settings, scope] = await Promise.all([getSettings(), getShopScope()]);
  const supabase = await createClient();

  const COLS = 'id, client_key, shop_id, label, quantity, note, status, created_by_name, created_at, done_at, done_by_name';
  const base = (cols: string) => {
    let q = supabase.from('purchase_requests').select(cols);
    // RLS limite déjà le caissier à sa boutique ; l'administrateur filtre sur la boutique choisie.
    if (admin && scope.current) q = q.eq('shop_id', scope.current.id);
    return q;
  };
  const load = async (cols: string) =>
    Promise.all([
      base(cols).eq('status', 'pending').order('created_at', { ascending: false }).limit(300),
      base(cols).neq('status', 'pending').order('done_at', { ascending: false }).limit(30),
    ]);
  // Colonne « urgent » : ajoutée par la 2e migration ; sans elle, on lit sans.
  let [open, done] = await load(`${COLS}, urgent`);
  if (open.error) [open, done] = await load(COLS);
  const names = admin ? await shopNames() : null;
  // Administrateur : produits suivis en stock, pour « Acheté → remettre en stock ».
  let products: { id: string; name: string; shop_id: string }[] = [];
  if (admin) {
    let pq = supabase.from('products').select('id, name, shop_id').eq('is_archived', false).eq('track_stock', true).order('name').limit(2000);
    if (scope.current) pq = pq.eq('shop_id', scope.current.id);
    products = (await pq).data ?? [];
  }
  type Row = Parameters<typeof PurchaseList>[0]['open'][number];
  const rows = (r: typeof open) => ((r.data ?? []) as unknown as Row[]).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));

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
        open={rows(open)}
        done={(done.data ?? []) as unknown as Row[]}
        shopNames={names ? Object.fromEntries(names) : null}
        products={products}
      />
    </>
  );
}
