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

## ✅ ASET — sudah terisi
Format webp/mp3 (dioptimalkan). Sumber hi-res disimpan di `_src/` (gitignore).

**Maskot** → `assets/mascot/<pose>.webp` (tinggi 512px, rasio dijaga):
- [x] `empty` `success` `error` `happy` `no_result` `working` `thinking`
- [ ] `sleeping` — belum ada pose tidur → fallback ikon (aman)

**Suara** → `assets/sound/<event>.mp3` (mono, dinormalisasi −15 LUFS):
- [x] `success.mp3` (~1.0s) · `error.mp3` (~0.5s) · `notify.mp3` (~1.0s)

> Nama file HARUS sama dengan enum di `lib/ui/mascot.dart` (webp) &
> `lib/ui/sound.dart` (mp3). Suara perlu di-ON-kan di Pengaturan > Umpan balik.

## ✅ WIRING lanjutan — selesai
- [x] Hook **notify** "pesanan masuk" via realtime di
      `pos_feed_controller.dart` (`_onRealtimeEvent`): bunyi hanya untuk event
      `*.created` / `payment.received/succeeded`, dengan **mute window 5 dtk**
      (`PosFeedController.muteIncomingSound()`) yang dipasang `pos_controller`
      di tiap aksi tulis lokal → tak bunyi untuk aksi sendiri.
- [x] Maskot di **semua 49 StateView** (empty/no_result/error) di seluruh app —
      audit tuntas, tak ada yang tersisa.
- [x] **Success screen design system** — `lib/ui/success_screen.dart`
      (`BkSuccess.show`): layar sukses penuh, maskot beranimasi (elastic in) +
      ring, confetti lembut sekali jalan (CustomPainter, tanpa dependency),
      angka hero opsional, kartu rincian, aksi (filled/outlined). Memicu
      haptic+suara sukses. Dipakai untuk "momen menang"; umpan balik ringan
      tetap `BkStatus.sheet`. Konsumer pertama: pembayaran lunas kasir
      (`kasir.dart _showResult`); pending tetap sheet info.
- [x] Haptic ganti-tab nav (`selection`) + tombol tengah (`light`) di
      `floating_pill_nav.dart`; checkout sukses/gagal sudah via `BkStatus`.

## ⬜ Belum — opsional (lanjutan)
- [ ] Haptic pull-to-refresh (banyak `RefreshIndicator`, perlu wrapper terpusat).
- [ ] Maskot di hero: onboarding, dashboard kosong, "bisnis tayang".
- [ ] Pose `sleeping.webp` bila mau (idle/offline).
- [ ] Naikkan momen dari `BkToast` → `BkStatus.sheet` agar berbunyi (create
      booking, pembayaran customer, dll).

## Status
`flutter analyze` bersih (hanya 5 info lama pra-ada). Aset + wiring inti jadi;
sisanya opsional. Siap di-merge / dipakai.
