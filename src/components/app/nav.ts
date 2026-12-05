import {
  BarChart3,
  Boxes,
  FolderTree,
  LayoutDashboard,
  NotebookPen,
  type LucideIcon,
  Receipt,
  ScrollText,
  ShoppingBasket,
  ListChecks,
  Settings,
  ShoppingCart,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import type { ProfileRow } from '@/lib/database.types';
import { can, isAdmin } from '@/lib/permissions';

export type NavItem = { href: string; label: string; icon: LucideIcon };
export type NavSection = { title: string; items: NavItem[] };

type ProfileLike = Pick<ProfileRow, 'role' | 'permissions' | 'is_active'>;

// La navigation n'est qu'un confort : chaque page et chaque action revérifie
// les droits côté serveur, et la base applique RLS.
export function navFor(profile: ProfileLike): NavSection[] {
  const admin = isAdmin(profile);
  const sections: NavSection[] = [];

  // Caissier : seulement son espace (la caisse, ses dépenses, les achats à
  // effectuer de sa boutique).
  if (!admin) {
    return [
      {
        title: 'Vente',
        items: [
          { href: '/pos', label: 'Caisse', icon: ShoppingCart },
          { href: '/pos/depenses', label: 'Dépenses', icon: ShoppingBasket },
          { href: '/pos/achats', label: 'Achats à effectuer', icon: ListChecks },
        ],
      },
    ];
  }

  const vente: NavItem[] = [{ href: '/pos', label: 'Caisse', icon: ShoppingCart }];
  if (can(profile, 'view_all_sales')) {
    vente.push({ href: '/admin/sales', label: 'Historique des ventes', icon: Receipt });
  } else {
    vente.push({ href: '/pos/sales', label: 'Mes ventes', icon: Receipt });
  }
  vente.push({ href: '/credits', label: 'Crédits', icon: NotebookPen });
  vente.push({ href: '/pos/achats', label: 'Achats à effectuer', icon: ListChecks });

  if (admin) {
    sections.push({ title: 'Pilotage', items: [{ href: '/admin/dashboard', label: 'Tableau de bord', icon: LayoutDashboard }] });
  }
  sections.push({ title: 'Vente', items: vente });

  const catalogue: NavItem[] = [];
  if (admin) {
    catalogue.push({ href: '/admin/products', label: 'Produits', icon: UtensilsCrossed });
    catalogue.push({ href: '/admin/categories', label: 'Catégories', icon: FolderTree });
    // Les stocks (approvisionnements, ajustements) sont réservés à l'administrateur.
    catalogue.push({ href: '/admin/inventory', label: 'Stocks', icon: Boxes });
  }
  if (catalogue.length) sections.push({ title: 'Catalogue', items: catalogue });

  const gestion: NavItem[] = [];
  if (can(profile, 'view_reports')) gestion.push({ href: '/admin/reports', label: 'Rapports', icon: BarChart3 });
  if (admin) {
    gestion.push({ href: '/admin/users', label: 'Utilisateurs', icon: Users });
    gestion.push({ href: '/admin/audit', label: 'Journal d’activité', icon: ScrollText });
    gestion.push({ href: '/admin/settings', label: 'Paramètres', icon: Settings });
  }
  if (gestion.length) sections.push({ title: 'Gestion', items: gestion });

  return sections;
}

// Barre du haut : les onglets du travail quotidien, le reste sous « Gestion ».
const PRIMARY_HREFS = ['/pos', '/pos/sales', '/admin/sales', '/credits', '/admin/dashboard'];
const CASHIER_PRIMARY = ['/pos', '/pos/depenses', '/pos/achats'];
const SHORT_LABELS: Record<string, string> = {
  '/pos/sales': 'Mes ventes',
  '/admin/sales': 'Ventes',
  '/pos/achats': 'Achats',
};

export function navLayout(profile: ProfileLike): { primary: NavItem[]; manage: NavItem[] } {
  const items = navFor(profile).flatMap((section) => section.items);
  const hrefs = isAdmin(profile) ? PRIMARY_HREFS : CASHIER_PRIMARY;
  const primary = hrefs.flatMap((href) => {
    const item = items.find((i) => i.href === href);
    return item ? [{ ...item, label: SHORT_LABELS[href] ?? item.label }] : [];
  });
  const manage = items.filter((i) => !hrefs.includes(i.href));
  return { primary, manage };
}
