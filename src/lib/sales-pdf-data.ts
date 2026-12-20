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

// ---------------------------------------------------------------------------
// Autres PDF : PDF de la démo, PDF quelconque.

/** Vente telle qu'enregistrée par la démo (« Mes ventes › Télécharger en PDF » de demo.html). */
export type DemoPdfSale = {
  no: string;
  shop: string; // np1 / np2
  by?: string;
  time?: string;
  before?: string;
  pay?: string; // cash, om, credit, other
  total?: number;
  cancelled?: boolean;
  note?: string;
  lines: { id: string; q: number; name?: string; price?: number }[];
};

const DEMO_MARK = '%MG-VENTES-DEMO-1:';

/** Relit les ventes cachées dans un PDF de la démo (null sinon). */
export function extractDemoSales(pdf: ArrayBuffer | Uint8Array): DemoPdfSale[] | null {
  const text = new TextDecoder('latin1').decode(pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf));
  let b64 = '';
  for (const m of text.matchAll(/%MG-VENTES-DEMO-1:(\S+)/g)) b64 += m[1];
  if (!b64 || !text.includes(DEMO_MARK)) return null;
  try {
    const d = JSON.parse(new TextDecoder().decode(fromBase64(b64))) as { kind?: string; sales?: DemoPdfSale[] };
    if (d?.kind !== 'mg-ventes-demo' || !Array.isArray(d.sales)) return null;
    return d.sales.filter((s) => s && typeof s.no === 'string' && Array.isArray(s.lines));
  } catch {
    return null;
  }
}

async function inflate(data: Uint8Array): Promise<string | null> {
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new TextDecoder('latin1').decode(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

/** Texte brut d'un PDF quelconque (flux non compressés et flux « FlateDecode »). Approximatif : sert à y retrouver des n° de reçu. */
export async function pdfRawText(pdf: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf);
  const text = new TextDecoder('latin1').decode(bytes);
  const parts = [text];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text)) && n < 500) {
    const start = m.index + m[0].length;
    const end = text.indexOf('endstream', start);
    if (end === -1) break;
    const dict = text.slice(Math.max(0, m.index - 300), m.index);
    if (/FlateDecode/.test(dict.slice(dict.lastIndexOf('<<')))) {
      let stop = end;
      while (stop > start && (bytes[stop - 1] === 0x0a || bytes[stop - 1] === 0x0d)) stop--;
      const out = await inflate(bytes.subarray(start, stop));
      if (out) parts.push(out);
    }
    re.lastIndex = end;
    n++;
  }
  return parts.join('\n');
}

/** N° de reçu trouvés dans un texte (ex. : MG-2026-000123, MG-2026-000123-M1). */
export function findReceiptNumbers(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/\b[A-Z][A-Z0-9]{0,7}-\d{4}-\d{4,8}(?:-M\d{1,3})?\b/g)) found.add(m[0]);
  return [...found].slice(0, 2000);
}

/** Clé d'idempotence stable pour une vente importée : ré-importer le même PDF ne la crée pas deux fois. */
export async function importKey(...parts: string[]): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`pdf-import|${parts.join('|')}`)));
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const hex = [...h.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
