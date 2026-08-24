# Deep Link Setup (Bookinaja)

Sistem deep-link terpusat: **satu router** ([lib/ui/deep_link_service.dart]) untuk
tautan masuk (app_links) **dan** notifikasi FCM ([lib/ui/push_service.dart] →
`handleFcmData`). Semua diarahkan ke `handleUri(Uri)`.

## Pola tautan yang dikenali
| Tautan | Aksi |
|--------|------|
| `bookinaja://order/<id>` atau data FCM `{order_id}` | Detail order kasir |
| `https://bookinaja.com/verify-email?token=…` | Verifikasi email akun → login |
| `https://bookinaja.com/admin/verify-email?token=…` | Verifikasi email owner → login |
| `https://bookinaja.com/admin/reset-password?token=…` | Layar set password baru |
| FCM data `{deep_link: "bookinaja://..."}` | Diarahkan ke tautan tsb |

## Yang SUDAH jalan tanpa konfigurasi tambahan
- **Custom scheme `bookinaja://`** (Android intent-filter + iOS CFBundleURLSchemes)
  — self-contained. FCM deep-link & `bookinaja://order/<id>` langsung berfungsi.
- **FCM tap** → router yang sama.

## Yang perlu dituntaskan agar tautan HTTPS (email) buka app
Tautan email pakai `https://bookinaja.com/...`. Agar membuka app (bukan hanya
browser), perlu **App Links (Android)** & **Universal Links (iOS)**:

### 1) Host file verifikasi (server web bookinaja.com)
Sudah disiapkan template di `frontend/public/.well-known/`:
- `assetlinks.json` → isi `sha256_cert_fingerprints` dengan fingerprint
  sertifikat **release** app (dan upload key bila pakai Play App Signing).
  Ambil dgn: `keytool -list -v -keystore <release.keystore> -alias <alias>`
  atau dari Play Console → App integrity → App signing.
- `apple-app-site-association` → ganti `REPLACE_WITH_APPLE_TEAM_ID` dgn Apple
  Team ID (Apple Developer → Membership). Sajikan **tanpa ekstensi**,
  Content-Type `application/json` (Next.js: tambah header di next.config bila perlu).

Verifikasi live:
- `https://bookinaja.com/.well-known/assetlinks.json`
- `https://bookinaja.com/.well-known/apple-app-site-association`

### 2) iOS: Associated Domains (Xcode)
Tambah capability **Associated Domains** di target Runner:
`applinks:bookinaja.com`. (Butuh akun Apple Developer berbayar.)
Android tak perlu langkah tambahan — `autoVerify="true"` sudah di manifest.

### 3) (Opsional) Ubah tautan email backend
Sudah `https://bookinaja.com/...` (via `PlatformURL`). Bila App/Universal Links
aktif, tautan yang sama otomatis membuka app bila terpasang; fallback ke web
bila tidak.

## Uji
- Custom scheme (langsung): `adb shell am start -a android.intent.action.VIEW -d "bookinaja://order/123"`
- App Links (setelah hosting): buka `https://bookinaja.com/admin/reset-password?token=x`
  dari catatan/WA di device → harus tawarkan/masuk app.
- iOS: kirim link ke Notes, tap.
