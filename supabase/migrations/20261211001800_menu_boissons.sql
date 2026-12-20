-- =============================================================================
-- Carte des BOISSONS du restaurant (menu MassaGui et Fils, décembre 2026).
-- AJOUT SEULEMENT : 4 catégories et 66 boissons, dans les DEUX boutiques
-- (Nabele Plus 1 et Nabele Plus 2), aux mêmes prix (GNF).
-- Aucun produit existant n'est modifié ni supprimé.
-- Relançable sans risque : une boisson qui existe déjà (même nom, même
-- boutique, non archivée) n'est pas ajoutée une deuxième fois.
-- Stock non suivi au départ : l'administrateur l'active et saisit les
-- quantités dans Stocks. Noms, prix et photos se changent dans Produits.
-- =============================================================================

insert into public.categories (name, sort_order) values
  ('Boissons en bouteilles', 31),
  ('Boissons en boîtes', 32),
  ('Lait et jus', 33),
  ('Liqueurs', 34)
on conflict do nothing;

with menu (name, price, category, sort) as (
  values
    ('Guiness bouteille', 15000, 'Boissons en bouteilles', 1),
    ('Guilux bouteille', 10000, 'Boissons en bouteilles', 2),
    ('33 Export bouteille', 10000, 'Boissons en bouteilles', 3),
    ('Beaufort bouteille', 10000, 'Boissons en bouteilles', 4),
    ('Dopel bouteille', 10000, 'Boissons en bouteilles', 5),
    ('Heineken', 30000, 'Boissons en bouteilles', 6),
    ('Desperados', 25000, 'Boissons en bouteilles', 7),
    ('Breezer', 25000, 'Boissons en bouteilles', 8),
    ('1664', 15000, 'Boissons en bouteilles', 9),
    ('Guiness boîte', 20000, 'Boissons en boîtes', 10),
    ('Guilux boîte', 10000, 'Boissons en boîtes', 11),
    ('33 Export boîte', 15000, 'Boissons en boîtes', 12),
    ('Beaufort boîte', 15000, 'Boissons en boîtes', 13),
    ('Dopel boîte', 15000, 'Boissons en boîtes', 14),
    ('Gine tonic', 10000, 'Boissons en boîtes', 15),
    ('Sangria', 20000, 'Boissons en boîtes', 16),
    ('Vody', 20000, 'Boissons en boîtes', 17),
    ('Faxe blanc', 15000, 'Boissons en boîtes', 18),
    ('Faxe noire', 20000, 'Boissons en boîtes', 19),
    ('Red Bull', 25000, 'Boissons en boîtes', 20),
    ('Exo', 20000, 'Boissons en boîtes', 21),
    ('Kumpel', 20000, 'Boissons en boîtes', 22),
    ('Recharge', 20000, 'Boissons en boîtes', 23),
    ('Château de France', 20000, 'Boissons en boîtes', 24),
    ('XXL boîte', 15000, 'Lait et jus', 25),
    ('Coca Fanta', 15000, 'Lait et jus', 26),
    ('Eau bidon petit', 5000, 'Lait et jus', 27),
    ('Lait Mana carton', 50000, 'Lait et jus', 28),
    ('Incolac', 20000, 'Lait et jus', 29),
    ('Olive', 30000, 'Lait et jus', 30),
    ('Jus de fruits', 15000, 'Lait et jus', 31),
    ('Jus en carton', 50000, 'Lait et jus', 32),
    ('Vamdam', 10000, 'Lait et jus', 33),
    ('Play', 10000, 'Lait et jus', 34),
    ('Chenet simple', 150000, 'Liqueurs', 35),
    ('Chenet mouchant', 200000, 'Liqueurs', 36),
    ('Champony', 100000, 'Liqueurs', 37),
    ('Aristo / Moy Royal, Black', 100000, 'Liqueurs', 38),
    ('Royal et Aristo Lemon', 20000, 'Liqueurs', 39),
    ('Absolute Vodka petit', 400000, 'Liqueurs', 40),
    ('Absolute Vodka', 250000, 'Liqueurs', 41),
    ('Baileys', 300000, 'Liqueurs', 42),
    ('Gordon grand', 170000, 'Liqueurs', 43),
    ('Gordon petit', 65000, 'Liqueurs', 44),
    ('Tio de la Bota et Serviola', 70000, 'Liqueurs', 45),
    ('Jack Daniel grand', 400000, 'Liqueurs', 46),
    ('Jack Daniel moyen', 250000, 'Liqueurs', 47),
    ('Jack Daniel petit', 100000, 'Liqueurs', 48),
    ('Label 5 grand', 150000, 'Liqueurs', 49),
    ('Sambouca', 100000, 'Liqueurs', 50),
    ('Royal / Aristo moyen', 160000, 'Liqueurs', 51),
    ('Aristocrate moyen', 100000, 'Liqueurs', 52),
    ('Vodka Absolute petit', 100000, 'Liqueurs', 53),
    ('Red moyen', 200000, 'Liqueurs', 54),
    ('Curaçao', 200000, 'Liqueurs', 55),
    ('JB', 100000, 'Liqueurs', 56),
    ('Vin rouge', 250000, 'Liqueurs', 57),
    ('Freixenet', 150000, 'Liqueurs', 58),
    ('Cabernet', 150000, 'Liqueurs', 59),
    ('Vecchio', 150000, 'Liqueurs', 60),
    ('Chenet French XO', 170000, 'Liqueurs', 61),
    ('Very Spécial Le Cuvier', 170000, 'Liqueurs', 62),
    ('Piccini Chianti', 200000, 'Liqueurs', 63),
    ('Brut d’argent Ice', 170000, 'Liqueurs', 64),
    ('Absolute Vodka grand', 300000, 'Liqueurs', 65),
    ('Chenet grand', 400000, 'Liqueurs', 66)
)
insert into public.products (name, description, price, category_id, shop_id, is_available, track_stock)
select m.name, null, m.price, c.id, s.id, true, false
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
