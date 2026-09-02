# Taksonomi Kategori Bisnis — Booking vs Makan (Spec)

> Status: **v1.0 locked** · Sumber tunggal kategori bisnis untuk onboarding, discovery, & seeding · Stack: **Go · Flutter · Next.js · Postgres**

Bookinaja melayani **dua model bisnis** dalam satu app. Model ditentukan `app_mode`
(bukan kategori); kategori hanya mengelompokkan tenant **di dalam** segmennya.
Dokumen ini mengunci daftar kategori kanonik + mekanisme kategori custom.

---

## 1. Prinsip

- **Segmen (Booking / Makan) diturunkan dari `app_mode` + `fnb_published`, BUKAN dari kategori.**
  Kategori custom karena itu tak pernah nyasar ke segmen salah.
- Tiap kategori kanonik punya 4 atribut: `key` (stabil, snake_case), `label`
  (tampilan), `model` (`booking` \| `fnb`), `icon`.
- `key` **tidak pernah berubah** — dipakai untuk mapping ikon/warna & seeding
  template. `label` boleh disesuaikan.
- `business_category` di DB tetap `VARCHAR(50)` bebas → kategori custom disimpan
  di kolom yang sama, tanpa migrasi.

---

## 2. Pemetaan segmen

| app_mode | Segmen Discover | Kategori dari |
|---|---|---|
| `booking_only` | Booking | set `model=booking` |
| `pos_only` | Makan | set `model=fnb` |
| `booking_pos` | Booking **dan** Makan (bila `fnb_published`) | kategori model utama (lihat §5) |

---

## 3. Kategori kanonik — Model Booking

Empat kategori existing dipertahankan (sudah dipakai seeding di
`internal/tenant/service.go` & web onboarding).

| key | label | icon | model |
|---|---|---|---|
| `gaming_hub` | Gaming & Rental | 🎮 | booking |
| `sport_center` | Olahraga & Lapangan | 🏸 | booking |
| `creative_space` | Studio Kreatif | 🎨 | booking |
| `social_space` | Ruang Sosial | 🛋️ | booking |

---

## 4. Kategori kanonik — Model Makan (F&B) · BARU

| key | label | icon | model |
|---|---|---|---|
| `cafe` | Cafe & Coffee Shop | ☕ | fnb |
| `restaurant` | Restoran | 🍽️ | fnb |
| `rumah_makan` | Rumah Makan / Warung | 🍛 | fnb |
| `fast_food` | Cepat Saji | 🍔 | fnb |
| `bakery` | Bakery & Dessert | 🧁 | fnb |
| `kedai_minuman` | Kedai Minuman / Boba | 🧋 | fnb |

Enam kategori ini menutup mayoritas F&B lokal. Yang lebih spesifik (nasi padang,
seblak, sushi, dll) sengaja **tidak** dikanonkan → itu ranah kategori custom (§5).

---

## 5. Kategori custom

Reuse pola `other` yang sudah ada di web (`workspaces/new/page.tsx`), dirapikan &
dipakai konsisten di mobile juga.

1. Onboarding menampilkan **default set sesuai `app_mode`** + opsi **"Lainnya…"**.
2. Pilih "Lainnya" → field teks. Nilai **dinormalisasi**:
   `trim → lowercase → non-alnum jadi "_" → collapse "__" → potong 50 char`.
   Contoh: `"Nasi Padang"` → `nasi_padang`.
3. Custom **tak punya `icon`/warna kanonik** → fallback: `🏷️` + warna netral
   segmen. Tetap tampil benar di chip & kartu discovery.
4. **Model custom = model dari `app_mode` tenant** (bukan ditebak dari teks).
   Jadi `nasi_padang` di tenant `pos_only` otomatis di segmen Makan.
5. **Label tampilan** untuk custom = `key` di-"prettify" (`nasi_padang` → `Nasi Padang`)
   kecuali tenant mengisi label eksplisit.

### Aturan booking_pos (keputusan terkunci: Pendekatan A)

Tenant `booking_pos` punya **satu** `business_category` = kategori model utamanya.
Di segmen Makan ia muncul (bila `fnb_published`) tapi **tanpa kategori F&B** → jatuh
ke chip **"Lainnya"** / diurut terdekat. Kolom `fnb_category` terpisah **ditunda**
(bisa ditambah nanti tanpa migrasi merusak).

---

## 6. Sumber tunggal (single source of truth)

Kanonik didefinisikan **sekali** dan di-share, jangan hardcode berulang.

- **Backend** — paket konstanta, mis. `internal/tenant/category.go`:
  ```go
  type BizCategory struct{ Key, Label, Model, Icon string }
  var CanonicalCategories = []BizCategory{ ... }  // 4 booking + 6 fnb
  func CategoriesForMode(appMode string) []BizCategory
  func NormalizeCustomCategory(raw string) string
  ```
  Dipakai untuk: validasi onboarding, seeding template, & expose ke discovery.
- **Endpoint publik** — `GET /public/business-categories` → kedua set + atribut,
  supaya mobile & web tak menyalin daftar.
- **Mobile** — hapus daftar hardcode di `business_identity_screen.dart`; ambil
  dari endpoint / cache. Chip discovery per-segmen dibangun dari set relevan.
- **Web** — ganti array lokal di `workspaces/new/page.tsx` dengan endpoint yang sama.

---

## 7. Status implementasi

Taksonomi ini prasyarat untuk **Discover mode A** (segmen Booking/Makan).

**Sudah dikerjakan:**
- ✅ `internal/tenant/category.go` — konstanta kanonik + `CategoriesForMode`,
  `ModelForAppMode`, `NormalizeCustomCategory`, `CategoryLabel`, `CategoryIcon`.
- ✅ `GET /public/business-categories[?mode=]` — sumber tunggal.
- ✅ Seeding default copy sadar-model (F&B dapat tagline "Pesan lebih cepat…" +
  warna oranye), `service.go` di `CreateTenant`.
- ✅ Normalisasi kategori custom saat create (web "other" → key stabil).
- ✅ `DineInFeedItem` + query menambah `business_category` & `category_label`.
- ✅ Mobile: Discover **mode A** segmented (Booking/Makan) — `discover_screen.dart`.
- ✅ Mobile onboarding: picker kategori Booking/Makan + "Lainnya" custom
  (`business_identity_screen.dart`).
- ✅ Web onboarding: 6 kategori F&B + "other" (`workspaces/new/page.tsx`).

**Belum (mengikuti Pendekatan "dua feed"):**
- Segmen Booking memakai `/public/tenants` (urut prioritas) — **"terdekat" untuk
  booking belum ada** (perlu lat/lng di `/public/tenants`). Segmen Makan sudah
  urut-terdekat via `/public/discover/dinein`.
- Konsumen endpoint `/public/business-categories` belum dipakai (mobile/web masih
  daftar statik yang identik); centralisasi penuh menyusul.

---

## 8. Pertanyaan terbuka

- **[?]** Perlukah kategori `bar_resto` / `catering` di set kanonik F&B, atau
  cukup lewat custom?
- **[?]** Batasi jumlah kategori custom unik per platform (moderasi) agar chip
  discovery tak meledak jadi ratusan nilai typo-an?
- **[!]** Migrasi data existing: tenant lama tanpa kategori valid F&B — biarkan
  apa adanya (fallback "Lainnya") atau minta admin set ulang saat login.
