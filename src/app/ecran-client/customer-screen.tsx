'use client';

import { Maximize } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DISPLAY_CHANNEL, type DisplayPayload } from '@/lib/customer-display';
import { formatAmount, formatMoney } from '@/lib/format';

declare global {
  interface Window {
    /** Appelé par l'application Android (2e écran Android) avec le panier en JSON. */
    __fromCaisse?: (json: string) => void;
  }
}

// Écran tourné vers le client : panier en direct, total en très grand.
// N'affiche AUCUNE donnée de l'application : il ne reçoit que le panier envoyé par la caisse.
export function CustomerScreen() {
  const [cart, setCart] = useState<DisplayPayload | null>(null);
  const [full, setFull] = useState(false);

  useEffect(() => {
    window.__fromCaisse = (json) => {
      try {
        setCart(JSON.parse(json) as DisplayPayload);
      } catch {
        // message illisible
      }
    };
    if (!('BroadcastChannel' in window)) return;
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    ch.onmessage = (e: MessageEvent<DisplayPayload>) => {
      if (e.data?.type === 'cart') setCart(e.data);
    };
    ch.postMessage({ type: 'hello' });
    const onFull = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFull);
    return () => {
      ch.close();
      document.removeEventListener('fullscreenchange', onFull);
    };
  }, []);

  const lines = cart?.lines ?? [];
  const money = (v: number) => formatMoney(v, cart?.currency ?? 'GNF');

  return (
    <main className="flex min-h-dvh flex-col bg-[#022042] p-[3vmin] text-white">
      <header className="flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-massagui.jpg" alt="Massagui et Fils" className="h-[10vmin] w-auto rounded-lg bg-white p-1" />
        <p className="flex-1 font-serif text-[4vmin] font-semibold">Bienvenue chez Massagui et Fils</p>
        {!full && (
          <button
            type="button"
            id="cd-full"
            onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}
            className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/25"
          >
            <Maximize className="size-4" aria-hidden /> Plein écran
          </button>
        )}
      </header>

      {cart?.thanks ? (
        <section className="flex flex-1 flex-col items-center justify-center text-center">
          <p className="font-serif text-[9vmin] font-semibold">Merci !</p>
          <p className="text-[4vmin] text-white/80">À bientôt chez Massagui et Fils</p>
        </section>
      ) : lines.length === 0 ? (
        <section className="flex flex-1 items-center justify-center text-center text-[4.5vmin] text-white/70">
          Vos articles s’afficheront ici.
        </section>
      ) : (
        <section className="mt-[3vmin] flex min-h-0 flex-1 flex-col gap-[2vmin] md:flex-row">
          <ul className="min-h-0 flex-1 overflow-y-auto rounded-2xl bg-white/8 p-[2vmin]" aria-live="polite">
            {lines.map((l) => (
              <li key={l.id} className="flex items-baseline gap-3 border-b border-white/10 py-[1.2vmin] text-[3.2vmin] last:border-0">
                <span className="flex-1 break-words font-semibold">{l.name}</span>
                <span className="tabular-nums text-white/75">
                  {l.q} × {formatAmount(l.price)}
                </span>
                <span className="w-[22vmin] text-right font-semibold tabular-nums">{formatAmount(l.q * l.price)}</span>
              </li>
            ))}
          </ul>
          <aside className="flex flex-col justify-center rounded-2xl bg-[#17b7e6] p-[3vmin] text-[#021a36] md:w-[38%]">
            <p className="text-[3.2vmin] font-semibold">
              {cart?.count ?? 0} article{(cart?.count ?? 0) > 1 ? 's' : ''}
            </p>
            {(cart?.discount ?? 0) > 0 && <p className="text-[3vmin]">Remise : −{money(cart?.discount ?? 0)}</p>}
            <p className="mt-[1vmin] text-[3.5vmin] font-semibold">À payer</p>
            <p className="font-serif text-[8vmin] leading-tight font-bold tabular-nums">{money(cart?.total ?? 0)}</p>
          </aside>
        </section>
      )}
    </main>
  );
}
