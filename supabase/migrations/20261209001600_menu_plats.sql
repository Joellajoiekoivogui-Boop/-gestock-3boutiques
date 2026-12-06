-- =============================================================================
-- Carte des plats fournie par l'administrateur (décembre 2026).
-- AJOUT SEULEMENT : de nouveaux produits (et deux catégories), dans les DEUX
-- boutiques (Nabele Plus 1 et Nabele Plus 2), aux mêmes prix.
-- Aucun produit existant n'est modifié ni supprimé.
-- Relançable sans risque : un plat qui existe déjà (même nom, même boutique,
-- non archivé) n'est pas ajouté une deuxième fois.
-- Noms, prix et photos se changent ensuite dans Produits (administrateur).
-- =============================================================================

insert into public.categories (name, sort_order) values
  ('Poissons et poulets', 5),
  ('Chawarmas', 25)
on conflict do nothing;

with menu (name, description, price, category, sort) as (
  values
    ('Poisson braisé 150 000', 'Avec salade, frites ou attiéké', 150000, 'Poissons et poulets', 1),
    ('Poisson braisé 130 000', 'Avec salade, frites ou attiéké', 130000, 'Poissons et poulets', 2),
    ('Poisson braisé 120 000', 'Avec salade, frites ou attiéké', 120000, 'Poissons et poulets', 3),
    ('Poisson braisé 100 000', 'Avec salade, frites ou attiéké', 100000, 'Poissons et poulets', 4),
    ('Poisson braisé 80 000', 'Avec salade, frites ou attiéké', 80000, 'Poissons et poulets', 5),
    ('Poulet entier', 'Avec salade, frites ou attiéké', 140000, 'Poissons et poulets', 6),
    ('Demi-poulet', 'Avec salade, frites ou attiéké', 70000, 'Poissons et poulets', 7),
    ('Cuisse de poulet', 'Avec salade, frites ou attiéké', 60000, 'Poissons et poulets', 8),
    ('Chawarma poulet', null, 25000, 'Chawarmas', 9),
    ('Chawarma viande', null, 40000, 'Chawarmas', 10),
    ('Soupe', null, 40000, 'Plats africains', 11),
    ('Foufou banane', null, 50000, 'Plats africains', 12),
    ('Spaghetti (pilon)', null, 20000, 'Plats européens', 13)
)
insert into public.products (name, description, price, category_id, shop_id, is_available, track_stock)
select m.name, m.description, m.price, c.id, s.id, true, false
  from menu m
  cross join public.shops s
  left join public.categories c on lower(btrim(c.name)) = lower(btrim(m.category))
 where s.id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')
   and not exists (
     select 1 from public.products p
      where p.shop_id = s.id
        and not p.is_archived
        and lower(btrim(p.name)) = lower(btrim(m.name))
   )
 order by s.id, m.sort;
