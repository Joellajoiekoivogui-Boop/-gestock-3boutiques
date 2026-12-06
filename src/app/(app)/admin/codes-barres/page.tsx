import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { requireAdmin } from '@/lib/auth';
import { getShopScope } from '@/lib/shop';
import { createClient } from '@/lib/supabase/server';
import { BarcodeManager } from './barcode-manager';

export const metadata: Metadata = { title: 'Codes-barres' };

export default async function BarcodesPage() {
  await requireAdmin();
  const supabase = await createClient();
  const scope = await getShopScope();
  let pq = supabase.from('products').select('id, name, shop_id').eq('is_archived', false).order('name').limit(3000);
  if (scope.current) pq = pq.eq('shop_id', scope.current.id);
  const [products, codes] = await Promise.all([pq, supabase.from('product_barcodes').select('code, product_id')]);
  if (products.error) throw new Error(products.error.message);
  const byProduct = new Map<string, string[]>();
  for (const c of codes.data ?? []) byProduct.set(c.product_id, [...(byProduct.get(c.product_id) ?? []), c.code]);
  const shopName = new Map(scope.shops.map((s) => [s.id, s.name]));

  return (
    <>
      <PageHeader
        title="Codes-barres"
        description="Scannez le code d’un article (lecteur ou saisie) pour le relier au produit. À la caisse, scanner le code ajoute le produit au panier."
      />
      <BarcodeManager
        available={!codes.error}
        products={(products.data ?? []).map((p) => ({
          id: p.id,
          name: p.name,
          shop: scope.current ? null : (shopName.get(p.shop_id) ?? null),
          codes: byProduct.get(p.id) ?? [],
        }))}
      />
    </>
  );
}
