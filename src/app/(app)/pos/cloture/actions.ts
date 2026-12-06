'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { authorizeUser } from '@/lib/auth';
import type { CashClosingRow } from '@/lib/database.types';
import { DENIED, fail, toUserMessage, type ActionResult } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

const schema = z.object({
  key: z.uuid(),
  opening: z.number().int().min(0).max(1_000_000_000),
  counted: z.number().int().min(0).max(10_000_000_000),
  note: z.string().trim().max(300).optional(),
});

/** Clôture de caisse : la base calcule l'attendu et l'écart. */
export async function closeCashAction(input: z.input<typeof schema>): Promise<ActionResult<CashClosingRow>> {
  if (!(await authorizeUser())) return fail(DENIED);
  const parsed = schema.safeParse(input);
  if (!parsed.success) return fail('Vérifiez les montants (nombres entiers en francs).');
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc('add_cash_closing', {
    p_client_key: parsed.data.key,
    p_opening_float: parsed.data.opening,
    p_counted: parsed.data.counted,
    p_note: parsed.data.note || null,
  });
  if (error || !id) {
    if (error?.code === 'PGRST202') return fail('La clôture de caisse n’est pas encore activée sur le serveur (migration à lancer).');
    return fail(toUserMessage(error, 'La clôture n’a pas pu être enregistrée. Réessayez.'));
  }
  const { data: row, error: readError } = await supabase.from('cash_closings').select('*').eq('id', id).maybeSingle();
  if (readError || !row) return fail('Clôture enregistrée, mais impossible de la relire. Rechargez la page.');
  revalidatePath('/pos/cloture');
  return { ok: true, data: row };
}
