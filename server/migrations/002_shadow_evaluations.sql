CREATE TABLE IF NOT EXISTS shadow_evaluations (
  id TEXT PRIMARY KEY,
  evaluated_at TIMESTAMPTZ NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 3),
  payload JSONB NOT NULL,
  payload_digest CHAR(64) NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE shadow_decisions
  ADD COLUMN IF NOT EXISTS evaluation_id TEXT,
  ADD COLUMN IF NOT EXISTS admission_snapshot_id TEXT,
  ADD COLUMN IF NOT EXISTS evaluation_position INTEGER;

ALTER TABLE shadow_decisions
  ALTER COLUMN evaluation_id SET NOT NULL,
  ALTER COLUMN admission_snapshot_id SET NOT NULL,
  ALTER COLUMN evaluation_position SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admission_snapshot_identity_once') THEN
    ALTER TABLE admission_snapshots ADD CONSTRAINT admission_snapshot_identity_once UNIQUE (id, issue_id, episode_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shadow_decision_evaluation_fk') THEN
    ALTER TABLE shadow_decisions ADD CONSTRAINT shadow_decision_evaluation_fk FOREIGN KEY (evaluation_id) REFERENCES shadow_evaluations (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shadow_decision_snapshot_identity') THEN
    ALTER TABLE shadow_decisions ADD CONSTRAINT shadow_decision_snapshot_identity FOREIGN KEY (admission_snapshot_id, issue_id, episode_id) REFERENCES admission_snapshots (id, issue_id, episode_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shadow_decision_evaluation_position_once') THEN
    ALTER TABLE shadow_decisions ADD CONSTRAINT shadow_decision_evaluation_position_once UNIQUE (evaluation_id, evaluation_position);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shadow_decision_evaluation_snapshot_once') THEN
    ALTER TABLE shadow_decisions ADD CONSTRAINT shadow_decision_evaluation_snapshot_once UNIQUE (evaluation_id, admission_snapshot_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shadow_decision_evaluation_position_valid') THEN
    ALTER TABLE shadow_decisions ADD CONSTRAINT shadow_decision_evaluation_position_valid CHECK (evaluation_position >= 0);
  END IF;
END $$;
