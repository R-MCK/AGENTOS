CREATE SEQUENCE IF NOT EXISTS shadow_evaluation_materialization_sequence AS BIGINT START WITH 1;

ALTER TABLE shadow_evaluations
  ADD COLUMN IF NOT EXISTS materialization_sequence BIGINT;

ALTER TABLE shadow_evaluations
  ALTER COLUMN materialization_sequence SET DEFAULT nextval('shadow_evaluation_materialization_sequence');

UPDATE shadow_evaluations
SET materialization_sequence = nextval('shadow_evaluation_materialization_sequence')
WHERE materialization_sequence IS NULL;

ALTER TABLE shadow_evaluations
  ALTER COLUMN materialization_sequence SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shadow_evaluation_materialization_sequence_once') THEN
    ALTER TABLE shadow_evaluations ADD CONSTRAINT shadow_evaluation_materialization_sequence_once UNIQUE (materialization_sequence);
  END IF;
END $$;
