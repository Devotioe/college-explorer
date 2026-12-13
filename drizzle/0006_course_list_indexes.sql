CREATE INDEX `course_offerings_latest_idx` ON `course_offerings` (`course_id`,"semester" desc,`id`);--> statement-breakpoint
CREATE INDEX `courses_list_order_idx` ON `courses` (`school`,`code`,`id`);