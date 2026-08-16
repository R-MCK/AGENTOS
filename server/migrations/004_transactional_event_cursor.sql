-- Metadata only: this single row allocates committed control-plane cursors.
-- It is not a canonical factory domain table.
CREATE TABLE IF NOT EXISTS control_plane_event_cursor_metadata (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  next_sequence BIGINT NOT NULL CHECK (next_sequence > 0)
);

INSERT INTO control_plane_event_cursor_metadata (singleton, next_sequence)
SELECT TRUE, COALESCE(MAX(sequence), 0) + 1
FROM control_plane_events
ON CONFLICT (singleton) DO NOTHING;

DROP SEQUENCE IF EXISTS control_plane_event_sequence;
