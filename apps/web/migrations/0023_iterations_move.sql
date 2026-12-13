-- Recipes used to be "branches", each a line of iterations. Now every
-- iteration is a recipe in its own right, belonging to a brewable and
-- based on one other iteration of it. This moves what the branches held
-- onto the brewables and iterations. The old table goes in the next
-- migration.

-- A recipe with no coffee gets a brewable of its own, named after the
-- recipe. Its key is made unique so it never merges with another by name.
INSERT INTO `brewables` (`id`, `name`, `name_key`, `roaster`, `roaster_key`,
  `roaster_region`, `origin`, `process`, `varietal`, `roast`, `kind`,
  `created_by`, `created_at`, `updated_at`)
SELECT b.`id`,
  coalesce(nullif(trim(json_extract(b.`coffee`, '$.name')), ''), b.`title`),
  'recipe ' || lower(b.`id`),
  json_extract(b.`coffee`, '$.roaster'), '',
  json_extract(b.`coffee`, '$.roasterRegion'),
  json_extract(b.`coffee`, '$.origin'),
  json_extract(b.`coffee`, '$.process'),
  json_extract(b.`coffee`, '$.varietal'),
  json_extract(b.`coffee`, '$.roast'),
  CASE WHEN (SELECT json_extract(i.`recipe`, '$.cupType') FROM `iterations` i
             WHERE i.`branch_id` = b.`id` ORDER BY i.`id` LIMIT 1) = 'tea'
       THEN 'tea' ELSE 'coffee' END,
  b.`owner_id`, b.`created_at`, b.`updated_at`
FROM `branches` b WHERE b.`brewable_id` IS NULL;
--> statement-breakpoint
UPDATE `branches` SET `brewable_id` = `id` WHERE `brewable_id` IS NULL;
--> statement-breakpoint

-- What the branch held about the coffee belongs to the brewable.
UPDATE `brewables` SET
  `photo_key` = (SELECT b.`photo_key` FROM `branches` b
    WHERE b.`brewable_id` = `brewables`.`id` AND b.`photo_key` IS NOT NULL
    ORDER BY b.`id` LIMIT 1),
  `flavor` = (SELECT json_extract(b.`coffee`, '$.flavor') FROM `branches` b
    WHERE b.`brewable_id` = `brewables`.`id`
      AND json_extract(b.`coffee`, '$.flavor') IS NOT NULL
    ORDER BY b.`id` LIMIT 1);
--> statement-breakpoint

-- Every iteration takes its branch's brewable and name.
UPDATE `iterations` SET
  `brewable_id` = (SELECT b.`brewable_id` FROM `branches` b
    WHERE b.`id` = `iterations`.`branch_id`),
  `name` = (SELECT b.`title` FROM `branches` b
    WHERE b.`id` = `iterations`.`branch_id`),
  `updated_at` = `created_at`;
--> statement-breakpoint

-- The first iteration of each branch takes where the branch came from,
-- and the branch's description when it has no notes of its own.
UPDATE `iterations` SET
  `catalog_entry_id` = (SELECT b.`catalog_entry_id` FROM `branches` b
    WHERE b.`id` = `iterations`.`branch_id`),
  `source_recipe_id` = (SELECT b.`source_recipe_id` FROM `branches` b
    WHERE b.`id` = `iterations`.`branch_id`),
  `source_url` = (SELECT b.`source_url` FROM `branches` b
    WHERE b.`id` = `iterations`.`branch_id`),
  `message` = CASE WHEN `message` = ''
    THEN (SELECT b.`description` FROM `branches` b
      WHERE b.`id` = `iterations`.`branch_id`)
    ELSE `message` END
WHERE `id` = (SELECT min(o.`id`) FROM `iterations` o
  WHERE o.`branch_id` = `iterations`.`branch_id`);
--> statement-breakpoint

-- One root per brewable: its earliest iteration. Any other iteration with
-- no base, or a base in another brewable, is based on that root.
UPDATE `iterations` SET `parent_id` = (SELECT min(r.`id`) FROM `iterations` r
    WHERE r.`brewable_id` = `iterations`.`brewable_id`)
WHERE `parent_id` IS NULL OR NOT EXISTS (SELECT 1 FROM `iterations` p
    WHERE p.`id` = `iterations`.`parent_id`
      AND p.`brewable_id` = `iterations`.`brewable_id`);
--> statement-breakpoint
UPDATE `iterations` SET `parent_id` = NULL
WHERE `id` = (SELECT min(r.`id`) FROM `iterations` r
    WHERE r.`brewable_id` = `iterations`.`brewable_id`);
--> statement-breakpoint

-- A brewable whose root came from xBloom keeps xBloom's details.
UPDATE `brewables` SET `imported` = 1 WHERE EXISTS (SELECT 1 FROM `iterations` i
  WHERE i.`brewable_id` = `brewables`.`id` AND i.`parent_id` IS NULL
    AND i.`source_recipe_id` IS NOT NULL);
--> statement-breakpoint

UPDATE `brews` SET `brewable_id` = (SELECT i.`brewable_id` FROM `iterations` i
  WHERE i.`id` = `brews`.`iteration_id`);
--> statement-breakpoint

-- Old recipe pages lead to the latest iteration the branch had.
INSERT INTO `branch_redirects` (`branch_id`, `iteration_id`)
SELECT b.`id`, (SELECT max(i.`id`) FROM `iterations` i WHERE i.`branch_id` = b.`id`)
FROM `branches` b
WHERE EXISTS (SELECT 1 FROM `iterations` i WHERE i.`branch_id` = b.`id`);
--> statement-breakpoint

-- A brewable always has a root recipe; one with no recipe at all is empty.
DELETE FROM `brewables` WHERE NOT EXISTS (SELECT 1 FROM `iterations` i
  WHERE i.`brewable_id` = `brewables`.`id`);
