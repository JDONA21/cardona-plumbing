-- Job records for warranty lookups, and payment tracking.
-- payment_status is one of: 'unpaid', 'deposit_paid', 'paid'

-- Completed appointments become the job record
ALTER TABLE appointments ADD COLUMN work_summary TEXT;          -- what was done, e.g. "Replaced 50 gal water heater"
ALTER TABLE appointments ADD COLUMN job_total_cents INTEGER;     -- what the customer was charged
ALTER TABLE appointments ADD COLUMN warranty_until TEXT;         -- 'YYYY-MM-DD', empty = no warranty
ALTER TABLE appointments ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid';
ALTER TABLE appointments ADD COLUMN completed_at TEXT;

-- Quotes: did the customer pay the deposit / the full amount?
ALTER TABLE quotes ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid';
ALTER TABLE quotes ADD COLUMN deposit_paid_at TEXT;
ALTER TABLE quotes ADD COLUMN paid_at TEXT;

CREATE INDEX IF NOT EXISTS idx_appt_completed ON appointments (status, date);
