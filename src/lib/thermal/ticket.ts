// Ticket thermique dessiné comme UNE image noir et blanc (texte, logo et QR compris),
// à la largeur exacte de la tête d'impression (8 points par mm, 203 dpi).
// Ce que montre l'aperçu est exactement ce qui sort de l'imprimante.
// (Sur les imprimantes Bluetooth génériques, le texte ESC/POS sort mal ou pas du
// tout, alors que les images s'impriment bien. Bonus : les accents s'impriment.)
import qrcode from 'qrcode-generator';
import { formatAmount, formatDateTime, formatMoney, plainText } from '@/lib/format';
import { RECEIPT_STATUS_LABELS } from '@/lib/receipt';
import type { PreviousSale } from '@/lib/open-tabs';
import type { ReceiptData } from '@/lib/sales';
import type { PrintSettings } from './settings';
import { groupLines, groupOf, type ReceiptGroup } from '@/lib/receipt-groups';

export type TicketData = {
  name: string;
  tagline: string | null;
  receiptNumber: string;
  date: string;
  shopName: string | null;
  cashierName: string;
  /** group : nourriture / boissons / piscine (lignes regroupées sur le ticket). */
  lines: { name: string; quantity: number; unitPrice: number; lineTotal: number; group?: ReceiptGroup }[];
  subtotal: number;
  discount: number;
  total: number;
  refunded: number;
  paymentLabel: string;
  customerName: string | null;
  status: string;
  footer: string | null;
  currency: string;
  /** Lien du QR code (page publique de vérification du reçu). */
  verifyUrl: string | null;
  /** Note (addition) imprimée AVANT paiement : pas un reçu. */
  isNote?: boolean;
  /** Complément d'une vente déjà payée : le ticket reprend aussi ses lignes. */
  previous?: PreviousSale | null;
};

export function verifyUrlFor(saleId: string): string {
  return `${window.location.origin}/r/${saleId}`;
}

export function ticketFromReceipt(data: ReceiptData): TicketData {
  const { sale, items, settings } = data;
  const pending = sale.payment_status === 'pending' && sale.sale_status !== 'cancelled';
  return {
    name: settings.name,
    tagline: settings.tagline,
    receiptNumber: sale.receipt_number,
    date: formatDateTime(sale.created_at, settings.timezone),
    shopName: data.shopName,
    cashierName: sale.cashier_name,
    lines: items.map((i) => ({
      group: data.itemGroups?.[i.id] ?? groupOf(null, i.product_name),
      name: i.product_name,
      quantity: Number(i.quantity),
      unitPrice: Number(i.unit_price),
      lineTotal: Number(i.line_total),
    })),
    subtotal: Number(sale.subtotal),
    discount: Number(sale.discount_amount),
    total: Number(sale.total_amount),
    refunded: Number(sale.refunded_amount),
    paymentLabel: sale.payment_method_label,
    customerName: sale.customer_name,
    status: pending ? 'À PAYER (CRÉDIT)' : RECEIPT_STATUS_LABELS[sale.sale_status],
    footer: settings.receipt_footer,
    currency: settings.currency,
    verifyUrl: verifyUrlFor(sale.id),
  };
}

const DARKNESS = { clair: 110, normal: 150, fonce: 190 } as const; // seuil noir / blanc
const TEXT_SCALE = { petit: 0.85, normal: 1, grand: 1.2 } as const;
const QR_CELL = { petit: 6, moyen: 8, grand: 10 } as const;

// Logo déjà tramé pour l'impression thermique (384 points de large).
let logo: HTMLImageElement | null = null;
export function logoReady(): Promise<HTMLImageElement | null> {
  if (!logo) {
    logo = new Image();
    logo.src = '/receipt-logo-thermal.png';
  }
  const img = logo;
  if (img.complete) return Promise.resolve(img.naturalWidth ? img : null);
  return new Promise((resolve) => {
    const done = () => resolve(img.naturalWidth ? img : null);
    img.onload = done;
    img.onerror = done;
    setTimeout(done, 4000);
  });
}

export function makeQr(text: string) {
  const q = qrcode(0, 'L');
  q.addData(text, 'Byte');
  q.make();
  return q;
}

