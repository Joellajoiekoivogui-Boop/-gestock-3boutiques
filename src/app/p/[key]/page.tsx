import type { Metadata } from 'next';
import { todayIn } from '@/lib/dates';
import { formatDateTime, formatMoney } from '@/lib/format';
import { createAdminClient } from '@/lib/supabase/admin';
import { poolDateParts } from '@/lib/thermal/pool-ticket';

// Page PUBLIQUE ouverte en scannant le QR code d'un ticket de piscine : dit si
// le ticket est authentique, pour quel jour, et s'il a été annulé. Lecture
// côté serveur (clé de service jamais envoyée au navigateur), UNIQUEMENT par
// la clé du ticket : un identifiant aléatoire de 36 caractères imprimé dans le QR.
export const metadata: Metadata = { title: 'Vérification du ticket piscine', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-background px-4 py-8 text-foreground">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-massagui.jpg" alt="Massagui et Fils" className="mx-auto mb-4 h-auto w-56" />
      {children}
    </main>
  );
}

function Message({ tone, children }: { tone: 'ok' | 'bad' | 'wait'; children: React.ReactNode }) {
  const cls = tone === 'ok' ? 'bg-emerald-50 text-emerald-900' : tone === 'bad' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900';
  return <p className={`mb-4 rounded-xl p-4 text-lg font-bold ${cls}`}>{children}</p>;
}

export default async function VerifyPoolTicketPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(key))
    return (
      <Shell>
        <Message tone="bad">Ce QR code ne correspond à aucun ticket de piscine.</Message>
      </Shell>
    );
  const db = createAdminClient();
  if (!db)
    return (
      <Shell>
        <Message tone="wait">La vérification n’est pas disponible pour le moment. Réessayez plus tard.</Message>
      </Shell>
    );

  const [saleRes, settingsRes] = await Promise.all([
    db
      .from('pool_sales')
      .select('ticket_number, kind, label, unit_price, quantity, business_date, sold_at, cancelled_at')
      .eq('client_key', key)
      .maybeSingle(),
    db.from('restaurant_settings').select('currency, timezone').eq('id', 1).maybeSingle(),
  ]);
  if (saleRes.error) {
    console.error('[verification piscine]', saleRes.error);
    return (
      <Shell>
        <Message tone="wait">La vérification a échoué. Réessayez dans un instant.</Message>
      </Shell>
    );
  }
  const t = saleRes.data;
  if (!t)
    return (
      <Shell>
        <Message tone="wait">
          Ce ticket n’est pas (encore) enregistré. S’il a été vendu sans internet, il apparaîtra ici dès que la caisse aura retrouvé la connexion.
        </Message>
      </Shell>
    );

  const tz = settingsRes.data?.timezone ?? 'Africa/Conakry';
  const today = todayIn(tz);
  const d = poolDateParts(t.business_date);
  const status = t.cancelled_at
    ? { tone: 'bad' as const, text: '⚠ Ticket ANNULÉ : il n’est plus valable.' }
    : t.business_date === today
      ? { tone: 'ok' as const, text: '✓ Ticket authentique, valable aujourd’hui.' }
      : t.business_date < today
        ? { tone: 'bad' as const, text: `Ticket authentique, mais pour le ${d.short} : date passée.` }
        : { tone: 'wait' as const, text: `Ticket authentique, valable le ${d.short}.` };

  return (
    <Shell>
      <Message tone={status.tone}>{status.text}</Message>
      <article className="rounded-2xl border bg-white p-5 text-center text-black shadow-xs">
        <p className="text-sm font-semibold tracking-widest uppercase">Ticket piscine · Nabele Plus 2</p>
        <p className="my-2 rounded-lg bg-black py-2 text-2xl font-bold text-white">{t.label.toUpperCase()}</p>
        <p className="text-lg font-bold capitalize">{d.weekday}</p>
        <p className="text-5xl font-extrabold tabular-nums">{d.short}</p>
        {t.kind === 'nuitee' && (
          <p className="mt-1 font-semibold">
            Nuit du {d.short.slice(0, 5)} au {d.next.slice(0, 5)}
          </p>
        )}
        <dl className="mt-4 grid grid-cols-2 gap-y-1 text-left text-sm">
          <dt>Ticket</dt>
          <dd className="text-right font-semibold">{t.ticket_number}</dd>
          <dt>Personnes</dt>
          <dd className="text-right font-semibold">{t.quantity}</dd>
          <dt>Prix par personne</dt>
          <dd className="text-right font-semibold">{formatMoney(Number(t.unit_price), settingsRes.data?.currency ?? 'GNF')}</dd>
          <dt>Vendu le</dt>
          <dd className="text-right font-semibold">{formatDateTime(t.sold_at, tz)}</dd>
        </dl>
      </article>
      <p className="mt-4 text-center text-xs text-muted-foreground">Informations lues en direct dans le registre de la piscine.</p>
    </Shell>
  );
}
