-- Hand-edited flag on live transcripts (PR E, Chan 2026-11-29). Additive only; the site does not read these columns.
-- hand_edited = 1: a human changed this transcript after the provider produced it (e.g. the archive's in-text name pass),
-- so a re-run must not overwrite it without explicit approval: the transcribe job skips such episodes unless the run
-- lists them in approveHandEdited, and `scripts/transcribe.mjs promote` refuses without --approve-hand-edited.
-- hand_edit_note says what was edited (free text). No trigger touches these, so feed dates do not move.
ALTER TABLE transcripts ADD COLUMN hand_edited INTEGER NOT NULL DEFAULT 0 CHECK (hand_edited IN (0, 1));
ALTER TABLE transcripts ADD COLUMN hand_edit_note TEXT;
