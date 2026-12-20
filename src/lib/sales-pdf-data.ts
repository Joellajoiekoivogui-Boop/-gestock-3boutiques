// Données des ventes cachées dans le PDF exporté par l'application, pour
// pouvoir le ré-importer, le modifier et le compléter. Elles sont ajoutées à
// la fin du fichier sous forme de commentaire PDF (« % … ») : les lecteurs PDF
// l'ignorent, le document s'affiche normalement.

export type PdfSaleLine = { productId: string; name: string; quantity: number; unitPrice: number };

export type PdfSale = {
  id: string | null; // null : vente ajoutée dans l'import, pas encore enregistrée
  receipt: string;
  at: string; // ISO
  shopId: string;
  shopName: string;
  cashier: string;
  method: string;
  methodLabel: string;
  status: string; // completed, cancelled, refunded, partially_refunded
  statusLabel: string;
  discount: number;
  total: number;
  lines: PdfSaleLine[];
  note?: string | null;
};

export type PdfSalesPayload = {
  kind: 'mg-ventes';
  v: 1;
  exportedAt: string;
  currency: string;
  title: string;
  sales: PdfSale[];
};

const MARK = '%MG-VENTES-1:';

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** PDF + données cachées à la fin. */
export function appendSalesData(pdf: ArrayBuffer | Uint8Array, payload: PdfSalesPayload): Uint8Array {
  const head = pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf);
  const json = new TextEncoder().encode(JSON.stringify(payload));
  // Lignes de 76 caractères : certains outils n'aiment pas les lignes géantes.
  const b64 = toBase64(json).replace(/.{1,76}/g, (m) => `${MARK}${m}\n`);
  const tail = new TextEncoder().encode(`\n${b64}`);
  const out = new Uint8Array(head.length + tail.length);
  out.set(head);
  out.set(tail, head.length);
  return out;
}

/** Relit les ventes cachées dans un PDF exporté par l'application (null sinon). */
export function extractSalesData(pdf: ArrayBuffer | Uint8Array): PdfSalesPayload | null {
  const bytes = pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf);
  // Les données sont à la fin : on ne décode que la fin du fichier si possible.
  const text = new TextDecoder('latin1').decode(bytes);
  let b64 = '';
  let at = text.indexOf(MARK);
  while (at !== -1) {
    const end = text.indexOf('\n', at);
    b64 += text.slice(at + MARK.length, end === -1 ? undefined : end).trim();
    at = text.indexOf(MARK, end === -1 ? text.length : end);
  }
  if (!b64) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(fromBase64(b64))) as PdfSalesPayload;
    if (data?.kind !== 'mg-ventes' || data.v !== 1 || !Array.isArray(data.sales)) return null;
    // Contrôle minimal des champs utilisés ensuite.
    data.sales = data.sales.filter(
      (s) =>
        s &&
        typeof s.receipt === 'string' &&
        typeof s.shopId === 'string' &&
        Array.isArray(s.lines) &&
        s.lines.every((l) => typeof l.productId === 'string' && Number.isInteger(l.quantity) && l.quantity > 0 && Number.isFinite(l.unitPrice)),
    );
    return data;
  } catch {
    return null;
  }
}

export const saleSubtotal = (lines: PdfSaleLine[]) => lines.reduce((n, l) => n + l.quantity * l.unitPrice, 0);
