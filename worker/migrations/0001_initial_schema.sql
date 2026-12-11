PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'manual',
  title TEXT NOT NULL,
  description TEXT,
  city TEXT,
  canton TEXT DEFAULT 'Neuchâtel',
  service_type TEXT,
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  score INTEGER NOT NULL DEFAULT 0
    CHECK (score BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'quoted', 'won', 'lost')),
  classification TEXT DEFAULT 'low'
    CHECK (classification IN ('low', 'medium', 'high', 'hot')),
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  notes TEXT,
  external_id TEXT,
  url TEXT,
  revenue REAL,
  revenue_currency TEXT NOT NULL DEFAULT 'CHF',
  urgency_detected INTEGER NOT NULL DEFAULT 0,
  intent_signals TEXT,
  score_breakdown TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  UNIQUE(source, external_id)
);

CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
CREATE INDEX IF NOT EXISTS idx_leads_score ON leads(score DESC);
CREATE INDEX IF NOT EXISTS idx_leads_created ON leads(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_city ON leads(city);
CREATE INDEX IF NOT EXISTS idx_leads_source ON leads(source);

CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_activities_lead
  ON activities(lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lead_events (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  data TEXT,
  source TEXT DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_events_lead
  ON lead_events(lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS scoring_feedback (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  initial_score INTEGER,
  initial_classification TEXT,
  outcome TEXT CHECK (outcome IN ('won', 'lost')),
  revenue REAL,
  is_accurate INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS revenue_history (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  old_revenue REAL,
  new_revenue REAL,
  old_status TEXT,
  new_status TEXT,
  changed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
);
