// Ticket récapitulatif (journée, clôture de caisse) dessiné comme une image
// noir et blanc, à la largeur de la tête d'impression, comme le reçu.
import { formatMoney, plainText } from '@/lib/format';
import type { PrintSettings } from './settings';
import { logoReady } from './ticket';

export type RecapRow = { a: string; b?: string; bold?: boolean };
export type RecapSection = { title?: string; rows: RecapRow[] };
export type Recap = { name: string; title: string; lines: string[]; sections: RecapSection[]; footer?: string | null };

const DARKNESS = { clair: 110, normal: 150, fonce: 190 } as const;
const TEXT_SCALE = { petit: 0.85, normal: 1, grand: 1.2 } as const;

export const recapMoney = (v: number, currency: string) => formatMoney(v, currency);

export async function recapCanvas(r: Recap, S: PrintSettings): Promise<HTMLCanvasElement> {
  const W = S.paper === 80 ? 576 : 384;
  const M = Math.round(Math.max(0, Math.min(6, S.margin)) * 8);
  const k = TEXT_SCALE[S.textSize] ?? 1;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = 12000;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, cv.height);
  g.fillStyle = '#000';
  g.textBaseline = 'top';
  let y = 4;
  const font = (px: number, bold?: boolean) => {
    g.font = `${bold || S.bold ? 'bold ' : ''}${Math.round(px * k)}px Arial, Helvetica, sans-serif`;
  };
  const step = (px: number) => Math.round(px * k * 1.3);
  const center = (t: string, px: number, bold?: boolean) => {
    font(px, bold);
    g.textAlign = 'center';
    g.fillText(plainText(t), W / 2, y, W - 2 * M);
    y += step(px);
  };
  // Libellé à gauche (coupé sur plusieurs lignes si besoin), valeur à droite.
  const row = (a: string, b = '', bold = false) => {
    const px = bold ? 24 : 21;
    font(px, bold);
    const bw = b ? g.measureText(plainText(b)).width + 10 : 0;
    const max = Math.max(60, W - 2 * M - bw);
    const words = plainText(a).split(' ');
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (g.measureText(t).width > max && cur) {
        lines.push(cur);
        cur = w;
      } else cur = t;
    }
    lines.push(cur);
    g.textAlign = 'right';
    if (b) g.fillText(plainText(b), W - M, y);
    g.textAlign = 'left';
    for (const l of lines) {
      g.fillText(l, M, y, max);
      y += step(px);
    }
  };
  const hr = () => {
    y += 4;
    for (let x = M; x < W - M; x += 10) g.fillRect(x, y, 6, 2);
    y += 10;
  };

  if (S.logo) {
    const img = await logoReady();
    if (img) {
      g.imageSmoothingEnabled = false;
      const lw = Math.min(img.naturalWidth, W);
      const lh = Math.round((img.naturalHeight * lw) / img.naturalWidth);
      g.drawImage(img, Math.round((W - lw) / 2), y, lw, lh);
      g.imageSmoothingEnabled = true;
      y += lh + 6;
    }
  }
  center(r.name, 26, true);
  center(r.title, 24, true);
  for (const l of r.lines) center(l, 20);
  for (const sec of r.sections) {
    hr();
    if (sec.title) {
      font(22, true);
      g.textAlign = 'left';
      g.fillText(plainText(sec.title), M, y, W - 2 * M);
      y += step(22) + 2;
    }
    for (const rr of sec.rows) row(rr.a, rr.b, rr.bold);
  }
  hr();
  if (r.footer) center(r.footer, 20);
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
