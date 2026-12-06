-- Catatan CRM per-customer (owner) - preferensi, alergi, riwayat, dll.
-- Global di record customer (selaras dgn tier/loyalty yang juga global);
-- cukup untuk SMB di mana satu customer umumnya milik satu tenant.
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';
