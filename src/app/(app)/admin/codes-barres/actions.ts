'use server';

import { revalidatePath } from 'next/cache';
import { authorizeAdmin } from '@/lib/auth';
import { DENIED, fail, toUserMessage, type ActionResult } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { idSchema } from '@/lib/validation';

const CODE = /^[0-9A-Za-z._-]{3,64}$/;

export async function addBarcodeAction(productId: string, code: string): Promise<ActionResult> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  const clean = code.trim();
  if (!idSchema.safeParse(productId).success) return fail('Produit invalide.');
  if (!CODE.test(clean)) return fail('Code-barres invalide (3 à 64 chiffres ou lettres).');
  const supabase = await createClient();
  const { error } = await supabase.from('product_barcodes').insert({ code: clean, product_id: productId });
  if (error) {
    if (error.code === '23505') return fail('Ce code-barres est déjà attribué à un produit de cette boutique.');
    if (error.code === '42P01' || error.code === 'PGRST205') return fail('Les codes-barres ne sont pas encore activés (migration à lancer).');
    return fail(toUserMessage(error));
  }
  revalidatePath('/admin/codes-barres');
  revalidatePath('/pos');
  return { ok: true, data: undefined };
}

export async function deleteBarcodeAction(productId: string, code: string): Promise<ActionResult> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  if (!idSchema.safeParse(productId).success) return fail('Produit invalide.');
  const supabase = await createClient();
  const { error } = await supabase.from('product_barcodes').delete().eq('product_id', productId).eq('code', code);
  if (error) return fail(toUserMessage(error));
  revalidatePath('/admin/codes-barres');
  revalidatePath('/pos');
  return { ok: true, data: undefined };
}
