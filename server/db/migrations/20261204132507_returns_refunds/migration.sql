CREATE TABLE `refunds` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`order_id` integer NOT NULL,
	`amount` integer NOT NULL,
	`method` text NOT NULL,
	`reference_number` text NOT NULL,
	`note` text,
	`created_by` text,
	`created_by_name` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_refunds_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_refunds_created_by_user_id_fk` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `return_request_items` (
	`return_request_id` integer NOT NULL,
	`order_item_id` integer NOT NULL,
	`qty` integer NOT NULL,
	CONSTRAINT `return_request_items_pk` PRIMARY KEY(`return_request_id`, `order_item_id`),
	CONSTRAINT `fk_return_request_items_return_request_id_return_requests_id_fk` FOREIGN KEY (`return_request_id`) REFERENCES `return_requests`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_return_request_items_order_item_id_order_items_id_fk` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `return_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`order_id` integer NOT NULL,
	`user_id` text,
	`type` text NOT NULL,
	`reason` text NOT NULL,
	`details` text,
	`photo_storage_key` text,
	`status` text DEFAULT 'requested' NOT NULL,
	`admin_note` text,
	`decided_by` text,
	`decided_by_name` text,
	`decided_at` integer,
	`replacement_order_id` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_return_requests_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_return_requests_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_return_requests_decided_by_user_id_fk` FOREIGN KEY (`decided_by`) REFERENCES `user`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_return_requests_replacement_order_id_orders_id_fk` FOREIGN KEY (`replacement_order_id`) REFERENCES `orders`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `refunds_order_idx` ON `refunds` (`order_id`);--> statement-breakpoint
CREATE INDEX `return_requests_order_idx` ON `return_requests` (`order_id`);--> statement-breakpoint
CREATE INDEX `return_requests_status_created_idx` ON `return_requests` (`status`,`created_at`);