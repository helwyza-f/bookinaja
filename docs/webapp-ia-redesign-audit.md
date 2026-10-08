# Webapp — Audit IA & Rancang Ulang Admin Web (Mobile → Web)

> **Scope: ADMIN WEB saja.** Sisi **customer SENGAJA tak dibuat desktop shell** — booking
> umumnya dari HP. Bagian customer di dokumen ini = konteks/arsip, bukan target kerja.
> **Tujuan dokumen:** peta *percabangan* admin mobile vs web, diagnosis kenapa web admin
> terasa "terpecah-pecah / kosong / bingung", dan **rancangan ulang IA** (page apa untuk
> apa, separation of concern) sebelum ngoding.
> **Prinsip:** (1) simple, (2) separation of concern — jangan campur, (3) jangan jauh
> beda dari mobile ("klo terlalu jauh beda jelek"), (4) **layar pertama = kerja nyata
> tenant**, bukan dashboard kosong.
> **Source of truth:** mobile Flutter (`mobile/bookinaja/lib`).
> Disusun: 2026-10-08. Status: **DRAFT untuk disepakati** (belum ada perubahan kode).

## Kasus pemicu (BW Coffee, `pos_only`)

Tenant kedai kopi yang **nyaman pakai mobile** buka web admin → mendarat di
`/admin/dashboard` yang **kosong & analitik**: "Rp 0", "Belum ada aktivitas operasional",
"Dashboard belum perlu dibaca dalam mode analitik". Untuk kedai kopi, kerja nyatanya =
**buka POS / Kasir dan catat order**, bukan baca dashboard. Jadi web terasa kosong &
bingung padahal fitur lengkap — **layar pertama salah untuk mode-nya**.

---

## 0. Ringkasan temuan (TL;DR)

Fitur sudah ~95% paritas (lihat `mobile-web-parity.md`). Masalahnya **bukan fitur,
tapi tata letak**. Mobile punya **2 tulang punggung bersih**; web memecah hal yang
sama jadi **banyak permukaan**:

| | Mobile (bersih) | Web admin sekarang (terpecah) |
|---|---|---|
| **Navigasi** | 1 bottom-nav harian + **1 hub "Lainnya"** (`more_hub`) berisi semua Kelola/Pertumbuhan/Keuangan/Pengaturan | Sidebar (primary + "Lainnya" collapsible) **＋ modal Settings** (sidebar sendiri, ~40 rute) **＋ area Growth** (nav sendiri) → **3 permukaan untuk 1 isi** |
| **Layar pertama** | Home kontekstual; kerja harian 1 tap (Pesanan/Order, Booking) | selalu `/admin/dashboard` analitik — **kosong & membingungkan** utk tenant baru / `pos_only` |

**Akar masalah:** (1) di web, "Settings" & "Growth" jadi *tempat terpisah*, padahal di
mobile semuanya satu daftar bertingkat niat; (2) **landing selalu dashboard analitik**,
bukan kerja nyata tenant sesuai mode.
*(Sisi customer di luar scope — lihat §4.2.)*

---

## 1. Peta Mobile (source of truth)

### 1.1 Admin — tulang punggung
Shell: `ui/app_shell.dart`. Bottom-nav **mode-aware** (`state/auth_controller.dart`).

**Logika mode** (`app_mode` tenant):
| Getter | Aturan |
|---|---|
| `bookingEnabled` | `app_mode != pos_only` |
| `kasirEnabled` | `pos_only`, atau `booking_pos` + `posStandalone` |
| `sessionFnbEnabled` | `booking_pos` + `posOnSession` |
| `hasPosActivity` | `kasirEnabled \|\| sessionFnbEnabled \|\| sessionAddonEnabled` |
| `isOwner` / `can(perm)` | owner lihat semua; staff per-permission |

**Bottom-nav (maks 4 + tombol tengah):**
| Slot | booking_only / booking_pos | pos_only |
|---|---|---|
| 1 | **Home** (dashboard) | **Home** |
| 2 | **Booking** (list) | **Pesanan** (open orders) |
| 3 | **POS/Operasi** (board gabungan booking+order) | **Laporan** |
| tengah (+) | **Booking baru** / **Order kasir** | **Order kasir** |
| 4 | **Lainnya** (MoreHub) | **Lainnya** |

### 1.2 Admin — hub "Lainnya" (`more_hub.dart`) = inti IA
Satu halaman scroll, dikelompokkan per **niat**, tiap tile gated `mode` + `permission`
+ badge PRO:

