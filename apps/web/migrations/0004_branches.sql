CREATE TABLE `branches` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text,
	`catalog_entry_id` integer,
	`source_recipe_id` text,
	`source_url` text,
	`forked_from_iteration_id` text,
	`title` text NOT NULL,
	`coffee` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`catalog_entry_id`) REFERENCES `catalog_entries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `branches_source_recipe_id_unique` ON `branches` (`source_recipe_id`);--> statement-breakpoint
CREATE INDEX `branches_owner` ON `branches` (`owner_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `branches_catalog_entry` ON `branches` (`catalog_entry_id`);--> statement-breakpoint
CREATE INDEX `branches_forked_from` ON `branches` (`forked_from_iteration_id`);--> statement-breakpoint
CREATE TABLE `favourites` (
	`user_id` text NOT NULL,
	`catalog_entry_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `catalog_entry_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`catalog_entry_id`) REFERENCES `catalog_entries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `iterations` (
	`id` text PRIMARY KEY NOT NULL,
	`branch_id` text NOT NULL,
	`parent_id` text,
	`author_id` text,
	`author_name` text NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`recipe` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `iterations_branch` ON `iterations` (`branch_id`,`id`);--> statement-breakpoint
ALTER TABLE `catalog_entries` ADD `recipe_id` text;--> statement-breakpoint
CREATE INDEX `catalog_entries_recipe_id` ON `catalog_entries` (`recipe_id`);