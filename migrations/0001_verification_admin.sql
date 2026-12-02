-- Chilly Administration
-- Staff, reports, suggestions, duty records, infractions,
-- promotions, reviews, polls, giveaways, and audit history.

CREATE TABLE IF NOT EXISTS staff (
  discord_id TEXT PRIMARY KEY,
  added_by TEXT NOT NULL,
  added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS staff_duty (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  duration_seconds INTEGER,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE INDEX IF NOT EXISTS idx_staff_duty_user
ON staff_duty(discord_id);

CREATE TABLE IF NOT EXISTS administration_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_discord_id TEXT NOT NULL,
  category TEXT NOT NULL,
  subject TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  assigned_to TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS administration_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_discord_id TEXT NOT NULL,
  suggestion TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by TEXT,
  review_reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_infractions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_discord_id TEXT NOT NULL,
  issued_by TEXT NOT NULL,
  reason TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning',
  voided INTEGER NOT NULL DEFAULT 0,
  voided_by TEXT,
  void_reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_promotions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_discord_id TEXT NOT NULL,
  promoted_by TEXT NOT NULL,
  old_rank TEXT,
  new_rank TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_discord_id TEXT NOT NULL,
  reviewer_discord_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  comments TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS administration_polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_by TEXT NOT NULL,
  question TEXT NOT NULL,
  options_json TEXT NOT NULL,
  votes_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'open',
  ends_at INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS administration_giveaways (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_by TEXT NOT NULL,
  prize TEXT NOT NULL,
  winners INTEGER NOT NULL DEFAULT 1,
  ends_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  winner_ids TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS administration_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_discord_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_discord_id TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reports_status
ON administration_reports(status);

CREATE INDEX IF NOT EXISTS idx_suggestions_status
ON administration_suggestions(status);

CREATE INDEX IF NOT EXISTS idx_infractions_staff
ON staff_infractions(staff_discord_id);

CREATE INDEX IF NOT EXISTS idx_promotions_staff
ON staff_promotions(staff_discord_id);

CREATE INDEX IF NOT EXISTS idx_reviews_staff
ON staff_reviews(staff_discord_id);

CREATE INDEX IF NOT EXISTS idx_polls_status
ON administration_polls(status);

CREATE INDEX IF NOT EXISTS idx_giveaways_status
ON administration_giveaways(status);
