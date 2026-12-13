DROP TABLE `branch_redirects`;--> statement-breakpoint
-- Coffees and teas made on ReBloomify are listed in the catalogue too, as
-- entries of a source of their own.
INSERT INTO `sources` (`id`, `name`, `url`)
VALUES ('rebloomify', 'ReBloomify', 'https://rebloomify.com/');
