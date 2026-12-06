import { CalendarDays, CheckCircle2, Clock3, Hash, Users, Wallet, XCircle } from 'lucide-react';
import { Perforation, VerdictCard, VerifyNotice, VerifyShell, type VerdictTone } from '@/components/verify/verify-ui';
import { POOL_HOURS, type PoolKind } from '@/lib/pool';
import { poolDateParts } from '@/lib/thermal/pool-ticket';
import { cn } from '@/lib/utils';

// Rendu de la page ouverte en scannant le QR code d'un ticket de piscine :
// aux couleurs du logo (marine, cyan), lisible d'un coup d'œil à l'entrée.

export type PoolStatus = 'ok' | 'past' | 'future' | 'cancelled';

const STATUS: Record<PoolStatus, { title: string; text: (d: string) => string; tone: VerdictTone; icon: React.ReactNode }> = {
  ok: {
    title: 'Ticket valable',
    text: () => 'Authentique · valable aujourd’hui',
    tone: 'ok',
    icon: <CheckCircle2 className="size-14" strokeWidth={2.2} aria-hidden />,
  },
  past: {
    title: 'Date passée',
    text: (d) => `Authentique, mais pour le ${d}`,
    tone: 'warn',
    icon: <Clock3 className="size-14" strokeWidth={2.2} aria-hidden />,
  },
  future: {
    title: 'Pas encore valable',
    text: (d) => `Authentique · valable le ${d}`,
    tone: 'info',
    icon: <CalendarDays className="size-14" strokeWidth={2.2} aria-hidden />,
  },
  cancelled: {
    title: 'Ticket annulé',
    text: () => 'Ce ticket n’est plus valable',
    tone: 'bad',
    icon: <XCircle className="size-14" strokeWidth={2.2} aria-hidden />,
  },
};

/** Fond, logo et pied de page des pages de la piscine. */
export function PoolShell({ children, checkedAt }: { children: React.ReactNode; checkedAt?: string }) {
  return (
    <VerifyShell
      eyebrow="Piscine · Nabele Plus 2"
      footnote={checkedAt && `Vérifié le ${checkedAt} — lu en direct dans le registre de la piscine.`}
    >
      {children}
    </VerifyShell>
  );
}

export const PoolNotice = VerifyNotice;

export function PoolTicketView({
  status,
  kind,
  label,
  day,
  number,
  quantity,
  price,
  soldAt,
  sample = false,
}: {
  status: PoolStatus;
  kind: PoolKind;
  label: string;
  day: string;
  number: string;
  quantity: number;
  price: string;
  soldAt: string;
  sample?: boolean;
}) {
  const d = poolDateParts(day);
  const s = STATUS[status];
  const dim = status === 'cancelled' || status === 'past';
  return (
    <>
      <VerdictCard tone={s.tone} title={s.title} text={s.text(d.short)} icon={s.icon} sample={sample} />

      {/* Le ticket, découpé comme un vrai billet. */}
      <article className={cn('relative mt-5 overflow-hidden rounded-3xl bg-white shadow-xl shadow-forest/10', dim && 'opacity-80')}>
        <div className="bg-gradient-to-br from-forest to-[#0b3a6e] px-6 pt-5 pb-6 text-center text-white">
          <p className="text-[11px] font-bold tracking-[0.3em] text-gold-light uppercase">Ticket piscine</p>
          <p className="mt-3 inline-block rounded-full bg-primary px-6 py-1.5 text-xl font-extrabold tracking-wide text-primary-foreground italic">
            {label.toUpperCase()}
          </p>
          <p className="mt-4 text-sm font-semibold tracking-[0.2em] text-white/80 uppercase">{d.weekday}</p>
          <p className={cn('font-serif text-[clamp(2.25rem,12.5vw,3.4rem)] leading-none whitespace-nowrap font-extrabold tabular-nums', status === 'cancelled' && 'line-through decoration-red-400')}>
            {d.short}
          </p>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-base font-bold ring-1 ring-white/20">
            <Clock3 className="size-4 text-gold-light" aria-hidden /> Valable {POOL_HOURS[kind]}
          </p>
        </div>

        <Perforation />

        <dl className="grid grid-cols-2 gap-px bg-border/60 pt-px">
          {[
            { icon: Hash, k: 'Ticket', v: number },
            { icon: Users, k: 'Personnes', v: String(quantity) },
            { icon: Wallet, k: 'Prix / personne', v: price },
            { icon: CalendarDays, k: 'Vendu le', v: soldAt },
          ].map(({ icon: Icon, k, v }) => (
            <div key={k} className="bg-white px-5 py-4">
              <dt className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <Icon className="size-3.5 text-primary-strong" aria-hidden /> {k}
              </dt>
              <dd className="mt-1 font-bold text-forest tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </article>
    </>
  );
}
