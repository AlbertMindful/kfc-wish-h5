-- Cloudflare D1 / SQLite Schema for 疯狂星期四限定祈愿
CREATE TABLE IF NOT EXISTS global_pool (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  total_pulls INTEGER NOT NULL DEFAULT 0,
  gold_target_pull INTEGER NOT NULL DEFAULT 0,
  gold_claimed INTEGER NOT NULL DEFAULT 0,
  winner_name TEXT,
  winner_player_id TEXT,
  verify_code TEXT,
  claimed_at TEXT
);

INSERT OR IGNORE INTO global_pool (id, total_pulls, gold_target_pull, gold_claimed)
VALUES (1, 0, 0, 0);

CREATE TABLE IF NOT EXISTS players (
  player_id TEXT PRIMARY KEY,
  player_name TEXT NOT NULL DEFAULT '旅行者',
  fates INTEGER NOT NULL DEFAULT 10,
  total_pulls INTEGER NOT NULL DEFAULT 0,
  nier_claimed INTEGER NOT NULL DEFAULT 0,
  nier_declined INTEGER NOT NULL DEFAULT 0,
  donated_support INTEGER NOT NULL DEFAULT 0,
  pending_support_fates INTEGER NOT NULL DEFAULT 0,
  forced_gold_key TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS registered_names (
  name TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS c6_claims (
  char_key TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  claimed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_blessings (
  player_id TEXT PRIMARY KEY,
  player_name TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pull_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  rarity INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_history_player ON pull_history(player_id, id DESC);

CREATE TABLE IF NOT EXISTS replay_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  player_name TEXT NOT NULL DEFAULT '旅行者',
  chunk_index INTEGER NOT NULL,
  events_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_replay_session ON replay_chunks(session_id, chunk_index);

CREATE TABLE IF NOT EXISTS player_backups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  total_pulls INTEGER NOT NULL DEFAULT 0,
  fates INTEGER NOT NULL DEFAULT 0,
  won_kfc INTEGER NOT NULL DEFAULT 0,
  c6_count INTEGER NOT NULL DEFAULT 0,
  snapshot_json TEXT NOT NULL,
  archived_at TEXT NOT NULL
);