- **KELOLA:** Customer · Resource (booking) · Menu (F&B) · Stok & Inventory (Pro)
- **OPERASIONAL:** Meja / Pesan di Meja · Terima pesanan customer (F&B)
- **PERTUMBUHAN:** Promo & voucher · Kartu Stempel (Pro) · CRM Retensi (Pro) · Aturan harga (Pro)
- **KEUANGAN:** Laporan · Analitik lanjutan (Pro) · Biaya operasional · Pembayaran & kebijakan (hub)
- **AKUN** (staff saja): Akun saya
- **PENGATURAN:** Profil bisnis (identitas/jam/branding/tema/landing) · Nota/struk (Pro) · Cash drawer · Staff & akses (Pro) · Pengaturan lanjutan (mode app, akun owner, feedback, log)
- **footer:** Bantuan & Dukungan · Ganti workspace · Keluar · versi

> Catatan: "Pembayaran & kebijakan" dan "Profil bisnis" sendiri adalah **sub-hub**
> (bukan satu layar) — metode/gateway/QRIS/DP/pembatalan; identitas/lokasi/visual/dll.

### 1.3 Customer — shell (`customer/customer_home_shell.dart`)
4 tab, guest boleh masuk (cold-open ke Jelajah; tab lain minta login):
- **Jelajah** (discover) · **Aktivitas** (my bookings/orders) · **Favorit** · **Profil**

Layar dalam: tenant profile → resource catalog → **booking flow** → payment;
**dine-in menu** (scan meja); loyalty/kartu stempel; notifikasi; review; auth customer.

---

## 2. Peta Web sekarang

### 2.1 Admin (3 permukaan — sumber "terpecah")
1. **Sidebar** (`components/dashboard/sidebar.tsx`, `admin-nav-config.ts`)
   - Primary harian: Dashboard · Kalender/Bookings atau POS/Kasir · Laporan
   - **"Lainnya" collapsible:** Resources/Menu/Stok · Customers · Analitik · Pengeluaran · Profil bisnis · Page Builder · Refer
   - Pinned bawah: Bantuan · **Settings** (buka modal) · Upgrade
2. **Modal/Panel Settings** (`settings-sidebar.tsx`, rute `/admin/settings/*` ~40 item)
   grup niat: Kelola · Jualan · Keuangan · Tampilan · Sistem
3. **Growth** (`growth-sidebar.tsx`, `/growth/*`): Feed · Tampilan Bisnis · Postingan · Performa

→ **3 nav berbeda** (sidebar, settings, growth) menampung isi yang di mobile = **1 MoreHub**.
Field `group` & `modes` sudah mirror mobile; yang belum: **permukaannya disatukan**.

### 2.2 Customer (tersebar, tanpa shell desktop)
| Fungsi | Rute web sekarang | Mobile |
|---|---|---|
| Jelajah/discovery | `/discovery` (`/jelajah`,`/tenants` redirect), `/discover/posts/[id]` | tab Jelajah |
| Profil tenant | `/t/[slug]` (`/tenant/[slug]` re-export) | tenant_profile |
| Katalog + booking | `/t/[slug]` → resource → booking flow | resource_catalog → booking_flow |
| Dine-in self-order | `/table/[token]` | dinein_menu (scan) |
| Akun customer | `/user/me`, `/user/me/bookings`, `/orders`, `/history`, `/settings` | tab Aktivitas/Profil |
| Auth customer | `/user/login` `/user/register` `/user/verify` `/user/password/*` | customer_auth |

→ Fungsional ada semua, tapi **tak ada "rumah" customer desktop** (shell 4-area). Untuk
customer ber-PC, pengalaman terasa lompat-lompat antar URL, beda jauh dari mobile.

### 2.3 Auth/entry (perlu diperjelas)
`/login` `/signup` (bisnis) vs `/user/login` `/user/register` (customer) vs `/admin/login`
(staff per-tenant) · `/app/workspaces` (picker) · `/app/onboarding`. Banyak pintu masuk.

---

## 3. Diagnosis — kenapa terasa rumit

1. **Settings sebagai "tempat", bukan grup.** Mobile tak punya layar "Settings";
   pengaturan cuma salah satu grup di MoreHub. Web menjadikannya modal ber-sidebar →
   user harus pindah *mental model* (sidebar → modal → sidebar lagi).
2. **Growth terpisah** padahal di mobile = tile "Profil bisnis/landing/discovery" dalam
   grup yang sama.
