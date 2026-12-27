CREATE TABLE IF NOT EXISTS feedback (
  voter TEXT PRIMARY KEY,
  vote TEXT NOT NULL CHECK (vote IN ('up', 'down')),
  section TEXT NOT NULL,
  board TEXT NOT NULL,
  reason TEXT,
  model TEXT,
  day TEXT NOT NULL DEFAULT (date('now'))
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS feedback_day ON feedback(day);
