import type { Metadata } from 'next';
import { todayIn } from '@/lib/dates';
import { formatDateTime, formatMoney } from '@/lib/format';
import type { PoolKind } from '@/lib/pool';
import { createAdminClient } from '@/lib/supabase/admin';
import { PoolNotice, PoolShell, PoolTicketView, type PoolStatus } from '../pool-ticket-view';

// Page PUBLIQUE ouverte en scannant le QR code d'un ticket de piscine : dit si
// le ticket est authentique, pour quel jour, et s'il a été annulé. Lecture
// côté serveur (clé de service jamais envoyée au navigateur), UNIQUEMENT par
// la clé du ticket : un identifiant aléatoire de 36 caractères imprimé dans le QR.
export const metadata: Metadata = { title: 'Vérification du ticket piscine', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function VerifyPoolTicketPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(key))
    return (
      <PoolShell>
        <PoolNotice tone="bad" title="QR code inconnu" text="Ce QR code ne correspond à aucun ticket de piscine de Massagui et Fils." />
      </PoolShell>
    );
  const db = createAdminClient();
  if (!db)
    return (
      <PoolShell>
        <PoolNotice tone="wait" title="Vérification indisponible" text="La vérification n’est pas disponible pour le moment. Réessayez plus tard." />
      </PoolShell>
    );

  const [saleRes, settingsRes] = await Promise.all([
    db
      .from('pool_sales')
      .select('ticket_number, kind, label, unit_price, quantity, business_date, sold_at, cancelled_at')
      .eq('client_key', key)
      .maybeSingle(),
    db.from('restaurant_settings').select('currency, timezone').eq('id', 1).maybeSingle(),
  ]);
  const tz = settingsRes.data?.timezone ?? 'Africa/Conakry';
  const checkedAt = formatDateTime(new Date().toISOString(), tz);
  if (saleRes.error) {
    console.error('[verification piscine]', saleRes.error);
    return (
      <PoolShell>
        <PoolNotice tone="wait" title="Vérification impossible" text="La vérification a échoué. Réessayez dans un instant." />
      </PoolShell>
    );
  }
  const t = saleRes.data;
  if (!t)
    return (
      <PoolShell checkedAt={checkedAt}>
        <PoolNotice
          tone="wait"
          title="Pas encore enregistré"
          text="S’il a été vendu sans internet, ce ticket apparaîtra ici dès que la caisse aura retrouvé la connexion."
        />
      </PoolShell>
    );

  const today = todayIn(tz);
  const status: PoolStatus = t.cancelled_at ? 'cancelled' : t.business_date === today ? 'ok' : t.business_date < today ? 'past' : 'future';
  return (
    <PoolShell checkedAt={checkedAt}>
      <PoolTicketView
        status={status}
        kind={t.kind as PoolKind}
        label={t.label}
        day={t.business_date}
        number={t.ticket_number}
        quantity={t.quantity}
        price={formatMoney(Number(t.unit_price), settingsRes.data?.currency ?? 'GNF')}
        soldAt={formatDateTime(t.sold_at, tz)}
      />
    </PoolShell>
  );
}
