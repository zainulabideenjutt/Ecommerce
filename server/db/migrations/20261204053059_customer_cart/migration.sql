CREATE TABLE `cart_items` (
	`cart_id` integer NOT NULL,
	`variant_id` integer NOT NULL,
	`qty` integer NOT NULL,
	`added_at` integer NOT NULL,
	CONSTRAINT `cart_items_pk` PRIMARY KEY(`cart_id`, `variant_id`),
	CONSTRAINT `fk_cart_items_cart_id_carts_id_fk` FOREIGN KEY (`cart_id`) REFERENCES `carts`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_cart_items_variant_id_product_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `carts` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`user_id` text NOT NULL UNIQUE,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_carts_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
