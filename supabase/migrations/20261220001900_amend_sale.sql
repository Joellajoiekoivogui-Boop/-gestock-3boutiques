-- =============================================================================
-- Modification d'une vente déjà encaissée (administrateur seulement).
--   * Une vente validée reste figée (anti-fraude) : la « modification » annule
--     la vente d'origine et enregistre à sa place une vente corrigée, numérotée
--     <reçu d'origine>-M1, -M2… Les deux restent visibles dans l'historique.
--   * La vente corrigée garde la date, la boutique, le caissier et le client
--     d'origine : les totaux de la journée et de la caisse restent justes.
--   * Le stock est d'abord réintégré, puis les nouvelles quantités sortent.
--   * Le motif est obligatoire ; tout est tracé dans le journal d'activité.
-- =============================================================================

alter table public.sales
  add column if not exists amended_from uuid references public.sales (id) on delete restrict;

create unique index if not exists sales_amended_from_key on public.sales (amended_from)
  where amended_from is not null;

create or replace function public.amend_sale(
  p_sale_id uuid,
  p_items jsonb,
  p_payment_method text,
  p_reason text,
  p_idempotency_key uuid,
  p_discount_amount numeric default null
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_old public.sales%rowtype;
  v_existing public.sales%rowtype;
  v_settings public.restaurant_settings%rowtype;
  v_method public.payment_methods%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_line record;
  v_product record;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 0) := 0;
  v_discount numeric(14, 0);
  v_item_count integer := 0;
  v_base text;
  v_n integer;
  v_receipt text;
  v_sale_id uuid;
  v_item_id uuid;
  v_stock_after integer;
  v_price numeric;
  v_is_credit boolean;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Seul l''administrateur peut modifier une vente.' using errcode = '42501';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 400 then
    raise exception 'Le motif de la modification est obligatoire (3 à 400 caractères).' using errcode = 'P0001';
  end if;
  if p_idempotency_key is null then
    raise exception 'Requête invalide : identifiant de transaction manquant.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  select * into v_existing from public.sales where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.amended_from is distinct from p_sale_id then
      raise exception 'Identifiant de transaction déjà utilisé.' using errcode = '23505';
    end if;
    return jsonb_build_object(
      'sale_id', v_existing.id, 'receipt_number', v_existing.receipt_number,
      'total_amount', v_existing.total_amount, 'replayed', true
    );
  end if;

  select * into v_old from public.sales where id = p_sale_id for update;
  if not found then
    raise exception 'Vente introuvable.' using errcode = 'P0001';
  end if;
  if v_old.sale_status = 'cancelled' then
    raise exception 'Cette vente est annulée (ou déjà modifiée) : modifiez la dernière version.' using errcode = 'P0001';
  end if;
  if v_old.sale_status <> 'completed' then
    raise exception 'Une vente remboursée (même partiellement) ne peut plus être modifiée.' using errcode = 'P0001';
  end if;
  if v_old.payment_method = 'credit' and v_old.paid_at is not null then
    raise exception 'Ce crédit est déjà réglé : la vente ne peut plus être modifiée.' using errcode = 'P0001';
  end if;

  -- Nouvelles lignes : même contrôle qu'à la caisse.
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La vente modifiée doit garder au moins un article.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'Trop de lignes (200 maximum).' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer, unit_price numeric)
    where x.product_id is null or x.quantity is null or x.quantity <= 0 or x.quantity > 10000
       or (x.unit_price is not null and (x.unit_price < 0 or x.unit_price <> trunc(x.unit_price)))
  ) then
    raise exception 'Une ligne est invalide (produit, quantité ou prix).' using errcode = 'P0001';
  end if;

  select * into v_method from public.payment_methods where code = p_payment_method and is_active;
  if not found then
    raise exception 'Mode de paiement invalide ou désactivé.' using errcode = 'P0001';
  end if;
  v_is_credit := v_method.code = 'credit';
  if v_is_credit and v_old.customer_id is null then
    raise exception 'Vente à crédit : la vente d''origine n''a pas de client. Annulez-la et refaites-la à la caisse.'
      using errcode = 'P0001';
  end if;

  select * into v_settings from public.restaurant_settings where id = 1;

  -- 1. Réintègre ce que la vente d'origine avait sorti du stock.
  for v_line in
    select product_id, -sum(quantity)::integer as quantity
      from public.stock_movements
     where sale_id = p_sale_id and movement_type = 'sale'
     group by product_id
     order by product_id
  loop
    if v_line.quantity > 0 then
      update public.products set stock_quantity = stock_quantity + v_line.quantity
       where id = v_line.product_id
      returning stock_quantity into v_stock_after;
      insert into public.stock_movements (product_id, movement_type, quantity, stock_after, reason, sale_id, user_id)
      values (v_line.product_id, 'sale_cancel', v_line.quantity, v_stock_after,
              'Modification ' || v_old.receipt_number, p_sale_id, v_uid);
    end if;
  end loop;

  -- 2. Nouvelles lignes (prix : celui donné, sinon celui de la vente d'origine,
  --    sinon le prix actuel du produit).
  for v_line in
    select x.product_id, sum(x.quantity)::integer as quantity, max(x.unit_price) as unit_price
      from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer, unit_price numeric)
     group by x.product_id
     order by x.product_id
  loop
    select p.id, p.name, p.price, p.is_available, p.is_archived, p.track_stock,
           p.stock_quantity, p.shop_id, c.name as category_name
      into v_product
      from public.products p
      left join public.categories c on c.id = p.category_id
     where p.id = v_line.product_id
       for update of p;
    if not found then
      raise exception 'Un produit de la vente n''existe plus.' using errcode = 'P0001';
    end if;
    if v_product.shop_id <> v_old.shop_id then
      raise exception 'Le produit « % » n''appartient pas à la boutique de la vente.', v_product.name using errcode = 'P0001';
    end if;
    if (not v_product.is_available or v_product.is_archived)
       and not exists (select 1 from public.sale_items where sale_id = p_sale_id and product_id = v_product.id) then
      raise exception 'Le produit « % » n''est plus disponible.', v_product.name using errcode = 'P0001';
    end if;
    if coalesce(v_settings.stock_enabled, false) and v_product.track_stock
       and v_product.stock_quantity < v_line.quantity then
      raise exception 'Stock insuffisant pour « % » (disponible : %).', v_product.name, v_product.stock_quantity
        using errcode = 'P0001';
    end if;

    v_price := coalesce(
      v_line.unit_price,
      (select si.unit_price from public.sale_items si where si.sale_id = p_sale_id and si.product_id = v_product.id limit 1),
      v_product.price
    );
    v_subtotal := v_subtotal + v_price * v_line.quantity;
    v_item_count := v_item_count + v_line.quantity;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id, 'product_name', v_product.name, 'category_name', v_product.category_name,
      'unit_price', v_price, 'quantity', v_line.quantity,
      'track', coalesce(v_settings.stock_enabled, false) and v_product.track_stock
    ));
  end loop;

  v_discount := coalesce(p_discount_amount, v_old.discount_amount);
  if v_discount < 0 or v_discount <> trunc(v_discount) then
    raise exception 'Le montant de la remise est invalide.' using errcode = 'P0001';
  end if;
  if v_discount > v_subtotal then
    raise exception 'La remise ne peut pas dépasser le sous-total.' using errcode = 'P0001';
  end if;

  -- 3. Numéro : <reçu d'origine>-M1, puis -M2…
  v_base := regexp_replace(v_old.receipt_number, '-M[0-9]+$', '');
  v_n := coalesce(substring(v_old.receipt_number from '-M([0-9]+)$')::integer, 0) + 1;
  v_receipt := v_base || '-M' || v_n::text;

  -- 4. La vente d'origine est annulée, avec le lien vers la nouvelle.
  update public.sales
     set sale_status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid,
         cancel_reason = left('Modifiée → ' || v_receipt || ' : ' || v_reason, 500)
   where id = p_sale_id;

  -- 5. Vente corrigée : même date, boutique, caissier et client.
  insert into public.sales (
    receipt_number, cashier_id, cashier_name, subtotal, discount_amount, total_amount,
    payment_method, payment_method_label, payment_status, sale_status, item_count, note,
    idempotency_key, customer_name, customer_phone, customer_id, shop_id, created_at, amended_from
  ) values (
    v_receipt, v_old.cashier_id, v_old.cashier_name, v_subtotal, v_discount, v_subtotal - v_discount,
    v_method.code, v_method.label,
    case when v_is_credit then 'pending'::public.payment_status else 'paid'::public.payment_status end,
    'completed', v_item_count,
    left('Modification de ' || v_old.receipt_number || ' : ' || v_reason, 500),
    p_idempotency_key,
    case when v_is_credit then v_old.customer_name end,
    case when v_is_credit then v_old.customer_phone end,
    case when v_is_credit then v_old.customer_id end,
    v_old.shop_id, v_old.created_at, p_sale_id
  )
  returning id into v_sale_id;

  for v_line in
    select * from jsonb_to_recordset(v_lines) as x(
      product_id uuid, product_name text, category_name text, unit_price numeric, quantity integer, track boolean
    )
  loop
    insert into public.sale_items (sale_id, product_id, product_name, category_name, unit_price, quantity, line_total)
    values (v_sale_id, v_line.product_id, v_line.product_name, v_line.category_name,
            v_line.unit_price, v_line.quantity, v_line.unit_price * v_line.quantity)
    returning id into v_item_id;

    insert into public.sale_item_costs (sale_item_id, unit_cost)
    select v_item_id, pc.cost_price from public.product_costs pc where pc.product_id = v_line.product_id;

    if v_line.track then
      update public.products set stock_quantity = stock_quantity - v_line.quantity
       where id = v_line.product_id
      returning stock_quantity into v_stock_after;
      insert into public.stock_movements (product_id, movement_type, quantity, stock_after, reason, sale_id, user_id)
      values (v_line.product_id, 'sale', -v_line.quantity, v_stock_after, 'Vente ' || v_receipt, v_sale_id, v_uid);
    end if;
  end loop;

  perform public.write_audit_log(
    'sale.amended', 'sales', v_sale_id::text,
    jsonb_build_object(
      'receipt_number', v_receipt,
      'amended_from', v_old.receipt_number,
      'old_total', v_old.total_amount,
      'new_total', v_subtotal - v_discount,
      'payment_method', v_method.code,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'sale_id', v_sale_id, 'receipt_number', v_receipt,
    'total_amount', v_subtotal - v_discount, 'replayed', false
  );
end;
$$;

revoke all on function public.amend_sale(uuid, jsonb, text, text, uuid, numeric) from public, anon;
grant execute on function public.amend_sale(uuid, jsonb, text, text, uuid, numeric) to authenticated;
