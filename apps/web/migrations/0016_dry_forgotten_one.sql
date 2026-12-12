CREATE TABLE `brewable_aliases` (
	`name_key` text NOT NULL,
	`roaster_key` text DEFAULT '' NOT NULL,
	`brewable_id` text NOT NULL,
	PRIMARY KEY(`name_key`, `roaster_key`),
	FOREIGN KEY (`brewable_id`) REFERENCES `brewables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brewable_aliases_brewable` ON `brewable_aliases` (`brewable_id`);--> statement-breakpoint
CREATE TABLE `brewable_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`brewable_id` text NOT NULL,
	`user_id` text,
	`kind` text NOT NULL,
	`before` text NOT NULL,
	`fields` text DEFAULT '[]' NOT NULL,
	`reverted_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`brewable_id`) REFERENCES `brewables`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `brewable_changes_brewable` ON `brewable_changes` (`brewable_id`,`id`);--> statement-breakpoint
CREATE TABLE `brewable_redirects` (
	`from_id` text PRIMARY KEY NOT NULL,
	`to_id` text NOT NULL,
	FOREIGN KEY (`to_id`) REFERENCES `brewables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brewable_redirects_to` ON `brewable_redirects` (`to_id`);