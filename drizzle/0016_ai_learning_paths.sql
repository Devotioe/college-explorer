CREATE TABLE `ai_learning_paths` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`goal` text NOT NULL,
	`semesters` integer NOT NULL,
	`credit_cap` integer NOT NULL,
	`course_count` integer NOT NULL,
	`result` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `password_users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ai_learning_paths_user_updated_idx` ON `ai_learning_paths` (`user_id`,`updated_at`);