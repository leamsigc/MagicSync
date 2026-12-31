ALTER TABLE `live_sessions` ADD `description` text;--> statement-breakpoint
ALTER TABLE `live_sessions` ADD `location_lat` real;--> statement-breakpoint
ALTER TABLE `live_sessions` ADD `location_lng` real;--> statement-breakpoint
ALTER TABLE `live_sessions` ADD `location_label` text;--> statement-breakpoint
ALTER TABLE `live_destinations` ADD `title` text;--> statement-breakpoint
ALTER TABLE `live_destinations` ADD `description` text;--> statement-breakpoint
ALTER TABLE `live_destinations` ADD `watch_url` text;--> statement-breakpoint
ALTER TABLE `live_destinations` ADD `recording_url` text;--> statement-breakpoint
ALTER TABLE `live_destinations` ADD `thumbnail_url` text;--> statement-breakpoint
ALTER TABLE `live_destinations` ADD `ended_at` integer;
