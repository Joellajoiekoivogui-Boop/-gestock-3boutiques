'use client';

import { Loader2, ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { printCanvas, printErrorMessage } from '@/lib/thermal/printers';
import { recapCanvas, type Recap } from '@/lib/thermal/recap';
import { loadSettings } from '@/lib/thermal/settings';

/** Imprime un récapitulatif sur l'imprimante thermique choisie (ticket 58 ou 80 mm). */
export function RecapPrintButton({ recap, label = 'Ticket 58 mm' }: { recap: Recap; label?: string }) {
  const [busy, setBusy] = useState(false);
  async function print() {
    const saved = loadSettings();
    const S = saved.printer === 'page' ? { ...saved, printer: 'image' as const } : saved;
    setBusy(true);
    try {
      await printCanvas(await recapCanvas(recap, S), S);
      toast.success('Récapitulatif envoyé à l’imprimante.');
    } catch (e) {
      const msg = printErrorMessage(e);
      if (msg) toast.error(msg, { duration: 8000 });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant="outline" size="lg" onClick={print} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <ReceiptText aria-hidden />} {label}
    </Button>
  );
}
