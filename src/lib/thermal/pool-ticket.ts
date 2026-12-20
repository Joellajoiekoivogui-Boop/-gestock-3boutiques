// Ticket de piscine (un par personne), format MINI : formule, horaires et
// DATE en gros caractères pour un contrôle d'un coup d'œil à l'entrée.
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

  // Même forme que l'ancien ticket (tout centré : logo, boutique, TICKET
  // PISCINE, bande de la formule), mais en format court : logo réduit
  // de moitié (≈ 1,2 cm) et QR en bas, à la fin, avec la date en gros à côté.
  g.textAlign = 'center';
  const center = (text: string, maxPx: number, gap = 2) => {
    const px = fit(plainText(text), maxPx, W - 2 * M);
    g.fillText(plainText(text), W / 2, y);
    y += Math.round(px * 1.12) + gap;
  };
  const logo = await logoReady();
  if (logo) {
    const LH = 100; // moitié du logo de l'ancien ticket (≈ 1,2 cm)
    const lw = Math.round((logo.naturalWidth * LH) / logo.naturalHeight);
    g.imageSmoothingQuality = 'high'; // réduction lissée : plus nette à cette taille
    g.drawImage(logo, Math.round((W - lw) / 2), y, lw, LH);
    y += LH + 3;
  }
  center(`${t.shopName} · TICKET PISCINE`, 18);
  // Formule, blanc sur noir
  const band = plainText(t.label.toUpperCase());
  const bpx = fit(band, 24, W - 2 * M - 12);
  const bh = Math.round(bpx * 1.3);
  g.fillRect(M, y, W - 2 * M, bh);
  g.fillStyle = '#fff';
  g.fillText(band, W / 2, y + Math.round((bh - bpx) / 2));
  g.fillStyle = '#000';
  y += bh + 3;
  const d = poolDateParts(t.day);

  // En bas, à la fin : QR à gauche ; à droite le jour, la DATE en gros, les
  // horaires, puis prix, numéro et caissier.
  let size = 0;
  if (t.verifyUrl) {
    const q = makeQr(t.verifyUrl);
    const n = q.getModuleCount();
    const cell = S.paper === 80 ? 5 : 4; // carrés assez gros pour la thermique
    size = n * cell;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(M + c * cell, y + r * cell, cell, cell);
  }
  const x2 = size ? M + size + 8 : M;
  const w2 = W - M - x2;
  const cx = x2 + w2 / 2;
  let y2 = y;
  const right = (text: string, maxPx: number) => {
    const px = fit(plainText(text), maxPx, w2);
    g.fillText(plainText(text), cx, y2);
    y2 += Math.round(px * 1.15);
  };
  right(d.weekday.toUpperCase(), 17);
  right(d.short, S.paper === 80 ? 48 : 36);
  right(`Valable ${POOL_HOURS[t.kind]}`, 15);
  right(`${formatMoney(t.unitPrice, t.currency)} · ${t.payment}`, 14);
  font(13);
  for (const text of [`${t.number} (${t.index}/${t.count}) · ${t.time}`, t.cashier]) {
    g.fillText(plainText(text), cx, y2, w2);
    y2 += Math.round(16 * k);
  }
  y = Math.max(y + size, y2) + 2;
  // Avance du papier courte pour la piscine : 5 mm.
  y += POOL_FEED_MM * 8;

  const out = document.createElement('canvas');
  out.width = W;
  out.height = Math.min(cv.height, Math.ceil(y)); // hauteur exacte : pas de papier en plus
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
