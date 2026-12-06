'use server';

import { revalidatePath } from 'next/cache';
import { authorizeAdmin } from '@/lib/auth';
import { DENIED, fail, toUserMessage, type ActionResult } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { idSchema } from '@/lib/validation';

/** Administrateur : nouveau prix d'une formule (Journée / Nuitée). */
export async function setPoolPriceAction(kind: 'journee' | 'nuitee', price: number): Promise<ActionResult> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  if (kind !== 'journee' && kind !== 'nuitee') return fail('Formule inconnue.');
  if (!Number.isInteger(price) || price <= 0 || price > 100_000_000) return fail('Prix invalide : nombre entier en francs.');
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('pool_prices')
    .update({ price, updated_at: new Date().toISOString() })
    .eq('kind', kind)
    .select('kind');
  if (error) return fail(toUserMessage(error, 'Le prix n’a pas pu être changé. Réessayez.'));
  if (!data?.length) return fail('La vente des tickets de piscine n’est pas encore activée (migration à lancer).');
  revalidatePath('/pos/piscine');
  return { ok: true, data: undefined };
}

/** Administrateur : annuler un ticket vendu par erreur (motif obligatoire, tracé). */
export async function cancelPoolSaleAction(id: string, reason: string): Promise<ActionResult> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  if (!idSchema.safeParse(id).success) return fail('Ticket invalide.');
  const text = reason.trim();
  if (text.length < 3 || text.length > 200) return fail('Indiquez le motif de l’annulation (3 à 200 caractères).');
  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_pool_sale', { p_id: id, p_reason: text });
  if (error) return fail(toUserMessage(error, 'Le ticket n’a pas pu être annulé. Réessayez.'));
  revalidatePath('/pos/piscine');
  return { ok: true, data: undefined };
}
