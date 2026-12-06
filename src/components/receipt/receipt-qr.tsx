'use client';

import { useSyncExternalStore } from 'react';
import { makeQr, verifyUrlFor } from '@/lib/thermal/ticket';

// QR code du reçu imprimé depuis le navigateur (imprimante « page ») : même
// lien de vérification que sur le ticket thermique. Dessiné en SVG (carrés
// nets, sans flou à l'impression). Calculé dans le navigateur (adresse du site).
const noop = () => () => {};

export function ReceiptQr({ saleId, className }: { saleId: string; className?: string }) {
  // Adresse du site connue seulement dans le navigateur (rien côté serveur).
  const ready = useSyncExternalStore(noop, () => true, () => false);
  if (!ready) return null;
  const url = verifyUrlFor(saleId);
  const q = makeQr(url);
  const n = q.getModuleCount();
  const cells: React.ReactNode[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width={1.02} height={1.02} />);
  return (
    <div className={className}>
      <svg
        viewBox={`-2 -2 ${n + 4} ${n + 4}`}
        className="mx-auto block w-[34mm] max-w-full"
        shapeRendering="crispEdges"
        role="img"
        aria-label="QR code de vérification du reçu"
      >
        <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#fff" />
        <g fill="#000">{cells}</g>
      </svg>
      <p className="mt-1 text-center">Scannez pour vérifier ce reçu</p>
    </div>
  );
}
