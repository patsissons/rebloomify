-- Favourites are of recipes only. A favourite of a catalogue card becomes a
-- favourite of the recipe the card stands for: the stored xBloom recipe, or
-- the first recipe of a coffee made here. A card nobody had stored a recipe
-- for has nothing to point at and is dropped.
INSERT OR IGNORE INTO iteration_favourites (user_id, iteration_id, created_at)
SELECT f.user_id,
  CASE WHEN e.source_id = 'rebloomify'
    THEN (SELECT ri.id FROM iterations ri
          WHERE ri.brewable_id = e.external_id AND ri.parent_id IS NULL)
    ELSE (SELECT si.id FROM iterations si
          WHERE si.catalog_entry_id = e.id ORDER BY si.id LIMIT 1)
  END,
  f.created_at
FROM favourites f
JOIN catalog_entries e ON e.id = f.catalog_entry_id
WHERE CASE WHEN e.source_id = 'rebloomify'
    THEN (SELECT ri.id FROM iterations ri
          WHERE ri.brewable_id = e.external_id AND ri.parent_id IS NULL)
    ELSE (SELECT si.id FROM iterations si
          WHERE si.catalog_entry_id = e.id ORDER BY si.id LIMIT 1)
  END IS NOT NULL;
