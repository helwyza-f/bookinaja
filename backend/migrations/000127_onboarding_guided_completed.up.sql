-- Flag server-side untuk Guided Setup Flow (walkthrough onboarding pasca create
-- workspace). NULL = belum pernah menyelesaikan/menutup alur terpandu; timestamp
-- = sudah. Lintas-device, terpisah dari is_published (owner bisa menutup alur
-- terpandu tanpa/sesudah terbit).
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS onboarding_guided_completed_at timestamptz;
