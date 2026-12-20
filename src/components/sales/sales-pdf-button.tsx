'use client';

import { FileDown, FileSpreadsheet, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { buildSalesPdf, downloadBytes } from '@/lib/sales-pdf';
import type { PdfSalesPayload } from '@/lib/sales-pdf-data';
import { salesXlsxBlob } from '@/lib/sheet-file';

/** Télécharge la liste des ventes filtrées en PDF ou en Excel (ré-importables). */
export function SalesPdfButton({ query, kind = 'pdf' }: { query: string; kind?: 'pdf' | 'xlsx' }) {
  const label = kind === 'pdf' ? 'PDF' : 'Excel';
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
      const name = `ventes-${new Date().toISOString().slice(0, 10)}`;
      if (kind === 'pdf') downloadBytes(await buildSalesPdf(payload), `${name}.pdf`);
      else
        downloadBytes(
          new Uint8Array(await (await salesXlsxBlob(payload)).arrayBuffer()),
          `${name}.xlsx`,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
      if (payload.sales.length >= 2000) toast.info(`${label} limité aux 2 000 ventes les plus récentes : affinez les filtres.`);
    } catch {
      toast.error(`Le fichier ${label} n’a pas pu être généré. Vérifiez la connexion et réessayez.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" onClick={run} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" /> : kind === 'pdf' ? <FileDown /> : <FileSpreadsheet />} Télécharger en {label}
    </Button>
  );
}