3. **Dua daftar "Lainnya"** (sidebar collapsible + modal settings) isinya tumpang tindih
   secara niat tapi beda tempat → bingung "nyari di mana".
4. **Landing selalu dashboard analitik.** Tenant `pos_only` (kedai kopi) atau tenant
   baru buka web → "Rp 0 / belum ada aktivitas" → kosong & bingung, padahal kerjanya
   = buka Kasir. Mobile tak begini: home kontekstual + kerja harian 1 tap.
5. **Label mode kurang nyambung.** `pos_only` di web menampilkan "POS" **dan** "Kasir"
   sbg dua item; di mobile satu alur "Pesanan" + tombol "Order kasir". Bikin ragu klik mana.

---

## 4. Rancangan ulang IA (usulan)

Prinsip: **1 permukaan per peran**, grup = niat (bukan tempat), label & urutan = mobile.

### 4.1 Admin — SATU shell, SATU hub
```
Sidebar kiri (desktop) = ekuivalen bottom-nav + MoreHub mobile, tapi vertikal:
┌─────────────────────────────┐
│ [Workspace switcher] 🔔      │
│                             │
│ HARIAN  (mode-aware)        │  ← = bottom-nav mobile
│  • Dashboard                │
│  • Kalender / Bookings      │ (booking)   ─┐ mode
│  • POS / Kasir / Pesanan    │ (pos)        ─┘
│  • Laporan                  │
│  • [+ Buat]  (booking/order)│  ← tombol tengah mobile
│                             │
│ LAINNYA  → /admin/more      │  ← SATU pintu, bukan modal
│                             │
│ Bantuan · Upgrade · 🌙       │
└─────────────────────────────┘
```
**`/admin/more` = halaman hub tunggal** (mirror `more_hub.dart`), grup niat identik:
KELOLA · OPERASIONAL · PERTUMBUHAN · KEUANGAN · (AKUN staff) · PENGATURAN · Bantuan.
→ **Hapus modal Settings terpisah** dan **lebur Growth** jadi grup "TAMPILAN & HALAMAN"
di hub ini (atau dalam "Profil bisnis"). Settings & Growth tetap punya **rute** sendiri
sebagai tujuan tile, tapi **bukan permukaan nav terpisah**.

**Separation of concern (page apa untuk apa):**
| Page | Isinya | Bukan tempat untuk |
|---|---|---|
| `/admin/dashboard` | ringkasan harian + setup checklist | pengaturan |
| `/admin/bookings`,`/pos`,`/kasir`,`/reports` | operasi harian | katalog/master data |
| `/admin/more` | **daftar semua modul** (hub) | halaman kerja; cuma pintu |
| `/admin/{customers,resources,fnb,inventory}` | master data (KELOLA) | setting sistem |
| `/admin/{promo,membership,crm,pricing}` | tuas pendapatan (PERTUMBUHAN) | — |
| `/admin/settings/*` | **hanya** setup sistem/bisnis | data harian |
| `/admin/growth/*` | konten publik/discovery | setting bayar |

### 4.2 Landing admin = kerja nyata per mode (ganti dashboard kosong)
Masalah inti BW Coffee. Usulan: **layar pertama mengikuti mode**, bukan selalu dashboard.
| app_mode | Landing `/admin` | Alasan |
|---|---|---|
| `pos_only` | **Kasir/POS** (papan order) | kerja = catat order |
| `booking_only` | **Bookings / Kalender hari ini** | kerja = kelola booking |
| `booking_pos` | **Dashboard ringkas** (hero + quick actions) | perlu lihat keduanya |

Dan **dashboard jangan "kosong analitik"**: saat belum ada data → tampilkan
**quick-start kerja** (tombol besar sesuai mode: "Buka Kasir" / "Buat booking" /
"Tambah menu/resource"), bukan empty-state yang bilang "belum perlu dibaca". Mirror
first-run mobile.

### 4.3 (Di luar scope) Customer desktop
**Tidak dibuat.** Booking/dine-in customer tetap dari HP/mobile web seadanya.
Rute customer (`/discovery`, `/t/*`, `/user/me/*`, `/table/*`) **dipertahankan apa
adanya** (deep-link, redirect, SEO) — tak disentuh di refactor ini.

---

## 5. Keputusan yang perlu disepakati (sebelum ngoding)

1. **Landing per mode?** Usulan: ya — `pos_only`→Kasir, `booking_only`→Bookings,
   `booking_pos`→Dashboard. (Alternatif: tetap Dashboard tapi isi quick-start kerja.)
