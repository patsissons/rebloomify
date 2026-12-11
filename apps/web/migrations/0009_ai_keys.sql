CREATE TABLE `ai_keys` (
	`user_id` text PRIMARY KEY NOT NULL,
	`key_cipher` text NOT NULL,
	`key_nonce` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
