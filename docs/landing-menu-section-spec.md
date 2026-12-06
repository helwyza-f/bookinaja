# Landing Section `menu` - Integrasi Mode-Aware (Spec)

> Status: **Fase 1 SELESAI (display-only, merged main commit e826360c9); Fase 2 order web dirintis (menu-order.tsx)** · verifikasi 2026-09-27 · Menambah blok commerce F&B ke page-builder landing yang
> ada · Stack: **Next.js (frontend) · Go (backend) · Postgres**

Landing tenant adalah page-builder: 7 section marketing netral + **1 blok commerce**
(`catalog` = resource/booking). Spec ini menambah blok commerce kedua - **`menu`**
(F&B) - dan membuat komposisi default **sadar `app_mode`**, sehingga:

| app_mode | Blok commerce di landing |
|---|---|
| `booking_only` | `catalog` |
| `pos_only` | `menu` (ganti catalog) |
| `booking_pos` | `catalog` **+** `menu` |

Prinsip: **reuse shell page-builder apa adanya**; `menu` sejajar `catalog`, bukan
halaman baru. Lihat juga [kategori-bisnis-taxonomy.md](kategori-bisnis-taxonomy.md).

---

## 1. Ruang lingkup & fase

- **Fase 1 - Menu display-only (target spec ini).** Landing pos_only menampilkan
  menu F&B berkategori (nama, harga, gambar, Ready/Habis). **Belum ada keranjang/
  checkout web** - order tetap lewat app/QR. Ini yang paling murah & langsung
  memberi nilai: menu bisa dilihat & dibagikan lewat `slug.bookinaja.com`.
- **Fase 2 - Order web (menyusul).** Keranjang + kirim pesanan dari web
  (guest/login), sejalur `POST /customer/orders`. Di luar spec ini; §7.

---

## 2. Data model - frontend (`lib/page-builder.ts`)

### 2.1 Tambah tipe section
```ts
export type BuilderSectionType =
  | "hero" | "highlights" | "catalog" | "menu"   // ← baru
  | "gallery" | "testimonials" | "faq" | "about"
  | "contact" | "booking_form"; // contact/booking_form tetap deprecated
```

### 2.2 Definisi default section `menu`
Objek default (dipakai saat compose per mode & untuk mengisi field hilang):
```ts
const MENU_SECTION: BuilderSection = {
  id: "menu",
  type: "menu",
  label: "Menu",
  enabled: true,
  variant: "grouped",           // grouped (per kategori) | list | grid
  props: {
    title: "Menu",
    description: "Pilih menu favoritmu.",
    show_unavailable: true,      // tampilkan item Habis (badge) atau sembunyikan
    show_prices: true,
    order_hint: "app",           // Fase 1: "app" | "none" - cara pesan (banner)
  },
};
```

### 2.3 Default config jadi mode-aware
Saat ini `DEFAULT_PAGE_BUILDER_CONFIG` konstan (selalu `catalog`, tak ada `menu`).
Ganti jadi fungsi yang menyusun berdasarkan `app_mode`:
```ts
export function defaultPageBuilderConfig(appMode: string): LandingPageConfig {
  const commerce =
    appMode === "pos_only"    ? [MENU_SECTION] :
    appMode === "booking_pos" ? [CATALOG_SECTION, MENU_SECTION] :
                                [CATALOG_SECTION]; // booking_only + fallback
  return {
    version: 1,
    sections: [HERO, HIGHLIGHTS, ...commerce, GALLERY, TESTIMONIALS, FAQ, ABOUT],
  };
}
```
`DEFAULT_PAGE_BUILDER_CONFIG` tetap diekspor (= `defaultPageBuilderConfig("booking_pos")`
atau "booking_only") demi kompatibilitas pemanggil lama, tapi jalur baru pakai fungsi.

