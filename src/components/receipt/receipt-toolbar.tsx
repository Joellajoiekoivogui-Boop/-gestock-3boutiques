'use client';

import { ArrowLeft, Download, Loader2, Printer, Settings2 } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PrinterSettingsDialog } from '@/components/receipt/printer-settings-dialog';
import { downloadReceiptPdf } from '@/components/receipt/receipt-pdf';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { ReceiptFormat } from '@/lib/database.types';
import { RECEIPT_FORMATS } from '@/lib/receipt';
import type { ReceiptData } from '@/lib/sales';
import { printErrorMessage, printTicket } from '@/lib/thermal/printers';
import { loadSettings, type PrintSettings } from '@/lib/thermal/settings';
import { ticketFromReceipt } from '@/lib/thermal/ticket';

// Règle @page adaptée au format : un ticket thermique reçoit une page de la
// hauteur exacte du reçu (pas de coupe au milieu, pas de papier gaspillé).
function applyPageRule(format: ReceiptFormat) {
  const id = 'receipt-page-rule';
  document.getElementById(id)?.remove();
  const style = document.createElement('style');
  style.id = id;
  if (format === 'a4') {
    style.textContent = '@page { size: A4; margin: 12mm; }';
  } else {
    const el = document.getElementById('receipt');
    const heightMm = el ? Math.ceil((el.offsetHeight * 25.4) / 96) + 4 : 200;
    const width = format === '58mm' ? 58 : 80;
    style.textContent = `@page { size: ${width}mm ${heightMm}mm; margin: 0; }`;
  }
  document.head.appendChild(style);
}

export function ReceiptToolbar({
  data,
  format,
  backHref,
  autoPrint,
}: {
  data: ReceiptData;
  format: ReceiptFormat;
  backHref: string;
  autoPrint: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Réglages lus au premier besoin (localStorage n'existe pas côté serveur).
  const [settings, setSettings] = useState<PrintSettings | null>(null);
  const printed = useRef(false);
  const ticket = useMemo(() => (settings ? ticketFromReceipt(data) : null), [data, settings]);

  const print = useCallback(
    async (given?: PrintSettings) => {
      const S = given ?? settings ?? loadSettings();
      // Imprimante thermique choisie (Bluetooth, Z108, ticket image) : on envoie le ticket image.
      if (S.printer !== 'page') {
        setPrinting(true);
        const id = toast.loading('Impression en cours…');
        try {
          await printTicket(ticketFromReceipt(data), S, (pct) => toast.loading(`Impression en cours… ${pct} %`, { id }));
          toast.success('Reçu envoyé à l’imprimante.', { id });
        } catch (e) {
          const msg = printErrorMessage(e);
          if (msg) toast.error(msg, { id, duration: 8000 });
          else toast.dismiss(id);
        } finally {
          setPrinting(false);
        }
        return;
      }
      applyPageRule(format);
      window.print();
    },
    [format, settings, data],
  );

  useEffect(() => {
    if (autoPrint && !printed.current) {
      printed.current = true;
      // Laisse le temps au reçu (et au logo) de s'afficher. Réglages lus ici
      // (localStorage n'existe pas côté serveur).
      const timer = setTimeout(() => {
        const S = loadSettings();
        setSettings(S);
        void print(S);
      }, 600);
      return () => clearTimeout(timer);
    }
  }, [autoPrint, print]);

  function changeFormat(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('format', value);
    params.delete('print');
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  async function download() {
    setDownloading(true);
    try {
      await downloadReceiptPdf(data, format);
    } catch {
      toast.error('Le PDF n’a pas pu être généré. Réessayez.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="no-print mb-6 flex flex-wrap items-center gap-2">
      <Button asChild variant="outline">
        <Link href={backHref}>
          <ArrowLeft /> Retour
        </Link>
      </Button>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Select value={format} onValueChange={changeFormat}>
          <SelectTrigger className="w-40" aria-label="Format du reçu">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RECEIPT_FORMATS.map((f) => (
              <SelectItem key={f.value} value={f.value}>
                {f.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={download} disabled={downloading}>
          {downloading ? <Loader2 className="animate-spin" /> : <Download />} PDF
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setSettings((cur) => cur ?? loadSettings());
            setSettingsOpen(true);
          }}
          aria-label="Réglages de l’imprimante"
        >
          <Settings2 /> <span className="hidden sm:inline">Imprimante</span>
        </Button>
        <Button onClick={() => void print()} disabled={printing}>
          {printing ? <Loader2 className="animate-spin" /> : <Printer />} Imprimer
        </Button>
      </div>
      {settings && ticket && (
        <PrinterSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} settings={settings} onChange={setSettings} sample={ticket} />
      )}
    </div>
  );
}
