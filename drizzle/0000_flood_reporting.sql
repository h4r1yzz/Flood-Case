CREATE TABLE incidents (
  id TEXT PRIMARY KEY, place TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
  depth TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', first_at INTEGER NOT NULL,
  observed_at INTEGER NOT NULL, cleared_at INTEGER, version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE observations (
  id TEXT PRIMARY KEY, submission_id TEXT NOT NULL UNIQUE, payload_hash TEXT NOT NULL,
  attachment_hash TEXT NOT NULL, incident_id TEXT REFERENCES incidents(id),
  kind TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, place TEXT NOT NULL,
  depth TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', method TEXT NOT NULL,
  accuracy REAL, source TEXT NOT NULL, observed_at INTEGER NOT NULL, received_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', photo INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE moderation_actions (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL, observation_id TEXT, incident_id TEXT,
  action TEXT NOT NULL, detail TEXT, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX incident_recent ON incidents (status, observed_at DESC);
--> statement-breakpoint
CREATE INDEX observation_queue ON observations (status, received_at);
--> statement-breakpoint
CREATE INDEX observation_incident ON observations (incident_id, status, kind);
