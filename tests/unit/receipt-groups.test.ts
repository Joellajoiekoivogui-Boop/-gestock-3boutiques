import { describe, expect, it } from 'vitest';
import { groupLines, groupOf } from '@/lib/receipt-groups';

describe('regroupement des lignes du reçu', () => {
  it('classe par catégorie', () => {
    expect(groupOf('Piscine', 'Piscine journée')).toBe('pool');
    expect(groupOf('Boissons en bouteilles', 'Heineken')).toBe('drinks');
    expect(groupOf('Lait et jus', 'Coca Fanta')).toBe('drinks');
    expect(groupOf('Liqueurs', 'JB')).toBe('drinks');
    expect(groupOf('Poissons et poulets', 'Poulet entier')).toBe('food');
    expect(groupOf(null, 'Piscine nuit')).toBe('pool');
    expect(groupOf(null, 'Soupe')).toBe('food');
  });
  it('nourriture, boissons puis piscine, avec sous-totaux', () => {
    const lines = [
      { n: 'Piscine nuit', g: 'pool' as const, t: 910000 },
      { n: 'Coca', g: 'drinks' as const, t: 30000 },
      { n: 'Poulet', g: 'food' as const, t: 140000 },
      { n: 'Piscine journée', g: 'pool' as const, t: 750000 },
    ];
    const g = groupLines(lines, (l) => l.g, (l) => l.t);
    expect(g.map((x) => [x.label, x.lines.map((l) => l.n), x.total])).toEqual([
      ['Nourriture', ['Poulet'], 140000],
      ['Boissons', ['Coca'], 30000],
      ['Piscine', ['Piscine nuit', 'Piscine journée'], 1660000],
    ]);
  });
});

describe('chambres et yaourt', () => {
  it('Chambres à part, yaourt avec les boissons', () => {
    expect(groupOf('Chambres', 'Chambre (nuit)')).toBe('rooms');
    expect(groupOf(null, 'Chambre (nuit)')).toBe('rooms');
    expect(groupOf('Lait et jus', 'Yaourt')).toBe('drinks');
  });
});
