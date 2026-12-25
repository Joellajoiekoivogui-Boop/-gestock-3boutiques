-- =============================================================================
-- CHAMBRE AVEC ACCÈS À LA PISCINE (350 000 GNF la nuit), Nabele Plus 2.
-- Deux tarifs de chambre : « Chambre (nuit) » et « Chambre avec accès piscine
-- (nuit) ». Le tarif est choisi à l'arrivée et peut être changé au départ ;
-- la facture du départ utilise ce tarif.
-- AJOUT SEULEMENT (les deux fonctions de séjour sont remplacées par une
-- version qui accepte le tarif). Relançable. À lancer après
-- 20261224002100_chambres_yaourt.sql.
-- =============================================================================

insert into public.categories (name, sort_order) values ('Chambres', 41) on conflict do nothing;

insert into public.products (name, description, price, category_id, shop_id, is_available, track_stock)
select 'Chambre avec accès piscine (nuit)', 'Prix d''une nuit, accès à la piscine compris', 350000, c.id, s.id, true, false
  from public.shops s
  left join public.categories c on lower(btrim(c.name)) = 'chambres'
 where s.id = '00000000-0000-4000-8000-000000000002'
   and not exists (
     select 1 from public.products p
      where p.shop_id = s.id and not p.is_archived and lower(btrim(p.name)) = 'chambre avec accès piscine (nuit)'
   );

-- Tarif du séjour (article de la catégorie Chambres).
alter table public.room_stays add column if not exists product_id uuid references public.products (id) on delete restrict;

-- Article de chambre valide pour la boutique ; sinon le tarif par défaut.
create or replace function public.room_rate(p_shop uuid, p_product uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select p.id
    from public.products p join public.categories c on c.id = p.category_id
   where p.shop_id = p_shop and not p.is_archived and lower(btrim(c.name)) = 'chambres'
   order by (p.id = p_product) desc nulls last, (lower(btrim(p.name)) = 'chambre (nuit)') desc, p.created_at
   limit 1;
$$;
revoke all on function public.room_rate(uuid, uuid) from public;

drop function if exists public.room_check_in(uuid, text, text, integer, text);
create or replace function public.room_check_in(
  p_room uuid, p_guest text, p_phone text default null, p_nights integer default 1, p_note text default null,
  p_product uuid default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_room public.rooms%rowtype;
  v_product uuid;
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
  v_product := public.room_rate(v_room.shop_id, p_product);
  if p_product is not null and v_product is distinct from p_product then
    raise exception 'Tarif de chambre introuvable.' using errcode = 'P0001';
  end if;
  insert into public.room_stays (room_id, guest_name, guest_phone, nights, note, product_id, created_by, created_by_name)
  values (p_room, btrim(p_guest), nullif(btrim(coalesce(p_phone, '')), ''), p_nights,
          nullif(btrim(coalesce(p_note, '')), ''), v_product, v_profile.id, coalesce(nullif(v_profile.full_name, ''), v_profile.email))
  returning id into v_id;
  return v_id;
end;
$$;
grant execute on function public.room_check_in(uuid, text, text, integer, text, uuid) to authenticated;

drop function if exists public.room_check_out(uuid, integer, text);
create or replace function public.room_check_out(p_stay uuid, p_nights integer, p_payment_method text, p_product uuid default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_stay public.room_stays%rowtype;
  v_room public.rooms%rowtype;
  v_want uuid;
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
  v_want := coalesce(p_product, v_stay.product_id);
  v_product := public.room_rate(v_room.shop_id, v_want);
  if v_product is null then
    raise exception 'Article « Chambre (nuit) » introuvable : recréez-le dans Produits (catégorie Chambres).' using errcode = 'P0001';
  end if;
  if p_product is not null and v_product is distinct from p_product then
    raise exception 'Tarif de chambre introuvable.' using errcode = 'P0001';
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
     set status = 'checked_out', checked_out_at = now(), nights_billed = p_nights, product_id = v_product,
         sale_id = (v_sale ->> 'sale_id')::uuid,
         closed_by_name = coalesce(nullif(v_profile.full_name, ''), v_profile.email)
   where id = v_stay.id;
  return v_sale;
end;
$$;
grant execute on function public.room_check_out(uuid, integer, text, uuid) to authenticated;
