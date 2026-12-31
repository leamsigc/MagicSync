CREATE TABLE `live_fan_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`handle` text NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `business_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `live_fan_pages_handle_idx` ON `live_fan_pages` (`handle`);--> statement-breakpoint
CREATE INDEX `live_fan_pages_business_idx` ON `live_fan_pages` (`business_id`);--> statement-breakpoint
CREATE TABLE `live_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`fan_page_id` text NOT NULL,
	`viewer_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`payee` text DEFAULT 'stripe' NOT NULL,
	`state` text DEFAULT 'created' NOT NULL,
	`payload` text DEFAULT '{}' NOT NULL,
	`expires_at` integer NOT NULL,
	`captured_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`fan_page_id`) REFERENCES `live_fan_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `live_orders_fan_page_idx` ON `live_orders` (`fan_page_id`);--> statement-breakpoint
CREATE INDEX `live_orders_state_idx` ON `live_orders` (`state`);--> statement-breakpoint
CREATE INDEX `live_orders_viewer_idx` ON `live_orders` (`viewer_id`);--> statement-breakpoint
CREATE TABLE `live_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`device_id` text NOT NULL,
	`state` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`sent_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `live_orders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `live_deliveries_order_device_idx` ON `live_deliveries` (`order_id`,`device_id`);--> statement-breakpoint
CREATE INDEX `live_deliveries_state_idx` ON `live_deliveries` (`state`);--> statement-breakpoint
CREATE TABLE `live_subscriber_allowances` (
	`fan_page_id` text NOT NULL,
	`viewer_id` text NOT NULL,
	`kind` text NOT NULL,
	`month` text NOT NULL,
	`used` integer DEFAULT 0 NOT NULL,
	`limit` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`fan_page_id`, `viewer_id`, `kind`, `month`),
	FOREIGN KEY (`fan_page_id`) REFERENCES `live_fan_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `live_moderation_queue` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`fan_page_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`note` text,
	`reviewed_by` text,
	`reviewed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `live_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`fan_page_id`) REFERENCES `live_fan_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reviewed_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `live_moderation_queue_fan_page_idx` ON `live_moderation_queue` (`fan_page_id`);--> statement-breakpoint
CREATE INDEX `live_moderation_queue_status_idx` ON `live_moderation_queue` (`status`);--> statement-breakpoint
CREATE TABLE `live_remote_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`device_id` text NOT NULL,
	`key_hash` text NOT NULL,
	`key_encrypted` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	`revoked_at` integer,
	`last_used_at` integer,
	FOREIGN KEY (`business_id`) REFERENCES `business_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `live_remote_keys_business_idx` ON `live_remote_keys` (`business_id`);--> statement-breakpoint
CREATE INDEX `live_remote_keys_key_hash_idx` ON `live_remote_keys` (`key_hash`);--> statement-breakpoint
CREATE TABLE `live_monitor_layouts` (
	`business_id` text NOT NULL,
	`user_id` text NOT NULL,
	`layout` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`business_id`, `user_id`),
	FOREIGN KEY (`business_id`) REFERENCES `business_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `live_places` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`name` text NOT NULL,
	`date` text,
	`text` text,
	`links` text DEFAULT '[]' NOT NULL,
	`picture` text,
	`end_date` text,
	`verified` integer DEFAULT false NOT NULL,
	`spots` text DEFAULT '[]' NOT NULL,
	`public` integer DEFAULT false NOT NULL,
	`starts_at` integer,
	`ends_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `business_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `live_places_business_idx` ON `live_places` (`business_id`);--> statement-breakpoint
CREATE INDEX `live_places_public_idx` ON `live_places` (`public`);--> statement-breakpoint
CREATE TABLE `live_place_tags` (
	`place_id` text NOT NULL,
	`tag` text NOT NULL,
	PRIMARY KEY(`place_id`, `tag`),
	FOREIGN KEY (`place_id`) REFERENCES `live_places`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `live_place_tags_tag_idx` ON `live_place_tags` (`tag`);
