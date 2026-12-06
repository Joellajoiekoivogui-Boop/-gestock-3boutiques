import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/app/page-header';
import { getSettings, requireUser } from '@/lib/auth';
import { todayIn } from '@/lib/dates';
import { getDayExpenses } from '@/lib/expenses';
import { isAdmin } from '@/lib/permissions';
import { requireScreen } from '@/lib/screens';
import { createClient } from '@/lib/supabase/server';
import { OfflineExpenses } from './offline-expenses';

export const metadata: Metadata = { title: 'Dépenses' };

// Dépenses du caissier (payées avec l'argent de la caisse), notées même sans internet.
export default async function CashierExpensesPage() {
  const session = await requireUser();
  await requireScreen(session, 'depenses');
  // L'administrateur note les dépenses depuis le tableau de bord (boutique au choix).
  if (isAdmin(session.profile)) redirect('/pos/sales');
  const settings = await getSettings();
  const tz = settings?.timezone ?? 'Africa/Conakry';
  const supabase = await createClient();
  const expenses = await getDayExpenses(supabase, todayIn(tz), { createdBy: session.userId });

  return (
    <>
      <PageHeader
        title="Dépenses"
        description="Ce qui est payé avec l’argent de la caisse aujourd’hui. Sans internet, la dépense est gardée et envoyée au retour de la connexion."
      />
      <OfflineExpenses
        userId={session.userId}
        currency={settings?.currency ?? 'GNF'}
        timeZone={tz}
        available={expenses.available}
        rows={expenses.rows.map((r) => ({ id: r.id, label: r.label, amount: Number(r.amount), at: r.created_at }))}
      />
    </>
  );
}
