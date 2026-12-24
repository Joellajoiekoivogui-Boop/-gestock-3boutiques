-- =============================================================================
-- 1. YAOURT (20 000 GNF) dans « Lait et jus », dans les deux boutiques.
-- 2. GESTION DES CHAMBRES (Nabele Plus 2) :
--    - chambres (créées, renommées, désactivées par l'administrateur) ;
--    - séjours : arrivée (client, téléphone, nuits prévues), départ ;
--    - au départ, la facture « N × Chambre (nuit) » est enregistrée comme une
--      vente normale (create_sale) : reçu, rapports, clôture de caisse, crédit.
--    Prix de la nuit = prix de l'article « Chambre (nuit) » (250 000 GNF au
--    départ), modifiable dans Produits.
-- AJOUT SEULEMENT : rien d'existant n'est modifié ni supprimé. Relançable.
-- =============================================================================

-- 1. Articles -----------------------------------------------------------------
insert into public.categories (name, sort_order) values ('Lait et jus', 33), ('Chambres', 41)
on conflict do nothing;

with items (name, description, price, category, shop) as (
  values
    ('Yaourt', null, 20000, 'Lait et jus', '00000000-0000-4000-8000-000000000001'),
    ('Yaourt', null, 20000, 'Lait et jus', '00000000-0000-4000-8000-000000000002'),
    ('Chambre (nuit)', 'Prix d''une nuit', 250000, 'Chambres', '00000000-0000-4000-8000-000000000002')
)
insert into public.products (name, description, price, category_id, shop_id, is_available, track_stock)
select i.name, i.description, i.price, c.id, s.id, true, false
  from items i
  join public.shops s on s.id = i.shop::uuid
  left join public.categories c on lower(btrim(c.name)) = lower(i.category)
 where not exists (
   select 1 from public.products p
    where p.shop_id = s.id and not p.is_archived and lower(btrim(p.name)) = lower(i.name)
 );

-- 2. Chambres -----------------------------------------------------------------
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.shops (id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists rooms_name_unique on public.rooms (shop_id, lower(btrim(name))) where is_active;

create table if not exists public.room_stays (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete restrict,
  guest_name text not null check (char_length(btrim(guest_name)) between 2 and 80),
  guest_phone text check (guest_phone is null or char_length(guest_phone) <= 30),
  nights integer not null check (nights between 1 and 365),
  note text check (note is null or char_length(note) <= 200),
  status text not null default 'occupied' check (status in ('occupied', 'checked_out', 'cancelled')),
  check_in_at timestamptz not null default now(),
  checked_out_at timestamptz,
  nights_billed integer check (nights_billed is null or nights_billed between 1 and 365),
  sale_id uuid references public.sales (id) on delete restrict,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_by_name text not null,
  closed_by_name text,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 200)
);
-- Une seule personne (séjour en cours) par chambre.
create unique index if not exists room_stays_one_open on public.room_stays (room_id) where status = 'occupied';
create index if not exists room_stays_room_idx on public.room_stays (room_id, check_in_at desc);

drop trigger if exists rooms_audit on public.rooms;
create trigger rooms_audit after insert or update or delete on public.rooms
  for each row execute function public.audit_row_change();
drop trigger if exists room_stays_audit on public.room_stays;
create trigger room_stays_audit after insert or update or delete on public.room_stays
  for each row execute function public.audit_row_change();

alter table public.rooms enable row level security;
alter table public.room_stays enable row level security;
revoke all on public.rooms, public.room_stays from anon, authenticated;
grant select, insert, update on public.rooms to authenticated;
grant select on public.room_stays to authenticated;
grant all on public.rooms, public.room_stays to service_role;

-- Accès : l'administrateur et le personnel de la boutique des chambres.
create or replace function public.can_use_rooms()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.is_active
       and (p.role = 'admin' or p.shop_id = '00000000-0000-4000-8000-000000000002'::uuid)
  )
$$;
grant execute on function public.can_use_rooms() to authenticated;

drop policy if exists rooms_select on public.rooms;
create policy rooms_select on public.rooms for select to authenticated using ((select public.can_use_rooms()));
drop policy if exists rooms_admin_insert on public.rooms;
create policy rooms_admin_insert on public.rooms for insert to authenticated with check ((select public.is_admin()));
drop policy if exists rooms_admin_update on public.rooms;
create policy rooms_admin_update on public.rooms for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists room_stays_select on public.room_stays;
create policy room_stays_select on public.room_stays for select to authenticated using ((select public.can_use_rooms()));

