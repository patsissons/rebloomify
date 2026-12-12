CREATE TABLE `brews` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`iteration_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`rating` integer,
	`notes` text DEFAULT '' NOT NULL,
	`brewed_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`iteration_id`) REFERENCES `iterations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `brews_user` ON `brews` (`user_id`,`id`);--> statement-breakpoint
CREATE INDEX `brews_iteration` ON `brews` (`iteration_id`);--> statement-breakpoint
CREATE INDEX `brews_branch` ON `brews` (`branch_id`,`id`);--> statement-breakpoint
CREATE TABLE `coffees` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`roaster` text,
	`roaster_key` text DEFAULT '' NOT NULL,
	`roaster_region` text,
	`origin` text,
	`process` text,
	`varietal` text,
	`roast` integer,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coffees_key` ON `coffees` (`name_key`,`roaster_key`);--> statement-breakpoint
CREATE INDEX `coffees_roaster_key` ON `coffees` (`roaster_key`);--> statement-breakpoint
ALTER TABLE `branches` ADD `coffee_id` text REFERENCES coffees(id);--> statement-breakpoint
CREATE INDEX `branches_coffee` ON `branches` (`coffee_id`);