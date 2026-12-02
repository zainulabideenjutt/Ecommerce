CREATE TABLE `order_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`order_id` integer NOT NULL,
	`product_id` integer,
	`variant_id` integer,
	`product_name` text NOT NULL,
	`variant_label` text DEFAULT '' NOT NULL,
	`sku` text NOT NULL,
	`image_key` text,
	`unit_price` integer NOT NULL,
	`list_price` integer NOT NULL,
	`qty` integer NOT NULL,
	`line_total` integer NOT NULL,
	`gst_percent` integer DEFAULT 0 NOT NULL,
	`line_tax` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_order_items_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `order_status_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`order_id` integer NOT NULL,
	`from_status` text,
	`to_status` text NOT NULL,
	`note` text,
	`contact_method` text,
	`actor_type` text NOT NULL,
	`actor_user_id` text,
	`actor_name` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_order_status_history_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_order_status_history_actor_user_id_user_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `orders` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`order_number` text NOT NULL,
	`user_id` text,
	`guest_token_hash` text,
	`status` text NOT NULL,
	`payment_method` text NOT NULL,
	`payment_status` text DEFAULT 'unpaid' NOT NULL,
	`customer_name` text NOT NULL,
	`phone` text NOT NULL,
	`email` text,
	`city_id` integer,
	`city_name` text NOT NULL,
	`province` text NOT NULL,
	`address_line` text NOT NULL,
	`notes` text,
	`subtotal` integer NOT NULL,
	`discount_total` integer DEFAULT 0 NOT NULL,
	`delivery_fee` integer DEFAULT 0 NOT NULL,
	`tax_total` integer DEFAULT 0 NOT NULL,
	`grand_total` integer NOT NULL,
	`prices_include_tax` integer DEFAULT true NOT NULL,
	`coupon_id` integer,
	`coupon_code` text,
	`confirmed_via` text,
	`confirmed_at` integer,
	`cancelled_at` integer,
	`cancel_reason` text,
	`shipped_at` integer,
	`delivered_at` integer,
	`returned_at` integer,
	`refunded_at` integer,
	`ip_address` text,
	`user_agent` text,
	`idempotency_key` text,
	`replacement_for_order_id` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_orders_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_orders_city_id_cities_id_fk` FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_orders_replacement_for_order_id_orders_id_fk` FOREIGN KEY (`replacement_for_order_id`) REFERENCES `orders`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `phone_blacklist` (
	`phone` text PRIMARY KEY,
	`reason` text,
	`created_by` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_phone_blacklist_created_by_user_id_fk` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `order_items_order_idx` ON `order_items` (`order_id`);--> statement-breakpoint
CREATE INDEX `order_items_product_idx` ON `order_items` (`product_id`);--> statement-breakpoint
CREATE INDEX `order_status_history_order_created_idx` ON `order_status_history` (`order_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_order_number_unique` ON `orders` (`order_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_idempotency_key_unique` ON `orders` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `orders_status_created_idx` ON `orders` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `orders_phone_idx` ON `orders` (`phone`);--> statement-breakpoint
CREATE INDEX `orders_user_created_idx` ON `orders` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `orders_city_idx` ON `orders` (`city_id`);--> statement-breakpoint
CREATE INDEX `orders_payment_method_idx` ON `orders` (`payment_method`);--> statement-breakpoint
CREATE INDEX `orders_created_idx` ON `orders` (`created_at`);