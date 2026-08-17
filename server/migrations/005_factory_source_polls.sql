CREATE TABLE IF NOT EXISTS factory_source_polls (
  id TEXT PRIMARY KEY CHECK (id <> ''),
  observed_at TIMESTAMPTZ NOT NULL,
  complete BOOLEAN NOT NULL,
  evaluation_id TEXT,
  payload JSONB NOT NULL,
  payload_digest CHAR(64) NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (evaluation_id) REFERENCES shadow_evaluations (id),
  CONSTRAINT factory_source_poll_completion_matches_evaluation
    CHECK (complete = (evaluation_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS factory_source_poll_evaluation_once
ON factory_source_polls (evaluation_id)
WHERE evaluation_id IS NOT NULL;
