-- =============================================================================
-- Clôture de caisse, achats urgents, écrans par caissier.
-- AJOUT SEULEMENT : nouvelles tables, une nouvelle colonne sur la table des
-- achats à effectuer (créée par la migration précédente) et de nouvelles
-- fonctions. Aucune table, colonne ou fonction plus ancienne n'est modifiée.
-- À lancer APRÈS 20261206001300_purchase_requests_offline.sql.
-- =============================================================================

-- 1. CLÔTURE DE CAISSE ---------------------------------------------------------
-- En fin de journée, la caissière compte son tiroir. Les montants attendus
-- (espèces encaissées, dépenses) sont calculés ici, par la base, jamais par
-- l'appareil : seuls le fond de caisse et le montant compté viennent d'elle.
create table if not exists public.cash_closings (
  id uuid primary key default gen_random_uuid(),
  client_key uuid not null unique,
  shop_id uuid not null references public.shops (id) on delete restrict,
  business_date date not null,
  user_id uuid not null references public.profiles (id) on delete restrict,
  user_name text not null,
  opening_float numeric(14, 0) not null check (opening_float >= 0),
  cash_sales numeric(14, 0) not null,
  credit_settled_cash numeric(14, 0) not null,
  expenses numeric(14, 0) not null,
  expected numeric(14, 0) not null,
  counted numeric(14, 0) not null check (counted >= 0),
  difference numeric(14, 0) not null,
  note text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists cash_closings_day_idx on public.cash_closings (business_date desc, shop_id);

create trigger cash_closings_audit after insert or update or delete on public.cash_closings
  for each row execute function public.audit_row_change();
create trigger cash_closings_no_update before update on public.cash_closings
  for each row execute function public.prevent_modification();

alter table public.cash_closings enable row level security;
revoke all on public.cash_closings from anon, authenticated;
grant select on public.cash_closings to authenticated;
grant all on public.cash_closings to service_role;

create policy cash_closings_select on public.cash_closings
  for select to authenticated
  using (
    (select public.is_active_user())
    and (user_id = (select auth.uid()) or (select public.is_admin()))
  );

-- Montants attendus de la journée en cours pour l'utilisateur connecté.
create or replace function public.cash_closing_preview()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text := coalesce((select timezone from public.restaurant_settings where id = 1), 'Africa/Conakry');
  v_day date := public.current_business_day();
  v_from timestamptz;
  v_to timestamptz;
  v_cash numeric;
  v_settled numeric;
  v_exp numeric;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Authentification requise.' using errcode = '28000';
  end if;
  v_from := (v_day + public.day_start()) at time zone v_tz;
  v_to := (v_day + 1 + public.day_start()) at time zone v_tz;

  select coalesce(sum(total_amount - refunded_amount), 0) into v_cash
    from public.sales
   where cashier_id = v_uid and payment_method = 'cash' and sale_status <> 'cancelled'
     and created_at >= v_from and created_at < v_to;
  -- Anciens crédits réglés en espèces aujourd'hui par cette caissière.
  select coalesce(sum(total_amount - refunded_amount), 0) into v_settled
    from public.sales
   where settled_by = v_uid and settled_payment_method = 'cash' and sale_status <> 'cancelled'
     and paid_at >= v_from and paid_at < v_to;
  select coalesce(sum(amount), 0) into v_exp
    from public.expenses
   where created_by = v_uid and business_date = v_day;

  return jsonb_build_object(
    'business_date', v_day,
    'cash_sales', v_cash,
    'credit_settled_cash', v_settled,
    'expenses', v_exp,
    'expected_without_float', v_cash + v_settled - v_exp
  );
end;
$$;

create or replace function public.add_cash_closing(
  p_client_key uuid,
  p_opening_float numeric,
  p_counted numeric,
  p_note text default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_prev jsonb;
  v_expected numeric;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentification requise.' using errcode = '28000';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'Votre compte est inactif. Contactez l''administrateur.' using errcode = '42501';
  end if;
  select id into v_id from public.cash_closings where client_key = p_client_key;
  if v_id is not null then
    return v_id;
  end if;
  if v_profile.shop_id is null then
    raise exception 'Votre compte n''est rattaché à aucune boutique.' using errcode = 'P0001';
  end if;
  if p_opening_float is null or p_opening_float < 0 or p_opening_float <> trunc(p_opening_float) or p_opening_float > 1000000000 then
    raise exception 'Fond de caisse invalide.' using errcode = 'P0001';
  end if;
  if p_counted is null or p_counted < 0 or p_counted <> trunc(p_counted) or p_counted > 10000000000 then
    raise exception 'Montant compté invalide.' using errcode = 'P0001';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Remarque trop longue (300 caractères au plus).' using errcode = 'P0001';
  end if;

  v_prev := public.cash_closing_preview();
  v_expected := p_opening_float + (v_prev ->> 'expected_without_float')::numeric;

  insert into public.cash_closings (
    client_key, shop_id, business_date, user_id, user_name, opening_float,
    cash_sales, credit_settled_cash, expenses, expected, counted, difference, note
  ) values (
    p_client_key, v_profile.shop_id, (v_prev ->> 'business_date')::date, v_uid,
    coalesce(public.current_user_name(), 'Caissier'), p_opening_float,
    (v_prev ->> 'cash_sales')::numeric, (v_prev ->> 'credit_settled_cash')::numeric,
    (v_prev ->> 'expenses')::numeric, v_expected, p_counted, p_counted - v_expected, v_note
  )
  on conflict (client_key) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.cash_closings where client_key = p_client_key;
  end if;
  return v_id;
end;
$$;

revoke all on function public.cash_closing_preview() from public, anon;
grant execute on function public.cash_closing_preview() to authenticated;
revoke all on function public.add_cash_closing(uuid, numeric, numeric, text) from public, anon;
grant execute on function public.add_cash_closing(uuid, numeric, numeric, text) to authenticated;

-- 2. ACHATS URGENTS ------------------------------------------------------------
alter table public.purchase_requests add column if not exists urgent boolean not null default false;
create index if not exists purchase_requests_urgent_idx on public.purchase_requests (status, urgent) where urgent;

-- Même fonction que add_purchase_request, avec la case « urgent ».
create or replace function public.add_purchase_request_v2(
  p_client_key uuid,
  p_label text,
  p_quantity text default null,
  p_note text default null,
  p_urgent boolean default false
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := public.add_purchase_request(p_client_key, p_label, p_quantity, p_note, null);
  if coalesce(p_urgent, false) then
    update public.purchase_requests set urgent = true where id = v_id and not urgent;
  end if;
  return v_id;
end;
$$;

revoke all on function public.add_purchase_request_v2(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.add_purchase_request_v2(uuid, text, text, text, boolean) to authenticated;

-- 3. ÉCRANS PAR CAISSIER -------------------------------------------------------
-- L'administrateur choisit ce que voit chaque caissier en plus de la caisse.
-- Sans ligne pour un caissier : tous les écrans du caissier sont visibles.
create table if not exists public.cashier_screens (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  screens text[] not null default '{journee,depenses,achats,cloture}'
    check (screens <@ array['journee', 'depenses', 'achats', 'cloture']::text[]),
  updated_at timestamptz not null default now()
);

create trigger cashier_screens_audit after insert or update or delete on public.cashier_screens
  for each row execute function public.audit_row_change();

alter table public.cashier_screens enable row level security;
revoke all on public.cashier_screens from anon, authenticated;
grant select, insert, update, delete on public.cashier_screens to authenticated;
grant all on public.cashier_screens to service_role;

create policy cashier_screens_select on public.cashier_screens
  for select to authenticated
  using ((select public.is_active_user()) and (user_id = (select auth.uid()) or (select public.is_admin())));
create policy cashier_screens_admin_insert on public.cashier_screens
  for insert to authenticated with check ((select public.is_admin()));
create policy cashier_screens_admin_update on public.cashier_screens
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy cashier_screens_admin_delete on public.cashier_screens
  for delete to authenticated using ((select public.is_admin()));
