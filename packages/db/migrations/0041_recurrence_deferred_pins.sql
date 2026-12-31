-- Source deletion cascades to schedule/occurrences in one transaction. Check revision pins at COMMIT
-- so PostgreSQL's order of cascading Task -> Template -> Revision triggers cannot block that cleanup.
ALTER TABLE recurrence_schedules ALTER CONSTRAINT recurrence_schedules_template_id_revision_id_fkey DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE recurrence_occurrences ALTER CONSTRAINT recurrence_occurrences_template_id_revision_id_fkey DEFERRABLE INITIALLY DEFERRED;
