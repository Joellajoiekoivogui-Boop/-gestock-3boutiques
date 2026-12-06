import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSaleAction } from '@/app/(app)/pos/actions';
import { authorizeUser, getSettings } from '@/lib/auth';
import { isNetworkError, toUserMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { provisionalNumber } from '@/lib/offline/queue';
import { createClient } from '@/lib/supabase/server';
import { expenseSchema } from '@/lib/validation';

// Réception des ventes, dépenses et achats notés hors connexion.
// URL stable (contrairement aux actions serveur, dont l'identifiant change à
// chaque mise en ligne) : une page restée en cache sur la caisse peut toujours
// envoyer sa file d'attente. Chaque envoi porte une clé unique : un renvoi ne
// crée jamais de doublon.
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  key: z.uuid(),
  kind: z.enum(['sale', 'expense', 'purchase', 'pool']),
  payload: z.unknown(),
  createdAt: z.iso.datetime({ offset: true }).optional(),
});

const purchaseSchema = z.object({
  label: z.string().trim().min(2).max(120),
  quantity: z.string().trim().max(40).nullish(),
  note: z.string().trim().max(200).nullish(),
  urgent: z.boolean().optional(),
});

const poolSchema = z.object({
  kind: z.enum(['journee', 'nuitee']),
  quantity: z.number().int().min(1).max(50),
  payment: z.enum(['cash', 'orange_money']),
});

type Answer = { ok: true } | { ok: false; error: string; retry: boolean };
const answer = (a: Answer, status = 200) => NextResponse.json(a, { status, headers: { 'Cache-Control': 'no-store' } });

// Fonction SQL absente (migration pas encore appliquée) : on garde l'élément et on réessaiera.
const missingFunction = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === '42883';

export async function POST(request: Request) {
  const session = await authorizeUser();
  if (!session) return answer({ ok: false, error: 'Session expirée : reconnectez-vous.', retry: true }, 401);

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return answer({ ok: false, error: 'Données illisibles.', retry: false }, 400);
  }
  const settings = await getSettings();
  const when = body.createdAt ? formatDateTime(body.createdAt, settings?.timezone ?? 'Africa/Conakry') : null;
  const supabase = await createClient();

  if (body.kind === 'sale') {
    const payload = (body.payload ?? {}) as Record<string, unknown>;
    if (payload.idempotencyKey !== body.key) return answer({ ok: false, error: 'Vente illisible.', retry: false }, 400);
    // L'heure réelle de la vente est gardée dans la remarque : la base date la
    // vente au moment de sa réception.
    const mark = `Vente faite hors connexion${when ? ` le ${when}` : ''} (ticket ${provisionalNumber(body.key)})`;
    const result = await createSaleAction({ ...(payload as object), note: mark } as Parameters<typeof createSaleAction>[0]);
    if (result.ok) return answer({ ok: true });
    const retry = /connexion|session/i.test(result.error);
    return answer({ ok: false, error: result.error, retry });
  }

  if (body.kind === 'expense') {
    const parsed = expenseSchema.safeParse(body.payload);
    if (!parsed.success) return answer({ ok: false, error: 'Dépense invalide.', retry: false });
    const label = parsed.data.label;
    let { error } = await supabase.rpc('add_expense_once', { p_client_key: body.key, p_label: label, p_amount: parsed.data.amount });
    if (missingFunction(error)) {
      // Base sans la nouvelle fonction : dépense normale (un renvoi après une
      // réponse perdue pourrait alors la doubler ; très rare).
      ({ error } = await supabase.rpc('add_expense', { p_label: label, p_amount: parsed.data.amount }));
    }
    if (error) return answer({ ok: false, error: toUserMessage(error), retry: isNetworkError(error) });
    revalidatePath('/pos/depenses');
    revalidatePath('/pos/sales');
    revalidatePath('/admin/dashboard');
    return answer({ ok: true });
  }

  if (body.kind === 'pool') {
    const pool = poolSchema.safeParse(body.payload);
    if (!pool.success) return answer({ ok: false, error: 'Ticket de piscine invalide.', retry: false });
    const { error } = await supabase.rpc('add_pool_sale', {
      p_client_key: body.key,
      p_kind: pool.data.kind,
      p_quantity: pool.data.quantity,
      p_payment_method: pool.data.payment,
      p_sold_at: body.createdAt ?? null,
    });
    if (error) {
      const retry = missingFunction(error) || isNetworkError(error);
      return answer({ ok: false, error: missingFunction(error) ? 'La vente des tickets de piscine n’est pas encore activée.' : toUserMessage(error), retry });
    }
    revalidatePath('/pos/piscine');
    return answer({ ok: true });
  }

  const parsed = purchaseSchema.safeParse(body.payload);
  if (!parsed.success) return answer({ ok: false, error: 'Achat invalide.', retry: false });
  const args = {
    p_client_key: body.key,
    p_label: parsed.data.label,
    p_quantity: parsed.data.quantity ?? null,
    p_note: parsed.data.note ?? null,
  };
  // Fonction avec la case « urgent » ; sinon (migration pas encore lancée), l'ancienne.
  let { error } = await supabase.rpc('add_purchase_request_v2', { ...args, p_urgent: parsed.data.urgent ?? false });
  if (missingFunction(error)) ({ error } = await supabase.rpc('add_purchase_request', args));
  if (error) {
    const retry = missingFunction(error) || isNetworkError(error);
    return answer({ ok: false, error: missingFunction(error) ? 'La liste des achats n’est pas encore activée.' : toUserMessage(error), retry });
  }
  revalidatePath('/pos/achats');
  return answer({ ok: true });
}
