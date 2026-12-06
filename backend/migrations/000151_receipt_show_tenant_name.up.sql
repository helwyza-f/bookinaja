-- receipt_show_tenant_name: toggle tampil/sembunyi NAMA TENANT (dari profil,
-- read-only) di header nota. Berguna saat nota tak punya logo (teks WA) agar
-- tak "menggantung" cuma alamat. Nilai nama diambil dari tenants.name, tak bisa
-- diubah dari setelan nota - hanya on/off. Default true → nama tampil (perilaku
-- lama sebelum baris nama dihapus).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS receipt_show_tenant_name boolean NOT NULL DEFAULT true;
