-- =============================================================================
-- Entrées PISCINE vendables sur la même facture que le reste :
--   « Piscine journée » 50 000 GNF et « Piscine nuit » 70 000 GNF,
-- dans les DEUX boutiques (Nabele Plus 1 et Nabele Plus 2), pour pouvoir les
-- ajouter sur n'importe quelle facture, aussi en modifiant une vente.
-- Le nombre d'entrées se tape (ex. 15 × Piscine journée).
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
select e.name, e.description, e.price, c.id, s.id, true, false
  from entrees e
  cross join public.shops s
  left join public.categories c on lower(btrim(c.name)) = 'piscine'
 where s.id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')
   and not exists (
     select 1 from public.products p
      where p.shop_id = s.id
        and not p.is_archived
        and lower(btrim(p.name)) = lower(btrim(e.name))
   )
 order by s.id, e.sort;
