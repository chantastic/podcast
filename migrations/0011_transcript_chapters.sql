-- Chapters and topics (stage D) travel with the live transcript they were made from: same switch, same undo.
-- chapters: JSON [{ start_ms, title }]. topics: JSON [{ name, kind, mentions }]. NULL: none.
ALTER TABLE transcripts ADD COLUMN chapters TEXT;
ALTER TABLE transcripts ADD COLUMN topics TEXT;
ALTER TABLE transcript_promotions ADD COLUMN chapters TEXT;
ALTER TABLE transcript_promotions ADD COLUMN topics TEXT;
ALTER TABLE transcript_promotions ADD COLUMN prev_chapters TEXT;
ALTER TABLE transcript_promotions ADD COLUMN prev_topics TEXT;
