-- Arsip workspace oleh owner (workspace tak terpakai / dobel). Data tetap
-- utuh; workspace hilang dari picker & halaman publik offline. Dipulihkan
-- dari admin platform (archived_at = NULL).
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