2. **Sidebar: "Lainnya" collapsible ATAU 1 link ke halaman `/admin/more`?** Usulan:
   1 link ke halaman hub (paling dekat mobile, sidebar jadi pendek & jelas).
3. **Modal Settings → rute biasa?** Usulan: ya. Settings jadi tile di `/admin/more`
   + halaman `/admin/settings/*` normal (tanpa modal/overlay).
4. **Growth → lebur ke hub atau tetap area sendiri?** Usulan: lebur jadi grup
   "Tampilan & Halaman" di `/admin/more`; rute `/growth/*` tetap sbg tujuan.
5. **POS vs Kasir (pos_only):** satukan jadi 1 alur "Pesanan" + tombol "Order baru"
   (mirror mobile), atau biarkan 2 item? Usulan: satukan.

---

## 6. Rencana eksekusi (bertahap, tiap fase mandiri) — ADMIN WEB

> Backend: nol. Semua frontend. Deploy via CI (`push main`). Customer: tak disentuh.

- **F0 — Sepakati dokumen ini** (keputusan §5).
- **F1 — Landing per mode + dashboard quick-start** (dampak tertinggi, risiko rendah):
  redirect `/admin` sesuai mode; ganti empty-state dashboard jadi quick-start kerja.
- **F2 — Admin shell & hub:** buat `/admin/more` (hub tunggal mirror more_hub);
  sidebar jadi HARIAN + 1 pintu "Lainnya"; pensiunkan modal Settings jadi rute biasa.
- **F3 — Lebur Growth** ke grup Tampilan & Halaman (hapus nav terpisah).
- **F4 — Rapikan label/mode** (POS+Kasir, dst) biar nyambung mobile.
- **F5 — Polish per layar** + pecah file raksasa sesuai `webapp-revamp-plan.md`
  (pos-control-hub, page-builder, dll).

---

## Lampiran B — Tenant demo staging (matriks tes per mode)
> Verifikasi tiap fase di staging terhadap **ketiga cabang mode**.
> DB: `bookinaja_db_staging` / `bookinaja_staging` (VPS IDCloudHost).

| Mode | Slug demo | Nama | F&B publish |
|---|---|---|---|
| `pos_only` | `kopi-senja-bkdemo` | Kopi Senja | ✓ |
| `pos_only` | `warung-sederhana-bkdemo` | Warung Makan Sederhana | ✓ |
| `pos_only` | `kopi` | Kopi | – |
| `booking_only` | `futsal-champion-bkdemo` | Futsal Champion | – |
| `booking_only` | `gamezone-arena-bkdemo` | GameZone Arena | – |
| `booking_only` | `studio-harmoni-bkdemo` | Studio Musik Harmoni | – |
| `booking_pos` | `billiard-bites-bkdemo` | Billiard & Bites | ✓ |
| `booking_pos` | `tes-bisnis` | Tes bisnis | ✓ |

**Kasus acuan:** `kopi-senja-bkdemo` = ekuivalen BW Coffee (pos_only, buka web → dashboard
kosong). Pakai ini untuk verifikasi F1 (landing per mode).

---

## Lampiran A — Inventori layar mobile (104) vs rute web
> Ringkas; detail per-domain sudah di `mobile-web-parity.md` (feature parity ~95%).

**Admin mobile → web:** dashboard, bookings, create_booking, operations, kasir(+history/
open_orders/order_detail), reports, z_report, rekap_kas, expenses, advanced_analytics,
customers(+detail/form), resources(+detail), fnb_menu, inventory(+settings/recipe),
tables_admin, dinein_publish, promo(+form), membership, crm_segments, pricing_rules,
payment hub(methods/gateway/setup_wizard/dp/cancellation), business profile hub
(identity/basic/info/branding/theme/landing/discovery/operating_hours/legal/location),
receipt_settings, cash_drawer, staff_access, advanced_settings(app_mode/owner_account/
feedback/activity_log), subscription(+history/detail), paywall, help_support, notifications.
→ **semua punya padanan web** (lihat §2.1); gap nyata: Pricing Rules UI, Payment Wizard
(opsional) — dari parity doc.

**Customer mobile → web:** discover, explore_map, tenant_profile, resource_catalog,
resource_detail, booking_flow, payment, dinein_menu, table_scan, my_bookings,
booking_detail, order_detail, favorites, loyalty, stamp_card, profile, account, auth,
notifications, review. → padanan web ada tapi **tanpa shell** (§2.2).
