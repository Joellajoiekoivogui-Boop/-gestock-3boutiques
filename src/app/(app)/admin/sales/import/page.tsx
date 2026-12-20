import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/app/page-header';
import { SalesImport } from '@/components/sales/sales-import';
import { Button } from '@/components/ui/button';
import { getSettings, requireAdmin } from '@/lib/auth';
import { getShopScope } from '@/lib/shop';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Importer un PDF ou un fichier Excel' };

export default async function SalesImportPage() {
  const session = await requireAdmin();
  const supabase = await createClient();
  const [settings, scope, products, payments] = await Promise.all([
    getSettings(),
    getShopScope(),
    supabase
      .from('products')
      .select('id, name, price, shop_id')
      .eq('is_archived', false)
      .eq('is_available', true)
      .order('name')
      .limit(5000),
    supabase.from('payment_methods').select('code, label').eq('is_active', true).order('sort_order'),
  ]);

  return (
    <div>
      <PageHeader
        title="Importer un PDF ou un fichier Excel"
        description="PDF (tous) et Excel / CSV acceptés. Les ventes absentes de l’historique y sont ajoutées ; vous pouvez ensuite modifier, ajouter et télécharger le PDF à jour."
        actions={
          <Button asChild variant="outline">
            <Link href="/admin/sales">Retour à l’historique</Link>
          </Button>
        }
      />
      <SalesImport
        products={(products.data ?? []).map((p) => ({ id: p.id, name: p.name, price: Number(p.price), shopId: p.shop_id }))}
        payments={payments.data ?? []}
        shops={(scope.current ? [scope.current] : scope.shops).map((s) => ({ id: s.id, name: s.name }))}
        allShops={scope.shops.map((s) => ({ id: s.id, name: s.name }))}
        currency={settings?.currency ?? 'GNF'}
        cashierName={session.profile.full_name}
      />
    </div>
  );
}
