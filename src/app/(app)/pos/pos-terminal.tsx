'use client';

import {
  Banknote,
  Check,
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  LayoutGrid,
  Landmark,
  Loader2,
  Minus,
  NotebookPen,
  PackageX,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingCart,
  Smartphone,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/app/empty-state';
import { CART_COUNT_EVENT, CART_OPEN_EVENT } from '@/components/app/app-shell';
import { DishIcon, ProductThumb, toneColor } from '@/components/app/product-thumb';
import { AnimatedMoney } from '@/components/motion/animated-number';
import { SuccessBurst } from '@/components/motion/success-burst';
import { CameraScanButton, useBarcodeWedge } from '@/components/pos/barcode-scanner';
import { CustomerDisplayButton } from '@/components/pos/customer-display-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { addToCart, cartTotals, removeFromCart, setQuantity, type CartLine } from '@/lib/cart';
import type { CreateSaleResult } from '@/lib/database.types';
import { formatAmount, formatDateTime, formatMoney } from '@/lib/format';
import { enqueue, pendingQuantities, provisionalNumber, saveLastTicket } from '@/lib/offline/queue';
import { readTabs, removeTab, saleNoteFor, saveTab, TABS_EVENT, tabTotal, ticketLines, type OpenTab, type PreviousSale } from '@/lib/open-tabs';
import { useLastTicket, useQueue } from '@/components/app/offline-sync';
import { printErrorMessage, printTicket } from '@/lib/thermal/printers';
import { loadSettings } from '@/lib/thermal/settings';
import { verifyUrlFor, type TicketData } from '@/lib/thermal/ticket';
import { groupOf } from '@/lib/receipt-groups';
import type { SaleInput } from '@/lib/validation';
import { publishCart } from '@/lib/customer-display';
import { cn } from '@/lib/utils';
import { createSaleAction } from './actions';

export type PosProduct = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  imageUrl: string | null;
  categoryId: string | null;
  // null = stock non suivi
  maxQuantity: number | null;
};

type PosCategory = { id: string; name: string; tone: number };

type Props = {
  products: PosProduct[];
  categories: PosCategory[];
  paymentMethods: { code: string; label: string }[];
  currency: string;
  showImages: boolean;
  canDiscount: boolean;
  customers: PosCustomer[];
  userId: string;
  isAdmin: boolean;
  /** Code-barres → produit (boutique en cours). */
  barcodes?: Record<string, string>;
  /** En-tête du ticket provisoire imprimé hors connexion. */
  receipt: { name: string; tagline: string | null; footer: string | null; timezone: string; shopName: string | null; cashierName: string };
};

type OfflineSale = { key: string; number: string; total: number; ticket: TicketData };

type PosCustomer = { id: string; name: string; phone: string | null };

const newKey = () => crypto.randomUUID();

function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

// Montants que le client tend le plus souvent : le compte juste, puis les
// billets ronds au-dessus du total.
function cashSuggestions(total: number) {
  if (total <= 0) return [];
  const steps = [5_000, 10_000, 20_000, 50_000, 100_000];
  const values = new Set<number>([total]);
  for (const step of steps) values.add(Math.ceil(total / step) * step);
  return [...values].sort((a, b) => a - b).slice(0, 4);
}

