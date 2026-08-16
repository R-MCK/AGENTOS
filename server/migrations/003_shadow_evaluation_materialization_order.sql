CREATE SEQUENCE IF NOT EXISTS shadow_evaluation_materialization_sequence AS BIGINT START WITH 1;

ALTER TABLE shadow_evaluations
  ADD COLUMN IF NOT EXISTS materialization_sequence BIGINT;

ALTER TABLE shadow_evaluations
  ALTER COLUMN materialization_sequence SET DEFAULT nextval('shadow_evaluation_materialization_sequence');

WITH ordered_backfill AS (
  SELECT id, row_number() OVER (ORDER BY created_at ASC, id ASC) AS sequence
  FROM shadow_evaluations
  WHERE materialization_sequence IS NULL
)
UPDATE shadow_evaluations AS evaluation
SET materialization_sequence = ordered_backfill.sequence
FROM ordered_backfill
WHERE evaluation.id = ordered_backfill.id;

ALTER TABLE shadow_evaluations
  ALTER COLUMN materialization_sequence SET NOT NULL;

SELECT setval(
  'shadow_evaluation_materialization_sequence',
  COALESCE((SELECT max(materialization_sequence) FROM shadow_evaluations), 1),
  EXISTS (SELECT 1 FROM shadow_evaluations)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shadow_evaluation_materialization_sequence_once') THEN
    ALTER TABLE shadow_evaluations ADD CONSTRAINT shadow_evaluation_materialization_sequence_once UNIQUE (materialization_sequence);
  END IF;
END $$;
