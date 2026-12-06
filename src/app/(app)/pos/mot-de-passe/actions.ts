'use server';

import { createClient as createPlainClient } from '@supabase/supabase-js';
import { authorizeUser } from '@/lib/auth';
import { DENIED, fail, type ActionResult } from '@/lib/errors';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { createClient } from '@/lib/supabase/server';
import { changeOwnPasswordSchema, fieldErrorsOf, type ChangeOwnPasswordValues } from '@/lib/validation';

// Changer SON mot de passe : on vérifie d'abord le mot de passe actuel (avec un
// client à part, sans toucher à la session en cours), puis on enregistre le
// nouveau sur la session de l'utilisateur lui-même. Aucune clé de service.
export async function changeOwnPasswordAction(values: ChangeOwnPasswordValues): Promise<ActionResult> {
  const session = await authorizeUser();
  if (!session) return fail(DENIED);
  const parsed = changeOwnPasswordSchema.safeParse(values);
  if (!parsed.success) return fail('Vérifiez le formulaire.', fieldErrorsOf(parsed.error));
  const env = getSupabaseEnv();
  if (!env || !session.email) return fail('Le changement de mot de passe n’est pas disponible pour le moment.');

  const check = createPlainClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: wrong } = await check.auth.signInWithPassword({ email: session.email, password: parsed.data.current });
  if (wrong) return fail('Mot de passe actuel incorrect.', { current: ['Mot de passe actuel incorrect.'] });
  await check.auth.signOut({ scope: 'local' }).catch(() => {});

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    console.error('[mot de passe]', error.message);
    return fail('Le mot de passe n’a pas pu être changé. Réessayez, ou demandez à l’administrateur.');
  }
  return { ok: true, data: undefined };
}