export async function ticketCanvas(t: TicketData, S: PrintSettings): Promise<HTMLCanvasElement> {
  const W = S.paper === 80 ? 576 : 384;
  const M = Math.round(Math.max(0, Math.min(6, S.margin)) * 8);
  const k = TEXT_SCALE[S.textSize] ?? 1;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = 4000;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, cv.height);
  g.fillStyle = '#000';
  let y = 4;
  const txt = (s: string) => plainText(s);
  const font = (px: number, bold?: boolean) => {
    g.font = `${bold || S.bold ? 'bold ' : ''}${Math.round(px * k)}px Arial, Helvetica, sans-serif`;
  };
  const step = (px: number) => Math.round(px * k * 1.3);
  const center = (s: string, px: number, bold?: boolean) => {
    font(px, bold);
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillText(txt(s), W / 2, y, W - 2 * M);
    y += step(px);
  };
  const left = (s: string, px: number, bold?: boolean) => {
    font(px, bold);
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillText(txt(s), M, y, W - 2 * M);
    y += step(px);
  };
  const pair = (a: string, b: string, px = 22, bold = false) => {
    font(px, bold);
    g.textBaseline = 'top';
    const bw = g.measureText(txt(b)).width;
    g.textAlign = 'right';
    g.fillText(txt(b), W - M, y);
    g.textAlign = 'left';
    g.fillText(txt(a), M, y, Math.max(40, W - 2 * M - bw - 10));
    y += step(px);
  };
  const hr = () => {
    y += 4;
    for (let x = M; x < W - M; x += 10) g.fillRect(x, y, 6, 2);
    y += 10;
  };
  const money = (v: number) => formatMoney(v, t.currency);

  if (S.logo) {
    const img = await logoReady();
    if (img) {
      // Taille native : un redimensionnement abîmerait la trame.
      g.imageSmoothingEnabled = false;
      const lw = Math.min(img.naturalWidth, W);
      const lh = Math.round((img.naturalHeight * lw) / img.naturalWidth);
      g.drawImage(img, Math.round((W - lw) / 2), y, lw, lh);
      g.imageSmoothingEnabled = true;
      y += lh + 6;
    }
  }
  center(t.name, 26, true);
  if (t.tagline) center(t.tagline, 20);
  if (S.showShop && t.shopName) center(t.shopName, 22);
  hr();
  if (t.isNote) {
    // Note d'addition : bien visible, ce n'est pas un reçu de paiement.
    font(30, true);
    const bh = Math.round(30 * k * 1.4);
    g.fillRect(M, y, W - 2 * M, bh);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillText('NOTE · NON PAYÉE', W / 2, y + Math.round(bh * 0.15), W - 2 * M - 8);
    g.fillStyle = '#000';
    y += bh + 8;
  }
  pair(t.isNote ? 'Note' : 'Reçu', t.receiptNumber);
  if (t.previous) pair('Suite du reçu', t.previous.receiptNumber);
  pair('Date', t.date);
  if (S.showCashier) pair('Caissier', t.cashierName);
  hr();
  const printRows = (rows: TicketData['lines']) => {
    for (const l of rows) {
      left(l.name, 23, true);
      pair(`   ${l.quantity} x ${formatAmount(l.unitPrice)}`, formatAmount(l.lineTotal));
      y += 2;
    }
  };
  // Nourriture ensemble, boissons ensemble, piscine ensemble (intitulé + sous-total
  // seulement quand le ticket mélange plusieurs groupes).
  const printLines = (rows: TicketData['lines']) => {
    const groups = groupLines(rows, (l) => l.group ?? groupOf(null, l.name), (l) => l.lineTotal);
    if (groups.length < 2) return printRows(rows);
    groups.forEach((gr, i) => {
      if (i) y += 6;
      center(`— ${gr.label.toUpperCase()} —`, 22, true);
      printRows(gr.lines);
      pair(`Sous-total ${gr.label}`, formatAmount(gr.total), 20, true);
    });
  };
  if (t.previous) {
    left(`Déjà payé (${t.previous.receiptNumber})`, 20, true);
    printLines(t.previous.lines);
    hr();
    left('Ajout', 20, true);
  }
  printLines(t.lines);
  hr();
  if (t.discount > 0) {
    pair('Sous-total', money(t.subtotal));
    pair('Remise', '-' + money(t.discount));
  }
  if (t.previous) {
    pair('Ajout', money(t.total), 24, true);
    pair('Déjà payé', money(t.previous.total));
    pair('TOTAL GÉNÉRAL', money(t.previous.total + t.total), 28, true);
  } else pair(t.isNote ? 'À PAYER' : 'TOTAL', money(t.total), 28, true);
  if (t.refunded > 0) pair('Remboursé', '-' + money(t.refunded));
  if (!t.isNote) pair('Paiement', t.paymentLabel);
  if (t.customerName) pair('Client', t.customerName);
  pair('Statut', t.status, 22, true);
  hr();
  if (S.qr && t.verifyUrl) {
    // Gros carrés : le QR reste lisible malgré la « bavure » de l'impression thermique.
    const q = makeQr(t.verifyUrl);
    const n = q.getModuleCount();
    const auto = Math.max(4, Math.min(9, Math.floor(330 / (n + 4))));
    const wanted = S.qrSize === 'auto' ? auto : QR_CELL[S.qrSize];
    const cell = Math.max(3, Math.min(wanted, Math.floor((W - 2 * M) / (n + 4))));
    const size = n * cell;
    const x0 = Math.round((W - size) / 2);
    y += 2 * cell;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(x0 + c * cell, y + r * cell, cell, cell);
    y += size + 2 * cell;
    center('Scannez pour vérifier ce reçu', 20);
    hr();
  }
  if (t.footer) center(t.footer, 24, true);
  y += Math.round(Math.max(0, Math.min(40, S.feed)) * 8);

  // Hauteur multiple de 24 (bandes d'impression), puis noir et blanc pur au seuil choisi.
  const out = document.createElement('canvas');
  out.width = W;
  out.height = Math.ceil(y / 24) * 24;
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
