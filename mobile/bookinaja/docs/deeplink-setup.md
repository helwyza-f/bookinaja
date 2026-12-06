# Deep Link Setup (Bookinaja)

Sistem deep-link terpusat: **satu router** ([lib/ui/deep_link_service.dart]) untuk
tautan masuk (app_links) **dan** notifikasi FCM ([lib/ui/push_service.dart] →
`handleFcmData`). Semua diarahkan ke `handleUri(Uri)`.

## Pola tautan yang dikenali
| Tautan | Aksi |
|--------|------|
| `bookinaja://order/<id>` atau data FCM `{order_id}` | Detail order kasir |
| `bookinaja://home` | Beranda sesuai sesi staff/customer |
| `bookinaja://notifications` | Inbox notifikasi sesuai sesi |
| `bookinaja://staff/bookings` | Daftar booking staff (jika mode/izin tersedia) |
| `bookinaja://staff/operations` | POS, operasi, atau pesanan sesuai mode tenant |
| `bookinaja://staff/reports` | Laporan staff (jika tersedia) |
| `bookinaja://customer/discover` | Jelajah customer |
| `bookinaja://customer/activity` | Aktivitas customer |
| `bookinaja://customer/favorites` | Favorit customer |
| `bookinaja://tenant/<slug>` | Profil tenant |
| `https://bookinaja.com/verify-email?token=…` | Verifikasi email akun → login |
| `https://bookinaja.com/admin/verify-email?token=…` | Verifikasi email owner → login |
| `https://bookinaja.com/reset-password?token=…` | Layar set password baru |
| FCM data `{deep_link: "bookinaja://..."}` | Diarahkan ke tautan tsb |

## Yang SUDAH jalan tanpa konfigurasi tambahan
- **Custom scheme `bookinaja://`** (Android intent-filter + iOS CFBundleURLSchemes)
  - self-contained. FCM deep-link & `bookinaja://order/<id>` langsung berfungsi.
- **FCM tap** → router yang sama.

## Yang perlu dituntaskan agar tautan HTTPS (email) buka app
Tautan email pakai `https://bookinaja.com/...`. Agar membuka app (bukan hanya
browser), perlu **App Links (Android)** & **Universal Links (iOS)**:

### 1) Host file verifikasi (server web bookinaja.com) - ANDROID
`frontend/public/.well-known/assetlinks.json` sudah **terisi fingerprint DEBUG**:
`B1:11:71:...:67:95`.

> ⚠️ PENTING soal signing: `android/app/build.gradle` saat ini memakai
> `signingConfig = signingConfigs.getByName("debug")` - semua build (termasuk
> "release") ditandatangani key **debug**, jadi fingerprint di atas berlaku
> untuk build yang kamu bagikan sekarang. **Sebelum publish ke Play Store**,
> buat release key (atau pakai Play App Signing) lalu **tambahkan** SHA-256-nya
> ke array `sha256_cert_fingerprints` (boleh lebih dari satu):
> - Release keystore: `keytool -list -v -keystore <release.keystore> -alias <alias>`
> - Play App Signing: Play Console → App integrity → App signing (salin SHA-256).

Deploy frontend, lalu verifikasi live:
- `https://bookinaja.com/.well-known/assetlinks.json` (harus 200, JSON persis)
- Cek Google: https://developers.google.com/digital-asset-links/tools/generator
  atau `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://bookinaja.com&relation=delegate_permission/common.handle_all_urls`

Setelah file live & benar, Android akan `autoVerify` App Links otomatis (mungkin
perlu re-install app). Tanpa file, custom scheme `bookinaja://` tetap jalan.

### 2) iOS Universal Links - DITUNDA
`apple-app-site-association` → butuh Apple **Team ID** & akun Apple Developer
sendiri (saat ini akun masih milik PT). Ditunda; custom scheme `bookinaja://`
tetap berfungsi di iOS untuk FCM. Isi `REPLACE_WITH_APPLE_TEAM_ID` + sajikan
tanpa ekstensi (Content-Type `application/json`) saat akun sudah siap.

Verifikasi live:
- `https://bookinaja.com/.well-known/assetlinks.json`
- `https://bookinaja.com/.well-known/apple-app-site-association`

Saat akun Apple siap: tambah capability **Associated Domains** di target Runner
(`applinks:bookinaja.com`) via Xcode. Android tak perlu langkah tambahan -
`autoVerify="true"` sudah di manifest.

### 3) Tautan email backend - sudah siap
Link email sudah `https://bookinaja.com/...` (via `PlatformURL`). Begitu App
Links (Android) aktif, tautan yang sama otomatis membuka app bila terpasang;
fallback ke web bila tidak. Tak perlu ubah backend.

## Uji
- Custom scheme (langsung): `adb shell am start -a android.intent.action.VIEW -d "bookinaja://order/123"`
- App Links (setelah hosting): buka `https://bookinaja.com/reset-password?token=x`
  dari catatan/WA di device → harus tawarkan/masuk app.
- iOS: kirim link ke Notes, tap.
