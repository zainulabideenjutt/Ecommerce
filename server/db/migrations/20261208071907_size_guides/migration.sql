CREATE TABLE `size_guides` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`name` text NOT NULL,
	`columns` text NOT NULL,
	`rows` text NOT NULL,
	`fit_note` text,
	`how_to_measure_html` text DEFAULT '' NOT NULL,
	`image_key` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `categories` ADD `size_guide_id` integer REFERENCES size_guides(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `size_guide_id` integer REFERENCES size_guides(id) ON DELETE SET NULL;