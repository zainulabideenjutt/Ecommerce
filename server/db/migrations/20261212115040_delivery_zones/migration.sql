CREATE TABLE `delivery_zones` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`name` text NOT NULL,
	`fee` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `cities` ADD `zone_id` integer REFERENCES delivery_zones(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `cities_zone_idx` ON `cities` (`zone_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_zones_name_unique` ON `delivery_zones` (`name`);