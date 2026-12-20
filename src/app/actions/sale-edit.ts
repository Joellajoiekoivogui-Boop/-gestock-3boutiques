'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { authorizeAdmin } from '@/lib/auth';
import type { SaleRow } from '@/lib/database.types';
import { DENIED, fail, toUserMessage, type ActionResult } from '@/lib/errors';
import type { PdfSale } from '@/lib/sales-pdf-data';
import { salesToPdf } from '@/lib/sales-payload';
import { createClient } from '@/lib/supabase/server';
import { idSchema } from '@/lib/validation';

const lineSchema = z.object({
  productId: idSchema,
  quantity: z.number().int().min(1).max(10000),
  /** Prix changé par l'administrateur ; absent : prix d'origine. */
  unitPrice: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
});

const amendSchema = z.object({
  saleId: idSchema,
  key: idSchema,
  lines: z.array(lineSchema).min(1, 'Gardez au moins un article.').max(200),
  method: z.string().regex(/^[a-z0-9_]{2,32}$/),
  reason: z.string().trim().min(3, 'Le motif est obligatoire (3 caractères minimum).').max(400),
  discount: z.number().int().min(0).nullable().optional(),
});
export type AmendSaleValues = z.input<typeof amendSchema>;

const newSaleSchema = z.object({
  shopId: idSchema,
  key: idSchema,
  lines: z.array(lineSchema.omit({ unitPrice: true })).min(1, 'Ajoutez au moins un article.').max(200),
  method: z.string().regex(/^[a-z0-9_]{2,32}$/),
  note: z.string().trim().max(400).optional(),
});
export type NewSaleValues = z.input<typeof newSaleSchema>;

type Saved = { saleId: string; receiptNumber: string; total: number };

function revalidateSales(...ids: string[]) {
  for (const id of ids) {
    revalidatePath(`/admin/sales/${id}`);
    revalidatePath(`/receipts/${id}`);
  }
  revalidatePath('/admin/sales');
  revalidatePath('/admin/dashboard');
}

/** Modifier une vente encaissée (administrateur) : elle est remplacée par une vente corrigée. */
export async function amendSaleAction(values: AmendSaleValues): Promise<ActionResult<Saved>> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  const parsed = amendSchema.safeParse(values);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Vérifiez le formulaire.');
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('amend_sale', {
    p_sale_id: v.saleId,
    p_items: v.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity, unit_price: l.unitPrice ?? null })),
    p_payment_method: v.method,
    p_reason: v.reason,
    p_idempotency_key: v.key,
    p_discount_amount: v.discount ?? null,
  });
  if (error) return fail(toUserMessage(error));
  const r = data as { sale_id: string; receipt_number: string; total_amount: number };
  revalidateSales(v.saleId, r.sale_id);
  return { ok: true, data: { saleId: r.sale_id, receiptNumber: r.receipt_number, total: Number(r.total_amount) } };
}

/** Ajouter une vente (import d'un PDF) : enregistrée comme à la caisse, dans la boutique choisie. */
export async function addSaleAction(values: NewSaleValues): Promise<ActionResult<Saved & { replayed: boolean }>> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  const parsed = newSaleSchema.safeParse(values);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Vérifiez le formulaire.');
  const v = parsed.data;
  if (v.method === 'credit') return fail('Une vente à crédit se fait à la caisse (nom du client obligatoire).');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_sale', {
    p_items: v.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
    p_payment_method: v.method,
    p_idempotency_key: v.key,
    p_note: v.note || 'Ajoutée depuis un PDF importé',
    p_shop_id: v.shopId,
  });
  if (error) return fail(toUserMessage(error));
  const r = data as { sale_id: string; receipt_number: string; total_amount: number; replayed?: boolean };
  revalidateSales(r.sale_id);
  return { ok: true, data: { saleId: r.sale_id, receiptNumber: r.receipt_number, total: Number(r.total_amount), replayed: !!r.replayed } };
}

const lookupSchema = z.object({
  ids: z.array(z.string().max(64)).max(2000).default([]),
  receipts: z.array(z.string().regex(/^[A-Za-z0-9-]{3,40}$/)).max(2000).default([]),
});

/** Import d'un PDF : quelles ventes existent déjà dans l'historique (par identifiant ou n° de reçu) ? */
export async function lookupSalesAction(values: z.input<typeof lookupSchema>): Promise<ActionResult<{ sales: PdfSale[] }>> {
  if (!(await authorizeAdmin())) return fail(DENIED);
  const parsed = lookupSchema.safeParse(values);
  if (!parsed.success) return fail('Requête invalide.');
  const ids = [...new Set(parsed.data.ids.filter((id) => idSchema.safeParse(id).success))];
  const receipts = [...new Set(parsed.data.receipts)];
  const supabase = await createClient();
  const rows: SaleRow[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase.from('sales').select('*').in('id', ids.slice(i, i + 150));
    if (error) return fail(toUserMessage(error));
    rows.push(...((data ?? []) as SaleRow[]));
  }
  for (let i = 0; i < receipts.length; i += 150) {
    const { data, error } = await supabase.from('sales').select('*').in('receipt_number', receipts.slice(i, i + 150));
    if (error) return fail(toUserMessage(error));
    for (const r of (data ?? []) as SaleRow[]) if (!rows.some((x) => x.id === r.id)) rows.push(r);
  }
  const { data: shops } = await supabase.from('shops').select('id, name');
  const sales = await salesToPdf(supabase, rows, new Map((shops ?? []).map((x) => [x.id, x.name])));
  if (!sales) return fail('Lecture des ventes impossible.');
  sales.sort((a, b) => a.at.localeCompare(b.at));
  return { ok: true, data: { sales } };
}
