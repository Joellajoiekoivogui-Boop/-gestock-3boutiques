'use server';

import { revalidatePath } from 'next/cache';
import { authorizeUser } from '@/lib/auth';
import { DENIED, fail, toUserMessage, type ActionResult } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { idSchema } from '@/lib/validation';

/** Cocher un achat : acheté, annulé, ou à nouveau à acheter. */
export async function setPurchaseStatusAction(id: string, status: 'pending' | 'bought' | 'cancelled'): Promise<ActionResult> {
  if (!(await authorizeUser())) return fail(DENIED);
  if (!idSchema.safeParse(id).success || !['pending', 'bought', 'cancelled'].includes(status)) return fail('Achat invalide.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_purchase_request_status', { p_id: id, p_status: status });
  if (error) return fail(toUserMessage(error, 'L’achat n’a pas pu être mis à jour. Réessayez.'));
  revalidatePath('/pos/achats');
  return { ok: true, data: undefined };
}
