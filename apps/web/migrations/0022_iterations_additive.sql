CREATE TABLE `branch_redirects` (
	`branch_id` text PRIMARY KEY NOT NULL,
	`iteration_id` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `brewables` ADD `flavor` text;--> statement-breakpoint
ALTER TABLE `brewables` ADD `photo_key` text;--> statement-breakpoint
ALTER TABLE `brewables` ADD `imported` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `brews` ADD `brewable_id` text REFERENCES brewables(id);--> statement-breakpoint
CREATE INDEX `brews_brewable` ON `brews` (`brewable_id`,`id`);--> statement-breakpoint
ALTER TABLE `iterations` ADD `brewable_id` text REFERENCES brewables(id);--> statement-breakpoint
ALTER TABLE `iterations` ADD `name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `iterations` ADD `catalog_entry_id` integer REFERENCES catalog_entries(id);--> statement-breakpoint
ALTER TABLE `iterations` ADD `source_recipe_id` text;--> statement-breakpoint
ALTER TABLE `iterations` ADD `source_url` text;--> statement-breakpoint
ALTER TABLE `iterations` ADD `updated_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `iterations_source_recipe_id_unique` ON `iterations` (`source_recipe_id`);--> statement-breakpoint
CREATE INDEX `iterations_brewable` ON `iterations` (`brewable_id`,`id`);--> statement-breakpoint
CREATE INDEX `iterations_parent` ON `iterations` (`parent_id`);--> statement-breakpoint
CREATE INDEX `iterations_author` ON `iterations` (`author_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `iterations_catalog_entry` ON `iterations` (`catalog_entry_id`);