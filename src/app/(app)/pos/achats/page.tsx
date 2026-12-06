import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { PrintButton } from "@/components/app/print-button";
import { RecapPrintButton } from "@/components/receipt/recap-print-button";
import { formatDateTime } from "@/lib/format";
import type { Recap } from "@/lib/thermal/recap";
import { getSettings, requireUser } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { getShopScope, shopNames } from "@/lib/shop";
import { requireScreen } from "@/lib/screens";
import { createClient } from "@/lib/supabase/server";
import { PurchaseList } from "./purchase-list";

export const metadata: Metadata = { title: "Achats à effectuer" };

// Liste des achats à effectuer de la boutique : la caissière note ce qui
// manque (même sans internet), on coche quand c'est acheté.
export default async function PurchasesPage() {
  const session = await requireUser();
  await requireScreen(session, "achats");
  const admin = isAdmin(session.profile);
  const [settings, scope] = await Promise.all([getSettings(), getShopScope()]);
  const supabase = await createClient();

  const COLS =
    "id, client_key, shop_id, label, quantity, note, status, created_by_name, created_at, done_at, done_by_name";
  const base = (cols: string) => {
    let q = supabase.from("purchase_requests").select(cols);
    // RLS limite déjà le caissier à sa boutique ; l'administrateur filtre sur la boutique choisie.
    if (admin && scope.current) q = q.eq("shop_id", scope.current.id);
    return q;
  };
  const load = async (cols: string) =>
    Promise.all([
      base(cols)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(300),
      base(cols)
        .neq("status", "pending")
        .order("done_at", { ascending: false })
        .limit(30),
    ]);
  // Colonne « urgent » : ajoutée par la 2e migration ; sans elle, on lit sans.
  let [open, done] = await load(`${COLS}, urgent`);
  if (open.error) [open, done] = await load(COLS);
  const names = admin ? await shopNames() : null;
  // Administrateur : produits suivis en stock, pour « Acheté → remettre en stock ».
  let products: { id: string; name: string; shop_id: string }[] = [];
  if (admin) {
    let pq = supabase
      .from("products")
      .select("id, name, shop_id")
      .eq("is_archived", false)
      .eq("track_stock", true)
      .order("name")
      .limit(2000);
    if (scope.current) pq = pq.eq("shop_id", scope.current.id);
    products = (await pq).data ?? [];
  }
  type Row = Parameters<typeof PurchaseList>[0]["open"][number];
  const rows = (r: typeof open) =>
    ((r.data ?? []) as unknown as Row[]).sort(
      (a, b) => Number(!!b.urgent) - Number(!!a.urgent),
    );

  // Liste à imprimer (ticket ou A4) : ce qui reste à acheter, les urgents d'abord.
  const tz = settings?.timezone ?? "Africa/Conakry";
  const toBuy = rows(open);
  const where = scope.current?.name ?? (admin ? "Toutes les boutiques" : "");
  const printedAt = formatDateTime(new Date().toISOString(), tz);
  const line = (r: (typeof toBuy)[number]) => ({
    a: `[ ] ${r.label}${r.quantity ? ` — ${r.quantity}` : ""}`,
    b: names && !scope.current ? names.get(r.shop_id) : undefined,
  });
  const urgentRows = toBuy.filter((r) => r.urgent);
  const otherRows = toBuy.filter((r) => !r.urgent);
  const recap: Recap = {
    name: settings?.name ?? "MassaGui Fils SARL.U",
    title: "ACHATS À EFFECTUER",
    lines: [
      where,
      `Imprimé le ${printedAt}`,
      `${toBuy.length} article${toBuy.length > 1 ? "s" : ""}`,
    ].filter(Boolean),
    sections: toBuy.length
      ? [
          ...(urgentRows.length
            ? [{ title: "URGENT", rows: urgentRows.map(line) }]
            : []),
          ...(otherRows.length
            ? [
                {
                  title: urgentRows.length ? "À acheter" : undefined,
                  rows: otherRows.map(line),
                },
              ]
            : []),
        ]
      : [{ rows: [{ a: "Rien à acheter pour le moment." }] }],
    footer: "Cochez au fur et à mesure des achats.",
  };
  const th =
    "border-b border-black/40 px-2 py-1.5 text-left text-xs font-semibold uppercase";
  const td = "border-b border-black/15 px-2 py-2 align-top";

  return (
    <>
      <PageHeader
        title="Achats à effectuer"
        description="Notez ce qui manque à la boutique. Sans internet, l’achat est gardé et envoyé au retour de la connexion."
        actions={
          !open.error && (
            <>
              <RecapPrintButton recap={recap} label="Imprimer (ticket)" />
              <PrintButton label="Imprimer (A4 / PDF)" />
            </>
          )
        }
      />
      {/* Version papier : n'apparaît qu'à l'impression A4. */}
      <article className="hidden text-[12px] text-black print:block">
        <h1 className="text-xl font-bold">Achats à effectuer</h1>
        <p className="mb-3">
          {recap.name}
          {where ? ` — ${where}` : ""} · imprimé le {printedAt} · {toBuy.length}{" "}
          article{toBuy.length > 1 ? "s" : ""}
        </p>
        {toBuy.length === 0 ? (
          <p>Rien à acheter pour le moment.</p>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={`${th} w-8`}>✓</th>
                <th className={th}>Article</th>
                <th className={th}>Quantité</th>
                <th className={th}>Remarque</th>
                {names && !scope.current && <th className={th}>Boutique</th>}
                <th className={th}>Noté par</th>
              </tr>
            </thead>
            <tbody>
              {toBuy.map((r) => (
                <tr key={r.id}>
                  <td className={td}>☐</td>
                  <td className={td}>
                    <b>{r.label}</b>
                    {r.urgent && <b> (URGENT)</b>}
                  </td>
                  <td className={td}>{r.quantity ?? ""}</td>
                  <td className={td}>{r.note ?? ""}</td>
                  {names && !scope.current && (
                    <td className={td}>{names.get(r.shop_id) ?? ""}</td>
                  )}
                  <td className={td}>
                    {r.created_by_name}
                    <br />
                    {formatDateTime(r.created_at, tz)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </article>
      <div className="no-print">
        <PurchaseList
          userId={session.userId}
          timeZone={settings?.timezone ?? "Africa/Conakry"}
          available={!open.error}
          canAdd={!admin || !!session.profile.shop_id}
          open={rows(open)}
          done={(done.data ?? []) as unknown as Row[]}
          shopNames={names ? Object.fromEntries(names) : null}
          products={products}
        />
      </div>
    </>
  );
}
