import {
  BarChart3,
  KeyRound,
  Lock,
  CalendarDays,
  Boxes,
  FolderTree,
  LayoutDashboard,
  NotebookPen,
  type LucideIcon,
  Receipt,
  ScrollText,
  ScanBarcode,
  ShoppingBasket,
  ListChecks,
  Settings,
  ShoppingCart,
  Users,
  UtensilsCrossed,
  Waves,
  BedDouble,
} from 'lucide-react';
import type { ProfileRow } from '@/lib/database.types';
import { can, isAdmin } from '@/lib/permissions';
import { POOL_SHOP_ID } from '@/lib/pool';

export type NavItem = { href: string; label: string; icon: LucideIcon };
export type NavSection = { title: string; items: NavItem[] };

type ProfileLike = Pick<ProfileRow, 'role' | 'permissions' | 'is_active'> & { shop_id?: string | null };

// La navigation n'est qu'un confort : chaque page et chaque action revérifie
// les droits côté serveur, et la base applique RLS.
export const CASHIER_SCREENS = [
  { key: 'journee', label: 'Ma journée' },
  { key: 'depenses', label: 'Dépenses' },
  { key: 'achats', label: 'Achats à effectuer' },
  { key: 'cloture', label: 'Clôture de caisse' },
] as const;

export function navFor(profile: ProfileLike, screens?: readonly string[] | null): NavSection[] {
  const admin = isAdmin(profile);
  const sections: NavSection[] = [];

  // Caissier : seulement son espace (la caisse, ses dépenses, les achats à
  // effectuer de sa boutique).
  if (!admin) {
    // L'administrateur peut retirer des écrans (page Utilisateurs) ; par défaut tous.
    const show = (key: string) => !screens || screens.includes(key);
    const items: NavItem[] = [{ href: '/pos', label: 'Caisse', icon: ShoppingCart }];
    if (show('journee')) items.push({ href: '/pos/journee', label: 'Ma journée', icon: CalendarDays });
    if (show('depenses')) items.push({ href: '/pos/depenses', label: 'Dépenses', icon: ShoppingBasket });
    if (show('achats')) items.push({ href: '/pos/achats', label: 'Achats à effectuer', icon: ListChecks });
    if (show('cloture')) items.push({ href: '/pos/cloture', label: 'Clôture de caisse', icon: Lock });
    // Ses clients à crédit : seulement les crédits de SES ventes (la base filtre).
    items.push({ href: '/credits', label: 'Mes crédits', icon: NotebookPen });
    items.push({ href: '/pos/mot-de-passe', label: 'Mon mot de passe', icon: KeyRound });
    // Tickets de piscine : seulement les caissiers de Nabele Plus 2.
    if (profile.shop_id === POOL_SHOP_ID) items.push({ href: '/pos/piscine', label: 'Piscine', icon: Waves });
    // Chambres (hôtel) : même boutique, Nabele Plus 2.
    if (profile.shop_id === POOL_SHOP_ID) items.push({ href: '/pos/chambres', label: 'Chambres', icon: BedDouble });
    return [{ title: 'Vente', items }];
  }

  const vente: NavItem[] = [{ href: '/pos', label: 'Caisse', icon: ShoppingCart }];
  if (can(profile, 'view_all_sales')) {
    vente.push({ href: '/admin/sales', label: 'Historique des ventes', icon: Receipt });
  } else {
    vente.push({ href: '/pos/sales', label: 'Mes ventes', icon: Receipt });
  }
  vente.push({ href: '/credits', label: 'Crédits', icon: NotebookPen });
  vente.push({ href: '/pos/achats', label: 'Achats à effectuer', icon: ListChecks });
  vente.push({ href: '/pos/piscine', label: 'Piscine', icon: Waves });
  vente.push({ href: '/pos/chambres', label: 'Chambres', icon: BedDouble });

  if (admin) {
    sections.push({ title: 'Pilotage', items: [{ href: '/admin/dashboard', label: 'Tableau de bord', icon: LayoutDashboard }] });
  }
  sections.push({ title: 'Vente', items: vente });

  const catalogue: NavItem[] = [];
  if (admin) {
    catalogue.push({ href: '/admin/products', label: 'Produits', icon: UtensilsCrossed });
    catalogue.push({ href: '/admin/categories', label: 'Catégories', icon: FolderTree });
    catalogue.push({ href: '/admin/codes-barres', label: 'Codes-barres', icon: ScanBarcode });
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
    gestion.push({ href: '/pos/mot-de-passe', label: 'Mon mot de passe', icon: KeyRound });
  }
  if (gestion.length) sections.push({ title: 'Gestion', items: gestion });

  return sections;
}

// Barre du haut : les onglets du travail quotidien, le reste sous « Gestion ».
// « Produits » en accès direct : renommer, changer le prix, ajouter la photo.
const PRIMARY_HREFS = ['/pos', '/pos/sales', '/admin/sales', '/credits', '/admin/products', '/admin/dashboard'];
const CASHIER_PRIMARY = ['/pos', '/pos/piscine', '/pos/chambres', '/pos/journee', '/pos/depenses', '/pos/achats', '/pos/cloture', '/credits'];
const SHORT_LABELS: Record<string, string> = {
  '/pos/sales': 'Mes ventes',
  '/admin/sales': 'Ventes',
  '/pos/achats': 'Achats',
  '/pos/journee': 'Journée',
  '/pos/cloture': 'Clôture',
};

export function navLayout(profile: ProfileLike, screens?: readonly string[] | null): { primary: NavItem[]; manage: NavItem[] } {
  const items = navFor(profile, screens).flatMap((section) => section.items);
  const hrefs = isAdmin(profile) ? PRIMARY_HREFS : CASHIER_PRIMARY;
  const primary = hrefs.flatMap((href) => {
    const item = items.find((i) => i.href === href);
    return item ? [{ ...item, label: SHORT_LABELS[href] ?? item.label }] : [];
  });
  const manage = items.filter((i) => !hrefs.includes(i.href));
  return { primary, manage };
}
