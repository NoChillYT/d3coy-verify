-- ============================================================
-- CHILLY ADMINISTRATION
-- Migration 0002: Administration and feature database
-- ============================================================

-- Add missing Bloxd player ID column.
ALTER TABLE users ADD COLUMN bloxd_player_id TEXT;

CREATE INDEX IF NOT EXISTS idx_users_bloxd_player_id
ON users(bloxd_player_id);

-- ============================================================
-- AUDIT LOGS
-- ============================================================

CREATE TABLE IF NOT EXISTS admin_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_discord_id TEXT NOT NULL,
    target_discord_id TEXT,
    action TEXT NOT NULL,
    details TEXT DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS administration_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_discord_id TEXT NOT NULL,
    action TEXT NOT NULL,
    target_discord_id TEXT,
    details TEXT DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_actor
ON admin_audit(actor_discord_id);

CREATE INDEX IF NOT EXISTS idx_administration_audit_actor
ON administration_audit(actor_discord_id);

-- ============================================================
-- QUESTION OF THE DAY
-- ============================================================

CREATE TABLE IF NOT EXISTS qotd (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    answer TEXT,
    created_by TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- STAFF MANAGEMENT
-- ============================================================

CREATE TABLE IF NOT EXISTS staff (
    discord_id TEXT PRIMARY KEY,
    added_by TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_duty (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    discord_id TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    duration_seconds INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_staff_duty_discord
ON staff_duty(discord_id);

CREATE TABLE IF NOT EXISTS staff_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_discord_id TEXT NOT NULL,
    reviewer_discord_id TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    comments TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_infractions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_discord_id TEXT NOT NULL,
    issued_by TEXT NOT NULL,
    reason TEXT NOT NULL,
    severity TEXT DEFAULT 'warning',
    voided INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_promotions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_discord_id TEXT NOT NULL,
    promoted_by TEXT NOT NULL,
    new_rank TEXT NOT NULL,
    reason TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- REPORTS
-- ============================================================

CREATE TABLE IF NOT EXISTS administration_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_discord_id TEXT NOT NULL,
    category TEXT DEFAULT 'general',
    subject TEXT NOT NULL,
    details TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    reviewed_by TEXT,
    review_notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reports_status
ON administration_reports(status);

-- ============================================================
-- SUGGESTIONS
-- ============================================================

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

CREATE INDEX IF NOT EXISTS idx_suggestions_status
ON administration_suggestions(status);

-- ============================================================
-- POLLS
-- ============================================================

CREATE TABLE IF NOT EXISTS administration_polls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_by TEXT NOT NULL,
    question TEXT NOT NULL,
    options_json TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- GIVEAWAYS
-- ============================================================

CREATE TABLE IF NOT EXISTS administration_giveaways (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_by TEXT NOT NULL,
    prize TEXT NOT NULL,
    winners INTEGER NOT NULL DEFAULT 1,
    ends_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- DISCORD FORMS
-- ============================================================

CREATE TABLE IF NOT EXISTS forms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    discord_channel_id TEXT,
    discord_message_id TEXT,
    created_by TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    response_limit INTEGER,
    cooldown_seconds INTEGER NOT NULL DEFAULT 0,
    one_response_per_member INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS form_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    form_id INTEGER NOT NULL,
    question TEXT NOT NULL,
    question_type TEXT NOT NULL,
    options_json TEXT,
    required INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(form_id) REFERENCES forms(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_form_questions_form
ON form_questions(form_id, position);

CREATE TABLE IF NOT EXISTS form_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    form_id INTEGER NOT NULL,
    discord_id TEXT NOT NULL,
    discord_username TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by TEXT,
    review_notes TEXT,
    submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_at TEXT,
    FOREIGN KEY(form_id) REFERENCES forms(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_form_submissions_form
ON form_submissions(form_id);

CREATE INDEX IF NOT EXISTS idx_form_submissions_member
ON form_submissions(form_id, discord_id);

CREATE TABLE IF NOT EXISTS form_answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    submission_id INTEGER NOT NULL,
    question_id INTEGER NOT NULL,
    answer TEXT,
    FOREIGN KEY(submission_id) REFERENCES form_submissions(id) ON DELETE CASCADE,
    FOREIGN KEY(question_id) REFERENCES form_questions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_form_answers_submission
ON form_answers(submission_id);

-- ============================================================
-- WEBHOOK MANAGER
-- Webhook URLs must be encrypted by the Worker before storage.
-- ============================================================

CREATE TABLE IF NOT EXISTS webhooks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    discord_channel_id TEXT,
    encrypted_url TEXT NOT NULL,
    encryption_iv TEXT NOT NULL,
    avatar_url TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- SAVED EMBEDS
-- ============================================================

CREATE TABLE IF NOT EXISTS saved_embeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    content TEXT,
    embeds_json TEXT NOT NULL DEFAULT '[]',
    components_json TEXT DEFAULT '[]',
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saved_embeds_creator
ON saved_embeds(created_by);

-- ============================================================
-- END MIGRATION
-- ============================================================
