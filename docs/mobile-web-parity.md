# Matriks Paritas Mobile → Web (surface merchant/owner)

> Acuan: **mobile Flutter** (`mobile/bookinaja/lib/screens`) sebagai source of truth.
> Target: **web dashboard** (`frontend/src/app/(dashboard)/[tenant]/admin/(internal)`).
> Keduanya memanggil satu backend Go yang sama, jadi kontrak API sebagian besar otomatis konsisten.
> Disusun: 2026-09-26.

## Ringkasan eksekutif

Setelah audit file-per-file + pencocokan endpoint, **web sudah pada paritas fitur ~95%** dengan mobile.
Hanya ada **1 gap fitur nyata** dan **1 gap kedalaman UX**. Sisanya adalah kapabilitas yang
memang wajar khusus-mobile (kamera/scanner) - bukan kekurangan yang perlu dikejar.

| Kategori | Jumlah |
|---|---|
| Gap fitur nyata (harus dikerjakan) | **1** - Pricing Rules management |
| Gap kedalaman UX (opsional) | **1** - Payment Setup Wizard (web hanya "nudge") |
| Wajar khusus-mobile (tidak dikejar) | Scanner QR kasir, WebView bayar |
| Sudah paritas | Semua domain lain |

---

## Gap yang harus dikerjakan

### 1. Pricing Rules (Aturan Harga Fleksibel) - DIHAPUS
> 26 Des 2026: Aturan harga dan Promo BOGO dihentikan di web, app, dan server. Catatan di bawah hanya riwayat.

- **Mobile:** `pricing_rules_screen.dart` - CRUD penuh (happy-hour / peak berbasis waktu, per-resource / semua, efek persen/nominal, prioritas, aktif/nonaktif). Fitur Pro (`pricing_rules_flexible`).
- **Web:** Tidak ada UI manajemen. Web hanya *mengonsumsi* hasilnya:
  - `/public/pricing/preview` (harga efektif server-authoritative di landing & detail booking)
  - `/admin/resources/pricing-catalog` (baca saat buat booking)
- **Backend (sudah siap):** `GET/POST /admin/pricing-rules`, `PUT/DELETE /admin/pricing-rules/:id`
  (guard: `PermissionSettingsContent` + fitur `pricing_rules_flexible`).
- **Kontrak field:** `id, name, active, priority, scope(all|resource), resource_id, days[0..6], start_minute(0..1440), end_minute, effect_type(percent|amount), effect_value(+naik/-turun)`.
- **Prioritas: TINGGI.** Merchant bisa atur dynamic pricing di HP tapi tidak di web.

### 2. Payment Setup Wizard - GAP KEDALAMAN (opsional)
- **Mobile:** `payment_setup_wizard_screen.dart` - wizard multi-langkah terpandu (`GET /admin/payment-setup/status`).
- **Web:** hanya `PaymentSetupNudge` di dashboard (`/admin/payment-setup/status` + `/snooze`) - status + ajakan, bukan wizard bertahap.
- **Prioritas: RENDAH.** Fungsional sudah bisa lewat halaman `settings/pembayaran`; wizard hanya UX onboarding.

---

## Matriks per domain (sudah paritas kecuali ditandai)

