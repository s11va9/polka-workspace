CREATE TABLE task_conversations (
 task_id uuid PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
 organization_id uuid NOT NULL REFERENCES organizations(id),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 last_sequence integer NOT NULL DEFAULT 0 CHECK(last_sequence>=0)
);
CREATE TABLE chat_messages (
 id uuid PRIMARY KEY,
 task_id uuid NOT NULL REFERENCES task_conversations(task_id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES users(id),
 client_message_id uuid NOT NULL,
 fingerprint text NOT NULL,
 sequence integer NOT NULL CHECK(sequence>0),
 text text NOT NULL CHECK(length(text)<=8000),
 mentions uuid[] NOT NULL DEFAULT '{}',
 reply_to uuid,
 root_id uuid,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 deleted_at timestamptz,
 edited_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(task_id,sequence), UNIQUE(task_id,author_id,client_message_id), UNIQUE(id,task_id),
 FOREIGN KEY(reply_to,task_id) REFERENCES chat_messages(id,task_id),
 FOREIGN KEY(root_id,task_id) REFERENCES chat_messages(id,task_id),
 CHECK((reply_to IS NULL)=(root_id IS NULL)),
 CHECK(reply_to IS DISTINCT FROM id AND root_id IS DISTINCT FROM id),
 CHECK(array_length(mentions,1) IS NULL OR array_length(mentions,1)<=20)
);
CREATE INDEX chat_root_page ON chat_messages(task_id,sequence DESC) WHERE root_id IS NULL;
CREATE INDEX chat_thread_page ON chat_messages(task_id,root_id,sequence);
CREATE TABLE chat_reactions (
 message_id uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id),
 emoji text NOT NULL CHECK(emoji IN ('👍','❤️','🎉','🚀','👀','✅')),
 PRIMARY KEY(message_id,user_id,emoji)
);
CREATE TABLE chat_read_markers (
 task_id uuid NOT NULL REFERENCES task_conversations(task_id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id),
 sequence integer NOT NULL DEFAULT 0 CHECK(sequence>=0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(task_id,user_id)
);
