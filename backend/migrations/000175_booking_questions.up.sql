-- Pertanyaan booking kustom per tenant (mis. "Jenis Pemotretan") + jawaban
-- tersimpan sbg snapshot di booking (label+jawaban, tahan edit pertanyaan).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS booking_questions JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS form_answers JSONB NOT NULL DEFAULT '[]'::jsonb;
