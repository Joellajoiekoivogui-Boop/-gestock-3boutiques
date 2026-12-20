'use client';

import { FileDown, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { buildSalesPdf, downloadBytes } from '@/lib/sales-pdf';
import type { PdfSalesPayload } from '@/lib/sales-pdf-data';

/** Télécharge la liste des ventes filtrées en PDF (ré-importable). */
export function SalesPdfButton({ query }: { query: string }) {
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const res = await fetch(`/admin/sales/export?format=json${query ? `&${query}` : ''}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const payload = (await res.json()) as PdfSalesPayload;
      if (!payload.sales.length) {
        toast.info('Aucune vente à exporter avec ces filtres.');
        return;
      }
      const bytes = await buildSalesPdf(payload);
      downloadBytes(bytes, `ventes-${new Date().toISOString().slice(0, 10)}.pdf`);
      if (payload.sales.length >= 2000) toast.info('PDF limité aux 2 000 ventes les plus récentes : affinez les filtres.');
    } catch {
      toast.error('Le PDF n’a pas pu être généré. Vérifiez la connexion et réessayez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" onClick={run} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" /> : <FileDown />} Télécharger en PDF
    </Button>
  );
}
