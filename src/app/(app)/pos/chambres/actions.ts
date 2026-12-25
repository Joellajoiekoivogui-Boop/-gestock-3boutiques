'use server';

import { revalidatePath } from 'next/cache';
import { authorizeAdmin, authorizeUser } from '@/lib/auth';
import { DENIED, fail, toUserMessage, type ActionResult } from '@/lib/errors';
import { canUseRooms, ROOMS_SHOP_ID } from '@/lib/rooms';
import { createClient } from '@/lib/supabase/server';
import { idSchema } from '@/lib/validation';

const MISSING = 'La gestion des chambres n’est pas encore activée (migration à lancer).';
const done = () => {
  revalidatePath('/pos/chambres');
  return { ok: true as const, data: undefined };
};

async function staff() {
  const session = await authorizeUser();
  return session && canUseRooms(session.profile) ? session : null;
}

/** Administrateur : ajouter une chambre (« 1 », « 101 », « Suite »…). */
export async function addRoomAction(name: string): Promise<ActionResult> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  const text = name.trim();
  if (text.length < 1 || text.length > 40) return fail('Nom de chambre : 1 à 40 caractères.');
  const supabase = await createClient();
  const { count } = await supabase.from('rooms').select('id', { count: 'exact', head: true });
  const { error } = await supabase.from('rooms').insert({ name: text, shop_id: ROOMS_SHOP_ID, sort_order: (count ?? 0) + 1 });
  if (error) {
    if (error.code === '23505') return fail(`La chambre « ${text} » existe déjà.`);
    if (error.code === '42P01') return fail(MISSING);
    return fail(toUserMessage(error, 'La chambre n’a pas pu être ajoutée.'));
  }
  return done();
}

/** Administrateur : renommer ou retirer (désactiver) une chambre libre. */
export async function updateRoomAction(id: string, patch: { name?: string; remove?: boolean }): Promise<ActionResult> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  if (!idSchema.safeParse(id).success) return fail('Chambre invalide.');
  const supabase = await createClient();
  if (patch.remove) {
    const { data: open } = await supabase.from('room_stays').select('id').eq('room_id', id).eq('status', 'occupied').limit(1);
    if (open?.length) return fail('Cette chambre est occupée : faites d’abord le départ du client.');
  }
  const name = patch.name?.trim();
  if (name !== undefined && (name.length < 1 || name.length > 40)) return fail('Nom de chambre : 1 à 40 caractères.');
  const { error } = await supabase
    .from('rooms')
    .update(patch.remove ? { is_active: false } : { name })
    .eq('id', id);
  if (error) {
    if (error.code === '23505') return fail(`La chambre « ${name} » existe déjà.`);
    return fail(toUserMessage(error, 'La chambre n’a pas pu être modifiée.'));
  }
  return done();
}

/** Arrivée d'un client dans une chambre libre. */
export async function checkInAction(input: { roomId: string; guest: string; phone: string; nights: number; note: string; productId?: string | null }): Promise<ActionResult> {
  if (!(await staff())) return fail(DENIED);
  if (!idSchema.safeParse(input.roomId).success) return fail('Chambre invalide.');
  if (input.guest.trim().length < 2) return fail('Indiquez le nom du client.');
  if (!Number.isInteger(input.nights) || input.nights < 1 || input.nights > 365) return fail('Nombre de nuits : 1 à 365.');
  if (input.productId && !idSchema.safeParse(input.productId).success) return fail('Tarif invalide.');
  const supabase = await createClient();
  const args = {
    p_room: input.roomId,
    p_guest: input.guest.trim().slice(0, 80),
    p_phone: input.phone.trim().slice(0, 30) || null,
    p_nights: input.nights,
    p_note: input.note.trim().slice(0, 200) || null,
  };
  let { error } = await supabase.rpc('room_check_in', input.productId ? { ...args, p_product: input.productId } : args);
  // Base sans la migration « chambre avec piscine » : arrivée au tarif par défaut.
  if (error?.code === 'PGRST202' && input.productId) ({ error } = await supabase.rpc('room_check_in', args));
  if (error) return fail(error.code === '42883' ? MISSING : toUserMessage(error, 'L’arrivée n’a pas pu être enregistrée.'));
  return done();
}

/** Départ : facture des nuits enregistrée comme une vente, puis chambre libérée. */
export async function checkOutAction(stayId: string, nights: number, method: string, productId?: string | null): Promise<ActionResult<{ saleId: string }>> {
  if (!(await staff())) return fail(DENIED);
  if (!idSchema.safeParse(stayId).success) return fail('Séjour invalide.');
  if (!Number.isInteger(nights) || nights < 1 || nights > 365) return fail('Nombre de nuits : 1 à 365.');
  if (!/^[a-z_]{2,30}$/.test(method)) return fail('Mode de paiement invalide.');
  if (productId && !idSchema.safeParse(productId).success) return fail('Tarif invalide.');
  const supabase = await createClient();
  const args = { p_stay: stayId, p_nights: nights, p_payment_method: method };
  let { data, error } = await supabase.rpc('room_check_out', productId ? { ...args, p_product: productId } : args);
  if (error?.code === 'PGRST202' && productId) ({ data, error } = await supabase.rpc('room_check_out', args));
  const saleId = (data as { sale_id?: string } | null)?.sale_id;
  if (error || !saleId) return fail(toUserMessage(error, 'Le départ n’a pas pu être enregistré. Réessayez.'));
  revalidatePath('/pos');
  revalidatePath('/admin/dashboard');
  revalidatePath('/credits', 'layout');
  revalidatePath('/pos/chambres');
  return { ok: true, data: { saleId } };
}

/** Administrateur : annuler une arrivée saisie par erreur (motif obligatoire). */
export async function cancelStayAction(stayId: string, reason: string): Promise<ActionResult> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  if (!idSchema.safeParse(stayId).success) return fail('Séjour invalide.');
  if (reason.trim().length < 3) return fail('Indiquez le motif (3 caractères minimum).');
  const supabase = await createClient();
  const { error } = await supabase.rpc('room_cancel_stay', { p_stay: stayId, p_reason: reason.trim().slice(0, 200) });
  if (error) return fail(toUserMessage(error, 'L’arrivée n’a pas pu être annulée.'));
  return done();
}
