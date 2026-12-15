-- Klaim "pelanggan sudah bayar QRIS tapi belum terdeteksi" (HP server QiosPay
-- offline dll). Kasir mencatat + foto bukti → pesanan dianggap terbayar, tapi
-- saldo tenant (ledger bpay) baru bertambah setelah platform mencocokkan
-- mutasi (approved) atau webhook QiosPay menyusul.
CREATE TABLE IF NOT EXISTS bpay_qris_claims (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sales_order_id   UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
    attempt_id       UUID NOT NULL REFERENCES sales_order_payment_attempts(id) ON DELETE CASCADE,
    gateway_order_id TEXT NOT NULL,
    amount           BIGINT NOT NULL,
    pay_amount       BIGINT NOT NULL DEFAULT 0,
    proof_url        TEXT NOT NULL DEFAULT '',
    note             TEXT NOT NULL DEFAULT '',
    status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    created_by       UUID NULL,
    created_by_name  TEXT NOT NULL DEFAULT '',
    reviewed_by      TEXT NOT NULL DEFAULT '',
    reviewed_at      TIMESTAMPTZ NULL,
    reject_reason    TEXT NOT NULL DEFAULT '',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bpay_qris_claims_attempt ON bpay_qris_claims (attempt_id);
CREATE INDEX IF NOT EXISTS idx_bpay_qris_claims_status ON bpay_qris_claims (status, created_at DESC);
