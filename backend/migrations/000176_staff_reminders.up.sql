-- Pengingat sesi untuk staff/admin (push ke HP staff sebelum sesi mulai).
-- Pengaturan per tenant: {"enabled":bool,"offsets":[menit sebelum mulai,...]}.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS staff_reminder_settings JSONB NOT NULL
    DEFAULT '{"enabled":false,"offsets":[60]}'::jsonb;

-- Dedup: satu pengingat per booking per offset.
CREATE TABLE IF NOT EXISTS booking_staff_reminders (
    booking_id     UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    offset_minutes INT  NOT NULL,
    sent_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (booking_id, offset_minutes)
);
