-- Media sosial fleksibel (Fase B robustness): daftar platform tambahan
-- (Facebook, X/Twitter, YouTube, Website, dll) sebagai [{platform, handle}].
-- instagram_url & tiktok_url TETAP (dipakai rendering halaman publik) — kolom
-- ini melengkapi, bukan menggantikan. Default '[]' → aman di-scan JSONB.
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS socials JSONB NOT NULL DEFAULT '[]'::jsonb;
