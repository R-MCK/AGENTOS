CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS linear_issue_observations (
  issue_id TEXT NOT NULL CHECK (issue_id <> ''),
  source_revision TEXT NOT NULL CHECK (source_revision <> ''),
  observed_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  payload_digest CHAR(64) NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (issue_id, source_revision)
);

CREATE UNIQUE INDEX IF NOT EXISTS observation_version_once
ON linear_issue_observations (issue_id, source_revision);

CREATE TABLE IF NOT EXISTS eligibility_episodes (
  issue_id TEXT NOT NULL,
  id BIGINT NOT NULL CHECK (id > 0),
  source_revision TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  admission_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  payload_digest CHAR(64) NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (issue_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS one_open_episode_per_issue
ON eligibility_episodes (issue_id)
WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS admission_snapshots (
  id TEXT PRIMARY KEY,
  issue_id TEXT NOT NULL,
  episode_id BIGINT NOT NULL,
  frozen_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  payload_digest CHAR(64) NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (issue_id, episode_id) REFERENCES eligibility_episodes (issue_id, id)
);

CREATE TABLE IF NOT EXISTS shadow_decisions (
  id TEXT PRIMARY KEY,
  issue_id TEXT NOT NULL,
  episode_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  payload_digest CHAR(64) NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  FOREIGN KEY (issue_id, episode_id) REFERENCES eligibility_episodes (issue_id, id)
);

CREATE SEQUENCE IF NOT EXISTS control_plane_event_sequence AS BIGINT START WITH 1;

CREATE TABLE IF NOT EXISTS control_plane_events (
  sequence BIGINT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  occurred_at TIMESTAMPTZ NOT NULL,
  kind TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  payload_digest CHAR(64) NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$')
);
