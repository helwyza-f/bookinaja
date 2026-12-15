UPDATE bpay_qris_claims SET status = 'pending' WHERE status = 'approving';
ALTER TABLE bpay_qris_claims DROP CONSTRAINT IF EXISTS bpay_qris_claims_status_check;
ALTER TABLE bpay_qris_claims ADD CONSTRAINT bpay_qris_claims_status_check
    CHECK (status IN ('pending', 'approved', 'rejected'));
