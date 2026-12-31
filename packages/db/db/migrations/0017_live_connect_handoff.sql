CREATE TABLE `live_connect_handoffs` (
	`id` text PRIMARY KEY NOT NULL,
	`key_id` text NOT NULL,
	`business_id` text NOT NULL,
	`business_name` text NOT NULL,
	`api_key` text NOT NULL,
	`expected_state` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `business_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `live_connect_handoffs_business_idx` ON `live_connect_handoffs` (`business_id`);
