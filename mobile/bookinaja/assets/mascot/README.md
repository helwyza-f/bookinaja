# Maskot Bookinaja

Taruh PNG transparan, kanvas persegi 512x512, satu file per pose:

- happy.png      - sapaan (onboarding, dashboard kosong)
- empty.png      - empty state umum (daftar kosong)      [prioritas]
- no_result.png  - hasil pencarian kosong
- error.png      - layar error / koneksi putus            [prioritas]
- success.png    - sukses (bayar diterima, bisnis terbit) [prioritas]
- thinking.png   - loading / memproses
- sleeping.png   - idle / offline
- working.png    - kasir/katalog kosong
- explore.png        - hero "Mau ke mana hari ini?" (sisi kanan header Jelajah)
- inventory_empty.png - empty state modul Stok (belum ada item dilacak)

Nama file HARUS sama dengan daftar di lib/ui/mascot.dart (enum MascotPose).
Sebelum aset ada, sistem otomatis fallback ke ikon garis.
