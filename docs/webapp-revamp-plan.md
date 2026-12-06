# Webapp Revamp - Rencana & Sisa Langkah

**Tujuan:** mirror mobile app → webapp (`frontend/`) agar konsisten. Mulai dari
register/onboarding, prioritas **Tenant Admin panel**.

**Keputusan:**
- Design system: **shadcn existing + samakan nuansa** (bukan port token BK mobile).
- Fokus: Redesign UI/UX + restrukturisasi IA/routing.
- Sumber kebenaran = **mobile app**.

**Konvensi:** frontend deploy via CI (push `main` → build+deploy ~7 menit).
Backend sebagian besar sudah ada (dipakai mobile) → revamp ini terutama frontend.

---

## Alur account-first (mobile = target)

1. **Signup** - Nama · Email · Password (+ Google). Akun aktif tanpa verifikasi
   (verifikasi di-gate saat publish).
2. **Create Workspace** - 2 langkah: (1) Nama + Alamat(slug), (2) Mode aplikasi
   (`app_mode`: booking_pos/booking_only/pos_only) + Bidang usaha (kategori).
3. **Setup Bisnis** - checklist `GET /admin/tenant/onboarding-summary` **di dalam
   admin** (mode-aware): identity → location → visual → resources|menu → payments
   → verify_email. Bukan step-machine terpisah.
4. **Admin hub** (`more_hub`) - operasional + settings, grup berbasis niat.

---

## Status fase

- ✅ **Fase 1 - Register + Create Workspace** (commit `9f1cecb4`)
  - `/signup`: tambah field **Nama** → `/auth/signup` (backend `SignupReq` sudah terima `name`).
  - `/app/workspaces/new`: jadi **2 langkah** + kirim `app_mode` (backend `CreateWorkspaceReq` sudah dukung).
  - `auth-client.signupAccount` & `workspace-client.createWorkspace` diperluas.

- ✅ **Fase 2 - Setup Bisnis** (commit `54e1103a`)
  - Temuan: mobile Setup Bisnis = checklist `onboarding-summary` **di dalam admin**
    (web dashboard sudah merender-nya), BUKAN step-machine akun `workspace_onboarding_states`.
  - Arahkan funnel ke `/admin/dashboard` via `getTenantAdminEntryUrl`:
    create workspace sukses, `/app/onboarding` hub, dan daftar workspaces.
  - Step-machine `/app/onboarding/*` ditinggalkan (file belum dihapus → cleanup menyusul).

---

## Sisa langkah

### Fase 3 - Tenant Admin IA (mirror `more_hub`) - PRIORITAS
Restrukturisasi navigasi/IA (bukan redesign visual). Backend: nol.

**Target grup (berbasis niat, mirror mobile):**

| Grup | Isi target |
|---|---|
| KELOLA | Customer · Resource · Menu F&B · Meja/Pesan di Meja |
| JUALAN & LAYANAN | POS/Kasir · Terima pesanan · Promo & voucher |
| KEUANGAN | Laporan · Biaya · Pembayaran & kebijakan (Metode Bayar + Gateway + Kebijakan + Nota) |
| TAMPILAN & HALAMAN | Profil bisnis (Informasi Usaha→Identitas→Lokasi→Halaman&tampilan→Branding) · Page Builder · Feed/Discovery · Postingan |
| SISTEM & AKUN | Staff & akses · Mode Aplikasi · Akun · Billing · Umpan balik · Log aktivitas · Smart Point · Discord · Bantuan |

- ✅ **3a - Reorganisasi nav** (commit `57eb265f`): `admin-nav-config.ts` → 5
  grup niat (`manage/sell/finance/appearance/system`) + export
  `SETTINGS_GROUP_ORDER`; label disamakan mobile (Menu→Menu F&B, Bisnis→Profil
  bisnis, Mode F&B→Mode Aplikasi, Staff→Staff & akses, Promo→Promo & voucher,
  Account→Akun); `settings/page` bucket 5 grup; `settings-sidebar` render header
  per-grup (dulu flat). Consumer `group` cuma `settings/page` (verified).
- ✅ **Mode-aware sidebar utama** (commit `9c22a790`): field `modes` di
  `operationalNavItems` - `booking_only` sembunyikan POS/Kasir/Menu F&B;
  `pos_only` sembunyikan Kalender/Bookings/Resources. Filter di `sidebar.tsx` &
  `mobile-nav.tsx` via `appMode`.
- ✅ **3b - Profil Bisnis hub** (commit `1c43c756`): `settings/bisnis` dari satu
  halaman scroll → hub tile + layar fokus (state `active`), reuse komponen section
  apa adanya. Catatan: masih satu route (`/admin/settings/bisnis`) dgn detail via
  state, belum sub-route per area (mirror mobile cukup dari sisi IA/flow).
- ✅ **3c - Bantuan & Dukungan** (commit `d12a9cf7`): halaman `/admin/help`
  (kontak WA/email, panduan & kebijakan, FAQ) + util-nav "Guide"→"Bantuan".
  Rute `/admin/guide` lama sudah dihapus (commit `5cb7cb2e`).

### Fase 4+ - Redesign layar admin per kelompok
Redesign UI per grup (shadcn, samakan nuansa mobile). Pecah file raksasa sekalian.

- ✅ **Sidebar utama dikelompokkan** (commit `8213281d`): header grup niat
  (Dashboard → Layanan & Jualan → Kelola → Keuangan) via `MAIN_NAV_GROUP_ORDER`
  + render di `sidebar.tsx`. Menutup gap Fase 3 (5-grup kini di sidebar & settings).
