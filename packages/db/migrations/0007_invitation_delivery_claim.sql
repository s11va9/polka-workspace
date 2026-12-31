-- F-093 review (root, 2026-10-09): a delivery is claimed before the mail goes out. 'sending' marks
-- the claim; last_attempt_at is its start, and a claim older than the worker's lease (a worker that
-- died while sending) may be taken over. sent, failed and skipped are final.
ALTER TABLE invitation_deliveries DROP CONSTRAINT invitation_deliveries_state_check;
ALTER TABLE invitation_deliveries ADD CONSTRAINT invitation_deliveries_state_check
  CHECK (state IN ('queued','sending','sent','failed','skipped'));
ALTER TABLE invitation_deliveries ADD CONSTRAINT invitation_deliveries_claim_check
  CHECK (state <> 'sending' OR last_attempt_at IS NOT NULL);
