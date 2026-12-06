'use client';

import { ScanBarcode, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Detector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o?: { formats?: string[] }) => Detector;

/**
 * Lecture des codes-barres :
 * - lecteur branché ou intégré qui « tape » le code puis Entrée (écouté partout sur la page) ;
 * - caméra du téléphone ou de la tablette (si le navigateur sait lire les codes).
 */
export function useBarcodeWedge(onCode: (code: string) => void) {
  const cb = useRef(onCode);
  useEffect(() => {
    cb.current = onCode;
  }, [onCode]);
  useEffect(() => {
    let buf = '';
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Dans un champ de saisie, c'est le champ qui gère (la recherche de la caisse le fait).
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const now = Date.now();
      if (now - last > 80) buf = '';
      last = now;
      if (e.key === 'Enter') {
        if (buf.length >= 3) cb.current(buf);
        buf = '';
      } else if (e.key.length === 1) buf += e.key;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function CameraScanButton({ onCode, className }: { onCode: (code: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [supported] = useState(() => typeof window !== 'undefined' && 'BarcodeDetector' in window);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
        const det = new Ctor();
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          const code = found[0]?.rawValue;
          if (code) {
            onCode(code);
            setOpen(false);
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        toast.error('Caméra indisponible : autorisez la caméra pour ce site, ou utilisez un lecteur de codes-barres.');
        setOpen(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, onCode]);

  if (!supported) return null;
  return (
    <>
      <Button variant="outline" size="lg" className={className} onClick={() => setOpen(true)} aria-label="Scanner un code-barres avec la caméra">
        <ScanBarcode aria-hidden />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Scanner un code-barres</DialogTitle>
            <DialogDescription>Placez le code-barres devant la caméra.</DialogDescription>
          </DialogHeader>
          <video ref={video} className="aspect-video w-full rounded-lg bg-black object-cover" muted playsInline />
          <Button variant="outline" onClick={() => setOpen(false)}>
            <X aria-hidden /> Fermer
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
