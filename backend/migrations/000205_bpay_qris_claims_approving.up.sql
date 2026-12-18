-- Status sementara 'approving': kunci klaim selama proses setujui (cegah setujui & tolak bersamaan).
ALTER TABLE bpay_qris_claims DROP CONSTRAINT IF EXISTS bpay_qris_claims_status_check;
ALTER TABLE bpay_qris_claims ADD CONSTRAINT bpay_qris_claims_status_check
    CHECK (status IN ('pending', 'approving', 'approved', 'rejected'));
