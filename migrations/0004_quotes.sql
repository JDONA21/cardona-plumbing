-- Quotes built in the admin dashboard and sent to customers.
-- Money is stored in cents (whole numbers) so totals never have rounding errors.
-- items is JSON: [{"description":"Replace water heater","qty":1,"unit_cents":145000,"taxable":1}]

CREATE TABLE IF NOT EXISTS quotes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  estimate_id   INTEGER REFERENCES estimates(id),   -- request it came from, if any
  name          TEXT NOT NULL,
  phone         TEXT,
  email         TEXT,
  address       TEXT,
  title         TEXT,                                -- short job description, e.g. "Water heater replacement"
  items         TEXT NOT NULL DEFAULT '[]',
  tax_rate_bp   INTEGER NOT NULL DEFAULT 0,          -- tax rate in basis points: 8.2% = 820
  notes         TEXT,                                -- shown to the customer
  status        TEXT NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft', 'sent', 'approved', 'declined')),
  view_token    TEXT UNIQUE,                         -- secret code in the customer's link
  approved_name TEXT,                                -- name the customer typed when approving
  decline_reason TEXT,
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  tax_cents      INTEGER NOT NULL DEFAULT 0,
  total_cents    INTEGER NOT NULL DEFAULT 0,
  sent_at       TEXT,
  responded_at  TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes (status);
CREATE INDEX IF NOT EXISTS idx_quotes_created ON quotes (created_at DESC);
