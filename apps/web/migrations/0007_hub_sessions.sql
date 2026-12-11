CREATE TABLE `hub_sessions` (
	`user_id` text PRIMARY KEY NOT NULL,
	`token_cipher` text NOT NULL,
	`token_nonce` text NOT NULL,
	`hub_user_name` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
