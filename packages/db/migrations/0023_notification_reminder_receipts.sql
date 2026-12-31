-- Separate receipt for suppressed as well as delivered local-day reminders.
CREATE TABLE notification_reminder_receipts (
 user_id uuid NOT NULL REFERENCES users(id),
 task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
 due_date date NOT NULL,
 local_day date NOT NULL,
 PRIMARY KEY(user_id,task_id,due_date,local_day)
);
