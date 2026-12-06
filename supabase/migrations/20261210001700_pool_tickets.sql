-- =============================================================================
-- Tickets de piscine (Nabele Plus 2) : vente À PART, indépendante des ventes
-- du restaurant (elle n'entre pas dans les ventes, les rapports ni la clôture
-- de caisse du restaurant).
-- Deux formules : Journée (50 000 GNF) et Nuitée (70 000 GNF) ; prix modifiables
-- par l'administrateur. Un ticket imprimé par personne.
-- AJOUT SEULEMENT : nouvelles tables et nouvelles fonctions.
-- =============================================================================

-- 1. Prix des formules (fixés par la base, jamais par l'appareil).
create table if not exists public.pool_prices (
  kind text primary key check (kind in ('journee', 'nuitee')),
  label text not null check (char_length(btrim(label)) between 2 and 40),
  price numeric(14, 0) not null check (price > 0 and price <= 100000000),
  updated_at timestamptz not null default now()
);
insert into public.pool_prices (kind, label, price) values
  ('journee', 'Journée', 50000),
  ('nuitee', 'Nuitée', 70000)
on conflict (kind) do nothing;

create trigger pool_prices_audit after insert or update or delete on public.pool_prices
  for each row execute function public.audit_row_change();

alter table public.pool_prices enable row level security;
revoke all on public.pool_prices from anon, authenticated;
grant select, update on public.pool_prices to authenticated;
grant all on public.pool_prices to service_role;
create policy pool_prices_select on public.pool_prices
  for select to authenticated using ((select public.is_active_user()));
create policy pool_prices_admin_update on public.pool_prices
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- 2. Ventes de tickets de piscine.
create table if not exists public.pool_sales (
  id uuid primary key default gen_random_uuid(),
  -- Clé créée par l'appareil : une vente faite hors connexion puis renvoyée
  -- plusieurs fois n'est enregistrée qu'une fois.
  client_key uuid not null unique,
  ticket_number text not null,
  shop_id uuid not null references public.shops (id) on delete restrict,
  business_date date not null,
  kind text not null check (kind in ('journee', 'nuitee')),
  label text not null,
  unit_price numeric(14, 0) not null check (unit_price > 0),
  quantity integer not null check (quantity between 1 and 50),
  total numeric(14, 0) not null check (total > 0),
  payment_method text not null check (payment_method in ('cash', 'orange_money')),
  user_id uuid not null references public.profiles (id) on delete restrict,
  user_name text not null,
  -- Heure de la vente sur l'appareil (différente de created_at si elle a été
  -- faite sans internet).
  sold_at timestamptz not null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by_name text,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 200)
);
create index if not exists pool_sales_day_idx on public.pool_sales (business_date desc, shop_id);
create index if not exists pool_sales_user_idx on public.pool_sales (user_id, business_date desc);

create trigger pool_sales_audit after insert or update or delete on public.pool_sales
  for each row execute function public.audit_row_change();

alter table public.pool_sales enable row level security;
revoke all on public.pool_sales from anon, authenticated;
grant select on public.pool_sales to authenticated;
grant all on public.pool_sales to service_role;

-- La caissière voit ses tickets ; l'administrateur voit tout.
create policy pool_sales_select on public.pool_sales
  for select to authenticated
  using ((select public.is_active_user()) and (user_id = (select auth.uid()) or (select public.is_admin())));

-- Boutique de la piscine : Nabele Plus 2.
create or replace function public.pool_shop_id()
returns uuid
language sql immutable
set search_path = ''
as $$ select '00000000-0000-4000-8000-000000000002'::uuid $$;

create or replace function public.add_pool_sale(
  p_client_key uuid,
  p_kind text,
  p_quantity integer,
  p_payment_method text,
  p_sold_at timestamptz default null
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_price public.pool_prices%rowtype;
  v_existing public.pool_sales%rowtype;
  v_tz text := coalesce((select timezone from public.restaurant_settings where id = 1), 'Africa/Conakry');
  v_sold timestamptz := p_sold_at;
  v_number text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentification requise.' using errcode = '28000';
  end if;
  if p_client_key is null then
    raise exception 'Clé manquante.' using errcode = 'P0001';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'Votre compte est inactif. Contactez l''administrateur.' using errcode = '42501';
  end if;

  -- Déjà reçue (renvoi après une coupure) : on renvoie la vente existante.
  select * into v_existing from public.pool_sales where client_key = p_client_key;
  if found then
    return jsonb_build_object('id', v_existing.id, 'ticket_number', v_existing.ticket_number);
  end if;

  if v_profile.role <> 'admin' and v_profile.shop_id is distinct from public.pool_shop_id() then
    raise exception 'Les tickets de piscine se vendent à Nabele Plus 2.' using errcode = '42501';
  end if;
  select * into v_price from public.pool_prices where kind = p_kind;
  if not found then
    raise exception 'Formule inconnue (Journée ou Nuitée).' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 50 then
    raise exception 'Nombre de personnes invalide (1 à 50).' using errcode = 'P0001';
  end if;
  if p_payment_method not in ('cash', 'orange_money') then
    raise exception 'Moyen de paiement invalide.' using errcode = 'P0001';
  end if;
  -- Heure de l'appareil acceptée si elle est plausible (vente hors connexion
  -- des 7 derniers jours) ; sinon l'heure de réception.
  if v_sold is null or v_sold > now() + interval '10 minutes' or v_sold < now() - interval '7 days' then
    v_sold := now();
  end if;
  v_number := 'PS-' || upper(substr(replace(p_client_key::text, '-', ''), 1, 8));

  insert into public.pool_sales (
    client_key, ticket_number, shop_id, business_date, kind, label, unit_price, quantity, total,
    payment_method, user_id, user_name, sold_at
  ) values (
    p_client_key, v_number, public.pool_shop_id(),
    ((v_sold at time zone v_tz) - public.day_start())::date,
    v_price.kind, v_price.label, v_price.price, p_quantity, v_price.price * p_quantity,
    p_payment_method, v_uid, coalesce(public.current_user_name(), 'Caissier'), v_sold
  )
  on conflict (client_key) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.pool_sales where client_key = p_client_key;
  end if;
  return jsonb_build_object('id', v_id, 'ticket_number', v_number);
end;
$$;

-- Annulation (erreur de saisie) : administrateur seulement, motif obligatoire.
create or replace function public.cancel_pool_sale(p_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then
    raise exception 'Seul l''administrateur peut annuler un ticket de piscine.' using errcode = '42501';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 200 then
    raise exception 'Indiquez le motif de l''annulation (3 à 200 caractères).' using errcode = 'P0001';
  end if;
  update public.pool_sales
     set cancelled_at = now(), cancelled_by_name = coalesce(public.current_user_name(), 'Administrateur'), cancel_reason = v_reason
   where id = p_id and cancelled_at is null;
  if not found then
    raise exception 'Ticket introuvable ou déjà annulé.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.add_pool_sale(uuid, text, integer, text, timestamptz) from public, anon;
grant execute on function public.add_pool_sale(uuid, text, integer, text, timestamptz) to authenticated;
revoke all on function public.cancel_pool_sale(uuid, text) from public, anon;
grant execute on function public.cancel_pool_sale(uuid, text) to authenticated;
grant execute on function public.pool_shop_id() to authenticated;
