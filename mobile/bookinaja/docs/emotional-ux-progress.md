# Emotional UX — Progress (branch `feat/emotional-ux`)

Status per commit `b05dda5c` (feat(ux): sistem emotional — infra). Dokumen ini
supaya progress kebaca dari workspace mana pun setelah `git pull`.

## Ringkasan
Sistem "sentuhan emosional + umpan balik" untuk admin mobile: **maskot**,
**haptic**, **suara**, dan **sistem status** (success/error/warning/info).
Semua **infra + wiring sudah jadi & jalan dengan fallback** — tinggal aset
(gambar maskot + file suara) yang belum dibuat.

## ✅ Sudah selesai (infra + wiring)
- **Haptics** — `lib/ui/haptics.dart` (`BkHaptic.light/selection/success/warning/error`),
  gated oleh toggle. Dipasang di cart add/remove (`pos_controller.dart`) &
  ganti 2 pemakaian ad-hoc (`fnb_menu_screen`, `resources_screen`).
- **Setting umpan balik** — `lib/data/feedback_settings.dart`
  (`BkFeedbackSettings`, shared_preferences; haptic default ON, suara OFF),
  di-load di `main.dart`. Layar `lib/screens/feedback_settings_screen.dart` +
  tile "Umpan balik & suara" di `settings_hub.dart`.
- **Maskot (sistem)** — `lib/ui/mascot.dart` (`enum MascotPose`, widget
  `Mascot`) dengan **fallback ikon** bila aset belum ada. Disematkan di
  `StateView` (empty state): kasir, booking, customer.
- **Sistem status** — `lib/ui/status.dart` (`BkStatus.sheet` success/error/
  warning/info) → memicu maskot + haptic + suara. Sheet hasil pembayaran kasir
  (`kasir.dart` `_showResult`) sudah dialihkan ke sini.
- **Suara (infra)** — `lib/ui/sound.dart` (`BkSound`, audioplayers, best-effort,
  gated). Dep `audioplayers` sudah ditambah di `pubspec.yaml`.
- **Konsolidasi** — 3 definisi `StateView` duplikat → satu di `lib/theme.dart`
  (+ slot `mascot`). Duplikat di `booking_dp_settings.dart` &
  `payment_setup_wizard_screen.dart` sudah dihapus.
- **pubspec** — deklarasi `assets/mascot/` & `assets/sound/` + README kontrak.

`flutter analyze` bersih (hanya 5 info lama pra-ada).

## ⬜ Belum — ASET (dibuat user, tinggal drop-in)
Sistem baca aset yang **ada**; yang belum ada otomatis fallback (ikon / diam).

**Maskot** → `assets/mascot/<pose>.png`, PNG transparan **512×512**:
- [ ] `empty.png`      (prioritas — empty state umum)
- [ ] `success.png`    (prioritas — bayar diterima / terbit)
- [ ] `error.png`      (prioritas — gagal / koneksi putus)
- [ ] `happy.png`      (prioritas — sapaan)
- [ ] `no_result.png`  (hasil cari kosong)
- [ ] `working.png`    (kasir/katalog kosong)
- [ ] `thinking.png`   (loading/memproses)
- [ ] `sleeping.png`   (idle/offline)

**Suara** → `assets/sound/<event>.mp3`, < 1 dtk, lembut:
- [ ] `success.mp3`
- [ ] `error.mp3`
- [ ] `notify.mp3`

> Nama file HARUS sama dengan enum di `lib/ui/mascot.dart` & `lib/ui/sound.dart`.
> Setelah taruh file → `flutter pub get` → langsung muncul/berbunyi (suara perlu
> di-ON-kan di Pengaturan > Umpan balik & suara).

## ⬜ Belum — WIRING lanjutan (opsional, kode)
- [ ] Hook suara **"pesanan masuk" (notify)** via realtime di
      `pos_feed_controller.dart` (hati-hati: jangan bunyi untuk aksi sendiri).
- [ ] Sematkan maskot di lebih banyak empty state (operations/POS, reports,
      activity log, staff, dll).
- [ ] Haptic di titik lain: checkout sukses/gagal (via `BkStatus` sudah dapat),
      ganti tab nav, pull-to-refresh, tekan CTA utama.
- [ ] Pertimbangkan maskot di hero: onboarding, dashboard kosong, "bisnis
      tayang".

## Cara lanjut
1. Buat aset sesuai checklist → taruh di `assets/mascot/` & `assets/sound/`.
2. `flutter pub get` lalu jalankan; cek empty state & sheet status.
3. Kerjakan WIRING lanjutan bila perlu.
4. Merge `feat/emotional-ux` → `main` saat puas (A–C tak butuh aset; suara bisa
   menyusul).
