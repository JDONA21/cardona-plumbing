-- Online booking with time slots.
-- Dates are stored as 'YYYY-MM-DD' and times as 'HH:MM' in Mountain Time (America/Denver),
-- so what you see in the database is exactly what the customer picked.

-- One row of overall booking settings (id is always 1)
CREATE TABLE IF NOT EXISTS schedule_settings (
  id                  INTEGER PRIMARY KEY CHECK (id = 1),
  slot_minutes        INTEGER NOT NULL DEFAULT 120,  -- length of each arrival window
  capacity            INTEGER NOT NULL DEFAULT 1,    -- jobs that can be booked in the same slot
  booking_window_days INTEGER NOT NULL DEFAULT 30,   -- how far ahead customers can book
  min_notice_hours    INTEGER NOT NULL DEFAULT 2     -- no booking a slot starting sooner than this
);
INSERT OR IGNORE INTO schedule_settings (id) VALUES (1);

-- Working hours per weekday (0 = Sunday ... 6 = Saturday)
CREATE TABLE IF NOT EXISTS weekly_hours (
  weekday     INTEGER PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6),
  enabled     INTEGER NOT NULL DEFAULT 0,
  start_time  TEXT NOT NULL DEFAULT '08:00',
  end_time    TEXT NOT NULL DEFAULT '17:00'
);
INSERT OR IGNORE INTO weekly_hours (weekday, enabled) VALUES
  (0, 0), (1, 1), (2, 1), (3, 1), (4, 1), (5, 1), (6, 0);

-- Days off, holidays, fully booked days
CREATE TABLE IF NOT EXISTS blocked_dates (
  date    TEXT PRIMARY KEY,
  reason  TEXT
);

CREATE TABLE IF NOT EXISTS appointments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  date         TEXT NOT NULL,
  start_time   TEXT NOT NULL,
  end_time     TEXT NOT NULL,
  name         TEXT NOT NULL,
  phone        TEXT NOT NULL,
  email        TEXT,
  address      TEXT NOT NULL,
  service      TEXT NOT NULL,
  notes        TEXT,
  status       TEXT NOT NULL DEFAULT 'booked'
               CHECK (status IN ('booked', 'confirmed', 'completed', 'cancelled', 'no_show')),
  admin_notes  TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_appt_slot ON appointments (date, start_time, status);
