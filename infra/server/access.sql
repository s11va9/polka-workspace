\set ON_ERROR_STOP on
\getenv api_password API_DB_PASSWORD
\getenv worker_password WORKER_DB_PASSWORD
\getenv collab_password COLLAB_DB_PASSWORD
\getenv identity_password IDENTITY_DB_PASSWORD
BEGIN;
SELECT format('CREATE ROLE %I LOGIN', role_name)
FROM (VALUES ('polka_api'), ('polka_worker'), ('polka_collab'), ('polka_identity')) roles(role_name)
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name)
\gexec
ALTER ROLE polka_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'api_password';
ALTER ROLE polka_worker LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'worker_password';
ALTER ROLE polka_collab LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'collab_password';
ALTER ROLE polka_identity LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'identity_password';
REVOKE ALL ON DATABASE polka FROM PUBLIC;
GRANT CONNECT ON DATABASE polka TO polka_api, polka_worker, polka_collab;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO polka_api, polka_worker, polka_collab;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO polka_api;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM polka_worker, polka_collab;
GRANT SELECT ON users, revoked_sessions, invitations, invitation_deliveries, projects, project_members,
    project_boards, tasks, task_sequences, task_assignees, task_followers, task_checklist_items,
    task_field_definitions, task_field_values, chat_messages, notification_preferences, notification_mutes,
    notifications, notification_deliveries, notification_reminder_receipts, pages, databases,
    database_records, database_properties, document_updates, document_checkpoints, document_comment_threads,
    export_runs, export_artifacts, uploads, upload_operations, file_clone_batches, file_clone_items,
    file_clone_attempts, audit_log, job_runs, event_effects, outbox_events TO polka_worker;
GRANT INSERT ON event_effects, audit_log, job_runs, notifications, notification_deliveries,
    notification_reminder_receipts, outbox_events, export_artifacts, document_checkpoints,
    file_clone_attempts TO polka_worker;
GRANT UPDATE ON invitation_deliveries, job_runs, notification_deliveries, export_runs, export_artifacts,
    document_checkpoints, uploads, upload_operations, file_clone_batches, file_clone_items, file_clone_attempts TO polka_worker;
GRANT UPDATE (dispatched_at, dispatch_attempts, dispatch_error, retry_at, quarantined_at) ON outbox_events TO polka_worker;
GRANT UPDATE (state, decided_at, version) ON invitations TO polka_worker;
GRANT UPDATE (id) ON users, projects, pages, databases, document_comment_threads TO polka_worker;
GRANT UPDATE (project_id) ON project_members TO polka_worker;
GRANT DELETE ON audit_log, document_updates, file_clone_attempts TO polka_worker;
GRANT SELECT ON organizations, users, revoked_sessions, invitations, bootstrap_grants, projects,
    project_members, pages, uploads, document_updates, document_checkpoints, document_comment_threads,
    page_search_chunks TO polka_collab;
GRANT SELECT (id, database_id, page_id) ON database_records TO polka_collab;
GRANT SELECT (id, source_page_id) ON databases TO polka_collab;
GRANT INSERT ON users, audit_log, outbox_events, document_updates, document_checkpoints, page_search_chunks TO polka_collab;
GRANT DELETE ON document_updates, page_search_chunks, bootstrap_grants TO polka_collab;
GRANT UPDATE ON users, invitations, document_checkpoints, document_comment_threads TO polka_collab;
GRANT UPDATE (search_body, search_content_seq) ON pages TO polka_collab;
GRANT UPDATE (id) ON projects, uploads TO polka_collab;
GRANT UPDATE (project_id) ON project_members TO polka_collab;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO polka_api, polka_worker, polka_collab;
REVOKE ALL ON schema_migrations FROM polka_api, polka_worker, polka_collab;
CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION polka_worker;
ALTER SCHEMA pgboss OWNER TO polka_worker;
SELECT format('ALTER TABLE %s OWNER TO polka_worker', oid::regclass) FROM pg_class
WHERE relnamespace = 'pgboss'::regnamespace AND relkind IN ('r', 'p') AND relowner <> 'polka_worker'::regrole
\gexec
SELECT format('ALTER ROUTINE %s OWNER TO polka_worker', oid::regprocedure) FROM pg_proc
WHERE pronamespace = 'pgboss'::regnamespace AND proowner <> 'polka_worker'::regrole
\gexec
SELECT format('ALTER TYPE %s OWNER TO polka_worker', oid::regtype) FROM pg_type
WHERE typnamespace = 'pgboss'::regnamespace AND typtype = 'e' AND typowner <> 'polka_worker'::regrole
\gexec
COMMIT;
SELECT 'CREATE DATABASE polka_identity OWNER polka_identity'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'polka_identity')
\gexec
REVOKE ALL ON DATABASE polka_identity FROM PUBLIC;
GRANT CONNECT ON DATABASE polka_identity TO polka_identity;
