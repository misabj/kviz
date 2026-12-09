-- Migration 001: initial schema.
CREATE TABLE IF NOT EXISTS editions (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  series TEXT NOT NULL,
  number TEXT,
  date_label TEXT,
  source_dir TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  import_count INTEGER NOT NULL DEFAULT 1,
  source_hash TEXT NOT NULL,
  archive_images_json TEXT NOT NULL DEFAULT '[]',
  general_notes_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS rounds (
  id INTEGER PRIMARY KEY,
  edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  ord INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('first','second','tiebreak')),
  title TEXT NOT NULL,
  q_file TEXT,
  a_file TEXT,
  intro_json TEXT NOT NULL DEFAULT '[]',
  UNIQUE (edition_id, key)
);

CREATE TABLE IF NOT EXISTS sections (
  id INTEGER PRIMARY KEY,
  round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  subtitle TEXT,
  letter TEXT,
  letter_status TEXT NOT NULL DEFAULT 'inferred',
  joker_allowed INTEGER NOT NULL DEFAULT 0,
  notes_json TEXT NOT NULL DEFAULT '[]',
  q_slide INTEGER,
  a_slide INTEGER,
  intro_layout_json TEXT,
  UNIQUE (edition_id, key)
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY,
  section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  ord INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('question','info')),
  number TEXT,
  text TEXT NOT NULL,
  bonus_text TEXT,
  answer TEXT,
  bonus_answer TEXT,
  variants_json TEXT NOT NULL DEFAULT '[]',
  max_points REAL NOT NULL DEFAULT 1,
  notes_json TEXT NOT NULL DEFAULT '[]',
  display_mode TEXT NOT NULL DEFAULT 'text' CHECK (display_mode IN ('text','slide')),
  q_file TEXT,
  q_slide INTEGER,
  a_file TEXT,
  a_slide INTEGER,
  pair_confidence TEXT NOT NULL DEFAULT 'high',
  pair_status TEXT NOT NULL DEFAULT 'auto' CHECK (pair_status IN ('auto','review','confirmed')),
  pair_reason TEXT,
  layouts_json TEXT NOT NULL DEFAULT '[]',
  answer_layout_json TEXT,
  attachments_json TEXT NOT NULL DEFAULT '[]',
  UNIQUE (edition_id, key)
);

CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY,
  sha256 TEXT NOT NULL UNIQUE,
  ext TEXT NOT NULL,
  mime TEXT NOT NULL,
  kind TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  supported INTEGER NOT NULL DEFAULT 1,
  rel_path TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rules (
  edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed','default','host')),
  source TEXT,
  PRIMARY KEY (edition_id, key)
);

-- Manual corrections survive re-import: they are re-applied by key after each import.
CREATE TABLE IF NOT EXISTS corrections (
  id INTEGER PRIMARY KEY,
  edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  target TEXT NOT NULL,
  field TEXT NOT NULL,
  value_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (edition_id, target, field)
);

CREATE TABLE IF NOT EXISTS import_issues (
  id INTEGER PRIMARY KEY,
  edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL,
  target TEXT,
  message TEXT NOT NULL,
  source TEXT
);

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  edition_id INTEGER NOT NULL REFERENCES editions(id),
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  state_json TEXT NOT NULL,
  settings_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  UNIQUE (room_id, name_key)
);

CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id),
  text TEXT NOT NULL DEFAULT '',
  bonus_text TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  UNIQUE (team_id, question_id)
);

CREATE TABLE IF NOT EXISTS scores (
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id),
  base REAL,
  bonus REAL,
  source TEXT NOT NULL CHECK (source IN ('auto','host')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (team_id, question_id)
);

CREATE TABLE IF NOT EXISTS jokers (
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  section_id INTEGER NOT NULL REFERENCES sections(id),
  set_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (team_id, section_id)
);

CREATE TABLE IF NOT EXISTS score_log (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL,
  question_id INTEGER,
  action TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS host_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sections_round ON sections(round_id, ord);
CREATE INDEX IF NOT EXISTS idx_questions_section ON questions(section_id, ord);
CREATE INDEX IF NOT EXISTS idx_answers_room_q ON answers(room_id, question_id);
CREATE INDEX IF NOT EXISTS idx_scores_room ON scores(room_id);
CREATE INDEX IF NOT EXISTS idx_teams_room ON teams(room_id);
