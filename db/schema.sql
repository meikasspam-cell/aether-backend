-- Aether backend schema (Postgres)
-- Applied automatically on every server boot (see server.js) — safe to run
-- repeatedly since everything here is IF NOT EXISTS / ON CONFLICT DO NOTHING.
-- gen_random_uuid() has been built into Postgres core since v13, so no
-- extension needs to be created (some managed hosts restrict CREATE EXTENSION).

CREATE TABLE IF NOT EXISTS settings (
  id INT PRIMARY KEY DEFAULT 1,
  business_name TEXT NOT NULL DEFAULT 'Aether',
  tax_percent NUMERIC NOT NULL DEFAULT 20,
  sms_to_number TEXT,
  CONSTRAINT settings_singleton CHECK (id = 1)
);
INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  amount NUMERIC NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  color TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  importance TEXT NOT NULL DEFAULT 'medium',
  date DATE NOT NULL,
  all_day BOOLEAN NOT NULL DEFAULT false,
  start_time TEXT,
  end_time TEXT,
  is_shift BOOLEAN NOT NULL DEFAULT false,
  rate_id UUID REFERENCES rates(id) ON DELETE SET NULL,
  break_minutes INT NOT NULL DEFAULT 0,
  notes TEXT,
  recurrence JSONB NOT NULL DEFAULT '{"freq":"none","until":null,"count":null}',
  reminder JSONB NOT NULL DEFAULT '{"enabled":false,"minutesBefore":60,"browser":true,"sms":false}',
  origin TEXT NOT NULL DEFAULT 'aether',        -- 'aether' | 'microsoft' | 'google' | 'roster'
  external_ids JSONB NOT NULL DEFAULT '{}',     -- e.g. {"microsoft":"AAMk...","google":"abc123"}
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);

CREATE TABLE IF NOT EXISTS integrations (
  provider TEXT PRIMARY KEY,          -- 'microsoft' | 'google' | 'xero'
  connected BOOLEAN NOT NULL DEFAULT false,
  account_label TEXT,
  access_token TEXT,                  -- encrypted
  refresh_token TEXT,                 -- encrypted
  expires_at TIMESTAMPTZ,
  extra JSONB NOT NULL DEFAULT '{}',  -- provider-specific (tenant id, xero tenantId, etc.)
  last_synced TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS roster_feed (
  id INT PRIMARY KEY DEFAULT 1,
  ics_url TEXT,
  last_synced TIMESTAMPTZ,
  CONSTRAINT roster_feed_singleton CHECK (id = 1)
);
INSERT INTO roster_feed (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS fired_reminders (
  key TEXT PRIMARY KEY,
  fired_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activity_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_log_created ON activity_log(created_at DESC);
