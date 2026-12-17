-- JARVIS D1 Initial Database Schema
-- All timestamps are Unix milliseconds in UTC.

-- 1. Users: exactly one account.
CREATE TABLE users (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 2. Setup state: records successful initial setup.
CREATE TABLE setup_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  user_id INTEGER NOT NULL UNIQUE,
  completed_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 3. Sessions: store token hashes, never raw session tokens.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 4. Chats: conversations owned by the single user.
CREATE TABLE chats (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 5. Messages: user messages and assistant replies.
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  client_request_id TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,

  CHECK (
    (role = 'user'
      AND status IN ('received', 'processing', 'completed', 'failed')
      AND client_request_id IS NOT NULL
      AND length(client_request_id) > 0)
    OR
    (role = 'assistant'
      AND status = 'completed'
      AND client_request_id IS NULL)
  ),

  UNIQUE (chat_id, client_request_id),
  FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
);

-- 6. Memories: only explicitly approved memories are stored.
CREATE TABLE memories (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 4000),
  category TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 7. Settings: one value per setting key and user.
CREATE TABLE settings (
  user_id INTEGER NOT NULL,
  setting_key TEXT NOT NULL,
  setting_value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, setting_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Indexes for common queries and session cleanup.
CREATE INDEX idx_sessions_user_expiry
  ON sessions(user_id, expires_at);

CREATE INDEX idx_sessions_expiry
  ON sessions(expires_at);

CREATE INDEX idx_chats_user_updated
  ON chats(user_id, updated_at DESC);

CREATE INDEX idx_messages_chat_created
  ON messages(chat_id, created_at, id);

CREATE INDEX idx_memories_user_updated
  ON memories(user_id, updated_at DESC);
