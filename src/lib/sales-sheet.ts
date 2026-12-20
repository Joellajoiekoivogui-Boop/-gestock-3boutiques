// Ventes ⇄ tableur (Excel .xlsx ou CSV), une ligne par article.
// - Export : colonnes fixes (SHEET_HEADERS), ré-importables telles quelles.
// - Import : les colonnes sont reconnues par leur titre (« Article », « Produit »,
//   « Qté », « Prix », « N° de reçu »…), dans n'importe quel ordre ; les lignes
//   d'un même n° de reçu forment une vente. Sans colonne de n° : tout le tableau
//   est une seule vente.
import { normText, parseAmount, type ParsedReceipt } from '@/lib/receipt-parse';
import type { PdfSalesPayload } from '@/lib/sales-pdf-data';

export type SheetCell = string | number | boolean | Date | null | undefined;

export const SHEET_HEADERS = [
  'N° de reçu',
  'Date',
  'Boutique',
  'Caissier',
  'Paiement',
  'Statut',
  'Article',
  'Quantité',
  'Prix unitaire',
  'Total ligne',
  'Remise',
  'Total du reçu',
  'Note',
] as const;

const two = (n: number) => String(n).padStart(2, '0');
/** Date lisible et ré-importable : jj/mm/aaaa hh:mm (heure de l'appareil). */
export const sheetDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** Ventes → lignes du tableur (titres compris). */
export function salesToSheetRows(payload: Pick<PdfSalesPayload, 'sales'>): (string | number)[][] {
  const rows: (string | number)[][] = [[...SHEET_HEADERS]];
  for (const s of payload.sales) {
    const lines = s.lines.length ? s.lines : [{ name: '', quantity: 0, unitPrice: 0, productId: '' }];
    for (const l of lines) {
      rows.push([
        s.receipt,
        sheetDate(s.at),
        s.shopName,
        s.cashier,
        s.methodLabel,
        s.statusLabel,
        l.name,
        l.quantity,
        l.unitPrice,
        l.quantity * l.unitPrice,
        s.discount,
        s.total,
        s.note ?? '',
      ]);
    }
  }
  return rows;
}

// --- Lecture --------------------------------------------------------------------

export type SheetSale = ParsedReceipt & { status: string | null };

const COLS: Record<string, string[]> = {
  receipt: ['n° de recu', 'n de recu', 'no de recu', 'numero de recu', 'recu', 'n° recu', 'numero', 'n°', 'ticket', 'facture', 'n° facture'],
  date: ['date', 'date et heure', 'jour'],
  time: ['heure'],
  shop: ['boutique', 'magasin', 'point de vente'],
  cashier: ['caissier', 'caissiere', 'vendeur', 'vendeuse', 'serveur'],
  payment: ['paiement', 'mode de paiement', 'moyen de paiement', 'reglement'],
  status: ['statut', 'etat'],
  article: ['article', 'produit', 'designation', 'libelle', 'nom', 'boisson', 'plat', 'description'],
  quantity: ['quantite', 'qte', 'qté', 'qty', 'nombre', 'nb', 'quantites'],
  price: ['prix unitaire', 'prix', 'pu', 'p.u.', 'prix unit', 'prix de vente'],
  lineTotal: ['total ligne', 'montant', 'montant ligne', 'sous-total', 'total article'],
  total: ['total du recu', 'total recu', 'total', 'total vente', 'montant total'],
};

const headerKey = (cell: SheetCell) =>
  normText(String(cell ?? ''))
    .replace(/[:]+$/, '')
    .replace(/\s*\((gnf|fg)\)$/, '')
    .trim();

function findColumns(row: SheetCell[]): Record<string, number> {
  const found: Record<string, number> = {};
  row.forEach((cell, i) => {
    const k = headerKey(cell);
    if (!k) return;
    for (const [name, words] of Object.entries(COLS)) {
      if (found[name] === undefined && words.includes(k)) {
        found[name] = i;
        return;
      }
    }
  });
  return found;
}

