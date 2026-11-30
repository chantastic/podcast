-- Person photos (PR D). Additive only.
-- image_url:    a hotlinked photo (the person's own GitHub avatar, avatars.githubusercontent.com/u/<id>).
-- image_key:    an R2 copy in the show's media bucket (<show>/people/<slug>.jpg) for people without GitHub.
-- image_source: the linked profile the photo came from (provenance; not rendered).
-- people_touch_upd (0005) already moves episodes.updated_at for the person's episodes when these change.
ALTER TABLE people ADD COLUMN image_url TEXT;
ALTER TABLE people ADD COLUMN image_key TEXT;
ALTER TABLE people ADD COLUMN image_source TEXT;
