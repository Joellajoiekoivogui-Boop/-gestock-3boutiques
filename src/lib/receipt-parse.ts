// Lecture d'un reçu à partir du TEXTE d'un PDF (reçu de l'application, de la
// démo, ou refait par un autre logiciel). Le texte arrive en lignes, chaque
// ligne étant une suite de cellules (morceaux de texte séparés par un blanc).
// Format reconnu, ligne par ligne :
//   Nom de l'article
//   6 x 200 000            1 200 000
// (ou sur une seule ligne : « Nom de l'article   6 x 200 000   1 200 000 »).

export type ParsedLine = { name: string; quantity: number; unitPrice: number; lineTotal: number | null };

export type ParsedReceipt = {
  receipt: string | null;
  /** Date telle qu'écrite (jj/mm/aaaa hh:mm). */
  dateText: string | null;
  /** Date ISO (heure locale du navigateur), si la date est lisible. */
  at: string | null;
  cashier: string | null;
  shopName: string | null;
  paymentLabel: string | null;
  total: number | null;
  lines: ParsedLine[];
};

export const normText = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim();

/** « 1 200 000 », « 1.200.000 », « 1 200 000 GNF » → 1200000 ; null si ce n'est pas un montant. */
export function parseAmount(text: string): number | null {
  const t = text.replace(/(GNF|FG|F)\s*$/i, '').replace(/[\s\u00a0\u202f]/g, '').trim();
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ''));
  if (/^-?\d+$/.test(t)) return Number(t);
  return null;
}

const QTY_PRICE = /^(\d{1,5})\s*[x×X*]\s*([\d\s\u00a0\u202f.,]+?)\s*(?:GNF|FG)?$/;
const RECEIPT_NO = /\b[A-Z][A-Z0-9]{0,7}-\d{4}-\d{4,8}(?:-M\d{1,3})?\b/;
const DATE = /\b(\d{2})\/(\d{2})\/(\d{4})(?:\s+(?:à\s+)?(\d{1,2})[:h](\d{2}))?/;

// Libellés des lignes d'en-tête et de pied (jamais des noms d'articles).
const LABELS = [
  'recu', 'recu n', 'recu no', 'date', 'caissier', 'caissiere', 'boutique', 'paiement', 'mode de paiement', 'total', 'sous-total',
  'sous total', 'remise', 'statut', 'rembourse', 'client', 'telephone', 'adresse', 'scannez pour verifier ce recu', 'merci de votre visite',
];
const label = (cell: string) => normText(cell).replace(/[\s:°]+$/, '');
const isLabel = (cell: string) => LABELS.includes(label(cell));

export function parseReceiptText(rows: string[][], shopNames: string[] = []): ParsedReceipt {
  const out: ParsedReceipt = { receipt: null, dateText: null, at: null, cashier: null, shopName: null, paymentLabel: null, total: null, lines: [] };
  const shops = shopNames.map((n) => ({ n, k: normText(n) }));
  let pendingName: string[] = [];

  for (const raw of rows) {
    const cells = raw.map((c) => c.replace(/[\s\u00a0\u202f]+/g, ' ').trim()).filter(Boolean);
    if (!cells.length) continue;
    const text = cells.join(' ');
    const first = label(cells[0]!);

    if (!out.receipt) {
      const m = text.match(RECEIPT_NO);
      if (m) out.receipt = m[0];
    }
    if (!out.dateText) {
      const d = text.match(DATE);
      if (d) {
        out.dateText = d[0];
        const at = new Date(Number(d[3]), Number(d[2]) - 1, Number(d[1]), Number(d[4] ?? 0), Number(d[5] ?? 0));
        if (!Number.isNaN(at.getTime())) out.at = at.toISOString();
      }
    }
    const shop = shops.find((s) => normText(text).includes(s.k));
    if (shop && !out.shopName) out.shopName = shop.n;

    const rest = () => cells.slice(1).join(' ').replace(/^:\s*/, '').trim() || null;
    if (first === 'caissier' || first === 'caissiere') {
      out.cashier = rest();
      pendingName = [];
      continue;
    }
    if (first === 'paiement' || first === 'mode de paiement') {
      out.paymentLabel = rest();
      pendingName = [];
      continue;
    }
    if (first === 'total') {
      out.total = parseAmount(cells.slice(1).join(' ')) ?? out.total;
      pendingName = [];
      continue;
    }
    if (first === 'boutique') {
      out.shopName = shops.find((s) => normText(rest() ?? '') === s.k)?.n ?? out.shopName ?? rest();
      pendingName = [];
      continue;
    }

    // Ligne d'article : « q x prix » dans une des cellules.
    const at = cells.findIndex((c) => QTY_PRICE.test(c));
    if (at !== -1) {
      const m = cells[at]!.match(QTY_PRICE)!;
      const quantity = Number(m[1]);
      const unitPrice = parseAmount(m[2]!);
      const before = cells.slice(0, at).join(' ').trim();
      const name = before || pendingName.join(' ').trim();
      const after = cells.slice(at + 1).join(' ');
      if (name && quantity > 0 && unitPrice !== null) {
        out.lines.push({ name, quantity, unitPrice, lineTotal: after ? parseAmount(after) : null });
      }
      pendingName = [];
      continue;
    }

    // Autre ligne : nom d'article possible (sauf en-têtes, montants, n° de reçu, boutique…).
    // (un nombre seul peut être un nom, ex. « 1664 » : il ne sert que si la ligne suivante est « q x prix »)
    if (isLabel(cells[0]!) || RECEIPT_NO.test(text) || DATE.test(text) || shop || /^[-–—.·*=_ ]+$/.test(text)) {
      pendingName = [];
      continue;
    }
    pendingName = [text];
  }
  return out;
}
