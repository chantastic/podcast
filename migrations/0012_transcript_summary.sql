-- A short written summary of what the episode covers (stage D), carried with the live transcript like chapters.
ALTER TABLE transcripts ADD COLUMN summary TEXT;
ALTER TABLE transcript_promotions ADD COLUMN summary TEXT;
ALTER TABLE transcript_promotions ADD COLUMN prev_summary TEXT;
