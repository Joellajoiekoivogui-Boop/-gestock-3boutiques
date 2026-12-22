import { CheckCircle2, CircleDollarSign, Clock3, RotateCcw, XCircle } from 'lucide-react';
import { Perforation, VerdictCard, type VerdictTone } from '@/components/verify/verify-ui';
import { cn } from '@/lib/utils';

// Rendu de la page ouverte en scannant le QR code d'un reçu : le verdict en
// grand, puis le reçu présenté comme un billet (aux couleurs du logo).

export type ReceiptVerdict = 'ok' | 'credit' | 'refunded' | 'cancelled';

const VERDICT: Record<ReceiptVerdict, { tone: VerdictTone; title: string; icon: React.ReactNode }> = {
  ok: { tone: 'ok', title: 'Reçu authentique', icon: <CheckCircle2 className="size-14" strokeWidth={2.2} aria-hidden /> },
  credit: { tone: 'warn', title: 'Crédit en cours', icon: <CircleDollarSign className="size-14" strokeWidth={2.2} aria-hidden /> },
  refunded: { tone: 'info', title: 'Reçu remboursé', icon: <RotateCcw className="size-14" strokeWidth={2.2} aria-hidden /> },
  cancelled: { tone: 'bad', title: 'Reçu annulé', icon: <XCircle className="size-14" strokeWidth={2.2} aria-hidden /> },
};

export type ReceiptLine = { key: string; name: string; detail: string; amount: string };
export type ReceiptRow = { label: string; value: string; strong?: boolean; tone?: 'warn' | 'ok' };

export function ReceiptView({
  verdict,
  verdictText,
  number,
  total,
  date,
  time,
  shop,
  cashier,
  lines,
  rows,
  sample = false,
}: {
  verdict: ReceiptVerdict;
  verdictText: string;
  number: string;
  total: string;
  date: string;
  time: string;
  shop?: string | null;
  cashier?: string | null;
  lines: ReceiptLine[];
  rows: ReceiptRow[];
  sample?: boolean;
}) {
  const v = VERDICT[verdict];
  const count = lines.length;
  return (
    <>
      <VerdictCard tone={v.tone} title={v.title} text={verdictText} icon={v.icon} sample={sample} />

      <article className={cn('relative mt-5 overflow-hidden rounded-3xl bg-white shadow-xl shadow-forest/10', verdict === 'cancelled' && 'opacity-80')}>
        <div className="bg-gradient-to-br from-forest to-[#0b3a6e] px-6 pt-5 pb-6 text-center text-white">
          <p className="text-[11px] font-bold tracking-[0.3em] text-gold-light uppercase">Reçu{shop ? ` · ${shop}` : ''}</p>
          <p className="mt-3 inline-block rounded-full bg-primary px-5 py-1.5 text-base font-extrabold tracking-wide text-primary-foreground tabular-nums">
            N° {number}
          </p>
          <p className="mt-4 text-sm font-semibold tracking-[0.2em] text-white/80 uppercase">Total</p>
          <p
            className={cn(
              'font-serif text-[3rem] leading-tight font-extrabold whitespace-nowrap tabular-nums',
              verdict === 'cancelled' && 'line-through decoration-red-400',
            )}
            // Taille adaptée à la longueur : un gros total (« 1 690 000 GNF ») tient sur un téléphone.
            style={{ fontSize: `min(3rem, ${(90 / Math.max(1, total.length)).toFixed(1)}vw)` }}
          >
            {total}
          </p>
          <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-sm font-bold ring-1 ring-white/20">
            <Clock3 className="size-4 text-gold-light" aria-hidden /> {date} à {time}
          </p>
        </div>

        <Perforation />

        <div className="px-6 pt-6 pb-2">
          <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Achats · {count} ligne{count > 1 ? 's' : ''}
          </p>
          <ul className="divide-y divide-border/70">
            {lines.map((l) => (
              <li key={l.key} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-semibold break-words text-forest">{l.name}</p>
                  <p className="text-sm text-muted-foreground tabular-nums">{l.detail}</p>
                </div>
                <p className="shrink-0 font-bold text-forest tabular-nums">{l.amount}</p>
              </li>
            ))}
          </ul>
        </div>

        <dl className="mx-4 mb-4 space-y-1.5 rounded-2xl bg-[#eef4fa] px-4 py-3 text-sm">
          {rows.map((r) => (
            <div key={r.label} className={cn('flex justify-between gap-3', r.strong && 'text-base font-bold')}>
              <dt className={cn('text-muted-foreground', r.strong && 'text-forest')}>{r.label}</dt>
              <dd
                className={cn(
                  'text-right font-semibold text-forest tabular-nums',
                  r.tone === 'warn' && 'text-amber-700',
                  r.tone === 'ok' && 'text-emerald-700',
                )}
              >
                {r.value}
              </dd>
            </div>
          ))}
        </dl>
        {cashier && <p className="pb-5 text-center text-xs text-muted-foreground">Servi par {cashier}</p>}
      </article>
    </>
  );
}
