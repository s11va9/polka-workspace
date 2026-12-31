-- Legacy updates retain unknown authors; authenticated writes now record their actual actor.
ALTER TABLE document_updates ADD COLUMN actor_id uuid REFERENCES users(id);
