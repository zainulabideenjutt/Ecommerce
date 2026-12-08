CREATE TABLE `home_section_products` (
	`section_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `home_section_products_pk` PRIMARY KEY(`section_id`, `product_id`),
	CONSTRAINT `fk_home_section_products_section_id_home_sections_id_fk` FOREIGN KEY (`section_id`) REFERENCES `home_sections`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_home_section_products_product_id_products_id_fk` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `home_sections` ADD `mode` text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
CREATE INDEX `home_section_products_product_idx` ON `home_section_products` (`product_id`);