| Domain | Mobile (screen) | Web (route) | Status |
|---|---|---|---|
| Dashboard | dashboard | `/admin/dashboard` | ✅ |
| Bookings | bookings, create_booking, booking_detail | `/admin/bookings`, `/bookings/new`, `/bookings/[id]` (+ calendar, +payment) | ✅ web lebih kaya |
| DP booking | booking_dp_settings | `settings/pembayaran` (kebijakan) | ✅ |
| Pembatalan | cancellation_settings | `settings/cancellation` | ✅ |
| Kasir/POS | kasir, kasir_open_orders, kasir_order_detail, pos_payment_sheet | `/admin/kasir`, `/kasir/pesanan`, `/kasir/pesanan/[id]`, `/pos`, `/pos/menu` | ✅ |
| Riwayat kasir | kasir_history | `reports/transactions` | ✅ |
| Scan QR kasir | kasir_scan_screen | - | 📱 khusus-mobile (kamera) |
| Cash drawer | cash_drawer_settings | `settings/cash-drawer` | ✅ |
| Sesi kas (buka/tutup/masuk-keluar) | cash_session_sheet | via `/admin/cash/session/open|close|current|movement` | ✅ |
| Rekap kas | rekap_kas | `reports/cash-sessions` | ✅ |
| Z-Report | z_report | `reports/cash-sessions/[id]` | ✅ |
| Inventory | inventory, inventory_settings | `/admin/inventory` | ✅ |
| Recipe | recipe_editor | inventory → `RecipeEditorDialog` | ✅ |
| F&B menu | fnb_menu | `/admin/fnb`, `settings/menu`, `pos/menu` | ✅ |
| Terima pesanan (publish F&B) | dinein_publish | `settings/terima-pesanan` | ✅ |
| Meja & QR | tables_admin | `settings/meja` | ✅ |
| Customers | customers, customer_detail, customer_form | `/admin/customers` (+CRM `settings/crm`) | ✅ |
| Pengeluaran | expenses | `/admin/expenses`, `expenses/[id]` | ✅ |
| Laporan | reports | `/admin/reports` (+revenue/customers/expenses/transactions) | ✅ web lebih kaya |
| Analitik lanjutan | advanced_analytics | `/admin/analytics`, `settings/analytics` | ✅ |
| Resources | resources, resource_detail | `/admin/resources`, `resources/[id]` | ✅ |
| **Pricing Rules** | **pricing_rules** | **-** | ❌ **GAP (lihat atas)** |
| Promo | promo_settings, promo_form | `settings/promo`, `/new`, `/[id]` | ✅ |
| Feedback | feedback_settings | `settings/feedback`, `/admin/feedback` | ✅ |
| Notifikasi | admin_notifications, notification_detail | `/admin/notifications` | ✅ |
| Profil bisnis | business_profile_hub, business_basic/identity/info/branding | `/admin/brand`, `settings/bisnis` | ✅ |
| Tema landing | business_theme | via `/admin/page-builder` (paritas dinyatakan di kode) | ✅ |
| Discovery | business_discovery | `settings/discovery` (+insights/posts/profile) | ✅ |
| Page builder / landing | business_landing, landing, landing_preview | `/admin/page-builder`, `settings/page-builder` | ✅ |
| Jam operasional | operating_hours | `settings/bisnis` → operations-section | ✅ |
| Lokasi (peta) | location_picker | dalam `settings/bisnis` | ✅ |
| Mode aplikasi | app_mode_settings | `settings/menu` (`app_mode`) | ✅ |
| Pembayaran hub | payment_settings_hub | `settings/pembayaran` | ✅ |
| Payment gateway | payment_gateway_settings | `settings/payment-gateway` | ✅ |
| Metode bayar | payment_methods_settings | `settings/payment-methods` | ✅ |
| **Payment setup wizard** | **payment_setup_wizard** | PaymentSetupNudge (dashboard) | ⚠️ **kedalaman** |
| WebView bayar | payment_webview | - | 📱 khusus-mobile |
| Nota/struk | receipt_settings | `settings/nota` | ✅ |
| Langganan | subscription, paywall, manual_subscription_payment, subscription_history, subscription_payment_detail | `settings/billing` (+subscribe/checkout) | ✅ |
| QRIS Bookinaja | qris_bookinaja_hub, qris_bookinaja | `settings/qris-bookinaja` | ✅ |
| Saldo Bookinaja | saldo_bookinaja | `settings/saldo-bookinaja` | ✅ |
| Staff & akses | staff_access, staff_account | `settings/staff` | ✅ (endpoint identik) |
| Akun owner | owner_account_settings | `settings/akun` | ✅ |
| Setelan lanjutan | advanced_settings | tersebar di `settings/*` | ✅ (grouping beda) |
| Log aktivitas | activity_log | `settings/log-aktivitas` | ✅ |
| Bantuan | help_support | `/admin/help` | ✅ |
| Onboarding | onboarding, onboarding_progress | `app/onboarding` | ✅ |
| Workspace | create_workspace, workspace_picker | `app/workspaces`, `settings/workspaces` | ✅ |
| Auth | login, signup, forgot, reset, splash | `auth/*` | ✅ |

### Fitur yang justru web-lebih-dulu (mobile belum punya layar khusus)
Bukan bagian arah mobile→web, dicatat untuk kelengkapan: `community/discord`, `devices` (`/admin/devices`), `referral` (`settings/referral`), sebagian `growth` (feed/insights/posts/profile).

---

## Rencana kerja
1. ✅ **Pricing Rules web** - `settings/pricing-rules/page.tsx` (list + Dialog CRUD, feature-gate `pricing_rules_flexible`, validasi & label meniru mobile), terdaftar di `admin-nav-config` grup `sell`. Type-check lolos. *(verifikasi runtime butuh sesi tenant Pro yang login)*
2. ✅ **Payment Setup Wizard web** - `settings/payment-setup/page.tsx` (hero kesiapan + langkah WAJIB metode manual + OPSIONAL gateway, auto-refresh saat tab kembali fokus), meniru `payment_setup_wizard_screen.dart`. Ditautkan sbg tile pertama di hub `settings/pembayaran`; route gate ditambah di `admin-access.ts`. Type-check lolos. *(verifikasi runtime butuh sesi tenant login)*