### 2.4 `normalizePageBuilderConfig` terima `appMode`
Signature: `normalizePageBuilderConfig(input, appMode)`. Perubahan perilaku:
- Base `defaults` diambil dari `defaultPageBuilderConfig(appMode)` (bukan konstanta).
- **Append missing-default** (mekanisme yang sudah ada) otomatis menambah `menu`
  ke tenant `pos_only`/`booking_pos` existing yang belum pernah menyimpannya - mulus,
  tanpa migrasi config.
- **Buang blok tak relevan:** untuk `pos_only`, filter section `catalog` dari
  `incoming` (analog filter `contact`/`booking_form` sekarang) agar katalog kosong
  (tenant tanpa resource) tak muncul. Untuk `booking_only`, filter `menu`.

### 2.5 Tipe data item menu (baru)
```ts
export type BuilderMenuItem = {
  id: string; name: string; category?: string;
  price: number; image_url?: string; is_available: boolean;
};
export function extractBuilderMenuPayload(data: unknown): BuilderMenuItem[]; // mirror extractBuilderResourcesPayload
```

---

## 3. Render (`components/tenant/public/landing/builder-renderer.tsx`)

### 3.1 Prop baru
`LandingBuilderRenderer` menerima `menuItems: BuilderMenuItem[]` (sejajar `resources`).
`renderSection(...)` diberi `menuItems` di context param.

### 3.2 `case "menu"`
Sejajar `case "catalog"`. Variant:
- **`grouped`** (default) - item dikelompokkan per `category` (heading kategori +
  grid item). Pola kategori mengikuti `normalizeFnbCategory` di app.
- **`list`** - rapat, satu kolom.
- **`grid`** - kartu seragam.

Tiap item: gambar (fallback inisial), nama, harga (bila `show_prices`), badge
**Habis** bila `!is_available` (atau disembunyikan bila `!show_unavailable`).

**Fase 1 CTA:** tanpa tombol per item. Bila `order_hint === "app"`, tampilkan
banner ringkas di atas/bawah menu: "Pesan langsung dari meja lewat app / scan QR".
Komponen menu baru: `components/tenant/public/landing/menu-section.tsx` +
`menu-item-card.tsx` (mirror `resource-card.tsx`).

### 3.3 Empty state
Menu kosong / semua Habis → pesan kalem "Menu belum tersedia", bukan blok kosong.

---

## 4. Plumbing data (`(public)/page.tsx`)

Tambah fetch menu paralel dengan resources, hanya bila landing memuat section `menu`:
```ts
const hasMenu = sections.some(s => s.type === "menu" && s.enabled);
const { data: menuData } = useSWR(
  resolvedProfile?.id && hasMenu ? `/public/tenants/${resolvedProfile.id}/menu` : null,
  fetcher, { dedupingInterval: 1000 },
);
const menuItems = extractBuilderMenuPayload(menuData);
// ...oper ke <LandingBuilderRenderer menuItems={menuItems} .../>
```
Endpoint `GET /public/tenants/:id/menu` **sudah ada** (`fnb.GetPublicMenu`).
> ⚠️ Endpoint itu kini mengembalikan **semua** item termasuk `is_available=false`.
> Fase 1 memakai flag itu untuk badge Habis / filter - biarkan apa adanya, filter
> di klien sesuai `show_unavailable`.

---

## 5. Editor admin (`settings/page-builder/page.tsx`)

1. **`SECTION_VARIANTS.menu`** - daftar 3 variant (grouped/list/grid) + deskripsi.
2. **`ContentPanelKey`** - tambah `"menu"`; panel konten untuk mengedit props menu
   (title, description, show_unavailable, show_prices, order_hint). Mirip panel
   `catalog`.
3. **Section list** - `menu` ikut muncul di daftar section (enable/disable/reorder)
   otomatis karena berasal dari default config. Untuk `pos_only`, `catalog` tak
   muncul (di-filter di normalize); untuk `booking_only`, `menu` tak muncul.
4. **Preview** - live preview memerlukan data menu; suntik `menuItems` ke renderer
   preview (fetch admin `/fnb` atau `/public/tenants/:id/menu`).
