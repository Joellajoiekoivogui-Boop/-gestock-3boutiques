// Ticket de piscine (un par personne) : formule et DATE en très gros caractères,
// pour un contrôle d'un coup d'œil à l'entrée de la piscine.
import { formatMoney, plainText } from '@/lib/format';
import { POOL_HOURS } from '@/lib/pool';
import type { PrintSettings } from './settings';
import { logoReady, makeQr } from './ticket';

/** Avance du papier après chaque ticket de piscine (mm). */
export const POOL_FEED_MM = 5;

export type PoolTicket = {
  shopName: string;
  label: string; // Journée / Nuitée
  kind: 'journee' | 'nuitee';
  unitPrice: number;
  currency: string;
  /** Jour de validité, AAAA-MM-JJ. */
  day: string;
  time: string;
  number: string;
  index: number;
  count: number;
  cashier: string;
  payment: string;
  /** Lien du QR code : page publique de vérification du ticket. */
  verifyUrl?: string;
};

export function poolVerifyUrl(key: string): string {
  return `${window.location.origin}/p/${key}`;
}

const DARKNESS = { clair: 110, normal: 150, fonce: 190 } as const;
const TEXT_SCALE = { petit: 0.85, normal: 1, grand: 1.2 } as const;

/** « 06/12/2026 » et « samedi » à partir d'AAAA-MM-JJ (sans décalage horaire). */
export function poolDateParts(day: string): { short: string; weekday: string; next: string } {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  const fmt = (dt: Date) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(dt);
  return {
    short: fmt(date),
    weekday: new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long' }).format(date),
    next: fmt(new Date(date.getTime() + 86400000)),
  };
}

export async function poolTicketCanvas(t: PoolTicket, S: PrintSettings): Promise<HTMLCanvasElement> {
  const W = S.paper === 80 ? 576 : 384;
  const M = Math.round(Math.max(0, Math.min(6, S.margin)) * 8);
  const k = TEXT_SCALE[S.textSize] ?? 1;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = 3000;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, cv.height);
  g.fillStyle = '#000';
  g.textBaseline = 'top';
  let y = 4;
  const font = (px: number, bold?: boolean) => {
    g.font = `${bold || S.bold ? 'bold ' : ''}${Math.round(px * k)}px Arial, Helvetica, sans-serif`;
  };
  // Ticket court : même mise en page, interlignes serrés, logo / date / QR plus petits.
  const step = (px: number) => Math.round(px * k * 1.1);
  const center = (text: string, px: number, bold?: boolean) => {
    font(px, bold);
    g.textAlign = 'center';
    g.fillText(plainText(text), W / 2, y, W - 2 * M);
    y += step(px);
  };
  // Texte le plus gros possible qui tient dans la largeur (la date).
  const big = (text: string, maxPx: number) => {
    let px = maxPx;
    g.textAlign = 'center';
    for (; px > 24; px -= 2) {
      g.font = `bold ${px}px Arial, Helvetica, sans-serif`;
      if (g.measureText(text).width <= W - 2 * M) break;
    }
    g.fillText(text, W / 2, y);
    y += Math.round(px * 1.05);
  };
  const pair = (a: string, b: string) => {
    font(20);
    g.textAlign = 'left';
    g.fillText(plainText(a), M, y);
    g.textAlign = 'right';
    g.fillText(plainText(b), W - M, y);
    y += step(20);
  };
  const hr = () => {
    y += 3;
    for (let x = M; x < W - M; x += 10) g.fillRect(x, y, 6, 2);
    y += 6;
  };

  // Logo toujours imprimé sur le ticket de piscine (même si désactivé pour les reçus).
  {
    const img = await logoReady();
    if (img) {
      // Logo à moitié de sa taille (le ticket est ensuite remis en noir et blanc).
      const lw = Math.round(Math.min(img.naturalWidth, W) * 0.5);
      const lh = Math.round((img.naturalHeight * lw) / img.naturalWidth);
      g.drawImage(img, Math.round((W - lw) / 2), y, lw, lh);
      y += lh + 2;
    }
  }
  center(t.shopName, 22, true);
  center('TICKET PISCINE', 28, true);
  hr();
  // Formule en blanc sur noir.
  font(40, true);
  const bandH = Math.round(40 * k * 1.2);
  g.fillRect(M, y, W - 2 * M, bandH);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.fillText(plainText(t.label.toUpperCase()), W / 2, y + Math.round(bandH * 0.15), W - 2 * M - 8);
  g.fillStyle = '#000';
  y += bandH + 6;
  const d = poolDateParts(t.day);
  center(d.weekday.toUpperCase(), 26, true);
  big(d.short, S.paper === 80 ? 92 : 66);
  center(`Valable ${POOL_HOURS[t.kind]}`, 24, true);
  hr();
  pair('Prix', formatMoney(t.unitPrice, t.currency));
  pair('Ticket', `${t.number}  (${t.index}/${t.count})`);
  pair('Heure', t.time);
  pair('Paiement', t.payment);
  pair('Caissier', t.cashier);
  hr();
  if (t.verifyUrl) {
    // QR toujours imprimé (5 points par carré : lisible et compact).
    const q = makeQr(t.verifyUrl);
    const n = q.getModuleCount();
    const cell = Math.max(3, Math.min(5, Math.floor((W - 2 * M) / (n + 4))));
    const size = n * cell;
    const x0 = Math.round((W - size) / 2);
    y += cell;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(x0 + c * cell, y + r * cell, cell, cell);
    y += size + cell;
    center('Scannez pour vérifier ce ticket', 17);
    hr();
  }
  center('À présenter à l’entrée de la piscine', 18);
  y += POOL_FEED_MM * 8;

  const out = document.createElement('canvas');
  out.width = W;
  out.height = Math.min(cv.height, Math.ceil(y / 24) * 24);
  const o = out.getContext('2d')!;
  o.fillStyle = '#fff';
  o.fillRect(0, 0, W, out.height);
  o.drawImage(cv, 0, 0);
  const th = DARKNESS[S.darkness] ?? 150;
  const img = o.getImageData(0, 0, W, out.height);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const v = (px[i] ?? 255) * 0.3 + (px[i + 1] ?? 255) * 0.59 + (px[i + 2] ?? 255) * 0.11 < th ? 0 : 255;
    px[i] = px[i + 1] = px[i + 2] = v;
    px[i + 3] = 255;
  }
  o.putImageData(img, 0, 0);
  return out;
}
