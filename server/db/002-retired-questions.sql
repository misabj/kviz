-- Migration 002: questions that left the source but were used in a played game are kept for that
-- game's history, but retired: they no longer appear in the edition.
ALTER TABLE questions ADD COLUMN retired INTEGER NOT NULL DEFAULT 0;
