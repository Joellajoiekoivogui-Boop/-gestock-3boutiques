import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SaleDetail } from '@/components/sales/sale-detail';
import { requirePermission } from '@/lib/auth';
import { getSaleDetails } from '@/lib/sales';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Détail de la vente' };

export default async function SaleDetailPage({ params }: PageProps<'/admin/sales/[id]'>) {
  const session = await requirePermission('view_all_sales');
  const { id } = await params;
  const data = await getSaleDetails(id);
  if (!data) notFound();

  const supabase = await createClient();
  const isAdmin = session.profile.role === 'admin';
  const [replacedBy, amendedFrom, products, payments] = await Promise.all([
    supabase.from('sales').select('id, receipt_number').eq('amended_from', id).maybeSingle(),
    data.sale.amended_from
      ? supabase.from('sales').select('id, receipt_number').eq('id', data.sale.amended_from).maybeSingle()
      : Promise.resolve({ data: null }),
    isAdmin
      ? supabase
          .from('products')
          .select('id, name, price, shop_id')
          .eq('shop_id', data.sale.shop_id)
          .eq('is_archived', false)
          .eq('is_available', true)
          .order('name')
          .limit(3000)
      : Promise.resolve({ data: null }),
    isAdmin ? supabase.from('payment_methods').select('code, label').eq('is_active', true).order('sort_order') : Promise.resolve({ data: null }),
  ]);

  return (
    <SaleDetail
      data={data}
      profile={session.profile}
      backHref="/admin/sales"
      links={{
        replacedBy: replacedBy.data ? { id: replacedBy.data.id, receipt: replacedBy.data.receipt_number } : null,
        amendedFrom: amendedFrom.data ? { id: amendedFrom.data.id, receipt: amendedFrom.data.receipt_number } : null,
      }}
      amend={
        isAdmin && products.data && payments.data
          ? {
              products: products.data.map((p) => ({ id: p.id, name: p.name, price: Number(p.price), shopId: p.shop_id })),
              payments: payments.data,
            }
          : undefined
      }
    />
  );
}
