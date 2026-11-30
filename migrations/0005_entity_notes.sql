-- Groundwork for rendering credits and sponsor CTAs from entities instead of copies in the show notes
-- (docs/entities.md). Purely additive: new tables, one nullable column pair on sponsors, and triggers.
-- No existing row or column is changed, so nothing on the site or in the feed changes when this runs.

-- Durable personal profiles that are not x / github / website (Medium, egghead instructor page, YouTube,
-- Instagram, CodePen, Dribbble, newsletter, writing). `label` is the link text shown on pages. Kept as its
-- own table so person_links (and its kind CHECK) stays untouched.
CREATE TABLE IF NOT EXISTS person_profile_links (
  person_slug TEXT NOT NULL REFERENCES people (slug),
  url TEXT NOT NULL,
  label TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (person_slug, url)
);

-- One normalized call to action per sponsor, used on every episode it sponsored:
-- sponsors.name + sponsors.cta (short pitch, plain text) + link (cta_url, else sponsors.url).
-- NULL until the CTAs are approved; while NULL, episodes keep the sponsor read stored in their notes.
ALTER TABLE sponsors ADD COLUMN cta TEXT;
ALTER TABLE sponsors ADD COLUMN cta_url TEXT;

-- Per-episode transcription seed terms that are not a person, alias or sponsor (products, projects, places).
CREATE TABLE IF NOT EXISTS episode_terms (
  show_id TEXT NOT NULL,
  episode_guid TEXT NOT NULL,
  term TEXT NOT NULL COLLATE NOCASE,
  note TEXT,
  PRIMARY KEY (show_id, episode_guid, term)
);

-- Entity edits must move the feed's Last-Modified (src/feed.js feedBuiltAt reads episodes.updated_at), so every
-- change to something an episode renders touches the affected episodes. (SQLite recursive triggers are off,
-- and episodes_touch_updated_at skips updates that set updated_at, so this does not loop.)
CREATE TRIGGER IF NOT EXISTS episode_people_touch_ins AFTER INSERT ON episode_people FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE show_id = NEW.show_id AND guid = NEW.episode_guid;
END;
CREATE TRIGGER IF NOT EXISTS episode_people_touch_upd AFTER UPDATE ON episode_people FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE (show_id = OLD.show_id AND guid = OLD.episode_guid) OR (show_id = NEW.show_id AND guid = NEW.episode_guid);
END;
CREATE TRIGGER IF NOT EXISTS episode_people_touch_del AFTER DELETE ON episode_people FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE show_id = OLD.show_id AND guid = OLD.episode_guid;
END;

CREATE TRIGGER IF NOT EXISTS episode_sponsors_touch_ins AFTER INSERT ON episode_sponsors FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE show_id = NEW.show_id AND guid = NEW.episode_guid;
END;
CREATE TRIGGER IF NOT EXISTS episode_sponsors_touch_upd AFTER UPDATE ON episode_sponsors FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE (show_id = OLD.show_id AND guid = OLD.episode_guid) OR (show_id = NEW.show_id AND guid = NEW.episode_guid);
END;
CREATE TRIGGER IF NOT EXISTS episode_sponsors_touch_del AFTER DELETE ON episode_sponsors FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE show_id = OLD.show_id AND guid = OLD.episode_guid;
END;

CREATE TRIGGER IF NOT EXISTS people_touch_upd AFTER UPDATE ON people FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug IN (OLD.slug, NEW.slug));
END;

CREATE TRIGGER IF NOT EXISTS person_links_touch_ins AFTER INSERT ON person_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug = NEW.person_slug);
END;
CREATE TRIGGER IF NOT EXISTS person_links_touch_upd AFTER UPDATE ON person_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug IN (OLD.person_slug, NEW.person_slug));
END;
CREATE TRIGGER IF NOT EXISTS person_links_touch_del AFTER DELETE ON person_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug = OLD.person_slug);
END;

CREATE TRIGGER IF NOT EXISTS person_profile_links_touch_ins AFTER INSERT ON person_profile_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug = NEW.person_slug);
END;
CREATE TRIGGER IF NOT EXISTS person_profile_links_touch_upd AFTER UPDATE ON person_profile_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug IN (OLD.person_slug, NEW.person_slug));
END;
CREATE TRIGGER IF NOT EXISTS person_profile_links_touch_del AFTER DELETE ON person_profile_links FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_people ep WHERE ep.show_id = episodes.show_id AND ep.episode_guid = episodes.guid AND ep.person_slug = OLD.person_slug);
END;

CREATE TRIGGER IF NOT EXISTS sponsors_touch_upd AFTER UPDATE ON sponsors FOR EACH ROW BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
   WHERE EXISTS (SELECT 1 FROM episode_sponsors es WHERE es.show_id = episodes.show_id AND es.episode_guid = episodes.guid AND es.sponsor_slug IN (OLD.slug, NEW.slug));
END;
