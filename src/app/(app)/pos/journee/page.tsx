import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { DayPicker, parseDay } from '@/components/app/day-picker';
import { PrintButton } from '@/components/app/print-button';
import { RecapPrintButton } from '@/components/receipt/recap-print-button';
import { Button } from '@/components/ui/button';
import { getSettings, requireUser } from '@/lib/auth';
import { getDayBundle, PURCHASE_STATUS_LABELS } from '@/lib/day-bundle';
import { buildDayRecap } from '@/lib/day-recap';
import { todayIn } from '@/lib/dates';
import { formatAmount, formatDateTime, formatMoney, SALE_STATUS_LABELS } from '@/lib/format';
import { getShopScope } from '@/lib/shop';
import { requireScreen } from '@/lib/screens';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Ma journée' };

// Journée de la caissière : ses ventes (avec articles), ses dépenses, les achats
// qu'elle a notés. À télécharger (Excel), imprimer en A4 / PDF, ou en ticket.
export default async function MyDayPage({ searchParams }: PageProps<'/pos/journee'>) {
  const session = await requireUser();
  await requireScreen(session, 'journee');
  const params = await searchParams;
  const settings = await getSettings();
  const tz = settings?.timezone ?? 'Africa/Conakry';
  const currency = settings?.currency ?? 'GNF';
  const today = todayIn(tz);
  const day = parseDay(params.jour, today);
  const scope = await getShopScope();
  const supabase = await createClient();
  const b = await getDayBundle(supabase, day, tz, { cashierId: session.userId });
  const money = (v: number) => formatMoney(v, currency);
  const hour = (iso: string) => formatDateTime(iso, tz).split(' ')[1] ?? '';
  const who = session.profile.full_name || session.profile.email || 'Caissier';
  const recap = buildDayRecap(b, {
    name: settings?.name ?? 'MassaGui Fils SARL.U',
    who,
    shop: scope.current?.name ?? null,
    printedAt: formatDateTime(new Date().toISOString(), tz),
    currency,
    timeZone: tz,
  });
  const th = 'border-b border-black/30 px-2 py-1.5 text-left text-xs font-semibold uppercase';
  const td = 'border-b border-black/10 px-2 py-1.5 align-top';
  const num = 'text-right tabular-nums whitespace-nowrap';

  return (
    <div className="mx-auto max-w-4xl">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <DayPicker basePath="/pos/journee" day={day} today={today} />
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="lg">
            <a href={`/api/journee/xlsx?jour=${day}`} download>
              <Download aria-hidden /> Excel
            </a>
          </Button>
          <RecapPrintButton recap={recap} />
          <PrintButton label="PDF / A4" />
        </div>
      </div>

      <article className="print-area rounded-xl bg-white p-5 text-[14px] text-black shadow-card sm:p-8 print:p-0 print:text-[12px]">
        <header className="border-b-2 border-black pb-3">
          <p className="text-lg font-bold uppercase">{settings?.name ?? 'MassaGui Fils SARL.U'}</p>
          <h1 className="font-serif text-2xl font-bold">Journée du {day.split('-').reverse().join('/')}</h1>
          <p className="font-semibold">
            {who}
            {scope.current?.name ? ` — ${scope.current.name}` : ''}
          </p>
        </header>

        <section className="mt-4 grid gap-x-8 sm:grid-cols-2 print:grid-cols-2">
          <table className="w-full">
            <tbody>
              <tr><td className={td}>Ventes</td><td className={`${td} ${num}`}>{b.totals.count}</td></tr>
              <tr><td className={`${td} font-bold`}>Total des ventes</td><td className={`${td} ${num} font-bold`}>{money(b.totals.net)}</td></tr>
              <tr><td className={td}>Crédit non payé</td><td className={`${td} ${num}`}>{money(b.totals.creditUnpaid)}</td></tr>
              <tr><td className={td}>Dépenses</td><td className={`${td} ${num}`}>− {money(b.totals.expenses)}</td></tr>
              <tr><td className={`${td} font-bold`}>Espèces attendues</td><td className={`${td} ${num} font-bold`}>{money(b.totals.cashExpected)}</td></tr>
            </tbody>
          </table>
          <table className="w-full">
            <thead><tr><th className={th}>Paiement</th><th className={`${th} ${num}`}>Montant</th></tr></thead>
            <tbody>
              {b.byMethod.length === 0 && <tr><td className={td} colSpan={2}>Aucune vente</td></tr>}
              {b.byMethod.map((m) => (
                <tr key={m.label}><td className={td}>{m.label} ({m.count})</td><td className={`${td} ${num}`}>{money(m.amount)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        <h2 className="mt-6 mb-1 font-bold">Ventes ({b.sales.length})</h2>
        <table className="w-full">
          <thead>
            <tr><th className={th}>Heure</th><th className={th}>Reçu</th><th className={th}>Articles</th><th className={th}>Paiement</th><th className={`${th} ${num}`}>Total</th></tr>
          </thead>
          <tbody>
            {b.sales.length === 0 && <tr><td className={td} colSpan={5}>Aucune vente ce jour-là.</td></tr>}
            {b.sales.map((s) => (
              <tr key={s.id} className={s.sale_status === 'cancelled' ? 'line-through opacity-60' : ''}>
                <td className={td}>{hour(s.created_at)}</td>
                <td className={td}>
                  <Link href={`/receipts/${s.id}`} className="font-semibold underline-offset-2 hover:underline print:no-underline">{s.receipt_number}</Link>
                  {s.sale_status !== 'completed' && <span className="block text-xs">{SALE_STATUS_LABELS[s.sale_status]}</span>}
                </td>
                <td className={td}>{s.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</td>
                <td className={td}>{s.payment_method_label}{s.payment_status === 'pending' && s.sale_status !== 'cancelled' ? ' (à payer)' : ''}</td>
                <td className={`${td} ${num}`}>{formatAmount(Number(s.total_amount) - Number(s.refunded_amount))}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2 className="mt-6 mb-1 font-bold">Dépenses ({b.expenses.length})</h2>
        <table className="w-full">
          <tbody>
            {b.expenses.length === 0 && <tr><td className={td}>Aucune dépense.</td></tr>}
            {b.expenses.map((e) => (
              <tr key={e.id}><td className={td}>{hour(e.created_at)}</td><td className={td}>{e.label}</td><td className={`${td} ${num}`}>{formatAmount(e.amount)}</td></tr>
            ))}
          </tbody>
        </table>

        <h2 className="mt-6 mb-1 font-bold">Achats à effectuer notés ({b.purchases.length})</h2>
        <table className="w-full">
          <tbody>
            {!b.purchasesAvailable && <tr><td className={td}>Liste des achats pas encore activée.</td></tr>}
            {b.purchasesAvailable && b.purchases.length === 0 && <tr><td className={td}>Aucun achat noté.</td></tr>}
            {b.purchases.map((p) => (
              <tr key={p.id}><td className={td}>{hour(p.created_at)}</td><td className={td}>{p.label}{p.quantity ? ` — ${p.quantity}` : ''}</td><td className={td}>{PURCHASE_STATUS_LABELS[p.status]}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="mt-6 text-xs">Imprimé le {formatDateTime(new Date().toISOString(), tz)}.</p>
      </article>
    </div>
  );
}