const text = (v: SheetCell) => (v instanceof Date ? '' : String(v ?? '').replace(/[\s\u00a0\u202f]+/g, ' ').trim());
const num = (v: SheetCell): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : parseAmount(text(v)));

/** Date d'une cellule : objet Date (Excel, heure « murale » en UTC) ou texte jj/mm/aaaa [hh:mm]. */
function readDate(v: SheetCell, time?: SheetCell): { text: string; iso: string } | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const d = new Date(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate(), v.getUTCHours(), v.getUTCMinutes());
    return { text: sheetDate(d.toISOString()), iso: d.toISOString() };
  }
  const t = `${text(v)} ${text(time)}`.trim();
  const m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D+(\d{1,2})[:h](\d{2}))?/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] ?? 0), Number(m[5] ?? 0));
  return Number.isNaN(d.getTime()) ? null : { text: m[0], iso: d.toISOString() };
}

/**
 * Lignes d'une feuille → ventes. `receiptsOnly` : n° de reçu trouvés quand la feuille
 * n'a pas de détail des articles (ex. export CSV « une ligne par vente »).
 */
export function sheetToSales(rows: SheetCell[][], fallbackName = 'Tableur'): { sales: SheetSale[]; receiptsOnly: string[] } {
  let head = -1;
  let cols: Record<string, number> = {};
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const c = findColumns(rows[i] ?? []);
    if (c.article !== undefined && c.quantity !== undefined) {
      head = i;
      cols = c;
      break;
    }
    if (head === -1 && c.receipt !== undefined && Object.keys(c).length >= 2) {
      head = i;
      cols = c;
    }
  }
  if (head === -1) return { sales: [], receiptsOnly: [] };

  const get = (row: SheetCell[], key: string) => (cols[key] === undefined ? undefined : row[cols[key]!]);
  if (cols.article === undefined || cols.quantity === undefined) {
    const receipts = rows
      .slice(head + 1)
      .map((r) => text(get(r, 'receipt')))
      .filter(Boolean);
    return { sales: [], receiptsOnly: [...new Set(receipts)] };
  }

  const byKey = new Map<string, SheetSale>();
  let current = '';
  for (const row of rows.slice(head + 1)) {
    if (!row || row.every((c) => text(c) === '' && !(c instanceof Date))) continue;
    const name = text(get(row, 'article'));
    const quantity = num(get(row, 'quantity'));
    const receiptCell = cols.receipt === undefined ? fallbackName : text(get(row, 'receipt'));
    if (receiptCell) current = receiptCell;
    if (!current) current = fallbackName;
    // Lignes de total (« TOTAL », vide…) : ignorées.
    if (!name || /^(sous-?)?total\b/i.test(normText(name))) {
      const t = num(get(row, 'total')) ?? num(get(row, 'lineTotal'));
      const sale = byKey.get(current);
      if (sale && t !== null && sale.total === null) sale.total = t;
      continue;
    }
    if (quantity === null || quantity <= 0) continue;
    let sale = byKey.get(current);
    if (!sale) {
      const d = readDate(get(row, 'date'), get(row, 'time'));
      sale = {
        receipt: cols.receipt === undefined ? null : current,
        dateText: d?.text ?? null,
        at: d?.iso ?? null,
        cashier: text(get(row, 'cashier')) || null,
        shopName: text(get(row, 'shop')) || null,
        paymentLabel: text(get(row, 'payment')) || null,
        status: text(get(row, 'status')) || null,
        total: num(get(row, 'total')),
        lines: [],
      };
      byKey.set(current, sale);
    }
    const lineTotal = num(get(row, 'lineTotal'));
    let unitPrice = num(get(row, 'price'));
    if (unitPrice === null && lineTotal !== null) unitPrice = Math.round(lineTotal / quantity);
    sale.lines.push({ name, quantity: Math.round(quantity), unitPrice: unitPrice ?? 0, lineTotal });
  }
  return { sales: [...byKey.values()].filter((s) => s.lines.length), receiptsOnly: [] };
}

/** CSV (séparateur ; , ou tabulation, guillemets, BOM) → lignes. */
export function parseCsv(input: string): string[][] {
  const src = input.replace(/^\ufeff/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