5. **Guard mode:** panel/section commerce yang tak relevan dengan `app_mode` tenant
   disembunyikan di editor (hindari owner cafe lihat setelan katalog booking).

---

## 6. Visibility & publish

- Landing web pos_only **tayang saat `fnb_published = true`** (samakan dengan opt-in
  "Makan di tempat" yang sudah ada). Bila belum, `slug.bookinaja.com` **diblok**
  dengan UI "halaman belum tayang" (setara gate `is_published` di landing booking) -
  bukan placeholder (keputusan §8). Frontend `(public)/page.tsx` cek: kalau tenant
  pos_only & `!fnb_published` → render blocked UI, jangan render section menu.
- Tak perlu konsep publish baru; `fnb_published` (migrasi 085) sudah jadi gate.

> **Backend (kecil, wajib Fase 1):** `app_mode` sudah tersedia di `/public/site`
> (dalam `booking_form_config`), tapi **`fnb_published` belum** ada di
> `PublicTenantProfile`. Tambahkan field `FnbPublished bool json:"fnb_published"`
> ke struct + query `GetPublicProfileBySlug` agar frontend bisa nge-gate. Ini satu-
> satunya perubahan backend Fase 1.

---

## 7. Fase 2 - Order web (ringkas, di luar implementasi Fase 1)

- Section `menu` variant `order` → kartu item dengan qty (±) + keranjang sticky.
- Kirim: `POST /customer/orders` (butuh login) **atau** endpoint guest baru
  `POST /public/tenants/:id/orders` (mirip `CreatePublicOrder` sales) + verifikasi
  no. HP. Snapshot harga server (sudah jadi pola dine-in).
- Konteks meja: query `?table=<qr_token>` di URL landing → resolve → order terikat meja.
- Reuse realtime `order.created` → masuk POS lane kasir (identik dine-in app).

---

## 8. Keputusan terkunci

- **[x] Belum tayang → 404/"belum tayang".** pos_only dengan `fnb_published=false`:
  `slug.bookinaja.com` **diblok** (setara gate `is_published` landing booking),
  tampilkan UI "halaman belum tayang" - bukan placeholder setengah jadi (hindari
  ter-indeks. Lihat §6).
- **[x] Default variant menu = `grouped`** (per kategori). Owner boleh ganti ke
  `list`/`grid` di editor.
- **[x] Hero CTA mode-aware.** Default `cta_button_label` per app_mode: booking →
  "Cek jadwal & booking", pos_only → "Lihat menu" (scroll ke section `menu`).
  booking_pos → "Cek jadwal & booking" (booking sbg aksi utama). Terapkan di
  `normalizeBookingFormConfig`/default per mode + hero.
- **[!]** `GetPublicMenu` bocor item Habis: untuk Fase 1 dipakai sengaja (badge),
  tapi bila Fase 2 order web, pastikan item Habis ditolak saat order (guard sudah
  ada di `CreateDineInOrder`).

---

## 9. Ringkasan ongkos

| Bagian | Sifat |
|---|---|
| `BuilderSectionType` + `MENU_SECTION` + default mode-aware | Kecil (lib) |
| `normalizePageBuilderConfig(appMode)` + filter mode | Kecil–sedang |
| Renderer `case "menu"` + `menu-section`/`menu-item-card` | Sedang (UI baru) |
| Fetch menu di `(public)/page.tsx` | Kecil (endpoint sudah ada) |
| Editor: variants + content panel + preview data | Sedang (editor besar) |
| Backend: `fnb_published` ke `/public/site` (gate) | Kecil (1 field + query) |
| Backend lain (endpoint menu, order) | Nihil Fase 1 (sudah ada) |

**Net-new sebenarnya (Fase 1): komponen render menu + integrasi editor + 1 field
backend (`fnb_published` di /public/site).** Sisanya reuse. Keranjang/order web
adalah Fase 2 yang terpisah.
