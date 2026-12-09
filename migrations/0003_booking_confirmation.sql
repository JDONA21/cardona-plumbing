-- Admin confirms bookings, and can suggest other times.
--
-- New bookings keep status 'booked', which now means "pending: waiting for admin to confirm".
-- When the admin suggests other times:
--   proposed_slots  = JSON list like [{"date":"2026-12-14","start_time":"10:00"}]
--   choice_token    = secret code in the link we send the customer
-- While proposed_slots is set, the original time is released so others can book it.

ALTER TABLE appointments ADD COLUMN proposed_slots TEXT;
ALTER TABLE appointments ADD COLUMN choice_token TEXT;
ALTER TABLE appointments ADD COLUMN confirmed_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_appt_choice_token ON appointments (choice_token);
