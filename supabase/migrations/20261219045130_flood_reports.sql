SET LOCAL search_path = public;

CREATE TABLE incidents (
  id TEXT PRIMARY KEY, place TEXT NOT NULL, lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL,
  depth TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', first_at BIGINT NOT NULL,
  observed_at BIGINT NOT NULL, cleared_at BIGINT, version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE observations (
  id TEXT PRIMARY KEY, submission_id TEXT NOT NULL UNIQUE, payload_hash TEXT NOT NULL,
  attachment_hash TEXT NOT NULL, incident_id TEXT REFERENCES incidents(id),
  kind TEXT NOT NULL, lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL, place TEXT NOT NULL,
  depth TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', method TEXT NOT NULL,
  accuracy DOUBLE PRECISION, source TEXT NOT NULL, observed_at BIGINT NOT NULL, received_at BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', photo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX incident_recent ON incidents (status, observed_at DESC);
CREATE INDEX observation_queue ON observations (status, received_at);
CREATE INDEX observation_incident ON observations (incident_id, status, kind);

ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.incidents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.incidents TO service_role;

ALTER TABLE public.observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.observations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.observations TO service_role;
