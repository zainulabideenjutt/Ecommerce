CREATE TABLE `notification_templates` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`event` text NOT NULL,
	`channel` text NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`body` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`updated_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_templates_event_channel_unique` ON `notification_templates` (`event`,`channel`);