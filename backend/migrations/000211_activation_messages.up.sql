-- Pesan pengingat untuk pendaftar baru yang belum mulai memakai (H+1/H+4/H+10).
-- Satu baris per akun per langkah = klaim, supaya tidak pernah terkirim dobel.
CREATE TABLE IF NOT EXISTS activation_messages (
    account_id UUID        NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    step       VARCHAR(16) NOT NULL,
    tenant_id  UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    stage      VARCHAR(16) NOT NULL DEFAULT '',
    emailed    BOOLEAN     NOT NULL DEFAULT false,
    pushed     BOOLEAN     NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (account_id, step)
);
CREATE INDEX IF NOT EXISTS idx_activation_messages_created ON activation_messages (created_at);

-- Akun yang memilih berhenti menerima email pengingat/promosi (bukan email akun).
CREATE TABLE IF NOT EXISTS account_email_opt_outs (
    account_id UUID        PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
