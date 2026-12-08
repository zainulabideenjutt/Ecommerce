CREATE TABLE `staff_permissions` (
	`user_id` text NOT NULL,
	`permission` text NOT NULL,
	CONSTRAINT `staff_permissions_pk` PRIMARY KEY(`user_id`, `permission`),
	CONSTRAINT `fk_staff_permissions_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `staff_permissions_user_idx` ON `staff_permissions` (`user_id`);--> statement-breakpoint
-- Existing staff keep exactly what they could do before (the default set).
INSERT INTO `staff_permissions` (`user_id`, `permission`)
SELECT `u`.`id`, `p`.`column1` FROM `user` `u`
CROSS JOIN (VALUES ('dashboard.view'), ('orders.view'), ('orders.status'), ('orders.edit'), ('orders.cancel'), ('returns.manage'), ('returns.refund'), ('blacklist.add'), ('inventory.view')) `p`
WHERE `u`.`role` = 'staff';
