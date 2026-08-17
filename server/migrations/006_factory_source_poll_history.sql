-- A source poll is a historical observation. Multiple observations may
-- legitimately reference the same evaluation identity, especially when the
-- source changes only in ineligible rows. The poll ID and payload digest keep
-- each observation replay-safe without imposing a one-to-one relationship.
DROP INDEX IF EXISTS factory_source_poll_evaluation_once;