// Notes ouvertes de ce caissier, tenues à jour (autre onglet compris).
function subscribeTabs(cb: () => void) {
  window.addEventListener(TABS_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(TABS_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}
const tabsRaw = () => {
  try {
    return localStorage.getItem('mg-open-tabs') ?? '[]';
  } catch {
    return '[]';
  }
};
function useTabs(userId: string): OpenTab[] {
  const raw = useSyncExternalStore(subscribeTabs, tabsRaw, () => '[]');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => readTabs(userId), [raw, userId]);
}

/** Note en cours dans le panier : addition ouverte, ou complément d'une vente payée. */
type ActiveTab = { id: string; label: string; previous: PreviousSale | null };

export function PosTerminal({
  products: serverProducts,
  categories,
  paymentMethods,
  currency,
  showImages,
  canDiscount,
  customers,
  userId,
  isAdmin,
  receipt,
  barcodes = {},
}: Props) {
  const router = useRouter();
  const [lines, setLines] = useState<CartLine[]>([]);
  const [category, setCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(paymentMethods[0]?.code ?? '');
  const [discountInput, setDiscountInput] = useState('');
  const [received, setReceived] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [success, setSuccess] = useState<CreateSaleResult | null>(null);
  const [offlineSale, setOfflineSale] = useState<OfflineSale | null>(null);
  const [successTicket, setSuccessTicket] = useState<TicketData | null>(null);
  const [printing, setPrinting] = useState(false);
  const [tab, setTab] = useState<ActiveTab | null>(null);
  const [tabsOpen, setTabsOpen] = useState(false);
  const [askNote, setAskNote] = useState<null | { print: boolean }>(null);
  const [noteLabel, setNoteLabel] = useState('');
  const tabs = useTabs(userId);
  const [pending, startTransition] = useTransition();
  // Clé d'idempotence : identique tant que le panier ne change pas, pour qu'un
  // nouvel essai après une coupure réseau ne crée jamais de seconde vente.
  const keyRef = useRef<string>('');
  const searchRef = useRef<HTMLInputElement>(null);

  // Stock tenu à jour sur l'appareil : les ventes pas encore envoyées sont
  // retirées du stock affiché (la page en cache ne les connaît pas).
  const queue = useQueue();
  const products = useMemo(() => {
    const sold = pendingQuantities(queue.filter((i) => i.userId === userId));
    if (sold.size === 0) return serverProducts;
    return serverProducts.map((p) =>
      p.maxQuantity === null || !sold.has(p.id) ? p : { ...p, maxQuantity: Math.max(0, p.maxQuantity - (sold.get(p.id) ?? 0)) },
    );
  }, [serverProducts, queue, userId]);
  const lastTicket = useLastTicket<TicketData>();
  // Nourriture / boissons / piscine : regroupées sur le ticket.
  const groupFor = (productId: string) => {
    const p = products.find((x) => x.id === productId);
    return groupOf(categories.find((c) => c.id === p?.categoryId)?.name ?? null, p?.name);
  };

  const money = (value: number) => formatMoney(value, currency);
  const discount = canDiscount ? Number(discountInput || 0) : 0;
  const totals = cartTotals(lines, discount);
  const discountInvalid = canDiscount && (!Number.isInteger(discount) || discount < 0 || discount > totals.subtotal);
  const toneOf = useMemo(() => new Map(categories.map((c) => [c.id, c.tone])), [categories]);

  // Barre du bas (téléphone) : nombre d'articles et ouverture du ticket.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: totals.itemCount }));
  }, [totals.itemCount]);
  useEffect(() => {
    const open = () => setCartOpen(true);
    window.addEventListener(CART_OPEN_EVENT, open);
    return () => {
      window.removeEventListener(CART_OPEN_EVENT, open);
      window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: 0 }));
    };
  }, []);

  // Écran client : le panier est publié à chaque changement (2e écran ou afficheur de la Z108).
  useEffect(() => {
    publishCart({
      type: 'cart',
      lines: lines.map((l) => ({ id: l.productId, name: l.name, q: l.quantity, price: l.unitPrice })),
      count: totals.itemCount,
      subtotal: totals.subtotal,
      discount: totals.discount,
      total: totals.total,
      currency,
      thanks: (!!success || !!offlineSale) && lines.length === 0,
    });
  }, [lines, totals.itemCount, totals.subtotal, totals.discount, totals.total, currency, success, offlineSale]);

  // Note ouverte : chaque modification du panier y est gardée aussitôt.
  useEffect(() => {
    if (!tab || lines.length === 0) return;
    const old = readTabs().find((t) => t.id === tab.id);
    saveTab({ id: tab.id, label: tab.label, lines, userId, printedAt: old?.printedAt ?? null, previous: tab.previous });
  }, [tab, lines, userId]);

  // Toute modification du panier invalide la clé précédente.
  useEffect(() => {
    keyRef.current = newKey();
  }, [lines, paymentMethod, discountInput, customerName, customerPhone, customerId]);

  // Le tiroir du panier n'existe qu'en dessous de 1024 px : on le ferme si
  // l'écran s'agrandit (rotation d'une tablette).
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onChange = () => desktop.matches && setCartOpen(false);
    desktop.addEventListener('change', onChange);
    return () => desktop.removeEventListener('change', onChange);
  }, []);

  // Raccourci « / » pour la recherche.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === '/' && target?.tagName !== 'INPUT' && target?.tagName !== 'TEXTAREA') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const countByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) if (p.categoryId) counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
    return counts;
  }, [products]);
  const shownCategories = categories.filter((c) => countByCategory.has(c.id));

  const visibleProducts = useMemo(() => {
    const q = normalize(search.trim());
    return products.filter(
      (p) => (category === 'all' || p.categoryId === category) && (!q || normalize(p.name).includes(q)),
    );
  }, [products, category, search]);

  const inCart = (id: string) => lines.find((l) => l.productId === id)?.quantity ?? 0;

  function add(product: PosProduct) {
    if (product.maxQuantity !== null && inCart(product.id) >= product.maxQuantity) {
      toast.warning(`Stock insuffisant pour « ${product.name} » (disponible : ${product.maxQuantity}).`);
      return;
    }
    setLines((current) =>
      addToCart(current, {
        productId: product.id,
        name: product.name,
        unitPrice: product.price,
        maxQuantity: product.maxQuantity,
      }),
    );
  }

  // Code-barres scanné (lecteur, caméra ou saisi dans la recherche + Entrée).
  function scan(code: string): boolean {
    const id = barcodes[code.trim()];
    const product = id ? products.find((p) => p.id === id) : undefined;
    if (!product) {
      if (id) toast.warning('Ce produit n’est pas disponible à la vente.');
      return false;
    }
    add(product);
    toast.success(`${product.name} ajouté.`, { duration: 1500 });
    return true;
  }
  useBarcodeWedge((code) => {
    if (!scan(code)) toast.error(`Code-barres inconnu : ${code}`);
  });

  function resetSale() {
    setTab(null);
    setLines([]);
    setDiscountInput('');
    setReceived('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerId(null);
    setPaymentMethod(paymentMethods[0]?.code ?? '');
  }

  function checkout() {
    if (pending || !lines.length) return;
    if (!paymentMethod) {
      toast.error('Choisissez un mode de paiement.');
      return;
    }
    if (paymentMethod === 'credit' && !customerId && customerName.trim().length < 2) {
      toast.error('Vente à crédit : indiquez le nom du client.');
      return;
    }
    if (discountInvalid) {
      toast.error('La remise est invalide : nombre entier, au plus égal au sous-total.');
      return;
    }
    const idempotencyKey = keyRef.current;
    const input = {
      items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
      paymentMethod,
      discount: totals.discount,
      idempotencyKey,
      note: saleNoteFor(tab),
      customerName: paymentMethod === 'credit' ? customerName.trim() : undefined,
      customerPhone: paymentMethod === 'credit' ? customerPhone.trim() : undefined,
      customerId: paymentMethod === 'credit' ? customerId : undefined,
    };
    // Pas d'internet : la vente est gardée sur l'appareil et partira toute seule.
    if (!navigator.onLine) {
      saveOffline(input);
      return;
    }
    startTransition(async () => {
      try {
        const result = await createSaleAction(input);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        setCartOpen(false);
        const t = { ...buildTicket(input, result.data.receipt_number, result.data.sale_id, 'Payé'), total: Number(result.data.total_amount) };
        if (tab) removeTab(tab.id);
        setSuccessTicket(t);
        saveLastTicket(t);
        setSuccess(result.data);
        resetSale();
        router.refresh();
      } catch {
        // Connexion perdue pendant l'envoi : même clé, donc aucun doublon possible
        // si la vente était malgré tout arrivée.
        saveOffline(input);
      }
    });
  }

  // Ticket construit sur la caisse même (sans serveur) : il s'imprime avec ou sans internet.
  function buildTicket(input: SaleInput, number: string, verifyKey: string, paidLabel: string): TicketData {
    const credit = input.paymentMethod === 'credit';
    const customer = credit ? (customers.find((c) => c.id === input.customerId)?.name ?? input.customerName ?? null) : null;
    return {
      name: receipt.name,
      tagline: receipt.tagline,
      receiptNumber: number,
      date: formatDateTime(new Date().toISOString(), receipt.timezone),
      shopName: receipt.shopName,
      cashierName: receipt.cashierName,
      lines: ticketLines(lines, groupFor),
      subtotal: totals.subtotal,
      discount: totals.discount,
      total: totals.total,
      refunded: 0,
      paymentLabel: paymentMethods.find((m) => m.code === input.paymentMethod)?.label ?? input.paymentMethod,
      customerName: customer || null,
      status: credit ? 'À PAYER (CRÉDIT)' : paidLabel,
      footer: receipt.footer,
      currency,
      verifyUrl: verifyUrlFor(verifyKey),
      previous: tab?.previous ?? null,
    };
  }

  function saveOffline(input: SaleInput) {
    const key = input.idempotencyKey;
    const number = provisionalNumber(key);
    const now = new Date().toISOString();
    const ticket = buildTicket(input, number, key, 'Payé (hors connexion)');
    enqueue({
      key,
      userId,
      createdAt: now,
      kind: 'sale',
      payload: input,
      info: { total: totals.total, count: totals.itemCount, number },
    });
    saveLastTicket(ticket);
    if (tab) removeTab(tab.id);
    setCartOpen(false);
    setOfflineSale({ key, number, total: totals.total, ticket });
    resetSale();
  }

  async function printLocal(ticket: TicketData | null | undefined) {
    if (!ticket) return;
    const saved = loadSettings();
    // Pas de page de reçu sans serveur : on imprime toujours le ticket image.
    const S = saved.printer === 'page' ? { ...saved, printer: 'image' as const } : saved;
    setPrinting(true);
    try {
      await printTicket(ticket, S);
      toast.success('Ticket envoyé à l’imprimante.');
    } catch (e) {
      const msg = printErrorMessage(e);
      if (msg) toast.error(msg, { duration: 8000 });
    } finally {
      setPrinting(false);
    }
  }

  // ───────── Notes ouvertes (additions) et compléments ─────────
  function noteTicket(label: string, rows: CartLine[], previous: PreviousSale | null): TicketData {
    const sub = rows.reduce((n, l) => n + l.unitPrice * l.quantity, 0);
    return {
      name: receipt.name,
      tagline: receipt.tagline,
      receiptNumber: label,
      date: formatDateTime(new Date().toISOString(), receipt.timezone),
      shopName: receipt.shopName,
      cashierName: receipt.cashierName,
      lines: ticketLines(rows, groupFor),
      subtotal: sub,
      discount: 0,
      total: sub,
      refunded: 0,
      paymentLabel: '',
      customerName: null,
      status: 'Non payée',
      footer: null,
      currency,
      verifyUrl: null,
      isNote: true,
      previous,
    };
  }

  /** Garde le panier en note (et l'imprime si demandé), puis libère la caisse. */
  function keepNote(print: boolean, label = tab?.label) {
    if (!lines.length) return;
    if (!label) {
      setNoteLabel('');
      setAskNote({ print });
      return;
    }
    const id = tab?.id ?? newKey();
    const previous = tab?.previous ?? null;
    saveTab({ id, label, lines, userId, printedAt: print ? new Date().toISOString() : (readTabs().find((t) => t.id === id)?.printedAt ?? null), previous });
    if (print) void printLocal(noteTicket(label, lines, previous));
    toast.success(print ? `Note « ${label} » imprimée et gardée.` : `Note « ${label} » gardée.`);
    setAskNote(null);
    setCartOpen(false);
    resetSale();
  }

  function openTab(t: OpenTab) {
    if (lines.length && tab?.id !== t.id) {
      if (!tab) {
        toast.error('Encaissez, gardez en note ou videz d’abord le panier en cours.');
        return;
      }
      // Le panier en cours est déjà une note : elle est gardée (sauvegarde automatique).
    }
    setLines(t.lines);
    setTab({ id: t.id, label: t.label, previous: t.previous });
    setTabsOpen(false);
    // Le tiroir du panier n'existe que sur petit écran.
    if (!window.matchMedia('(min-width: 1024px)').matches) setCartOpen(true);
  }

  function deleteTab(t: OpenTab) {
    if (!window.confirm(`Supprimer la note « ${t.label} » (${money(tabTotal(t))}) ?`)) return;
    removeTab(t.id);
    if (tab?.id === t.id) resetSale();
  }

  /** Vente déjà payée : on ajoute des articles, seules les nouvelles lignes seront encaissées. */
  function continueSale(t: TicketData | null | undefined) {
    if (!t || t.isNote) return;
    if (lines.length && !tab) {
      toast.error('Encaissez, gardez en note ou videz d’abord le panier en cours.');
      return;
    }
    const previous: PreviousSale = {
      receiptNumber: t.receiptNumber,
      lines: t.previous ? [...t.previous.lines, ...t.lines] : t.lines,
      total: (t.previous?.total ?? 0) + t.total,
    };
    setSuccess(null);
    setOfflineSale(null);
    setTabsOpen(false);
    resetSale();
    setTab({ id: newKey(), label: `Suite ${t.receiptNumber}`, previous });
    toast.success(`Ajoutez les articles : ils seront encaissés en complément du reçu ${t.receiptNumber}.`);
  }

  // Vente en ligne : reçu complet du serveur si l'imprimante est « page » et
  // qu'internet est là ; sinon ticket imprimé directement depuis la caisse.
  function printSuccess() {
    if (loadSettings().printer === 'page' && navigator.onLine && success) {
      router.push(`/receipts/${success.sale_id}?print=1`);
      return;
    }
    void printLocal(successTicket);
  }

  const ticket = (
    <TicketPanel
      lines={lines}
      money={money}
      currency={currency}
      totals={totals}
      canDiscount={canDiscount}
      discountInput={discountInput}
      discountInvalid={discountInvalid}
      onDiscountChange={setDiscountInput}
      paymentMethods={paymentMethods}
      paymentMethod={paymentMethod}
      onPaymentMethodChange={(code) => {
        setPaymentMethod(code);
        setReceived('');
      }}
      received={received}
      onReceivedChange={setReceived}
      customerName={customerName}
      onCustomerNameChange={(value) => {
        setCustomerName(value);
        setCustomerId(null);
      }}
      customerPhone={customerPhone}
      onCustomerPhoneChange={(value) => {
        setCustomerPhone(value);
        setCustomerId(null);
      }}
      customers={customers}
      customerId={customerId}
      onPickCustomer={(customer) => {
        setCustomerId(customer?.id ?? null);
        setCustomerName(customer?.name ?? '');
        setCustomerPhone(customer?.phone ?? '');
      }}
      onQuantity={(id, q) => setLines((current) => setQuantity(current, id, q))}
      onRemove={(id) => setLines((current) => removeFromCart(current, id))}
      onClear={() => {
        if (tab && !window.confirm(`Supprimer la note « ${tab.label} » ?`)) return;
        if (tab) removeTab(tab.id);
        resetSale();
      }}
      onCheckout={checkout}
      pending={pending}
      title={
        tab ? (
          <span className="block truncate text-sm font-semibold text-primary">
            {tab.previous ? `Complément du reçu ${tab.previous.receiptNumber}` : `Note : ${tab.label}`}
          </span>
        ) : null
      }
      beforeCheckout={
        <>
          {tab?.previous && (
            <p className="rounded-xl bg-muted px-3 py-2 text-sm">
              Déjà payé : <strong>{money(tab.previous.total)}</strong> ({tab.previous.receiptNumber}). Seuls les articles ci-dessus sont
              encaissés ; le ticket reprendra tout.
            </p>
          )}
          {lines.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="lg" onClick={() => keepNote(false)} disabled={pending}>
                <ClipboardList aria-hidden /> Garder en note
              </Button>
              <Button variant="outline" size="lg" onClick={() => keepNote(true)} disabled={pending || printing}>
                <Printer aria-hidden /> Imprimer la note
              </Button>
            </div>
          )}
        </>
      }
    />
  );

  const categoryButtons = [{ id: 'all', name: 'Tout le menu', tone: -1 }, ...shownCategories];
  const sectionTitle = category === 'all' ? 'Tout le menu' : (categories.find((c) => c.id === category)?.name ?? 'Menu');

  return (
    <div className="-m-4 sm:-m-6 lg:grid lg:h-[calc(100dvh-4.5rem-1px)] lg:grid-cols-[minmax(0,1fr)_26rem]">
      {/* Plats */}
      <section aria-label="Produits" className="flex min-h-0 flex-col lg:overflow-y-auto">
        <div className="sticky top-[4.5rem] z-10 flex shrink-0 flex-col gap-3 border-b bg-background px-4 pt-3 pb-2.5 sm:gap-4 sm:px-6 sm:pt-4 sm:pb-3 lg:top-0 lg:pt-5">
          <div className="flex items-center gap-3">
            <h1 className="sr-only">Caisse</h1>
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                ref={searchRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim() && scan(search)) {
                    e.preventDefault();
                    setSearch('');
                  }
                }}
                placeholder="Rechercher un plat, une boisson…"
                aria-label="Rechercher un produit"
                className="h-12 rounded-full border-transparent bg-card pr-12 pl-12 text-base shadow-card sm:h-13 [&::-webkit-search-cancel-button]:hidden"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    searchRef.current?.focus();
                  }}
                  aria-label="Effacer la recherche"
                  className="absolute top-1/2 right-1.5 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-5" aria-hidden />
                </button>
              ) : (
                <kbd
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 right-4 hidden -translate-y-1/2 rounded-md border bg-muted px-1.5 py-0.5 font-sans text-xs text-muted-foreground pointer-fine:block"
                >
                  /
                </kbd>
              )}
            </div>
            <CameraScanButton className="no-print shrink-0" onCode={(code) => !scan(code) && toast.error(`Code-barres inconnu : ${code}`)} />
            <CustomerDisplayButton className="no-print shrink-0" />
            <Button
              variant={tabs.length ? 'dark' : 'outline'}
              size="lg"
              className="no-print shrink-0"
              onClick={() => setTabsOpen(true)}
              aria-label={`Notes ouvertes (${tabs.length})`}
              title="Notes ouvertes (additions) et compléments"
            >
              <ClipboardList aria-hidden />
              <span className="hidden sm:inline">Notes</span>
              {tabs.length > 0 && <Badge variant="secondary">{tabs.length}</Badge>}
            </Button>
            {lastTicket && (
              <Button
                variant="outline"
                size="lg"
                className="no-print shrink-0"
                onClick={() => printLocal(lastTicket)}
                disabled={printing}
                aria-label={`Réimprimer le dernier ticket (${lastTicket.receiptNumber})`}
                title={`Réimprimer le dernier ticket (${lastTicket.receiptNumber})`}
              >
                {printing ? <Loader2 className="animate-spin" aria-hidden /> : <Printer aria-hidden />}
                <span className="hidden xl:inline">Dernier ticket</span>
              </Button>
            )}
            {isAdmin && (
              <Button asChild variant="dark" size="lg" className="no-print hidden shrink-0 sm:inline-flex">
                <Link href="/pos/sales">
                  <Receipt aria-hidden /> Ventes du jour
                </Link>
              </Button>
            )}
          </div>

          <div role="group" aria-label="Catégories" className="-mx-4 flex shrink-0 gap-3 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:gap-5 sm:px-6">
            {categoryButtons.map((c) => (
              <CategoryButton
                key={c.id}
                category={c}
                count={c.id === 'all' ? products.length : (countByCategory.get(c.id) ?? 0)}
                active={category === c.id}
                onSelect={() => setCategory(c.id)}
              />
            ))}
          </div>
        </div>

        <div className="flex-1 px-4 pt-4 pb-8 sm:px-6">
          {/* Titre de section hors de la zone fixe : sur téléphone, les plats gardent l'écran. */}
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="font-serif text-xl font-bold sm:text-2xl">{sectionTitle}</h2>
            <p className="text-sm text-muted-foreground">
              {visibleProducts.length} produit{visibleProducts.length > 1 ? 's' : ''}
            </p>
          </div>
          {products.length === 0 ? (
            <EmptyState
              icon={PackageX}
              title="Aucun produit disponible"
              description="L’administrateur doit d’abord créer des produits et les rendre disponibles."
            />
          ) : visibleProducts.length === 0 ? (
            <EmptyState icon={Search} title="Aucun résultat" description="Modifiez la recherche ou choisissez « Tout le menu »." />
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] sm:gap-4">
              {visibleProducts.map((p) => {
                const qty = inCart(p.id);
                const remaining = p.maxQuantity === null ? null : p.maxQuantity - qty;
                const soldOut = p.maxQuantity !== null && p.maxQuantity <= 0;
                const tone = p.categoryId ? (toneOf.get(p.categoryId) ?? 0) : 0;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => add(p)}
                      disabled={soldOut}
                      aria-label={`Ajouter ${p.name}, ${money(p.price)}`}
                      className={cn(
                        'group relative flex h-full w-full flex-col overflow-hidden rounded-xl border border-transparent bg-card text-left shadow-card transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-0.5 focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none active:scale-[0.98] disabled:cursor-not-allowed disabled:hover:translate-y-0',
                        qty > 0 && 'border-forest shadow-[0_0_0_2px_var(--forest)]',
                      )}
                    >
                      <span className="relative block p-2 pb-0">
                        <ProductThumb
                          name={p.name}
                          imageUrl={showImages ? p.imageUrl : null}
                          tone={tone}
                          sizes="(max-width: 640px) 50vw, 240px"
                          className={cn('w-full rounded-lg', showImages && p.imageUrl ? 'aspect-[16/10]' : 'aspect-[3/1] lg:aspect-[4/1]', soldOut && 'opacity-60 grayscale')}
                          imageClassName="transition-transform duration-500 group-hover:scale-105"
                          iconClassName="size-8"
                        />
                        {soldOut ? (
                          <Badge className="absolute top-4 left-4 border-transparent bg-destructive-strong text-destructive-foreground">
                            Rupture
                          </Badge>
                        ) : remaining !== null && remaining <= 5 ? (
                          <Badge className="absolute top-4 left-4 border-transparent bg-forest text-forest-foreground">
                            Reste {remaining}
                          </Badge>
                        ) : null}
                        {qty > 0 && (
                          <motion.span
                            key={qty}
                            initial={{ scale: 1.4 }}
                            animate={{ scale: 1 }}
                            transition={{ type: 'spring', stiffness: 600, damping: 22 }}
                            className="absolute top-4 right-4 inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-primary px-2 text-sm font-bold text-primary-foreground shadow-md"
                          >
                            ×{qty}
                          </motion.span>
                        )}
                      </span>
                      <span className={cn('flex flex-1 flex-col gap-1 px-3 pt-2.5 pb-3 sm:px-3.5', soldOut && 'text-muted-foreground')}>
                        <span className="line-clamp-2 text-lg leading-snug font-bold">{p.name}</span>
                        {p.description && (
                          <span className="line-clamp-2 hidden text-sm leading-snug text-muted-foreground sm:block">{p.description}</span>
                        )}
                        <span className="mt-auto flex items-end justify-between gap-2 pt-1.5">
                          <span className="text-lg leading-none font-bold tracking-tight whitespace-nowrap tabular-nums sm:text-xl">
                            {formatAmount(p.price)}
                            <span className="ml-1 text-xs font-semibold text-muted-foreground">{currency}</span>
                          </span>
                          <span
                            aria-hidden
                            className={cn(
                              'inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors',
                              soldOut ? 'bg-muted text-muted-foreground' : 'bg-forest text-forest-foreground group-hover:bg-primary group-hover:text-primary-foreground',
                            )}
                          >
                            <Plus className="size-5" />
                          </span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Ticket : colonne fixe sur grand écran */}
      <aside aria-label="Panier" className="hidden min-h-0 border-l bg-card lg:flex lg:flex-col">
        {ticket}
      </aside>

      {/* Ticket sur tablette en portrait : barre en bas (sur téléphone, le bouton rond de la barre d'onglets). */}
      <div className="no-print fixed inset-x-0 bottom-0 z-20 hidden border-t bg-card p-3 md:block lg:hidden">
        <Button size="xl" className="w-full justify-between" onClick={() => setCartOpen(true)}>
          <span className="flex items-center gap-2">
            <ShoppingCart aria-hidden className="size-6" /> Panier ({totals.itemCount})
          </span>
          <span className="text-xl font-bold tabular-nums">{formatMoney(totals.total, currency)}</span>
        </Button>
      </div>
      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent side="bottom" className="h-[92dvh] gap-0 p-0">
          <SheetTitle className="sr-only">Panier</SheetTitle>
          {ticket}
        </SheetContent>
      </Sheet>

      {/* Vente enregistrée */}
      <Dialog open={!!success} onOpenChange={(open) => !open && setSuccess(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="items-center text-center">
            <SuccessBurst />
            <DialogTitle className="font-serif text-3xl">Vente enregistrée</DialogTitle>
            <DialogDescription className="text-base">
              Reçu n° <strong className="text-foreground">{success?.receipt_number}</strong>
            </DialogDescription>
          </DialogHeader>
          <p className="text-center text-5xl font-bold tracking-tight">
            {success ? <AnimatedMoney value={Number(success.total_amount)} currency={currency} duration={0.6} /> : ''}
          </p>
          <DialogFooter className="grid grid-cols-2 gap-2 sm:grid-cols-2">
            <Button size="xl" className="col-span-2" autoFocus onClick={printSuccess} disabled={printing}>
              {printing ? <Loader2 className="animate-spin" aria-hidden /> : <Printer aria-hidden />} Imprimer le reçu
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href={`/receipts/${success?.sale_id}`}>
                <Receipt aria-hidden /> Voir le reçu
              </Link>
            </Button>
            <Button variant="outline" size="lg" onClick={() => setSuccess(null)}>
              <Plus aria-hidden /> Nouvelle vente
            </Button>
            <Button variant="outline" size="lg" className="col-span-2" onClick={() => continueSale(successTicket)}>
              <FilePlus2 aria-hidden /> Ajouter des articles à ce reçu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!offlineSale} onOpenChange={(open) => !open && setOfflineSale(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-center font-serif text-2xl">Vente gardée sur l’appareil</DialogTitle>
            <DialogDescription className="text-center">
              Pas de connexion : la vente {offlineSale?.number} sera envoyée automatiquement dès le retour d’internet. Ne videz pas les
              données du navigateur.
            </DialogDescription>
          </DialogHeader>
          <p className="text-center text-5xl font-bold tracking-tight">{offlineSale ? money(offlineSale.total) : ''}</p>
          <DialogFooter className="grid grid-cols-2 gap-2 sm:grid-cols-2">
            <Button size="xl" className="col-span-2" autoFocus onClick={() => printLocal(offlineSale?.ticket)} disabled={printing}>
              {printing ? <Loader2 className="animate-spin" aria-hidden /> : <Printer aria-hidden />} Imprimer le ticket
            </Button>
            <Button variant="outline" size="lg" onClick={() => setOfflineSale(null)}>
              <Plus aria-hidden /> Nouvelle vente
            </Button>
            <Button variant="outline" size="lg" onClick={() => continueSale(offlineSale?.ticket)}>
              <FilePlus2 aria-hidden /> Ajouter
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Notes ouvertes */}
      <Dialog open={tabsOpen} onOpenChange={setTabsOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl">Notes ouvertes</DialogTitle>
            <DialogDescription>
              Additions pas encore payées, gardées sur cet appareil (même sans internet). Ouvrez-en une pour ajouter, modifier ou encaisser.
            </DialogDescription>
          </DialogHeader>
          {tabs.length === 0 ? (
            <p className="rounded-xl bg-muted px-4 py-6 text-center text-muted-foreground">
              Aucune note. Dans le panier, touchez « Garder en note » ou « Imprimer la note ».
            </p>
          ) : (
            <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-xl border">
              {[...tabs]
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                .map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">
                        {t.label}
                        {tab?.id === t.id && <span className="ml-2 text-xs font-medium text-primary">(dans le panier)</span>}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {t.lines.reduce((n, l) => n + l.quantity, 0)} article(s) · <strong className="text-foreground">{money(tabTotal(t))}</strong>
                        {t.previous ? ` · complément de ${t.previous.receiptNumber}` : ''}
                        {t.printedAt ? ' · imprimée' : ''}
                      </p>
                    </div>
                    <Button size="sm" onClick={() => openTab(t)}>
                      Ouvrir
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => printLocal(noteTicket(t.label, t.lines, t.previous))} aria-label={`Imprimer la note ${t.label}`}>
                      <Printer aria-hidden />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => deleteTab(t)} aria-label={`Supprimer la note ${t.label}`}>
                      <Trash2 aria-hidden />
                    </Button>
                  </li>
                ))}
            </ul>
          )}
          {lastTicket && !lastTicket.isNote && (
            <Button variant="outline" size="lg" onClick={() => continueSale(lastTicket)}>
              <FilePlus2 aria-hidden /> Ajouter des articles au dernier reçu ({lastTicket.receiptNumber})
            </Button>
          )}
        </DialogContent>
      </Dialog>

      {/* Nom de la note */}
      <Dialog open={!!askNote} onOpenChange={(open) => !open && setAskNote(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl">Nom de la note</DialogTitle>
            <DialogDescription>Table, nom du client… pour la retrouver quand il recommande ou paie.</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const label = noteLabel.trim();
              if (label.length < 1) return;
              keepNote(askNote?.print ?? false, label.slice(0, 60));
            }}
          >
            <Input autoFocus value={noteLabel} onChange={(e) => setNoteLabel(e.target.value)} placeholder="Ex. Table 3" maxLength={60} aria-label="Nom de la note" />
            <div className="flex flex-wrap gap-2">
              {['Table 1', 'Table 2', 'Table 3', 'Table 4', 'Bar', 'Terrasse'].map((x) => (
                <Button key={x} type="button" variant="outline" size="sm" onClick={() => keepNote(askNote?.print ?? false, x)}>
                  {x}
                </Button>
              ))}
            </div>
            <Button type="submit" size="lg" disabled={!noteLabel.trim()}>
              {askNote?.print ? <Printer aria-hidden /> : <ClipboardList aria-hidden />} {askNote?.print ? 'Imprimer et garder' : 'Garder la note'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CategoryButton({
  category,
  count,
  active,
  onSelect,
}: {
  category: { id: string; name: string; tone: number };
  count: number;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className="group flex w-[4.75rem] shrink-0 flex-col items-center gap-1.5 rounded-xl text-center focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none sm:w-[5.5rem] sm:gap-2"
    >
      <span
        className={cn(
          'flex size-13 items-center justify-center rounded-full border transition-colors sm:size-16',
          active ? 'border-forest bg-forest text-forest-foreground shadow-md' : 'border-border bg-card shadow-card group-hover:border-forest/50',
        )}
        style={active || category.tone < 0 ? undefined : { color: toneColor(category.tone) }}
      >
        {category.tone < 0 ? (
          <LayoutGrid className="size-6 sm:size-7" strokeWidth={1.75} aria-hidden />
        ) : (
          <DishIcon name={category.name} className="size-6 sm:size-7" strokeWidth={1.75} />
        )}
      </span>
      <span className={cn('text-[13px] leading-tight font-semibold', active ? 'text-forest' : 'text-foreground')}>
        {category.name}
        <span className="hidden text-xs font-medium text-muted-foreground sm:block">{count}</span>
      </span>
    </button>
  );
}

// Pictogramme du mode de paiement, pour le reconnaître sans lire le libellé.
function PaymentIcon({ code }: { code: string }) {
  const className = 'size-5 shrink-0';
  if (code === 'cash') return <Banknote className={className} aria-hidden />;
  if (code === 'credit') return <NotebookPen className={className} aria-hidden />;
  if (code === 'bank_transfer') return <Landmark className={className} aria-hidden />;
  if (/money|momo|mobile/.test(code)) return <Smartphone className={className} aria-hidden />;
  return <Wallet className={className} aria-hidden />;
}

function TicketPanel({
  lines,
  money,
  currency,
  totals,
  canDiscount,
  discountInput,
  discountInvalid,
  onDiscountChange,
  paymentMethods,
  paymentMethod,
  onPaymentMethodChange,
  received,
  onReceivedChange,
  customerName,
  onCustomerNameChange,
  customerPhone,
  onCustomerPhoneChange,
  customers,
  customerId,
  onPickCustomer,
  onQuantity,
  onRemove,
  onClear,
  onCheckout,
  pending,
  title,
  beforeCheckout,
}: {
  lines: CartLine[];
  money: (value: number) => string;
  currency: string;
  totals: ReturnType<typeof cartTotals>;
  canDiscount: boolean;
  discountInput: string;
  discountInvalid: boolean;
  onDiscountChange: (value: string) => void;
  paymentMethods: { code: string; label: string }[];
  paymentMethod: string;
  onPaymentMethodChange: (code: string) => void;
  received: string;
  onReceivedChange: (value: string) => void;
  customerName: string;
  onCustomerNameChange: (value: string) => void;
  customerPhone: string;
  onCustomerPhoneChange: (value: string) => void;
  customers: PosCustomer[];
  customerId: string | null;
  onPickCustomer: (customer: PosCustomer | null) => void;
  onQuantity: (productId: string, quantity: number) => void;
  onRemove: (productId: string) => void;
  onClear: () => void;
  onCheckout: () => void;
  pending: boolean;
  title?: ReactNode;
  beforeCheckout?: ReactNode;
}) {
  const [showDiscount, setShowDiscount] = useState(false);
  const discountShown = canDiscount && (showDiscount || discountInput !== '');
  const isCash = paymentMethod === 'cash';
  const isCredit = paymentMethod === 'credit';
  const creditReady = !isCredit || customerId !== null || customerName.trim().length >= 2;
  const picked = customerId ? customers.find((c) => c.id === customerId) : undefined;
  // Dossiers qui ressemblent à ce qui est tapé (nom ou chiffres du téléphone).
  const query = normalize(customerName.trim());
  const digits = customerPhone.replace(/\D/g, '');
  const matches =
    isCredit && !customerId && (query.length >= 2 || digits.length >= 3)
      ? customers
          .filter(
            (c) =>
              (query.length >= 2 && normalize(c.name).includes(query)) ||
              (digits.length >= 3 && (c.phone ?? '').replace(/\D/g, '').includes(digits)),
          )
          .slice(0, 4)
      : [];
  const receivedAmount = Number(received || 0);
  const change = receivedAmount - totals.total;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b px-5">
        <div className="min-w-0">
          <h2 className="flex items-baseline gap-2 font-serif text-2xl font-bold whitespace-nowrap">
            Commande
            <span className="font-sans text-base font-medium text-muted-foreground">
              {totals.itemCount} article{totals.itemCount > 1 ? 's' : ''}
            </span>
          </h2>
          {title}
        </div>
        {lines.length > 0 && (
          <Button variant="ghost" onClick={onClear} className="mr-8 text-muted-foreground lg:mr-0">
            <Trash2 aria-hidden /> Vider
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {lines.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="Commande vide" description="Touchez un plat pour l’ajouter." />
        ) : (
          <ul className="divide-y">
            <AnimatePresence initial={false} mode="popLayout">
              {lines.map((line) => (
                <motion.li
                  key={line.productId}
                  layout
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -24, transition: { duration: 0.15 } }}
                  transition={{ type: 'spring', stiffness: 440, damping: 36 }}
                  className="bg-card px-5 py-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-[17px] leading-snug font-semibold">{line.name}</p>
                    <p className="shrink-0 text-lg font-bold tracking-tight tabular-nums">{money(line.unitPrice * line.quantity)}</p>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-3">
                    <p className="text-[15px] text-muted-foreground tabular-nums">{money(line.unitPrice)} l’unité</p>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-11"
                        onClick={() => (line.quantity > 1 ? onQuantity(line.productId, line.quantity - 1) : onRemove(line.productId))}
                        aria-label={line.quantity > 1 ? `Diminuer la quantité de ${line.name}` : `Retirer ${line.name}`}
                      >
                        {line.quantity > 1 ? <Minus /> : <Trash2 />}
                      </Button>
                      <QuantityInput
                        value={line.quantity}
                        name={line.name}
                        onCommit={(q) => (q > 0 ? onQuantity(line.productId, q) : onRemove(line.productId))}
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-11"
                        onClick={() => onQuantity(line.productId, line.quantity + 1)}
                        disabled={line.maxQuantity !== null && line.quantity >= line.maxQuantity}
                        aria-label={`Augmenter la quantité de ${line.name}`}
                      >
                        <Plus />
                      </Button>
                    </div>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>

      <div className="shrink-0 space-y-3 border-t bg-card px-5 pt-3 pb-4">
        <dl className="space-y-1">
          {(discountShown || totals.discount > 0) && (
            <div className="flex justify-between text-muted-foreground">
              <dt>Sous-total</dt>
              <dd className="tabular-nums">{money(totals.subtotal)}</dd>
            </div>
          )}
          {discountShown && (
            <div className="flex items-center justify-between gap-3">
              <dt>
                <Label htmlFor="discount" className="text-base font-normal text-muted-foreground">
                  Remise
                </Label>
              </dt>
              <dd>
                <Input
                  id="discount"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={discountInput}
                  onChange={(e) => onDiscountChange(e.target.value)}
                  placeholder="0"
                  aria-invalid={discountInvalid}
                  autoFocus={showDiscount && discountInput === ''}
                  className="h-10 w-36 text-right tabular-nums"
                />
              </dd>
            </div>
          )}
          <div className="flex items-baseline justify-between">
            <dt className="flex items-baseline gap-3">
              <span className="font-serif text-2xl font-bold">Total</span>
              {canDiscount && !discountShown && lines.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDiscount(true)}
                  className="text-sm font-semibold text-primary-strong underline-offset-4 hover:underline"
                >
                  Remise
                </button>
              )}
            </dt>
            {/* Montant affiché d'un coup : le caissier ne doit jamais lire un chiffre intermédiaire. */}
            <dd className="text-3xl leading-none font-bold tracking-tight tabular-nums sm:text-[2.25rem]">
              {formatMoney(totals.total, currency)}
            </dd>
          </div>
        </dl>

        <fieldset>
          <legend className="sr-only">Mode de paiement</legend>
          {paymentMethods.length === 0 ? (
            <p className="text-destructive">Aucun mode de paiement actif : voir Paramètres.</p>
          ) : (
            <div className={cn('grid gap-2', paymentMethods.length % 2 === 0 ? 'grid-cols-2' : 'grid-cols-3')}>
              {paymentMethods.map((m) => {
                const selected = paymentMethod === m.code;
                return (
                  <button
                    key={m.code}
                    type="button"
                    onClick={() => onPaymentMethodChange(m.code)}
                    aria-pressed={selected}
                    className={cn(
                      'flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1 text-center text-sm leading-tight font-semibold transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none',
                      selected ? 'border-forest bg-forest text-forest-foreground' : 'bg-card hover:border-forest/50',
                    )}
                  >
                    {selected ? <Check className="size-5 shrink-0 text-gold" aria-hidden /> : <PaymentIcon code={m.code} />}
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>

        {isCash && totals.total > 0 && (
          <div className="space-y-1.5 rounded-xl bg-muted p-2">
            <div className="flex gap-1.5" role="group" aria-label="Montant reçu du client">
              {cashSuggestions(totals.total)
                .slice(0, 3)
                .map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => onReceivedChange(receivedAmount === value ? '' : String(value))}
                    aria-pressed={receivedAmount === value}
                    className={cn(
                      'h-11 min-w-0 flex-1 rounded-full border bg-card px-1 text-[15px] font-bold tabular-nums transition-colors hover:border-forest/50',
                      receivedAmount === value && 'border-forest bg-forest text-forest-foreground',
                    )}
                  >
                    {formatAmount(value)}
                  </button>
                ))}
              <Label htmlFor="cash-received" className="sr-only">
                Autre montant reçu du client
              </Label>
              <Input
                id="cash-received"
                type="number"
                inputMode="numeric"
                min={0}
                step={500}
                value={received}
                onChange={(e) => onReceivedChange(e.target.value)}
                placeholder="Autre"
                className="h-11 w-24 shrink-0 rounded-full bg-card text-right tabular-nums"
              />
            </div>
            {received !== '' && (
              <p aria-live="polite" className="flex items-baseline justify-between px-1">
                <span className="font-semibold">{change >= 0 ? 'À rendre' : 'Il manque'}</span>
                <span className={cn('text-2xl font-bold tracking-tight tabular-nums', change < 0 && 'text-destructive-strong')}>
                  {money(Math.abs(change))}
                </span>
              </p>
            )}
          </div>
        )}

        {isCredit && totals.total > 0 && (
          <div className="space-y-2 rounded-xl bg-warning p-3">
            <p className="text-sm font-semibold text-warning-foreground">Vente à crédit : le client paiera plus tard.</p>
            {picked ? (
              <div className="flex items-center justify-between gap-3 rounded-full bg-card py-1.5 pr-1.5 pl-4">
                <p className="min-w-0 truncate">
                  <span className="font-semibold">Dossier : {picked.name}</span>
                  {picked.phone && <span className="text-sm text-muted-foreground"> · {picked.phone}</span>}
                </p>
                <Button variant="ghost" size="sm" onClick={() => onPickCustomer(null)}>
                  Changer
                </Button>
              </div>
            ) : (
              <>
                <div className="grid gap-2 sm:grid-cols-[3fr_2fr]">
                  <div>
                    <Label htmlFor="credit-name" className="sr-only">
                      Nom du client
                    </Label>
                    <Input
                      id="credit-name"
                      value={customerName}
                      onChange={(e) => onCustomerNameChange(e.target.value)}
                      placeholder="Nom du client *"
                      autoComplete="off"
                      maxLength={120}
                      aria-required
                      className="h-11 rounded-full bg-card"
                    />
                  </div>
                  <div>
                    <Label htmlFor="credit-phone" className="sr-only">
                      Téléphone du client
                    </Label>
                    <Input
                      id="credit-phone"
                      type="tel"
                      inputMode="tel"
                      value={customerPhone}
                      onChange={(e) => onCustomerPhoneChange(e.target.value)}
                      placeholder="Téléphone"
                      autoComplete="off"
                      maxLength={30}
                      className="h-11 rounded-full bg-card"
                    />
                  </div>
                </div>
                {matches.length > 0 && (
                  <div role="group" aria-label="Dossiers clients existants" className="flex flex-col gap-1">
                    <p className="text-sm text-warning-foreground">Déjà client ? Touchez son dossier :</p>
                    {matches.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onPickCustomer(c)}
                        className="flex min-h-11 items-center justify-between gap-3 rounded-full bg-card px-4 text-left text-[15px] hover:ring-2 hover:ring-forest/40"
                      >
                        <span className="truncate font-semibold">{c.name}</span>
                        {c.phone && <span className="shrink-0 text-sm text-muted-foreground">{c.phone}</span>}
                      </button>
                    ))}
                  </div>
                )}
                {customerName.trim().length >= 2 && matches.length === 0 && (
                  <p className="text-sm text-warning-foreground">Un nouveau dossier sera ouvert pour ce client.</p>
                )}
              </>
            )}
          </div>
        )}

        {beforeCheckout}
        <Button
          size="xl"
          className="h-16 w-full justify-between px-5 text-xl"
          onClick={onCheckout}
          disabled={!lines.length || pending || !paymentMethod || !creditReady}
        >
          <span className="flex items-center gap-2">
            {pending ? <Loader2 className="size-6 animate-spin" aria-hidden /> : <CheckCircle2 className="size-6" aria-hidden />}
            {pending ? 'Enregistrement…' : isCredit ? 'Mettre à crédit' : 'Encaisser'}
          </span>
          {!pending && lines.length > 0 && <span className="text-xl font-bold tracking-tight">{money(totals.total)}</span>}
        </Button>
      </div>
    </div>
  );
}

/** Quantité tapée au clavier (ex. : Coca × 20 → on tape 20). Vider le champ ne retire pas l’article ;
 * 0 le retire à la fin de la saisie. La limite de stock est appliquée par le panier. */
function QuantityInput({ value, name, onCommit }: { value: number; name: string; onCommit: (quantity: number) => void }) {
  // Brouillon seulement pour un champ vide ou à 0 ; sinon on affiche la quantité du panier (limitée au stock).
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  return (
    <Input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={4}
      autoComplete="off"
      value={shown}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '');
        const n = Number(digits);
        if (digits && n >= 1) {
          setDraft(null);
          onCommit(n);
        } else setDraft(digits);
      }}
      onBlur={() => {
        if (draft !== null && draft !== '') onCommit(0); // « 0 » tapé : on retire l’article
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      aria-label={`Quantité de ${name} (tapez le nombre)`}
      className="h-11 w-14 rounded-full px-1 text-center text-lg font-bold tabular-nums"
    />
  );
}
