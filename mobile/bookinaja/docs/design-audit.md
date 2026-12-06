# Design Audit - Migrasi ke Token (Baseline Revamp)

> Sweep hardcoded warna + inline text style di `lib/` (211 file Dart, di luar
> `theme.dart`). Tujuan: petakan apa yang layak dimigrasi ke token `BK`/`BKText`
> **sebelum** revamp, supaya revamp cukup "flip token" dan app tidak belang.
> Angka dari `grep`/analisis statis - lihat metode di bawah.

## Ringkasan

| Metrik | Jumlah |
|---|---|
| `Color(0x…)` hardcoded (luar theme) | **96** okurensi / 36 file |
| - di antaranya **drift persis** = token yg sudah ada | **13** → ganti langsung |
| - shadow ink-based = `elev1/2/3` | **2** |
| - **non-token** (butuh token baru / one-off sah) | **81** |
| `TextStyle(fontSize:…)` inline | **926** okurensi |
| `Colors.blue/grey/…` (bukan white/black/transparent) | **0** ✅ |
| Enforcement (lint/CI) | **tidak ada** |

**Prioritas kerja terbesar = tipografi.** 926 text-style inline vs `BKText` yang
nyaris tak terpakai di luar layar baru. Warna relatif sehat.

---

## A. Token yang HILANG (bikin dulu di `theme.dart`)

Warna non-token ini **berulang & sistemik** - bukan drift, tapi nilai yang belum
punya nama. Tambahkan sebagai token supaya revamp bisa mengubahnya sekali:

| Usulan token | Hex | ×okur | Dari mana |
|---|---|---|---|
| `accentGradTop` | `#7AA2FF` | 9 | Ujung terang gradient aksen (selalu dipasang `[BK.accent, …]`) |
| `accentGradBtm` / `accentDeep` | `#1C47C9` | 4 | Ujung gelap gradient aksen |
| `shadowAccent` | `#332F6BFF` | 6 | Shadow biru di kartu aksi/hero |
| `gold` + `goldSoft` | `#B8860B` `#FBE2B0` `#F0C268` `#EAB308` | ~11 | **Loyalty / poin reward** (layar loyalty & booking customer) |
| `scrim` (skala alpha hitam) | `#00000022/33/55/AA/CC/DD` | ~15 | Overlay foto, sheet backdrop, gradient di atas gambar |
| `onImage` (skala alpha putih) | `#FFFFFF26/33/40/55/66/EA` | ~12 | Teks/glass di atas gambar/warna |

Setelah token ini ada, "other" turun dari 81 → sekitar **30 one-off sah**.

### One-off yang boleh tetap literal (jangan dipaksa token)
- **Brand pihak-ketiga**: `#4285F4` `#0F9D58` (Google sign-in). Wajib literal.
- **Konteks gelap khusus**: `#0A1020` `#10192F` `#1A181D` `#141414` `#1A1A1A`
  `#1C2450` - poster QR (`table_qr_poster.dart`), splash. App light-only; ini
  memang permukaan gelap sengaja.
- Warna sekali-pakai: `#6366F1` (indigo "Laporan"), `#7C3AED`, `#EA6D24`
  (friction) - tandai `// one-off:` biar jelas disengaja.

---

## B. Drift persis → ganti langsung (13)

Nilai identik dengan token yang **sudah ada** - cari-ganti aman:

| Hex | Ganti jadi | File utama |
|---|---|---|
| `#12B76A` ×3 | `BK.live` | onboarding_progress, dll |
| `#F5A524` ×2 | `BK.pend` | - |
| `#8A93A8` ×2 | `BK.ink3` | - |
| `#0D1526` ×2 | `BK.ink` | - |
| `#F3F5F9` ×1 | `BK.card2` | reports_screen |
| `#F04438` ×1 | `BK.crit` | - |
| `#E7EFFF` ×1 | `BK.accentSoft` | - |
| `#E2E6EE` ×1 | `BK.line` | - |
| shadow `#0A0D1526` / `#140D1526` | `BK.elev1` / `elev2` | operations, kasir_open_orders |

Sebaran: `tenant_profile_screen`(4), `reports_screen`(2), `onboarding_progress`(2),
+ 1-an di `discover_screen`, `review_widgets`, `customer_loyalty`, `mascot`,
`table_qr_poster`.

---

## C. Per-file - prioritas migrasi

Diurut dampak (warna + text inline). **txt** = jumlah `TextStyle(fontSize:…)`
inline yang kandidat pindah ke `BKText`.

