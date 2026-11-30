-- When episode rows change in D1 (including updates that are not shipped with a deploy),
-- lastBuildDate / Last-Modified must move so If-Modified-Since cannot 304 a stale feed.
ALTER TABLE episodes ADD COLUMN updated_at TEXT NOT NULL DEFAULT '2026-11-29T19:00:00Z';

-- Existing rows were last edited after this default was frozen in show.feedUpdatedAt.
UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
 WHERE updated_at = '2026-11-29T19:00:00Z';

CREATE TRIGGER IF NOT EXISTS episodes_touch_updated_at
AFTER UPDATE ON episodes
FOR EACH ROW
WHEN NEW.updated_at IS OLD.updated_at
BEGIN
  UPDATE episodes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  WHERE show_id = NEW.show_id AND guid = NEW.guid;
END;
