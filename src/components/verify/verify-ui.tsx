import { CheckCircle2, Clock3, ShieldCheck, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

// Habillage commun des pages PUBLIQUES ouvertes en scannant un QR code
// (reçus, tickets de piscine) : aux couleurs du logo (marine, cyan).

export const VERIFY_BG = 'bg-[#eef4fa]';

export type VerdictTone = 'ok' | 'warn' | 'info' | 'bad';

const TONE: Record<VerdictTone, string> = {
  ok: 'bg-emerald-500 text-white shadow-emerald-500/40',
  warn: 'bg-amber-500 text-white shadow-amber-500/40',
  info: 'bg-sky-500 text-white shadow-sky-500/40',
  bad: 'bg-red-600 text-white shadow-red-600/40',
};

/** Fond, logo et pied de page communs. */
export function VerifyShell({ children, eyebrow, footnote }: { children: React.ReactNode; eyebrow: string; footnote?: string }) {
  return (
    <main className={cn('min-h-dvh text-foreground', VERIFY_BG)}>
      <div className="relative overflow-hidden bg-forest px-4 pt-6 pb-24 text-center text-white">
        {/* Vagues décoratives. */}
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
        <p className="mt-3 text-xs font-semibold tracking-[0.25em] text-gold-light uppercase">{eyebrow}</p>
      </div>
      <div className="relative mx-auto -mt-20 max-w-md px-4 pb-10">{children}</div>
      <footer className="mx-auto max-w-md px-4 pb-8 text-center text-xs text-muted-foreground">
        <p className="flex items-center justify-center gap-1.5 font-semibold text-foreground/70">
          <ShieldCheck className="size-4 text-primary-strong" aria-hidden /> Vérification officielle Massagui et Fils
        </p>
        {footnote && <p className="mt-1">{footnote}</p>}
      </footer>
    </main>
  );
}

/** Grand verdict, lisible de loin. */
export function VerdictCard({
  tone,
  title,
  text,
  icon,
  sample = false,
}: {
  tone: VerdictTone;
  title: string;
  text: React.ReactNode;
  icon?: React.ReactNode;
  sample?: boolean;
}) {
  const fallback = { ok: CheckCircle2, warn: Clock3, info: Clock3, bad: XCircle }[tone];
  const Icon = fallback;
  return (
    <section className="rounded-3xl bg-white px-6 py-6 text-center shadow-xl shadow-forest/10">
      <span className={cn('mx-auto mb-3 grid size-24 place-items-center rounded-full shadow-xl ring-8 ring-white/70', TONE[tone])}>
        {icon ?? <Icon className="size-14" strokeWidth={2.2} aria-hidden />}
      </span>
      <h1 className="font-serif text-3xl font-extrabold text-forest">{title}</h1>
      <p className="mt-1 font-medium text-muted-foreground">{text}</p>
      {sample && (
        <p className="mx-auto mt-3 inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">Exemple de démonstration</p>
      )}
    </section>
  );
}

/** Message seul (QR invalide, pas encore reçu, service indisponible). */
export function VerifyNotice({ tone, title, text }: { tone: 'bad' | 'wait'; title: string; text: string }) {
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

/** Ligne de découpe entre deux parties d'un billet. */
export function Perforation() {
  return (
    <div className="relative h-0">
      <span aria-hidden className={cn('absolute -top-3.5 -left-3.5 size-7 rounded-full', VERIFY_BG)} />
      <span aria-hidden className={cn('absolute -top-3.5 -right-3.5 size-7 rounded-full', VERIFY_BG)} />
      <span aria-hidden className="absolute inset-x-6 top-0 border-t-2 border-dashed border-border" />
    </div>
  );
}
