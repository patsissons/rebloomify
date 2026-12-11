-- Full-text search over catalogue metadata. rowid = catalog_entries.id.
-- The table is derived data: it can be dropped and rebuilt from
-- catalog_entries (D1 cannot export databases that contain virtual tables).
CREATE VIRTUAL TABLE catalog_fts USING fts5(
  title,
  author,
  origins,
  varietals,
  processes,
  flavors,
  tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
INSERT INTO sources (id, name, url)
VALUES ('xbloom-hub', 'xBloom Recipe Hub', 'https://collective.xbloom.com/');
