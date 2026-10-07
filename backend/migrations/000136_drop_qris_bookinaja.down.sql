-- Irreversible: penghapusan fitur QRIS Bookinaja (tabel rekonsiliasi, ledger,
-- withdrawal, auto-withdraw, consent T&C, dan metode bookinaja_qris_static)
-- tidak dapat dipulihkan karena datanya sudah di-drop. Down dibiarkan no-op
-- agar tooling migrate tetap konsisten; untuk mengembalikan skema lama,
-- re-apply migrasi 000106–000111 secara manual.
SELECT 1;
