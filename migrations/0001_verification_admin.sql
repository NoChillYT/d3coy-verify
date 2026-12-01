-- Add the permanent Bloxd identity to existing user rows.
ALTER TABLE users ADD COLUMN bloxd_player_id TEXT;

-- Prevent one permanent Bloxd account from being linked to multiple verified Discord accounts.
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_bloxd_player_id
ON users(bloxd_player_id) WHERE bloxd_player_id IS NOT NULL;

-- Store an auditable history of administrator verification changes.
CREATE TABLE IF NOT EXISTS admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_discord_id TEXT NOT NULL,
  target_discord_id TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_target
ON admin_audit(target_discord_id);
