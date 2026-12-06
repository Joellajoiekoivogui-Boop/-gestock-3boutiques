import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import type { Session } from '@/lib/auth';
import { isAdmin } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';

/** Écrans choisis par l'administrateur pour ce caissier (null : tous, ou table absente). */
export const getCashierScreens = cache(async (userId: string): Promise<string[] | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from('cashier_screens').select('screens').eq('user_id', userId).maybeSingle();
  if (error || !data) return null;
  return data.screens;
});

/** Page d'un écran du caissier : retour à la caisse si l'administrateur l'a retiré. */
export async function requireScreen(session: Session, key: string) {
  if (isAdmin(session.profile)) return;
  const screens = await getCashierScreens(session.userId);
  if (screens && !screens.includes(key)) redirect('/pos');
}
