'use client';

// Import d'un PDF : tous les PDF sont acceptés.
// - PDF des ventes ou d'un reçu téléchargé depuis l'application, PDF de la démo :
//   les ventes cachées dans le fichier sont relues ;
// - autre PDF : on y cherche des n° de reçu connus ; sinon il s'affiche en
//   aperçu et on saisit ses ventes avec « Ajouter une vente ».
// Les ventes du PDF absentes de l'historique y sont ajoutées automatiquement
// (comme à la caisse : stock et chiffre du jour), une seule fois par vente.
import { FileDown, FileSpreadsheet, FileUp, Loader2, PencilLine, Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { addSaleAction, amendSaleAction, lookupSalesAction } from '@/app/actions/sale-edit';
import { SaleEditor, type EditorPayment, type EditorProduct } from '@/components/sales/sale-editor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { NativeSelect } from '@/components/ui/native-select';
import { formatMoney } from '@/lib/format';
import { pdfTextRows } from '@/lib/pdf-text';
import { sheetToSales, type SheetSale } from '@/lib/sales-sheet';
import { isOldExcel, isSheetFile, readSheetFile, salesXlsxBlob } from '@/lib/sheet-file';
import { normText, parseReceiptText, type ParsedReceipt } from '@/lib/receipt-parse';
import { buildSalesPdf, downloadBytes } from '@/lib/sales-pdf';
import {
  extractDemoSales,
  extractSalesData,
  findReceiptNumbers,
  importKey,
  pdfRawText,
  type DemoPdfSale,
  type PdfSale,
  type PdfSalesPayload,
} from '@/lib/sales-pdf-data';

type Shop = { id: string; name: string };
type Report = { source: 'app' | 'demo' | 'receipt' | 'receipts' | 'sheet' | 'none'; read: number; added: string[]; present: number; skipped: { receipt: string; why: string }[] };

const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const DEMO_SHOPS: Record<string, string> = { np1: 'Nabele Plus 1', np2: 'Nabele Plus 2' };
const DEMO_METHODS: Record<string, string> = { cash: 'cash', om: 'orange_money', credit: 'credit', other: 'other' };

export function SalesImport({
  products,
  payments,
  shops,
  allShops,
  currency,
  cashierName,
}: {
  products: EditorProduct[];
  payments: EditorPayment[];
  shops: Shop[];
  /** Toutes les boutiques (pour retrouver celle d'une vente du PDF). */
  allShops: Shop[];
  currency: string;
  cashierName: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState<PdfSalesPayload | null>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  /** Vente du PDF absente de l'historique, à compléter puis enregistrer (index dans la liste). */
  const [completing, setCompleting] = useState<number | null>(null);
  const [addShop, setAddShop] = useState(shops[0]?.id ?? '');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);

  const money = (v: number) => formatMoney(v, currency);
  const sales = payload?.sales ?? [];
  const shopProducts = (shopId: string) => products.filter((p) => p.shopId === shopId);

  const [report, setReport] = useState<Report | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const shopOf = (s: PdfSale) =>
    allShops.find((x) => x.id === s.shopId) ?? allShops.find((x) => norm(x.name) === norm(s.shopName)) ?? null;

  function fromDemo(list: DemoPdfSale[], title: string): PdfSalesPayload {
    const today = new Date();
    return {
      kind: 'mg-ventes',
      v: 1,
      exportedAt: today.toISOString(),
      currency,
      title,
      sales: list.map((d) => {
        const shopName = DEMO_SHOPS[d.shop] ?? d.shop;
        const shop = allShops.find((x) => norm(x.name) === norm(shopName));
        const [h, m] = (d.time ?? '').split(':').map(Number);
        const at = new Date(today);
        if (Number.isFinite(h) && Number.isFinite(m)) at.setHours(h!, m!, 0, 0);
        const method = DEMO_METHODS[d.pay ?? 'cash'] ?? 'cash';
        return {
          id: null,
          receipt: d.no,
          at: at.toISOString(),
          shopId: shop?.id ?? '',
          shopName,
          cashier: d.by ?? '',
          method,
          methodLabel: payments.find((p) => p.code === method)?.label ?? method,
          status: d.cancelled ? 'cancelled' : 'completed',
          statusLabel: d.cancelled ? 'Annulée' : 'Payée',
          discount: 0,
          total: Number(d.total) || 0,
          lines: d.lines.map((l) => {
            const p = products.find((x) => x.shopId === shop?.id && norm(x.name) === norm(l.name ?? ''));
            return { productId: p?.id ?? '', name: l.name ?? p?.name ?? '?', quantity: Math.max(1, Math.round(Number(l.q) || 1)), unitPrice: Number(l.price ?? p?.price ?? 0) };
          }),
          note: d.note ?? null,
        };
      }),
    };
  }

  /** Reçu lu dans le texte du PDF → vente (articles retrouvés par leur nom dans la boutique). */
  function fromReceipt(p: ParsedReceipt, title: string): PdfSale {
    const shop =
      allShops.find((x) => normText(x.name) === normText(p.shopName ?? '')) ?? (allShops.length === 1 ? allShops[0] : shops.length === 1 ? shops[0] : undefined);
    const pay = payments.find((x) => normText(x.label) === normText(p.paymentLabel ?? '') || normText(x.code) === normText(p.paymentLabel ?? ''));
    const sum = p.lines.reduce((n, l) => n + l.quantity * l.unitPrice, 0);
    return {
      id: null,
      receipt: p.receipt ?? title,
      at: p.at ?? new Date().toISOString(),
      shopId: shop?.id ?? '',
      shopName: shop?.name ?? p.shopName ?? '',
      cashier: p.cashier ?? '',
      method: pay?.code ?? (p.paymentLabel ? p.paymentLabel : 'cash'),
      methodLabel: pay?.label ?? p.paymentLabel ?? 'Espèces',
      status: 'completed',
      statusLabel: 'Payée',
      discount: 0,
      total: p.total ?? sum,
      lines: p.lines.map((l) => {
        const prod = products.find((x) => x.shopId === shop?.id && normText(x.name) === normText(l.name));
        return { productId: prod?.id ?? '', name: l.name, quantity: l.quantity, unitPrice: l.unitPrice };
      }),
      note: p.total !== null && p.total !== sum ? `Total du reçu ${money(p.total)} ≠ somme des lignes ${money(sum)}` : null,
    };
  }

  /** Ajoute à l'historique les ventes du PDF qui n'y sont pas. */
  async function addMissing(data: PdfSalesPayload, r: Report): Promise<PdfSalesPayload> {
    const ids = data.sales.map((s) => s.id).filter((id): id is string => !!id);
    const look = ids.length ? await lookupSalesAction({ ids }) : ({ ok: true, data: { sales: [] } } as const);
    if (!look.ok) {
      toast.error(`Vérification de l’historique impossible : ${look.error}`);
      return data;
    }
    const known = new Set(look.data.sales.map((s) => s.id));
    const sales = [...data.sales];
    for (let i = 0; i < sales.length; i++) {
      const s = sales[i]!;
      const skip = (why: string) => r.skipped.push({ receipt: s.receipt, why });
      if (s.id && known.has(s.id)) {
        r.present++;
        continue;
      }
      if (s.status !== 'completed' && s.status !== 'partially_refunded') {
        skip(`${s.statusLabel} dans le PDF : non ajoutée`);
        continue;
      }
      const shop = shopOf(s);
      if (!shop) {
        skip(`boutique « ${s.shopName || '?'} » introuvable`);
        continue;
      }
      const missing: string[] = [];
      const lines = s.lines.map((l) => {
        const p =
          products.find((x) => x.id === l.productId && x.shopId === shop.id) ??
          products.find((x) => x.shopId === shop.id && norm(x.name) === norm(l.name));
        if (!p) missing.push(l.name);
        return { productId: p?.id ?? '', name: p?.name ?? l.name, quantity: l.quantity, unitPrice: p?.price ?? l.unitPrice };
      });
      if (!lines.length) {
        skip('aucun article');
        continue;
      }
      if (missing.length) {
        skip(`article(s) introuvable(s) dans ${shop.name} : ${missing.join(', ')}`);
        continue;
      }
      if (s.method === 'credit') {
        skip('vente à crédit : à saisir à la caisse avec le nom du client');
        continue;
      }
      const method = payments.some((p) => p.code === s.method) ? s.method : null;
      if (!method) {
        skip(`mode de paiement « ${s.methodLabel || s.method} » non disponible`);
        continue;
      }
      const day = new Date(s.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
      const res = await addSaleAction({
        shopId: shop.id,
        key: await importKey(s.receipt, s.at, s.shopName, String(s.total)),
        lines: lines.map(({ productId, quantity }) => ({ productId, quantity })),
        method,
        note: `Importée d’un PDF : reçu d’origine ${s.receipt} du ${day}`.slice(0, 400),
      });
      if (!res.ok) {
        skip(res.error);
        continue;
      }
      if (res.data.replayed) r.present++;
      else r.added.push(res.data.receiptNumber);
      sales[i] = {
        ...s,
        id: res.data.saleId,
        receipt: res.data.receiptNumber,
        shopId: shop.id,
        shopName: shop.name,
        method,
        status: 'completed',
        statusLabel: 'Payée',
        discount: 0,
        total: res.data.total,
        lines: lines.map(({ productId, name, quantity, unitPrice }) => ({ productId, name, quantity, unitPrice })),
        note: `Ajoutée à l’historique (reçu d’origine ${s.receipt} du ${day})${res.data.total !== s.total ? ` · total au prix actuel : ${money(res.data.total)} au lieu de ${money(s.total)}` : ''}`,
      };
    }
    return { ...data, sales };
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setReport(null);
    setPreview(null);
    setPayload(null);
    setImporting(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const title = file.name.replace(/\.(pdf|xlsx|csv)$/i, '');
      const empty = (): PdfSalesPayload => ({ kind: 'mg-ventes', v: 1, exportedAt: new Date().toISOString(), currency, title, sales: [] });
      const r: Report = { source: 'app', read: 0, added: [], present: 0, skipped: [] };
      if (isOldExcel(file.name)) {
        setError('Ancien format Excel (.xls) : ouvrez-le dans Excel et enregistrez-le en « Classeur Excel (.xlsx) », puis importez-le.');
        return;
      }
      let data: PdfSalesPayload | null = null;
      if (isSheetFile(file.name)) {
        // Excel / CSV : une ligne par article (colonnes reconnues par leur titre).
        const found: SheetSale[] = [];
        const receiptsOnly: string[] = [];
        for (const rows of await readSheetFile(file.name, bytes)) {
          const res = sheetToSales(rows, title);
          found.push(...res.sales);
          receiptsOnly.push(...res.receiptsOnly);
        }
        const look = await lookupSalesAction({ receipts: [...new Set([...found.map((x) => x.receipt).filter((x): x is string => !!x), ...receiptsOnly])].slice(0, 2000) });
        const known = look.ok ? look.data.sales : [];
        const sales = found.map((x) => {
          const sale = fromReceipt(x, title);
          const same = x.receipt ? known.find((k) => k.receipt === x.receipt && k.total === sale.total) : undefined;
          if (same) return same;
          return /annul|rembours/.test(normText(x.status ?? '')) ? { ...sale, status: 'cancelled', statusLabel: x.status ?? 'Annulée' } : sale;
        });
        for (const k of known) if (receiptsOnly.includes(k.receipt) && !sales.some((x) => x.id === k.id)) sales.push(k);
        if (!sales.length) {
          setError('Aucune vente reconnue dans ce fichier. Il faut au moins une ligne de titres avec les colonnes « Article » et « Quantité » (et si possible « Prix », « N° de reçu », « Boutique », « Paiement »).');
          return;
        }
        data = { ...empty(), sales };
        r.source = 'sheet';
      }
      if (!data) data = extractSalesData(bytes);
      if (!data) {
        const demo = extractDemoSales(bytes);
        if (demo) {
          data = fromDemo(demo, title);
          r.source = 'demo';
        }
      }
      if (!data) {
        // Reçu lu dans le texte du PDF (reçu imprimé en PDF, refait par un autre logiciel…).
        const parsed = await pdfTextRows(bytes)
          .then((rows) => parseReceiptText(rows, allShops.map((x) => x.name)))
          .catch(() => null);
        if (parsed && parsed.lines.length) {
          let sale = fromReceipt(parsed, title);
          // Même n° dans l'historique ET même total : c'est ce reçu-là.
          if (parsed.receipt) {
            const found = await lookupSalesAction({ receipts: [parsed.receipt] });
            const same = found.ok ? found.data.sales.find((x) => x.receipt === parsed.receipt && x.total === sale.total) : undefined;
            if (same) sale = same;
            else if (found.ok && found.data.sales.length) sale = { ...sale, note: [sale.note, `Le n° ${parsed.receipt} existe déjà dans l’historique pour une autre vente.`].filter(Boolean).join(' · ') };
          }
          data = { ...empty(), sales: [sale] };
          r.source = 'receipt';
        }
      }
      if (!data) {
        const numbers = findReceiptNumbers(await pdfRawText(bytes));
        if (numbers.length) {
          const found = await lookupSalesAction({ receipts: numbers });
          if (found.ok && found.data.sales.length) {
            data = { ...empty(), sales: found.data.sales };
            r.source = 'receipts';
          }
        }
      }
      if (!data) {
        data = empty();
        r.source = 'none';
        setPreview(URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' })));
      }
      r.read = data.sales.length;
      if (r.source === 'receipt' && data.sales[0]!.id) r.present = 1;
      // Les ventes absentes (reçu lu dans le texte compris) vont directement dans les ventes.
      data = await addMissing(data, r);
      // Reçu qui n'a pas pu être enregistré tel quel (article inconnu, stock…) : on l'ouvre pour le compléter.
      const review = r.source === 'receipt' && !data.sales[0]!.id ? data.sales[0]! : null;
      setFileName(file.name);
      setPayload(data);
      setReport(r);
      if (review) {
        setKey(crypto.randomUUID());
        setAddShop(shopOf(review)?.id ?? allShops[0]?.id ?? '');
        setCompleting(0);
      }
      if (review) toast.message(`Reçu ${review.receipt} reconnu : complétez-le pour l’enregistrer.`);
      else if (r.source === 'receipt' && r.added.length) toast.success(`Reçu ajouté aux ventes : ${r.added[0]}. « Modifier » pour le changer.`);
      else if (r.added.length) toast.success(`${r.added.length} vente(s) ajoutée(s) à l’historique.`);
      else if (r.source !== 'none') toast.success(`${r.read} vente(s) lue(s) dans le PDF.`);
    } catch {
      setError('Ce fichier n’a pas pu être lu. Vérifiez que c’est bien un PDF.');
    } finally {
      setImporting(false);
    }
  }

  function replaceSale(index: number, next: PdfSale, old?: Partial<PdfSale>) {
    setPayload((p) => {
      if (!p) return p;
      const list = [...p.sales];
      if (old) list[index] = { ...list[index]!, ...old };
      list.splice(old ? index + 1 : list.length, 0, next);
      return { ...p, sales: list };
    });
  }

  async function downloadUpdated() {
    if (!payload) return;
    setBusy(true);
    try {
      const bytes = await buildSalesPdf({ ...payload, exportedAt: new Date().toISOString() });
      downloadBytes(bytes, (fileName || 'ventes.pdf').replace(/\.(pdf|xlsx|csv)$/i, '') + '-modifie.pdf');
    } catch {
      toast.error('Le PDF n’a pas pu être généré.');
    } finally {
      setBusy(false);
    }
  }

  async function downloadUpdatedXlsx() {
    if (!payload) return;
    setBusy(true);
    try {
      const blob = await salesXlsxBlob(payload);
      downloadBytes(new Uint8Array(await blob.arrayBuffer()), (fileName || 'ventes').replace(/\.(pdf|xlsx|csv)$/i, '') + '-modifie.xlsx', blob.type);
    } catch {
      toast.error('Le fichier Excel n’a pas pu être généré.');
    } finally {
      setBusy(false);
    }
  }

  const current = editing !== null ? sales[editing] : null;

  return (
    <div className="grid gap-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3">
          <input ref={input} type="file" accept="application/pdf,.pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} aria-label="Choisir le fichier à importer (PDF ou Excel)" />
          <Button onClick={() => input.current?.click()} disabled={importing}>
            {importing ? <Loader2 className="animate-spin" /> : <FileUp />} {importing ? 'Import en cours…' : 'Choisir un PDF ou un fichier Excel'}
          </Button>
          {payload && (
            <>
              <span className="text-sm text-muted-foreground">
                {fileName} · {sales.length} vente(s)
              </span>
              <div className="ml-auto flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => { setKey(crypto.randomUUID()); setAdding(true); }} disabled={!shops.length}>
                  <Plus /> Ajouter une vente
                </Button>
                <Button variant="outline" onClick={downloadUpdated} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <FileDown />} Télécharger le PDF mis à jour
                </Button>
                <Button variant="outline" onClick={downloadUpdatedXlsx} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} En Excel
                </Button>
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="w-full text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          {!payload && !error && !importing && (
            <p className="w-full text-sm text-muted-foreground">
              Choisissez n’importe quel PDF (ventes ou reçu de l’application, PDF de la démo, autre PDF) ou un fichier Excel
              (.xlsx) / CSV avec une ligne par article (colonnes « Article », « Quantité », « Prix », et si possible « N° de reçu »,
              « Boutique », « Paiement »). Les ventes qui ne sont pas encore dans l’historique y sont ajoutées automatiquement (une seule fois, même
              si vous importez le PDF plusieurs fois). Vous pouvez ensuite les modifier, en ajouter et télécharger le PDF à jour.
            </p>
          )}
        </CardContent>
      </Card>

      {report && (
        <Card>
          <CardContent className="grid gap-2 text-sm">
            <p className="font-semibold">
              {report.source === 'none'
                ? 'Aucune vente lisible dans ce PDF.'
                : `${report.read} vente(s) lue(s) dans ${report.source === 'sheet' ? 'le fichier' : 'le PDF'}${report.source === 'demo' ? ' (PDF de la démo)' : report.source === 'receipt' ? ' (reçu lu dans le texte du PDF)' : report.source === 'sheet' ? ' (tableur Excel / CSV)' : report.source === 'receipts' ? ' (retrouvées par leur n° de reçu)' : ''}.`}
            </p>
            {report.source === 'receipt' && !report.present && !report.added.length && (
              <p className="text-muted-foreground">
                Ce reçu n’a pas pu être mis directement dans les ventes (voir ci-dessous). Complétez-le avec « Modifier, compléter
                et enregistrer ».
              </p>
            )}
            {report.added.length > 0 && (
              <p>
                <Link href="/admin/sales" className="font-semibold underline underline-offset-2">
                  Voir dans l’historique des ventes
                </Link>
              </p>
            )}
            {report.source !== 'none' && (
              <ul className="grid gap-1">
                <li>
                  <b>{report.added.length}</b> ajoutée(s) à l’historique{report.added.length ? ` : ${report.added.join(', ')}` : ''}
                </li>
                <li>
                  <b>{report.present}</b> déjà présente(s) dans l’historique
                </li>
                {report.skipped.length > 0 && (
                  <li>
                    <b>{report.skipped.length}</b> non ajoutée(s) :
                    <ul className="ml-5 list-disc text-muted-foreground">
                      {report.skipped.map((x, i) => (
                        <li key={`${x.receipt}-${i}`}>
                          {x.receipt} — {x.why}
                        </li>
                      ))}
                    </ul>
                  </li>
                )}
              </ul>
            )}
            {report.source === 'none' && (
              <p className="text-muted-foreground">
                Le PDF est quand même importé : regardez-le ci-dessous et saisissez ses ventes avec « Ajouter une vente » ; elles
                sont enregistrées dans l’historique et ajoutées au PDF à jour.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {preview && (
        <Card className="py-0">
          <CardContent className="px-0">
            <object data={preview} type="application/pdf" className="h-[70dvh] w-full rounded-xl" aria-label={`Aperçu de ${fileName}`}>
              <p className="p-4 text-sm">
                Aperçu indisponible sur cet appareil.{' '}
                <a href={preview} target="_blank" rel="noreferrer" className="underline">
                  Ouvrir le PDF
                </a>
              </p>
            </object>
          </CardContent>
        </Card>
      )}

      {payload && (
        <Card className="py-0">
          <CardContent className="px-0">
            <ul className="divide-y">
              {sales.map((s, i) => {
                const editable = !!s.id && s.status === 'completed';
                return (
                  <li key={`${s.receipt}-${i}`} className="grid gap-2 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        {s.id ? (
                          <Link href={`/admin/sales/${s.id}`} className="font-semibold underline-offset-2 hover:underline">
                            {s.receipt}
                          </Link>
                        ) : (
                          <b>{s.receipt}</b>
                        )}
                        <Badge variant={s.status === 'completed' ? 'secondary' : 'outline'}>{s.statusLabel}</Badge>
                        {!s.id && <Badge variant="destructive">Pas dans l’historique</Badge>}
                        <span className="text-sm text-muted-foreground">
                          {[new Date(s.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }), s.shopName, s.cashier, s.methodLabel].filter(Boolean).join(' · ')}
                        </span>
                      </p>
                      <p className={`text-sm ${s.status === 'cancelled' ? 'text-muted-foreground line-through' : ''}`}>
                        {s.lines.map((l) => `${l.quantity} × ${l.name}`).join(', ') || '—'}
                      </p>
                      {s.note && <p className="text-xs text-muted-foreground">{s.note}</p>}
                    </div>
                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <b className="tabular-nums">{money(s.total)}</b>
                      {editable && (
                        <Button size="sm" variant="outline" onClick={() => { setKey(crypto.randomUUID()); setEditing(i); }}>
                          <PencilLine /> Modifier / ajouter des articles
                        </Button>
                      )}
                      {!s.id && s.status === 'completed' && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setKey(crypto.randomUUID());
                            setAddShop(shopOf(s)?.id ?? allShops[0]?.id ?? '');
                            setCompleting(i);
                          }}
                        >
                          <PencilLine /> Modifier, compléter et enregistrer
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Modifier une vente du PDF */}
      <Dialog open={current !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          {current && editing !== null && (
            <>
              <DialogHeader>
                <DialogTitle>Modifier la vente {current.receipt}</DialogTitle>
                <DialogDescription>
                  La vente est remplacée dans l’application par une vente corrigée (même date, même caissier) ; le stock est
                  corrigé et la modification reste dans l’historique.
                </DialogDescription>
              </DialogHeader>
              <SaleEditor
                initialLines={current.lines.map((l) => ({ ...l, originalPrice: l.unitPrice }))}
                initialMethod={current.method}
                products={shopProducts(current.shopId)}
                payments={payments.filter((p) => p.code !== 'credit' || current.method === 'credit')}
                currency={currency}
                canEditPrice
                reasonLabel="Motif de la modification"
                submitLabel="Enregistrer la modification"
                onCancel={() => setEditing(null)}
                onSubmit={async (r) => {
                  const res = await amendSaleAction({ saleId: current.id!, key, lines: r.lines, method: r.method, reason: r.reason });
                  if (!res.ok) return res.error;
                  const label = payments.find((p) => p.code === r.method)?.label ?? r.method;
                  replaceSale(
                    editing,
                    {
                      ...current,
                      id: res.data.saleId,
                      receipt: res.data.receiptNumber,
                      method: r.method,
                      methodLabel: label,
                      status: 'completed',
                      statusLabel: 'Payée',
                      total: res.data.total,
                      lines: r.lines.map((l) => {
                        const old = current.lines.find((x) => x.productId === l.productId);
                        const p = products.find((x) => x.id === l.productId);
                        return { productId: l.productId, name: old?.name ?? p?.name ?? '', quantity: l.quantity, unitPrice: l.unitPrice ?? old?.unitPrice ?? p?.price ?? 0 };
                      }),
                      note: `Modification de ${current.receipt} : ${r.reason}`,
                    },
                    { status: 'cancelled', statusLabel: `Modifiée → ${res.data.receiptNumber}` },
                  );
                  toast.success(`Vente modifiée : nouveau reçu ${res.data.receiptNumber}.`);
                  setEditing(null);
                  return null;
                }}
              />
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Ajouter une vente, ou compléter une vente du PDF absente de l'historique */}
      <Dialog
        open={adding || completing !== null}
        onOpenChange={(o) => {
          if (!o) {
            setAdding(false);
            setCompleting(null);
          }
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          {(() => {
            const base = completing !== null ? sales[completing] : null;
            const unknown = base ? base.lines.filter((l) => !shopProducts(addShop).some((p) => p.id === l.productId || normText(p.name) === normText(l.name))) : [];
            const initialLines = base
              ? base.lines.flatMap((l) => {
                  const p = shopProducts(addShop).find((x) => x.id === l.productId) ?? shopProducts(addShop).find((x) => normText(x.name) === normText(l.name));
                  return p ? [{ productId: p.id, name: p.name, quantity: l.quantity, unitPrice: p.price, originalPrice: p.price }] : [];
                })
              : [];
            const close = () => {
              setAdding(false);
              setCompleting(null);
            };
            return (
              <>
                <DialogHeader>
                  <DialogTitle>{base ? `Reçu ${base.receipt} : modifier, compléter et enregistrer` : 'Ajouter une vente'}</DialogTitle>
                  <DialogDescription>
                    {base
                      ? 'Les articles du reçu sont repris : changez les quantités, retirez ou ajoutez des articles, puis enregistrez. La vente est enregistrée comme à la caisse (stock et chiffre du jour), au prix actuel des articles.'
                      : 'La vente est enregistrée maintenant, comme à la caisse (stock et chiffre du jour), puis ajoutée au PDF.'}
                  </DialogDescription>
                </DialogHeader>
                {(allShops.length > 1 || shops.length > 1) && (
                  <Field label="Boutique" htmlFor="add-shop">
                    <NativeSelect id="add-shop" value={addShop} onChange={(e) => setAddShop(e.target.value)}>
                      {(base ? allShops : shops).map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                )}
                {unknown.length > 0 && (
                  <p role="status" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive-strong">
                    Introuvable(s) dans cette boutique, non repris : {unknown.map((l) => `${l.quantity} × ${l.name}`).join(', ')}. Ajoutez
                    l’article correspondant ci-dessous si besoin.
                  </p>
                )}
                {(adding || base) && (
                  <SaleEditor
                    key={`${addShop}-${completing ?? 'new'}`}
                    initialLines={initialLines}
                    initialMethod={base && payments.some((p) => p.code === base.method && p.code !== 'credit') ? base.method : 'cash'}
                    products={shopProducts(addShop)}
                    payments={payments.filter((p) => p.code !== 'credit')}
                    currency={currency}
                    canEditPrice={false}
                    reasonLabel={null}
                    submitLabel="Enregistrer la vente"
                    onCancel={close}
                    onSubmit={async (r) => {
                      const day = base ? new Date(base.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
                      const note = base ? `Importée d’un PDF : reçu d’origine ${base.receipt} du ${day}`.slice(0, 400) : undefined;
                      const res = await addSaleAction({ shopId: addShop, key, lines: r.lines.map(({ productId, quantity }) => ({ productId, quantity })), method: r.method, note });
                      if (!res.ok) return res.error;
                      const next: PdfSale = {
                        id: res.data.saleId,
                        receipt: res.data.receiptNumber,
                        at: base?.at ?? new Date().toISOString(),
                        shopId: addShop,
                        shopName: allShops.find((x) => x.id === addShop)?.name ?? '',
                        cashier: base?.cashier || cashierName,
                        method: r.method,
                        methodLabel: payments.find((p) => p.code === r.method)?.label ?? r.method,
                        status: 'completed',
                        statusLabel: 'Payée',
                        discount: 0,
                        total: res.data.total,
                        lines: r.lines.map((l) => {
                          const p = products.find((x) => x.id === l.productId);
                          return { productId: l.productId, name: p?.name ?? '', quantity: l.quantity, unitPrice: p?.price ?? 0 };
                        }),
                        note: base ? `Enregistrée dans l’historique (reçu d’origine ${base.receipt} du ${day})` : 'Ajoutée depuis un PDF importé',
                      };
                      if (completing !== null) {
                        const at = completing;
                        setPayload((pl) => (pl ? { ...pl, sales: pl.sales.map((x, j) => (j === at ? next : x)) } : pl));
                      } else replaceSale(sales.length, next);
                      toast.success(base ? `Vente ${res.data.receiptNumber} enregistrée.` : `Vente ${res.data.receiptNumber} ajoutée.`);
                      close();
                      return null;
                    }}
                  />
                )}
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
