-- The 50% deposit is only for bigger jobs. Each quote now says whether it needs one.
-- Existing quotes keep requiring it (that's what they showed the customer).
ALTER TABLE quotes ADD COLUMN deposit_required INTEGER NOT NULL DEFAULT 1;
