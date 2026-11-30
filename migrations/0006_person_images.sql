-- Person photos (PR D). Additive only.
-- image_key:     the person's photo, always our own R2 copy in the show's media bucket (<show>/people/<slug>.jpg, 400x400 JPEG).
--                Kept fresh by the person-photos job (src/jobs/person-photos.js) from their linked X avatar, else GitHub.
-- image_source:  the linked profile the reviewed photo came from (provenance; not rendered). The job records what it
--                fetched in the R2 object's metadata instead, so refreshes never write D1 (and never move feed dates).
-- image_exclude: comma-separated link kinds ('x', 'github') a human ruled out as photo sources, e.g. a reused X handle.
-- people_touch_upd (0005) moves episodes.updated_at for the person's episodes when these change (seeding only).
ALTER TABLE people ADD COLUMN image_key TEXT;
ALTER TABLE people ADD COLUMN image_source TEXT;
ALTER TABLE people ADD COLUMN image_exclude TEXT;
