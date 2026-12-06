import { CalendarDays, CheckCircle2, Clock3, Hash, ShieldCheck, Users, Wallet, XCircle } from 'lucide-react';
import { POOL_HOURS, type PoolKind } from '@/lib/pool';
import { poolDateParts } from '@/lib/thermal/pool-ticket';
import { cn } from '@/lib/utils';

// Rendu de la page ouverte en scannant le QR code d'un ticket de piscine :
// aux couleurs du logo (marine, cyan), lisible d'un coup d'œil à l'entrée.

export type PoolStatus = 'ok' | 'past' | 'future' | 'cancelled';

const STATUS: Record<PoolStatus, { title: string; text: (d: string) => string; ring: string; icon: React.ReactNode }> = {
  ok: {
    title: 'Ticket valable',
    text: () => 'Authentique · valable aujourd’hui',
    ring: 'bg-emerald-500 text-white shadow-emerald-500/40',
    icon: <CheckCircle2 className="size-14" strokeWidth={2.2} aria-hidden />,
  },
  past: {
    title: 'Date passée',
    text: (d) => `Authentique, mais pour le ${d}`,
    ring: 'bg-amber-500 text-white shadow-amber-500/40',
    icon: <Clock3 className="size-14" strokeWidth={2.2} aria-hidden />,
  },
  future: {
    title: 'Pas encore valable',
    text: (d) => `Authentique · valable le ${d}`,
    ring: 'bg-sky-500 text-white shadow-sky-500/40',
    icon: <CalendarDays className="size-14" strokeWidth={2.2} aria-hidden />,
  },
  cancelled: {
    title: 'Ticket annulé',
    text: () => 'Ce ticket n’est plus valable',
    ring: 'bg-red-600 text-white shadow-red-600/40',
    icon: <XCircle className="size-14" strokeWidth={2.2} aria-hidden />,
  },
};

/** Fond, logo et pied de page communs. */
export function PoolShell({ children, checkedAt }: { children: React.ReactNode; checkedAt?: string }) {
  return (
    <main className="min-h-dvh bg-[#eef4fa] text-foreground">
      <div className="relative overflow-hidden bg-forest px-4 pt-6 pb-24 text-center text-white">
        {/* Vagues décoratives (piscine). */}
        <svg aria-hidden viewBox="0 0 400 60" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-16 w-full text-[#eef4fa]">
          <path fill="currentColor" d="M0 30 C 60 0, 120 60, 200 30 S 340 0, 400 30 V60 H0 Z" />
        </svg>
        <svg aria-hidden viewBox="0 0 400 60" preserveAspectRatio="none" className="absolute inset-x-0 bottom-3 h-16 w-full text-primary/30">
          <path fill="currentColor" d="M0 35 C 70 10, 130 55, 210 32 S 330 8, 400 30 V60 H0 Z" />
        </svg>
        <div className="mx-auto inline-block rounded-2xl bg-white p-2 shadow-lg shadow-black/20">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-massagui.jpg" alt="Massagui et Fils" className="h-auto w-44" />
        </div>
        <p className="mt-3 text-xs font-semibold tracking-[0.25em] text-gold-light uppercase">Piscine · Nabele Plus 2</p>
      </div>
      <div className="relative mx-auto -mt-20 max-w-md px-4 pb-10">{children}</div>
      <footer className="mx-auto max-w-md px-4 pb-8 text-center text-xs text-muted-foreground">
        <p className="flex items-center justify-center gap-1.5 font-semibold text-foreground/70">
          <ShieldCheck className="size-4 text-primary-strong" aria-hidden /> Vérification officielle Massagui et Fils
        </p>
        {checkedAt && <p className="mt-1">Vérifié le {checkedAt} — lu en direct dans le registre de la piscine.</p>}
      </footer>
    </main>
  );
}

/** Message seul (QR invalide, ticket pas encore reçu, service indisponible). */
export function PoolNotice({ tone, title, text }: { tone: 'bad' | 'wait'; title: string; text: string }) {
  return (
    <section className="rounded-3xl bg-white p-6 text-center shadow-xl shadow-forest/10">
      <span
        className={cn(
          'mx-auto mb-3 grid size-20 place-items-center rounded-full shadow-lg',
          tone === 'bad' ? 'bg-red-600 text-white' : 'bg-amber-500 text-white',
        )}
      >
        {tone === 'bad' ? <XCircle className="size-11" aria-hidden /> : <Clock3 className="size-11" aria-hidden />}
      </span>
      <h1 className="font-serif text-2xl font-extrabold text-forest">{title}</h1>
      <p className="mt-2 text-muted-foreground">{text}</p>
    </section>
  );
}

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
      {/* Verdict, visible de loin. */}
      <section className="rounded-3xl bg-white px-6 py-6 text-center shadow-xl shadow-forest/10">
        <span className={cn('mx-auto mb-3 grid size-24 place-items-center rounded-full shadow-xl ring-8 ring-white/70', s.ring)}>
          {s.icon}
        </span>
        <h1 className="font-serif text-3xl font-extrabold text-forest">{s.title}</h1>
        <p className="mt-1 font-medium text-muted-foreground">{s.text(d.short)}</p>
        {sample && (
          <p className="mx-auto mt-3 inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">Exemple de démonstration</p>
        )}
      </section>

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

        {/* Perforation. */}
        <div className="relative h-0">
          <span aria-hidden className="absolute -top-3.5 -left-3.5 size-7 rounded-full bg-[#eef4fa]" />
          <span aria-hidden className="absolute -top-3.5 -right-3.5 size-7 rounded-full bg-[#eef4fa]" />
          <span aria-hidden className="absolute inset-x-6 top-0 border-t-2 border-dashed border-border" />
        </div>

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
