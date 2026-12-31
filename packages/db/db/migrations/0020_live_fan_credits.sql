CREATE TABLE `live_fan_credits` (
	`fan_page_id` text NOT NULL,
	`viewer_id` text NOT NULL,
	`kind` text DEFAULT 'effect' NOT NULL,
	`balance` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`fan_page_id`, `viewer_id`, `kind`),
	FOREIGN KEY (`fan_page_id`) REFERENCES `live_fan_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `live_fan_credits_fan_page_idx` ON `live_fan_credits` (`fan_page_id`);