- ✅ **Dashboard stage 1** (commit `ed8d132e`): cabut editor welcome (2418→1673).
  Pasca-cabut, dashboard SUDAH selaras urutan mobile (Header+Hero+Quick+Stats →
  Setup → Live → panel operasional + cabang first-run). **Verdict stage 2
  (ekstraksi sections/restyle): DITUNDA** - churn tinggi, nilai terlihat rendah,
  risiko di layar high-traffic. Kerjakan hanya kalau ada kebutuhan nyata.
- ⬜ **POS/Kasir - pecah `pos-control-hub` (~3046 baris).** Sudah dipetakan; batas
  komponen rapi → rencana pecah (tanpa ubah logika):
  `pos-format.ts` (formatIDR, status label, time helpers),
  `use-midtrans-snap.ts`, `payment-method-parts.tsx` (Selector/Details + ikon/hint),
  `pending-payment-attempt-card.tsx`, `timed-booking-control-hub.tsx`
  (TimedBookingControlHub+Inner ~1400 baris), `direct-sale-control-hub.tsx`
  (+DirectSaleCatalogDialog); sisakan `pos-control-hub.tsx` = dispatcher
  `POSControlHub` + tipe/impor bersama. Delicate (46 hook, banyak simbol shared) →
  satu sesi fokus tersendiri.
- ⬜ **Bookings/Kalender** - belum disentuh.
- ⬜ **Pecah file raksasa lain:** page-builder (~3457), marketing landing (~2344),
  booking detail (~2173).

### Mirror setting mobile → web - tutup 4 gap
Audit `more_hub.dart` (sumber kebenaran) vs nav web menemukan 4 setting mobile yg
belum ada di web. Semua backend sudah ada; hanya UI web yg dibuat.
- ✅ **Cash Drawer** (`settings/cash-drawer`) - mirror `cash_drawer_settings_screen`.
  GET/PUT `/admin/cash/settings`. Tanpa tombol "tes buka laci" (web tak drive printer
  thermal). Tile ditambah di hub Pembayaran (modes `pos_only`/`booking_pos`).
- ✅ **Terima pesanan customer** (`settings/terima-pesanan`) - mirror
  `dinein_publish_screen`. Master switch `fnb_published` + etalase katalog + alur bayar
  (pay_first/pay_later) + readiness blocking/warnings. Endpoint: `tenant/dinein-readiness`,
  `tenant/onboarding-summary`, `tenant/publish|unpublish`, `tenant/fnb-publish`,
  `tenant/self-order-timing`. Nav grup `sell`, modes F&B.
- ✅ **Meja & QR** (`settings/meja`) - mirror `tables_admin_screen`. CRUD meja + toggle +
  rotate token + hapus, QR via `qrcode.react` (baru: dep ditambah), unduh PNG + salin link,
  URL apex `https://<apex>/table/<token>`. Endpoint `/tables*` + `/admin/profile`
  (fnb_published). Nav grup `sell`, modes F&B.
- ✅ **Log aktivitas** (`settings/log-aktivitas`) - mirror `activity_log_screen`.
  GET `/admin/settings/activity`, label map + ikon + relative time. Nav grup `system`.
- Infra: filter `modes` ditambahkan ke `settings-sidebar/tabs/mobile-nav` (item settings
  pertama yg mode-gated); `settings-center-frame` sengaja tak difilter (resolusi header saat
  akses langsung).

---

## Referensi teknis

**Onboarding-summary** (`backend .../tenant/service.go` `GetTenantOnboardingSummary`):
step ids mode-aware - `identity, category(safety), location, visual,
resources|kasir_products, payments, verify_email`. Href → rute admin
(`/admin/settings/bisnis`, `/admin/resources`, `/admin/fnb`,
`/admin/settings/payment-methods`, `/admin/account`).
Endpoint: `GET /admin/tenant/onboarding-summary` (ownerAdmin).

**Masuk admin dari root:** `getTenantAdminEntryUrl(slug, "/admin/dashboard")`
(`src/lib/workspace-entry.ts`) - handle subdomain prod + bridge lokal.

**Nav config:** `src/components/dashboard/admin-nav-config.ts` (punya field `modes`
untuk mode-gating). Settings UI: `settings-sidebar.tsx`, `settings-center-frame.tsx`.

**Hotspot file raksasa (kandidat pecah saat redesign):** page-builder 3457,
pos-control-hub 3046, admin dashboard 2417, marketing landing 2344, booking detail 2173.

**Duplikasi routing - DIPERIKSA, verdict: BIARKAN (2026-09-16).** Ternyata alias
/redirect yang disengaja, bukan kode kembar:
- Discovery kanonik `/discovery` (+ `[postId]`); `/jelajah` & `/tenants` = redirect
  ke `/discovery`; `/discover/posts/[postId]` = redirect URL post lama.
- Tenant kanonik subdomain `<slug>.bookinaja.com`; `/t/[slug]` = fallback apek +
  target App/Universal Links; `/tenant/[slug]` = re-export `/t/[slug]`, DIBUTUHKAN
  deep-link mobile (`deep_link_service.dart` tangkap `tenant/` & `t/`).
- Nol link internal → eksis untuk deep-link/SEO/URL legacy. Hapus = putus link
  tersebar tanpa untung. Skip.

**Cleanup - SELESAI (commit `5cb7cb2e`):** dihapus `/admin/guide` (+ rule
admin-access) & step-machine `/app/onboarding/{business,resource,payments,
template,first-booking,done}` + `onboarding-step-screen.tsx`. Disimpan
`/app/onboarding/page.tsx` (redirect hub, safety-net `?next=`).
