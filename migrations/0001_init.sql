CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  domain TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT '',
  track_count INTEGER NOT NULL DEFAULT 0,
  user_count INTEGER NOT NULL DEFAULT 0,
  open_registration INTEGER NOT NULL DEFAULT 1,
  p2p_enabled INTEGER NOT NULL DEFAULT 0,
  p2p_node_id TEXT,
  country TEXT,
  token TEXT UNIQUE NOT NULL,
  first_seen TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen TEXT NOT NULL DEFAULT (datetime('now')),
  last_healthy TEXT NOT NULL DEFAULT (datetime('now')),
  is_online INTEGER NOT NULL DEFAULT 1,
  down_since TEXT
);
CREATE INDEX IF NOT EXISTS idx_nodes_online ON nodes(is_online);
CREATE INDEX IF NOT EXISTS idx_nodes_domain ON nodes(domain);
CREATE INDEX IF NOT EXISTS idx_nodes_token ON nodes(token);
