CREATE TABLE `catalog_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_id` text NOT NULL,
	`external_id` text NOT NULL,
	`title` text NOT NULL,
	`author` text NOT NULL,
	`official` integer NOT NULL,
	`recipe_type` text NOT NULL,
	`machine` text,
	`cup_type` text,
	`kind` text,
	`roast` integer,
	`origins` text NOT NULL,
	`varietals` text NOT NULL,
	`processes` text NOT NULL,
	`flavors` text NOT NULL,
	`likes` integer DEFAULT 0 NOT NULL,
	`share_url` text NOT NULL,
	`source_url` text NOT NULL,
	`first_seen_at` integer DEFAULT (unixepoch()) NOT NULL,
	`last_seen_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `catalog_entries_source_external` ON `catalog_entries` (`source_id`,`external_id`);--> statement-breakpoint
CREATE INDEX `catalog_entries_machine` ON `catalog_entries` (`machine`);--> statement-breakpoint
CREATE INDEX `catalog_entries_cup_type` ON `catalog_entries` (`cup_type`);--> statement-breakpoint
CREATE INDEX `catalog_entries_roast` ON `catalog_entries` (`roast`);--> statement-breakpoint
CREATE INDEX `catalog_entries_likes` ON `catalog_entries` (`likes`);--> statement-breakpoint
CREATE TABLE `sources` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL
);
