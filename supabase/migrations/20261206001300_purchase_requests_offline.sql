-- =============================================================================
-- Achats à effectuer + synchronisation de la caisse hors connexion.
-- AJOUT SEULEMENT : deux nouvelles tables et trois nouvelles fonctions.
-- Aucune table, colonne ou fonction existante n'est modifiée.
-- =============================================================================

-- 1. Liste des achats à effectuer, par boutique : la caissière note ce qui
--    manque, l'administrateur (ou la boutique) coche quand c'est acheté.
create table if not exists public.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  -- Clé créée par l'appareil : un achat noté hors connexion puis renvoyé
  -- plusieurs fois n'est enregistré qu'une fois.
  client_key uuid not null unique,
  shop_id uuid not null references public.shops (id) on delete restrict,
  label text not null check (char_length(btrim(label)) between 2 and 120),
  quantity text check (quantity is null or char_length(quantity) <= 40),
  note text check (note is null or char_length(note) <= 200),
  status text not null default 'pending' check (status in ('pending', 'bought', 'cancelled')),
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_by_name text not null,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by_name text
);
create index if not exists purchase_requests_shop_idx on public.purchase_requests (shop_id, status, created_at desc);

create trigger purchase_requests_audit after insert or update or delete on public.purchase_requests
  for each row execute function public.audit_row_change();

alter table public.purchase_requests enable row level security;
revoke all on public.purchase_requests from anon, authenticated;
grant select on public.purchase_requests to authenticated;
grant all on public.purchase_requests to service_role;

-- Chacun voit la liste de sa boutique ; l'administrateur voit tout.
create policy purchase_requests_select on public.purchase_requests
  for select to authenticated
  using ((select public.is_active_user()) and (select public.can_see_shop(shop_id)));

create or replace function public.add_purchase_request(
  p_client_key uuid,
  p_label text,
  p_quantity text default null,
  p_note text default null,
  p_shop_id uuid default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_shop uuid;
  v_label text := btrim(coalesce(p_label, ''));
  v_qty text := nullif(btrim(coalesce(p_quantity, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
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

  -- Déjà reçu (renvoi après une coupure) : on renvoie l'achat existant.
  select id into v_id from public.purchase_requests where client_key = p_client_key;
  if v_id is not null then
    return v_id;
  end if;

  if v_profile.role = 'admin' then
    v_shop := coalesce(p_shop_id, v_profile.shop_id);
  else
    if p_shop_id is not null and p_shop_id is distinct from v_profile.shop_id then
      raise exception 'Vous ne pouvez noter un achat que pour votre boutique.' using errcode = '42501';
    end if;
    v_shop := v_profile.shop_id;
  end if;
  if v_shop is null or not exists (select 1 from public.shops where id = v_shop) then
    raise exception 'Choisissez la boutique de l''achat.' using errcode = 'P0001';
  end if;
  if char_length(v_label) < 2 or char_length(v_label) > 120 then
    raise exception 'Indiquez ce qu''il faut acheter (2 à 120 caractères).' using errcode = 'P0001';
  end if;
  if v_qty is not null and char_length(v_qty) > 40 then
    raise exception 'Quantité trop longue (40 caractères au plus).' using errcode = 'P0001';
  end if;
  if v_note is not null and char_length(v_note) > 200 then
    raise exception 'Remarque trop longue (200 caractères au plus).' using errcode = 'P0001';
  end if;

  insert into public.purchase_requests (client_key, shop_id, label, quantity, note, created_by, created_by_name)
  values (p_client_key, v_shop, v_label, v_qty, v_note, v_uid, coalesce(public.current_user_name(), 'Caissier'))
  on conflict (client_key) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.purchase_requests where client_key = p_client_key;
  end if;
  return v_id;
end;
$$;

-- Cocher « acheté », « annulé » ou remettre « à acheter ».
create or replace function public.set_purchase_request_status(p_id uuid, p_status text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.purchase_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentification requise.' using errcode = '28000';
  end if;
  if not public.is_active_user() then
    raise exception 'Votre compte est inactif. Contactez l''administrateur.' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'bought', 'cancelled') then
    raise exception 'Statut invalide.' using errcode = 'P0001';
  end if;
  select * into v_req from public.purchase_requests where id = p_id for update;
  if not found or not public.can_see_shop(v_req.shop_id) then
    raise exception 'Achat introuvable.' using errcode = 'P0002';
  end if;
  update public.purchase_requests
     set status = p_status,
         done_at = case when p_status = 'pending' then null else now() end,
         done_by_name = case when p_status = 'pending' then null else coalesce(public.current_user_name(), 'Utilisateur') end
   where id = p_id;
end;
$$;

revoke all on function public.add_purchase_request(uuid, text, text, text, uuid) from public, anon;
grant execute on function public.add_purchase_request(uuid, text, text, text, uuid) to authenticated;
revoke all on function public.set_purchase_request_status(uuid, text) from public, anon;
grant execute on function public.set_purchase_request_status(uuid, text) to authenticated;

-- 2. Dépenses notées hors connexion : la clé de l'appareil évite qu'une
--    dépense renvoyée deux fois (réponse perdue) soit comptée deux fois.
create table if not exists public.offline_expense_keys (
  client_key uuid primary key,
  expense_id uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
alter table public.offline_expense_keys enable row level security;
revoke all on public.offline_expense_keys from anon, authenticated;
grant all on public.offline_expense_keys to service_role;

create or replace function public.add_expense_once(p_client_key uuid, p_label text, p_amount numeric)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise.' using errcode = '28000';
  end if;
  if p_client_key is null then
    raise exception 'Clé manquante.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_client_key::text, 0));
  select expense_id into v_id from public.offline_expense_keys where client_key = p_client_key;
  if v_id is not null then
    return v_id;
  end if;
  -- Mêmes contrôles qu'une dépense normale (boutique du caissier, jour en cours).
  v_id := public.add_expense(p_label, p_amount, null, null);
  insert into public.offline_expense_keys (client_key, expense_id, created_by) values (p_client_key, v_id, auth.uid());
  return v_id;
end;
$$;

revoke all on function public.add_expense_once(uuid, text, numeric) from public, anon;
grant execute on function public.add_expense_once(uuid, text, numeric) to authenticated;
