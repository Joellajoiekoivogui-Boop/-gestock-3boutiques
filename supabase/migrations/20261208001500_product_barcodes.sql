-- =============================================================================
-- Codes-barres des produits (lecteur de la caisse ou caméra).
-- AJOUT SEULEMENT : une nouvelle table. Rien d'existant n'est modifié.
-- =============================================================================
create table if not exists public.product_barcodes (
  code text not null check (code ~ '^[0-9A-Za-z._-]{3,64}$'),
  product_id uuid not null references public.products (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (shop_id, code)
);
create index if not exists product_barcodes_product_idx on public.product_barcodes (product_id);

create trigger product_barcodes_audit after insert or update or delete on public.product_barcodes
  for each row execute function public.audit_row_change();

-- La boutique du code est toujours celle du produit.
create or replace function public.product_barcode_shop()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  select shop_id into new.shop_id from public.products where id = new.product_id;
  if new.shop_id is null then
    raise exception 'Produit introuvable.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.product_barcode_shop() from public, anon, authenticated;
create trigger product_barcodes_shop before insert or update on public.product_barcodes
  for each row execute function public.product_barcode_shop();

alter table public.product_barcodes enable row level security;
revoke all on public.product_barcodes from anon, authenticated;
grant select, insert, delete on public.product_barcodes to authenticated;
grant all on public.product_barcodes to service_role;

create policy product_barcodes_select on public.product_barcodes
  for select to authenticated
  using ((select public.is_active_user()) and (select public.can_see_shop(shop_id)));
create policy product_barcodes_admin_insert on public.product_barcodes
  for insert to authenticated with check ((select public.is_admin()));
create policy product_barcodes_admin_delete on public.product_barcodes
  for delete to authenticated using ((select public.is_admin()));
