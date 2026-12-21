-- =============================================================================
-- Entrées PISCINE vendables sur le même reçu que le reste (Nabele Plus 2) :
--   « Piscine journée » 50 000 GNF et « Piscine nuit » 70 000 GNF.
-- Le nombre d'entrées se tape à la caisse (ex. 15 × Piscine journée), ou
-- s'ajoute en modifiant une vente / en complétant un reçu importé.
-- AJOUT SEULEMENT, relançable sans risque (rien n'est ajouté deux fois).
-- Les tickets piscine (page Piscine) ne changent pas.
-- =============================================================================

insert into public.categories (name, sort_order) values ('Piscine', 40)
on conflict do nothing;

with entrees (name, description, price, sort) as (
  values
    ('Piscine journée', 'Entrée de 12h à 18h', 50000, 1),
    ('Piscine nuit', 'Entrée de 20h à minuit', 70000, 2)
)
insert into public.products (name, description, price, category_id, shop_id, is_available, track_stock)
select e.name, e.description, e.price, c.id, '00000000-0000-4000-8000-000000000002'::uuid, true, false
  from entrees e
  left join public.categories c on lower(btrim(c.name)) = 'piscine'
 where exists (select 1 from public.shops s where s.id = '00000000-0000-4000-8000-000000000002')
   and not exists (
     select 1 from public.products p
      where p.shop_id = '00000000-0000-4000-8000-000000000002'
        and not p.is_archived
        and lower(btrim(p.name)) = lower(btrim(e.name))
   )
 order by e.sort;
