'use client';

import { MonitorSmartphone } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { LCD_TESTS, openCustomerDisplay } from '@/lib/customer-display';

// Bouton « Écran client » de la caisse, avec les essais de l'afficheur LED de la Z108.
export function CustomerDisplayButton({ className }: { className?: string }) {
  const [lcdOpen, setLcdOpen] = useState(false);
  const [results, setResults] = useState<Record<number, string>>({});
  const [current, setCurrent] = useState('');

  async function open() {
    const r = await openCustomerDisplay();
    if (r.kind === 'lcd') {
      setCurrent(window.AndroidPos?.lcdFormat?.() ?? '');
      setLcdOpen(true);
    } else if (r.kind === 'error') toast.error(r.message, { duration: 10000 });
    else if (r.kind === 'info') toast.info(r.message, { duration: 8000 });
    else toast.success(r.message);
  }

  const pos = typeof window !== 'undefined' ? window.AndroidPos : undefined;
  const currentLabel = LCD_TESTS.find((t) => t.use && t.use === current)?.label ?? current;

  return (
    <>
      <Button variant="outline" size="lg" className={className} onClick={open} aria-label="Écran client">
        <MonitorSmartphone aria-hidden /> <span className="hidden sm:inline">Écran client</span>
      </Button>
      <Dialog open={lcdOpen} onOpenChange={setLcdOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl">Essais écran client</DialogTitle>
            <DialogDescription>
              D’après le guide du Z108, l’écran client est un afficheur LED : il montre le montant à payer, mis à jour à chaque article.
              Touchez « Essayer » et regardez l’afficheur côté client. Si 160 000 s’affiche bien, touchez « Utiliser ».
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm">
            <b>Format utilisé :</b> {current && current !== 'off' ? currentLabel : 'aucun'}
          </p>
          <ul className="grid gap-2">
            {LCD_TESTS.map((t, i) => (
              <li
                key={t.label}
                className={`flex flex-wrap items-center gap-2 rounded-xl border p-2 ${t.use && t.use === current ? 'bg-primary/10' : ''}`}
              >
                <span className="min-w-40 flex-1 text-sm font-semibold">
                  {t.label}
                  {results[i] && <small className="block font-normal text-muted-foreground">Résultat : {results[i]}</small>}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setResults((r) => ({ ...r, [i]: pos?.lcdTest?.(t.action, t.w, t.h) ?? 'application trop ancienne' }))}
                >
                  Essayer
                </Button>
                {t.use && (
                  <Button
                    size="sm"
                    onClick={() => {
                      pos?.setLcdFormat?.(t.use);
                      setCurrent(t.use);
                      toast.success('Format mémorisé : le montant s’affichera à chaque article.');
                    }}
                  >
                    Utiliser
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <Button
            variant="outline"
            onClick={() => {
              pos?.setLcdFormat?.('off');
              setCurrent('off');
            }}
          >
            Ne plus utiliser l’afficheur client
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
