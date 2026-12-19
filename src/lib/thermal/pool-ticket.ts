// Ticket de piscine (un par personne), format compact : formule, horaires et
// DATE en gros caractères pour un contrôle d'un coup d'œil à l'entrée.
import { formatMoney, plainText } from '@/lib/format';
import { POOL_HOURS } from '@/lib/pool';
import type { PrintSettings } from './settings';
import { logoReady, makeQr } from './ticket';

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
  cv.height = 1200;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, cv.height);
  g.fillStyle = '#000';
  g.textBaseline = 'top';
  let y = 2;
  const font = (px: number, bold?: boolean) => {
    g.font = `${bold || S.bold ? 'bold ' : ''}${Math.round(px * k)}px Arial, Helvetica, sans-serif`;
  };
  // Plus grande taille (gras) qui tient dans la largeur donnée.
  const fit = (text: string, maxPx: number, maxW: number) => {
    let px = Math.round(maxPx * k);
    for (; px > 12; px -= 1) {
      g.font = `bold ${px}px Arial, Helvetica, sans-serif`;
      if (g.measureText(text).width <= maxW) break;
    }
    return px;
  };

  // Ticket COMPACT (≈ 4 cm) : logo + titre sur une ligne, formule et horaires,
  // date bien lisible, puis QR à gauche et détails à droite.
  // 1. Logo (petit, toujours imprimé) + titre
  const LH = 64;
  let tx = M;
  {
    const img = await logoReady();
    if (img) {
      const lw = Math.round((img.naturalWidth * LH) / img.naturalHeight);
      g.imageSmoothingEnabled = false;
      g.drawImage(img, M, y, lw, LH);
      g.imageSmoothingEnabled = true;
      tx = M + lw + 8;
    }
  }
  const tw = W - M - tx;
  g.textAlign = 'left';
  fit('TICKET PISCINE', 26, tw);
  g.fillText('TICKET PISCINE', tx, y + 8);
  font(18);
  g.fillText(plainText(t.shopName), tx, y + 40, tw);
  y += LH + 6;

  // 2. Formule + horaires, blanc sur noir
  const band = plainText(`${t.label.toUpperCase()} · ${POOL_HOURS[t.kind].replace(/^de /, '')}`);
  const bpx = fit(band, 26, W - 2 * M - 12);
  const bh = Math.round(bpx * 1.4);
  g.fillRect(M, y, W - 2 * M, bh);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.fillText(band, W / 2, y + Math.round(bh * 0.17));
  g.fillStyle = '#000';
  y += bh + 4;

  // 3. Jour + date, aussi grands que la largeur le permet
  const d = poolDateParts(t.day);
  const day = `${d.weekday.toUpperCase()} ${d.short}`;
  const dpx = fit(day, S.paper === 80 ? 56 : 40, W - 2 * M);
  g.textAlign = 'center';
  g.fillText(day, W / 2, y);
  y += Math.round(dpx * 1.12) + 4;

  // 4. QR à gauche (carrés assez gros pour la thermique), détails à droite
  let x2 = M;
  let size = 0;
  if (t.verifyUrl) {
    const q = makeQr(t.verifyUrl);
    const n = q.getModuleCount();
    const cell = S.paper === 80 ? 5 : 4;
    size = n * cell;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(M + c * cell, y + r * cell, cell, cell);
    x2 = M + size + 10;
  }
  const w2 = W - M - x2;
  let y2 = y + 2;
  g.textAlign = 'left';
  const price = plainText(formatMoney(t.unitPrice, t.currency));
  fit(price, 24, w2);
  g.fillText(price, x2, y2);
  y2 += 30;
  for (const line of [`${t.number} (${t.index}/${t.count})`, `${t.time} · ${t.payment}`, t.cashier]) {
    font(16);
    g.fillText(plainText(line), x2, y2, w2);
    y2 += 21;
  }
  y = Math.max(y + size, y2) + 6;
  font(14);
  g.textAlign = 'center';
  g.fillText(plainText(t.verifyUrl ? 'À présenter à l’entrée · scannez pour vérifier' : 'À présenter à l’entrée de la piscine'), W / 2, y, W - 2 * M);
  y += 20;
  y += Math.round(Math.max(0, Math.min(40, S.feed)) * 8);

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
