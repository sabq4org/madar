-- Official X (formerly Twitter) account timelines as a source kind.
-- feed_url holds the public profile URL (https://x.com/<handle>) so the
-- existing UNIQUE(feed_url) constraint also prevents duplicate accounts.
ALTER TABLE sources DROP CONSTRAINT sources_kind_check;
ALTER TABLE sources ADD CONSTRAINT sources_kind_check CHECK (kind IN ('rss','fixture','x'));
ALTER TABLE sources ADD COLUMN x_username text CHECK (x_username ~ '^[A-Za-z0-9_]{1,15}$');
ALTER TABLE sources ADD COLUMN x_user_id text CHECK (x_user_id ~ '^[0-9]{1,25}$');
ALTER TABLE sources ADD COLUMN x_since_id text CHECK (x_since_id ~ '^[0-9]{1,25}$');
ALTER TABLE sources ADD CONSTRAINT x_sources_require_username
  CHECK ((kind = 'x') = (x_username IS NOT NULL));
CREATE UNIQUE INDEX sources_x_username ON sources (lower(x_username)) WHERE x_username IS NOT NULL;
CREATE INDEX articles_source_feed ON articles(source_id, first_seen_at DESC, id DESC);