| File | warna | drift | other | **txt inline** | Catatan |
|---|---:|---:|---:|---:|---|
| `screens/dashboard.dart` | 8 | 0 | 8 | 36 | Hero gradient + shadow aksen → token gradient/shadow |
| `screens/customer/tenant_profile_screen.dart` | 16 | 4 | 12 | 24 | Terberat; scrim/onImage foto + 4 drift |
| `screens/onboarding_progress_screen.dart` | 16 | 2 | 14 | 26 | Banyak warna step (15C077 dll) → sistematisasi |
| `screens/reports_screen.dart` | 4 | 2 | 2 | 48 | **txt tertinggi** - chart/label |
| `screens/resource_detail_screen.dart` | 1 | 0 | 1 | 53 | **txt tertinggi keseluruhan** |
| `screens/kasir.dart` | 4 | 0 | 4 | 26 | - |
| `screens/operations.dart` | 9 | 0(+1 elev) | 8 | 13 | Banyak warna board |
| `screens/create_booking.dart` | 2 | 0 | 2 | 36 | gold (poin) + txt |
| `screens/customer/customer_booking_flow.dart` | 2 | 0 | 2 | 33 | gold |
| `screens/promo_form_screen.dart` | 1 | 0 | 1 | 33 | txt |
| `screens/receipt_settings_screen.dart` | 2 | 0 | 2 | 30 | txt |
| `screens/staff_access_screen.dart` | 1 | 0 | 1 | 28 | gradient aksen |
| `screens/customer/customer_booking_detail_screen.dart` | 2 | 0 | 2 | 21 | gold |
| `screens/owner_account_settings.dart` | 2 | 0 | 2 | 21 | - |
| `screens/pos_payment_sheet.dart` | 1 | 0 | 1 | 21 | - |
| `screens/customer/resource_detail_screen.dart` | 4 | 0 | 4 | 18 | - |
| `screens/create_workspace_screen.dart` | 1 | 0 | 1 | 18 | gradient aksen |
| `screens/customer/discover_screen.dart` | 1 | 1 | 0 | 18 | drift only |
| `screens/customer/customer_loyalty_screen.dart` | 3 | 1 | 2 | 12 | pusat token gold |
| `ui/detail_kit.dart` | 2 | 0 | 2 | 10 | komponen bersama → dampak luas |
| `widgets/langganan_hero.dart` | 1 | 0 | 1 | 8 | gold (premium) |
| `widgets/floating_pill_nav.dart` | 1 | 0 | 1 | 1 | komponen nav bersama |
| `screens/customer/customer_profile_screen.dart` | 3 | 0 | 3 | 8 | - |
| `screens/location_picker_screen.dart` | 3 | 0 | 3 | 7 | konteks peta |
| `screens/business_profile_hub.dart` | 3 | 0 | 3 | 6 | - |
| `screens/workspace_picker_screen.dart` | 3 | 0 | 3 | 6 | - |
| `screens/splash_screen.dart` | 2 | 0 | 2 | 0 | konteks gelap (one-off ok) |
| `utils/table_qr_poster.dart` | 3 | 1 | 2 | 1 | konteks gelap (one-off ok) |
| `ui/mascot.dart` | 1 | 1 | 0 | 0 | drift only |
| _sisanya 1 warna / few txt_ | | | | | staff_account, admin_notifications, customer_detail, customers, business_branding, customer/review_widgets, kasir_open_orders |

---

## D. Urutan eksekusi yang disarankan

1. **Tambah token hilang** (bagian A) di `theme.dart` - gradient aksen, shadow
   aksen, `gold/goldSoft`, `scrim`, `onImage`. ~1 commit, nol risiko visual.
2. **Ganti 13 drift persis** (bagian B) - cari-ganti mekanis.
3. **Ganti pemakai token baru**: gradient aksen (7 file), gold (5 file),
   scrim/onImage (foto). Komponen bersama dulu (`detail_kit`,
   `floating_pill_nav`) - dampak paling luas.
4. **Tipografi (kerja terbesar)** - migrasi `TextStyle` inline → `BKText`,
   mulai dari file txt-tertinggi (`resource_detail`, `reports`, `dashboard`,
   `create_booking`, `promo_form`). Bisa bertahap per-layar.
5. **Pasang pagar** - tambah `custom_lint` rule yang menandai `Color(0x…)` &
   `TextStyle(fontSize:` mentah di `lib/screens/**` (kecuali `// one-off:`),
   supaya drift baru tercegah. Tanpa ini, audit ini akan usang lagi.

---

## Metode
- Warna: `grep -rno "Color(0x…)"` di `lib/**.dart` minus `theme.dart`, hex
  dinormalkan uppercase, dicocokkan ke palet `BK` (exact) & tint elevasi ink.
- Text: hitung `TextStyle(fontSize` per file (proksi style inline; sebagian sah
  untuk varian lokal - angka = kandidat, bukan wajib).
- Bukan jaminan 100% (ada `withValues(alpha:)`, `Color.fromARGB`, style tanpa
  `fontSize` yg tak terhitung), tapi cukup untuk memandu urutan kerja.
