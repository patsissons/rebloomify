-- Drop the old branches table and the columns that pointed at it, and make
-- every iteration and brew belong to a brewable.
--
-- SQLite cannot drop a column that is part of a foreign key, so the two
-- tables are rebuilt. Rows of the tables that reference them (and, through
-- a cascade, likes and comments) are set aside first and put back after,
-- so nothing is lost whether or not foreign keys are being enforced.
PRAGMA defer_foreign_keys = true;
--> statement-breakpoint
CREATE TABLE `__keep_brew_likes` AS SELECT * FROM `brew_likes`;
--> statement-breakpoint
CREATE TABLE `__keep_brew_comments` AS SELECT * FROM `brew_comments`;
--> statement-breakpoint
CREATE TABLE `__keep_iteration_favourites` AS SELECT * FROM `iteration_favourites`;
--> statement-breakpoint
CREATE TABLE `__keep_brews` AS SELECT * FROM `brews`;
--> statement-breakpoint
CREATE TABLE `__keep_iterations` AS SELECT * FROM `iterations`;
--> statement-breakpoint
DELETE FROM `brew_likes`;
--> statement-breakpoint
DELETE FROM `brew_comments`;
--> statement-breakpoint
DELETE FROM `iteration_favourites`;
--> statement-breakpoint
DROP TABLE `brews`;
--> statement-breakpoint
DROP TABLE `iterations`;
--> statement-breakpoint
DROP TABLE `branches`;
--> statement-breakpoint
CREATE TABLE `iterations` (
	`id` text PRIMARY KEY NOT NULL,
	`brewable_id` text NOT NULL,
	`parent_id` text,
	`author_id` text,
	`author_name` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`recipe` text NOT NULL,
	`catalog_entry_id` integer,
	`source_recipe_id` text,
	`source_url` text,
	`published_share_url` text,
	`published_recipe_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`brewable_id`) REFERENCES `brewables`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`catalog_entry_id`) REFERENCES `catalog_entries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `iterations`("id", "brewable_id", "parent_id", "author_id", "author_name", "name", "message", "recipe", "catalog_entry_id", "source_recipe_id", "source_url", "published_share_url", "published_recipe_id", "created_at", "updated_at") SELECT "id", "brewable_id", "parent_id", "author_id", "author_name", "name", "message", "recipe", "catalog_entry_id", "source_recipe_id", "source_url", "published_share_url", "published_recipe_id", "created_at", "updated_at" FROM `__keep_iterations`;
--> statement-breakpoint
CREATE UNIQUE INDEX `iterations_source_recipe_id_unique` ON `iterations` (`source_recipe_id`);
--> statement-breakpoint
CREATE INDEX `iterations_brewable` ON `iterations` (`brewable_id`,`id`);
--> statement-breakpoint
CREATE INDEX `iterations_parent` ON `iterations` (`parent_id`);
--> statement-breakpoint
CREATE INDEX `iterations_author` ON `iterations` (`author_id`,`updated_at`);
--> statement-breakpoint
CREATE INDEX `iterations_catalog_entry` ON `iterations` (`catalog_entry_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `iterations_root` ON `iterations` (`brewable_id`) WHERE "iterations"."parent_id" IS NULL;
--> statement-breakpoint
CREATE TABLE `brews` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`iteration_id` text NOT NULL,
	`brewable_id` text NOT NULL,
	`rating` integer,
	`notes` text DEFAULT '' NOT NULL,
	`photo_key` text,
	`brewed_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`iteration_id`) REFERENCES `iterations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`brewable_id`) REFERENCES `brewables`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `brews`("id", "user_id", "iteration_id", "brewable_id", "rating", "notes", "photo_key", "brewed_at") SELECT "id", "user_id", "iteration_id", "brewable_id", "rating", "notes", "photo_key", "brewed_at" FROM `__keep_brews`;
--> statement-breakpoint
CREATE INDEX `brews_user` ON `brews` (`user_id`,`id`);
--> statement-breakpoint
CREATE INDEX `brews_iteration` ON `brews` (`iteration_id`);
--> statement-breakpoint
CREATE INDEX `brews_brewable` ON `brews` (`brewable_id`,`id`);
--> statement-breakpoint
INSERT INTO `iteration_favourites` SELECT * FROM `__keep_iteration_favourites`;
--> statement-breakpoint
INSERT INTO `brew_likes` SELECT * FROM `__keep_brew_likes`;
--> statement-breakpoint
INSERT INTO `brew_comments` SELECT * FROM `__keep_brew_comments`;
--> statement-breakpoint
DROP TABLE `__keep_brew_likes`;
--> statement-breakpoint
DROP TABLE `__keep_brew_comments`;
--> statement-breakpoint
DROP TABLE `__keep_iteration_favourites`;
--> statement-breakpoint
DROP TABLE `__keep_brews`;
--> statement-breakpoint
DROP TABLE `__keep_iterations`;
