-- Bound work selection and active per-actor quota independently of historical job count.
CREATE INDEX file_clone_actor_active ON file_clone_batches(actor_id) WHERE state IN ('copying','ready','paused');
CREATE INDEX file_clone_batch_due ON file_clone_batches(state,created_at,id);
CREATE INDEX file_clone_batch_expiry ON file_clone_batches(expires_at,id) WHERE state IN ('copying','ready','paused');
CREATE INDEX file_clone_batch_source ON file_clone_batches(source_page_id);
CREATE INDEX file_clone_batch_destination ON file_clone_batches(destination_project_id);
CREATE INDEX file_clone_batch_parent ON file_clone_batches(destination_parent_id);
CREATE INDEX file_clone_attempt_item ON file_clone_attempts(item_id);
