// Regroupement des lignes d'un reçu : la nourriture ensemble, les boissons
// ensemble, la piscine ensemble, les chambres ensemble (avec un sous-total par groupe).
// Les intitulés ne s'affichent que si le reçu mélange au moins deux groupes.

export type ReceiptGroup = 'food' | 'drinks' | 'pool' | 'rooms';

export const GROUP_LABELS: Record<ReceiptGroup, string> = {
  food: 'Nourriture',
  drinks: 'Boissons',
  pool: 'Piscine',
  rooms: 'Chambres',
};

const ORDER: ReceiptGroup[] = ['food', 'drinks', 'pool', 'rooms'];

const norm = (t: string | null | undefined) =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Groupe d'un article, d'après le nom de sa catégorie (et, à défaut, son nom). */
export function groupOf(categoryName: string | null | undefined, productName?: string | null): ReceiptGroup {
  const c = norm(categoryName);
  if (/piscine/.test(c) || (!c && /^piscine\b/.test(norm(productName)))) return 'pool';
  if (/chambre/.test(c) || (!c && /^chambre\b/.test(norm(productName)))) return 'rooms';
  if (/boisson|jus|liqueur|vin|biere|bar\b|cocktail/.test(c)) return 'drinks';
  return 'food';
}

export type LineGroup<T> = { group: ReceiptGroup; label: string; lines: T[]; total: number };

/** Lignes rangées par groupe (ordre : nourriture, boissons, piscine ; ordre d'origine conservé dans chaque groupe). */
export function groupLines<T>(
  lines: T[],
  groupFor: (line: T) => ReceiptGroup,
  totalFor: (line: T) => number,
): LineGroup<T>[] {
  return ORDER.map((group) => {
    const ls = lines.filter((l) => groupFor(l) === group);
    return { group, label: GROUP_LABELS[group], lines: ls, total: ls.reduce((n, l) => n + totalFor(l), 0) };
  }).filter((g) => g.lines.length > 0);
}
