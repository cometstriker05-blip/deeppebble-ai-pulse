-- ============================================================
-- DeepPebble AI Pulse — Supabase Migration
-- Run this in: Supabase Dashboard > SQL Editor
-- ============================================================

-- Enable uuid extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Create the main signals table
CREATE TABLE IF NOT EXISTS ai_news (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  original_title    TEXT NOT NULL,
  headline          TEXT NOT NULL,

  summary           TEXT NOT NULL,
  why_it_matters    TEXT NOT NULL DEFAULT '',
  deep_pebble_take  TEXT NOT NULL DEFAULT '',

  company           TEXT NOT NULL,
  category          TEXT NOT NULL,

  impact_score      INTEGER NOT NULL CHECK (impact_score >= 0 AND impact_score <= 100),
  relevance_score   INTEGER NOT NULL CHECK (relevance_score >= 0 AND relevance_score <= 100),

  importance        TEXT NOT NULL CHECK (importance IN ('low', 'medium', 'high', 'critical')),
  trend             TEXT NOT NULL CHECK (trend IN ('up', 'stable', 'watch')),

  affected_groups   JSONB NOT NULL DEFAULT '[]',

  source_name       TEXT NOT NULL,
  source_url        TEXT NOT NULL,

  published_at      TIMESTAMPTZ NOT NULL,

  is_major          BOOLEAN NOT NULL DEFAULT FALSE,
  is_hidden         BOOLEAN NOT NULL DEFAULT FALSE,
  is_pinned         BOOLEAN NOT NULL DEFAULT FALSE,

  content_hash      TEXT UNIQUE,       -- prevents duplicate inserts

  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Indexes ──────────────────────────────────────────────────

-- Fast lookup by date (used for today's pulse)
CREATE INDEX IF NOT EXISTS ai_news_published_at_idx
  ON ai_news (published_at DESC);

-- Fast lookup by company
CREATE INDEX IF NOT EXISTS ai_news_company_idx
  ON ai_news (company);

-- Fast lookup for visible, high-impact signals
CREATE INDEX IF NOT EXISTS ai_news_impact_idx
  ON ai_news (impact_score DESC)
  WHERE is_hidden = FALSE;

-- Fast lookup by content hash for dedup
CREATE UNIQUE INDEX IF NOT EXISTS ai_news_content_hash_idx
  ON ai_news (content_hash)
  WHERE content_hash IS NOT NULL;

-- ── Auto-update updated_at ────────────────────────────────────

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ai_news_updated_at ON ai_news;
CREATE TRIGGER ai_news_updated_at
  BEFORE UPDATE ON ai_news
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- ── Row Level Security ────────────────────────────────────────
-- Public can only read non-hidden records.
-- Service role (backend) can read/write everything.

ALTER TABLE ai_news ENABLE ROW LEVEL SECURITY;

-- Allow public reads of non-hidden signals
CREATE POLICY "Public read non-hidden signals"
  ON ai_news
  FOR SELECT
  TO anon, authenticated
  USING (is_hidden = FALSE);

-- Service role bypasses RLS (default Supabase behavior with service key)
-- No extra policy needed.

-- ── Verify setup ──────────────────────────────────────────────
SELECT 'ai_news table created successfully' AS status;
