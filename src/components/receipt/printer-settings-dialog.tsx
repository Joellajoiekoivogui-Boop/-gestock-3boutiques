'use client';

import { Bluetooth, Loader2, Printer, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { bluetoothAvailable, bt, btConnect, btForget, printErrorMessage, printTicket } from '@/lib/thermal/printers';
import { hasAndroidPos, PRINTER_LABELS, resetSettings, saveSettings, type PrinterKind, type PrintSettings } from '@/lib/thermal/settings';
import { ticketCanvas, type TicketData } from '@/lib/thermal/ticket';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: PrintSettings;
  onChange: (settings: PrintSettings) => void;
  /** Ticket montré dans l'aperçu et utilisé pour l'essai. */
  sample: TicketData;
};

// Fenêtre « Réglages de l'imprimante » : tous les réglages d'une imprimante
// thermique, avec un aperçu exact du ticket.
export function PrinterSettingsDialog({ open, onOpenChange, settings: S, onChange, sample }: Props) {
  const previewRef = useRef<HTMLDivElement>(null);
  const [btName, setBtName] = useState(bt.name);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) => {
    const next = { ...S, [key]: value };
    saveSettings(next);
    onChange(next);
  };

  // Aperçu en direct (même image que celle envoyée à l'imprimante).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const cv = await ticketCanvas(sample, S);
      if (cancelled || !previewRef.current) return;
      cv.className = 'mx-auto h-auto w-full max-w-[288px] [image-rendering:pixelated]';
      previewRef.current.replaceChildren(cv);
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, S, sample]);

  const printers = (Object.keys(PRINTER_LABELS) as PrinterKind[]).filter((p) => p !== 'zcs' || hasAndroidPos());

  async function connect() {
    try {
      await btConnect();
      setBtName(bt.name);
      toast.success(`Imprimante connectée : ${bt.name}`);
    } catch (e) {
      const msg = printErrorMessage(e);
      if (msg) toast.error(msg);
    }
  }

  async function testPrint() {
    if (S.printer === 'page') {
      toast.info('Choisissez une imprimante thermique pour imprimer le ticket image.');
      return;
    }
    setBusy(true);
    try {
      await printTicket(sample, S);
      setBtName(bt.name);
      toast.success('Ticket d’essai envoyé.');
    } catch (e) {
      const msg = printErrorMessage(e);
      if (msg) toast.error(msg, { duration: 8000 });
    } finally {
      setBusy(false);
    }
  }

  const select = <K extends keyof PrintSettings>(key: K, label: string, options: [PrintSettings[K], string][]) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`ps-${key}`}>{label}</Label>
      <NativeSelect
        id={`ps-${key}`}
        value={String(S[key])}
        onChange={(e) => {
          const opt = options.find(([v]) => String(v) === e.target.value);
          if (opt) set(key, opt[0]);
        }}
      >
        {options.map(([v, l]) => (
          <option key={String(v)} value={String(v)}>
            {l}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
  const num = (key: 'margin' | 'feed' | 'copies', label: string, min: number, max: number, unit: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`ps-${key}`}>
        {label} <span className="font-normal text-muted-foreground">({unit})</span>
      </Label>
      <Input
        id={`ps-${key}`}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={S[key]}
        onChange={(e) => set(key, Math.max(min, Math.min(max, Number(e.target.value) || 0)))}
      />
    </div>
  );
  const toggle = (key: 'bold' | 'logo' | 'showShop' | 'showCashier' | 'qr' | 'cut' | 'drawer', label: string, hint?: string) => (
    <label className="flex cursor-pointer items-start justify-between gap-3 text-sm font-medium">
      <span>
        {label}
        {hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}
      </span>
      <Switch checked={S[key]} onCheckedChange={(v) => set(key, v)} />
    </label>
  );
  const section = 'grid content-start gap-3 rounded-xl border p-4';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl">Réglages de l’imprimante</DialogTitle>
          <DialogDescription>Mémorisés sur cet appareil. L’aperçu montre exactement le ticket qui sortira.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_300px]">
          <section className={section}>
            <h3 className="font-semibold">Connexion</h3>
            {select('printer', 'Imprimante', printers.map((p) => [p, PRINTER_LABELS[p]]))}
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {S.printer === 'page'
                ? 'Reçu standard par la fenêtre d’impression du navigateur (comme avant).'
                : S.printer === 'image'
                  ? 'Ticket image par la fenêtre d’impression du navigateur (imprimante USB, ordinateur).'
                  : S.printer === 'zcs'
                    ? 'Imprimante intégrée de la caisse (application Caisse Massagui).'
                    : !bluetoothAvailable()
                      ? 'Bluetooth indisponible dans ce navigateur : utilisez Chrome sur Android ou ordinateur.'
                      : btName
                        ? `Connectée : ${btName}`
                        : 'Aucune imprimante connectée.'}
            </p>
            {S.printer === 'bt' && (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={connect}>
                  <Bluetooth aria-hidden /> Connecter
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    btForget();
                    setBtName('');
                  }}
                >
                  Oublier
                </Button>
              </div>
            )}
            <Button onClick={testPrint} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Printer aria-hidden />} Imprimer un ticket d’essai
            </Button>
            <h3 className="mt-2 font-semibold">Papier</h3>
            {select('paper', 'Largeur du rouleau', [
              [58, '58 mm (48 mm imprimables)'],
              [80, '80 mm (72 mm imprimables)'],
            ])}
            {num('margin', 'Marges gauche et droite', 0, 6, 'mm')}
            {num('feed', 'Avance du papier à la fin', 0, 40, 'mm')}
            {toggle('cut', 'Coupe automatique', 'Seulement si l’imprimante a un massicot.')}
          </section>
          <section className={section}>
            <h3 className="font-semibold">Impression</h3>
            {select('darkness', 'Noirceur', [
              ['clair', 'Claire'],
              ['normal', 'Normale'],
              ['fonce', 'Foncée'],
            ])}
            {select('textSize', 'Taille du texte', [
              ['petit', 'Petite'],
              ['normal', 'Normale'],
              ['grand', 'Grande'],
            ])}
            {toggle('bold', 'Tout le texte en gras')}
            {select('speed', 'Vitesse d’envoi (Bluetooth)', [
              ['rapide', 'Rapide'],
              ['normal', 'Normale'],
              ['lent', 'Lente (si le ticket sort coupé)'],
            ])}
            {num('copies', 'Exemplaires', 1, 5, 'tickets')}
            <h3 className="mt-2 font-semibold">Contenu du ticket</h3>
            {toggle('logo', 'Logo en haut')}
            {toggle('showShop', 'Nom de la boutique')}
            {toggle('showCashier', 'Nom du caissier')}
            {toggle('qr', 'QR code « Vérifier le reçu »')}
            {S.qr &&
              select('qrSize', 'Taille du QR code', [
                ['auto', 'Automatique (conseillé)'],
                ['petit', 'Petit'],
                ['moyen', 'Moyen'],
                ['grand', 'Grand'],
              ])}
            {toggle('drawer', 'Ouvrir le tiroir-caisse', 'Si un tiroir est branché (imprimante ou prise RJ12 de la Z108).')}
            <Button
              variant="outline"
              onClick={() => {
                const d = resetSettings();
                onChange(d);
              }}
            >
              <RotateCcw aria-hidden /> Réglages par défaut
            </Button>
          </section>
          <section className={`${section} bg-muted/40`}>
            <h3 className="font-semibold">Aperçu du ticket</h3>
            <div
              ref={previewRef}
              className="max-h-[60vh] overflow-auto rounded-lg border bg-white p-2 text-center text-sm text-muted-foreground"
            >
              Préparation de l’aperçu…
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
