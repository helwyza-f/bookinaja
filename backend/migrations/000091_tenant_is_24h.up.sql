-- Jam operasional: dukungan "buka 24 jam" eksplisit.
-- Sebelumnya 24 jam bersifat implisit (close <= open di engine) & rancu dengan
-- kasus lewat tengah malam. Kolom ini memisahkan niat "buka 24 jam" dari
-- "tutup dini hari" (overnight, ditangani engine saat close < open).
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS is_24h BOOLEAN NOT NULL DEFAULT FALSE;
