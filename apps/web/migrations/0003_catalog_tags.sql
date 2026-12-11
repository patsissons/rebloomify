CREATE TABLE `catalog_tags` (
	`tag` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `catalog_tags_count` ON `catalog_tags` (`count`);