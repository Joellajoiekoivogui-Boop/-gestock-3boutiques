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

/**
 * Administrateur : achat reçu → remis en stock (approvisionnement tracé dans
 * l'historique du stock), puis coché « acheté ».
 */
export async function restockPurchaseAction(id: string, productId: string, quantity: number): Promise<ActionResult> {
  const session = await authorizeUser();
  if (!session || session.profile.role !== 'admin' || !session.profile.is_active) return fail(DENIED);
  if (!idSchema.safeParse(id).success || !idSchema.safeParse(productId).success) return fail('Achat ou produit invalide.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) return fail('Quantité invalide (nombre entier).');
  const supabase = await createClient();
  const { data: req } = await supabase.from('purchase_requests').select('label, status').eq('id', id).maybeSingle();
  if (!req) return fail('Achat introuvable.');
  const { error } = await supabase.rpc('record_stock_movement', {
    p_product_id: productId,
    p_movement_type: 'restock',
    p_quantity: quantity,
    p_reason: `Achat : ${req.label}`.slice(0, 500),
  });
  if (error) return fail(toUserMessage(error, 'Le stock n’a pas pu être mis à jour.'));
  if (req.status !== 'bought') {
    const { error: e2 } = await supabase.rpc('set_purchase_request_status', { p_id: id, p_status: 'bought' });
    if (e2) return fail(`Stock mis à jour, mais l’achat n’a pas pu être coché : ${toUserMessage(e2)}`);
  }
  revalidatePath('/pos/achats');
  revalidatePath('/admin/inventory');
  revalidatePath('/pos');
  return { ok: true, data: undefined };
}
