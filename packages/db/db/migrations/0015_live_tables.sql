CREATE TABLE `live_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`status` text DEFAULT 'created' NOT NULL,
	`metadata` text,
	`started_at` integer,
	`ended_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `business_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `live_sessions_business_idx` ON `live_sessions` (`business_id`);--> statement-breakpoint
CREATE INDEX `live_sessions_status_idx` ON `live_sessions` (`status`);--> statement-breakpoint
CREATE TABLE `live_destinations` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`platform` text NOT NULL,
	`social_account_id` text,
	`account_name` text,
	`live_video_id` text,
	`rtmp_url` text NOT NULL,
	`stream_key_encrypted` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `live_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`social_account_id`) REFERENCES `social_media_accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `live_destinations_session_idx` ON `live_destinations` (`session_id`);--> statement-breakpoint
CREATE TABLE `live_chat_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`platform` text NOT NULL,
	`external_id` text NOT NULL,
	`author_id` text,
	`author_name` text,
	`message` text NOT NULL,
	`created_at` integer,
	`received_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `live_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `live_chat_messages_external_idx` ON `live_chat_messages` (`session_id`,`platform`,`external_id`);--> statement-breakpoint
CREATE INDEX `live_chat_messages_session_idx` ON `live_chat_messages` (`session_id`,`received_at`);--> statement-breakpoint
CREATE TABLE `live_chat_poll_state` (
	`session_id` text NOT NULL,
	`platform` text NOT NULL,
	`cursor` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`session_id`, `platform`),
	FOREIGN KEY (`session_id`) REFERENCES `live_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `live_overlay_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `live_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `live_overlay_tokens_token_idx` ON `live_overlay_tokens` (`token`);
