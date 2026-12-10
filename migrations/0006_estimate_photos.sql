-- Photos customers attach to estimate requests. The files live in R2 (bucket "cardona-photos");
-- this table remembers which photo belongs to which request.
-- A row is created when the photo uploads (estimate_id empty) and linked when the form is sent.
CREATE TABLE IF NOT EXISTS estimate_photos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  estimate_id  INTEGER REFERENCES estimates(id),
  r2_key       TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  size_bytes   INTEGER NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_estimate_photos_estimate ON estimate_photos (estimate_id);
