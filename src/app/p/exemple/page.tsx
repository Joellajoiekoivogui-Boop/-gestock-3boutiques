import type { Metadata } from 'next';
import { isDay, todayIn } from '@/lib/dates';
import { formatMoney } from '@/lib/format';
import { POOL_DEFAULT_PRICES } from '@/lib/pool';
import { poolDateParts } from '@/lib/thermal/pool-ticket';
import { PoolShell, PoolTicketView, type PoolStatus } from '../pool-ticket-view';

// Exemple (démo) : la page qu'on voit en scannant un ticket de piscine, avec
// les informations écrites dans le QR de la démonstration. Rien n'est lu en base.
export const metadata: Metadata = { title: 'Ticket piscine — exemple', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function PoolSamplePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const tz = 'Africa/Conakry';
  const today = todayIn(tz);
  const kind = one(q.f) === 'nuitee' ? 'nuitee' : 'journee';
  const price = POOL_DEFAULT_PRICES.find((p) => p.kind === kind)!;
  const day = isDay(one(q.d)) ? one(q.d) : today;
  const n = Math.min(50, Math.max(1, Number.parseInt(one(q.n), 10) || 1));
  const no = /^PS-[0-9A-F]{8}$/.test(one(q.no)) ? one(q.no) : 'PS-3F9A21C0';
  const status: PoolStatus = one(q.etat) === 'annule' ? 'cancelled' : day === today ? 'ok' : day < today ? 'past' : 'future';
  return (
    <PoolShell>
      <PoolTicketView
        sample
        status={status}
        kind={kind}
        label={price.label}
        day={day}
        number={no}
        quantity={n}
        price={formatMoney(price.price, 'GNF')}
        soldAt={poolDateParts(day).short}
      />
    </PoolShell>
  );
}