-- Arrivée d'un client.
create or replace function public.room_check_in(
  p_room uuid, p_guest text, p_phone text default null, p_nights integer default 1, p_note text default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_room public.rooms%rowtype;
  v_id uuid;
begin
  if not public.can_use_rooms() then
    raise exception 'Accès réservé à l''administrateur et à Nabele Plus 2.' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles where id = auth.uid();
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not v_room.is_active then
    raise exception 'Chambre introuvable.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.room_stays where room_id = p_room and status = 'occupied') then
    raise exception 'La chambre « % » est déjà occupée.', v_room.name using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_guest, ''))) < 2 then
    raise exception 'Indiquez le nom du client.' using errcode = 'P0001';
  end if;
  if p_nights is null or p_nights < 1 or p_nights > 365 then
    raise exception 'Nombre de nuits invalide (1 à 365).' using errcode = 'P0001';
  end if;
  insert into public.room_stays (room_id, guest_name, guest_phone, nights, note, created_by, created_by_name)
  values (p_room, btrim(p_guest), nullif(btrim(coalesce(p_phone, '')), ''), p_nights,
          nullif(btrim(coalesce(p_note, '')), ''), v_profile.id, coalesce(nullif(v_profile.full_name, ''), v_profile.email))
  returning id into v_id;
  return v_id;
end;
$$;
grant execute on function public.room_check_in(uuid, text, text, integer, text) to authenticated;

-- Départ : la facture « nuits × Chambre (nuit) » est enregistrée (create_sale),
-- puis le séjour est clos. Relancé après une coupure : même facture, pas de doublon.
create or replace function public.room_check_out(p_stay uuid, p_nights integer, p_payment_method text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_stay public.room_stays%rowtype;
  v_room public.rooms%rowtype;
  v_product uuid;
  v_sale jsonb;
begin
  if not public.can_use_rooms() then
    raise exception 'Accès réservé à l''administrateur et à Nabele Plus 2.' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles where id = auth.uid();
  select * into v_stay from public.room_stays where id = p_stay for update;
  if not found then
    raise exception 'Séjour introuvable.' using errcode = 'P0002';
  end if;
  if v_stay.status = 'checked_out' and v_stay.sale_id is not null then
    return jsonb_build_object('sale_id', v_stay.sale_id, 'replayed', true);
  end if;
  if v_stay.status <> 'occupied' then
    raise exception 'Ce séjour est déjà clos.' using errcode = 'P0001';
  end if;
  if p_nights is null or p_nights < 1 or p_nights > 365 then
    raise exception 'Nombre de nuits invalide (1 à 365).' using errcode = 'P0001';
  end if;
  select * into v_room from public.rooms where id = v_stay.room_id;
  select p.id into v_product
    from public.products p join public.categories c on c.id = p.category_id
   where p.shop_id = v_room.shop_id and not p.is_archived and lower(btrim(c.name)) = 'chambres'
   order by (lower(btrim(p.name)) = 'chambre (nuit)') desc, p.created_at
   limit 1;
  if v_product is null then
    raise exception 'Article « Chambre (nuit) » introuvable : recréez-le dans Produits (catégorie Chambres).' using errcode = 'P0001';
  end if;

  v_sale := public.create_sale(
    jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', p_nights)),
    p_payment_method,
    md5('room-stay:' || v_stay.id::text)::uuid,
    0,
    'Chambre ' || v_room.name || ' — ' || v_stay.guest_name,
    case when p_payment_method = 'credit' then v_stay.guest_name end,
    case when p_payment_method = 'credit' then v_stay.guest_phone end,
    null,
    case when v_profile.role = 'admin' then v_room.shop_id end
  );

  update public.room_stays
     set status = 'checked_out', checked_out_at = now(), nights_billed = p_nights,
         sale_id = (v_sale ->> 'sale_id')::uuid,
         closed_by_name = coalesce(nullif(v_profile.full_name, ''), v_profile.email)
   where id = v_stay.id;
  return v_sale;
end;
$$;
grant execute on function public.room_check_out(uuid, integer, text) to authenticated;

-- Administrateur : annuler une arrivée saisie par erreur (motif obligatoire).
create or replace function public.room_cancel_stay(p_stay uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Réservé à l''administrateur.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Indiquez le motif (3 caractères minimum).' using errcode = 'P0001';
  end if;
  select * into v_profile from public.profiles where id = auth.uid();
  update public.room_stays
     set status = 'cancelled', checked_out_at = now(), cancel_reason = btrim(p_reason),
         closed_by_name = coalesce(nullif(v_profile.full_name, ''), v_profile.email)
   where id = p_stay and status = 'occupied';
  if not found then
    raise exception 'Séjour introuvable ou déjà clos.' using errcode = 'P0002';
  end if;
end;
$$;
grant execute on function public.room_cancel_stay(uuid, text) to authenticated;
