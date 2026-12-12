-- Rename the shared coffee record to "brewable" (it holds teas too).
-- Written by hand: renames in place instead of rebuilding the tables.
ALTER TABLE `coffees` RENAME TO `brewables`;--> statement-breakpoint
DROP INDEX `coffees_key`;--> statement-breakpoint
DROP INDEX `coffees_roaster_key`;--> statement-breakpoint
CREATE UNIQUE INDEX `brewables_key` ON `brewables` (`name_key`,`roaster_key`);--> statement-breakpoint
CREATE INDEX `brewables_roaster_key` ON `brewables` (`roaster_key`);--> statement-breakpoint
DROP INDEX `branches_coffee`;--> statement-breakpoint
ALTER TABLE `branches` RENAME COLUMN `coffee_id` TO `brewable_id`;--> statement-breakpoint
CREATE INDEX `branches_brewable` ON `branches` (`brewable_id`);
