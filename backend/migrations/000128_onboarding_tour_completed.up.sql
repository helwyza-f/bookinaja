-- Flag server-side untuk First-run Product Tour (Lapis B): coach-marks yang
-- menyorot UI dashboard sekali seumur akun. NULL = belum pernah selesai/ditutup.
-- Terpisah dari onboarding_guided_completed_at (Guided Setup Flow / Lapis A).
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS onboarding_tour_completed_at timestamptz;
