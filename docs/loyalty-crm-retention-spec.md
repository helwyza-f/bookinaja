# Spec: Loyalty, Promo & CRM Retensi (Recurring Customer Engine)

Status: **DRAFT / belum diimplement**
Terakhir diperbarui: 2026-09-27
Pemilik keputusan: owner produk
Migrasi berikutnya tersedia: **000129**

Tujuan: mengubah tenant (khususnya **`pos_only`**) dari sekadar "kasir" menjadi
mesin **retensi pelanggan** — poin, kartu stamp ("beli 4 gratis ke-5"), promo yang
jalan di kasir, dan kampanye win-back otomatis via WhatsApp. Value harus **kerasa
di tenant**, bukan fitur tersembunyi.

Prinsip desain: **reuse tulang yang sudah ada**, sambungkan jalur POS yang putus,
baru tambah mekanik baru. Bertahap **Fase 1 → 2 → 3** agar fase awal tak menutup
jalan fase lanjut (pola sama seperti `docs/inventory-stock-opname-spec.md`).

> **PENTING — hubungan dgn `docs/tenant-membership-implementation-plan.md`:**
> Rencana membership adalah **engine kanonik stamp/reward per-tenant** (customer
> global + relasi membership per-tenant + wallet + ledger, reward≠promo,
> reserve/redeem). Spec INI **tidak menduplikasi** itu — **Fase 2 di sini = membership
> plan v1** (dipakai apa adanya). Kontribusi unik spec ini: **Fase 1** (promo-di-POS
> + poin accrual + wiring `IncrementStats` yang selama ini mati) dan **Fase 3**
> (segmentasi/win-back — yang di membership plan disebut out-of-scope v1).
>
> **Keputusan D1 (diketok owner 2026-09-27):** customer **tetap global**; state
> loyalty **per-tenant** (JANGAN di tabel `customers` — pakai entitas membership);
> **default opt-out**, **opt-in di plan Pro**. **Plan Scale tidak dipakai** — SEMUA
> fase (1, 2, 3) di-gate ke **Pro**. Loyalty+CRM inilah nilai jual utama Pro untuk
> F&B pos_only. (Abaikan penyebutan "Scale" di `tenant-membership-implementation-plan.md`
> — override: Pro.)

Daftar isi:
1. Temuan verifikasi codebase (basis desain)
2. Konsep & prinsip inti
3. Keputusan desain (perlu diketok owner)
4. Fase 1 — Sambungkan promo + poin ke POS
5. Fase 2 — Kartu stamp / punch card
6. Fase 3 — CRM advance + otomasi retensi
7. Model data & DDL
8. Hook point & idempotensi
9. API (endpoint + permission)
10. UI (admin + app pelanggan)
11. Matriks per mode
12. Edge case & test checklist
13. Rollout / urutan implementasi

---

## 1. Temuan verifikasi codebase (basis desain, 2026-09-27)

Tulang CRM/loyalty **sudah ~60% ada**, tapi **jalur POS putus** dan **mekanik
retensi belum ada**.

**Yang SUDAH ada:**
- `customers` (global, per platform): `tier` (NEW/REGULAR/GOLD/VIP), `total_visits`,
  `total_spent`, `last_visit`, `loyalty_points`, `phone` (kunci identitas).
- `customer_point_ledger` (migrasi 000010): ledger poin, **earn-once idempoten**
  via unique index `(booking_id, event_type='earn')`. TAPI **platform-global &
  cuma dari booking** — belanja POS tak menghasilkan poin.
- `tenant_promo_codes` + `tenant_promo_resources` + `tenant_promo_redemptions`
  (migrasi 000032/033): promo diskon tenant (percentage/fixed, `usage_limit_total`,
  `usage_limit_per_customer`, jendela `valid_weekdays`/`time_start`/`time_end`,
  scope resource). Modul `internal/promo` (Apply/validateApply). `ApplyInput`
  sudah punya `CustomerID`.
- `sales_orders.customer_id` (migrasi 000037) — POS **bisa** attach pelanggan.
- Engine broadcast WhatsApp ([[whatsapp-crm-leads]]) — kanal kirim kampanye siap.
- Hook `sale` POS matang: `stock.ApplySaleTx(tx, orderID)` dipanggil di
  `SettleCash`, `ApplyManualSettlementPaymentTx`, dan jalur gateway
  (`sales/repository.go`). Void via `ReturnSaleTx` / `ReturnBookingSaleTx`.

**Gap yang bikin value belum kerasa:**
1. **Promo tak bisa di kasir.** `tenant_promo_redemptions.booking_id` = `NOT NULL`
   dan diskon nempel di `bookings.promo_id`/`discount_amount`. Tak ada jalur
   redeem untuk `sales_orders`. Tenant `pos_only` **tak bisa pakai engine promo**.
2. **Loyalty accrual tak jalan.** `customer.IncrementStats` (naikin visit/spend +
   hitung tier) **tak dipanggil dari mana pun**; tier/visits hanya dihitung ulang
   di laporan (gabungan booking+order). Poin cuma earn dari booking.
3. **Belum ada stamp/punch card.** Poin ≠ stamp; "beli N gratis 1" tak ada tabelnya.
4. **Belum ada otomasi retensi.** Tak ada segmentasi (RFM/lapsed/ulang tahun) yang
   memicu kampanye, walau kanal WA sudah ada.

**Implikasi:** Fase 1 = perbaiki #1 & #2 (murah, reuse). Fase 2 = #3 (mekanik baru).
Fase 3 = #4 (segmentasi + trigger).

---

## 2. Konsep & prinsip inti

- **Identitas pelanggan = `phone`** (global `customers`). POS attach pelanggan via
  telepon (cepat: ketik/scan). Tanpa pelanggan → transaksi tetap jalan (nol friksi),
  hanya tak accrue loyalty.
- **Ledger-based, idempoten.** Semua accrual (poin, stamp, redemption) lewat ledger
  ber-`ref_type`+`ref_id` dengan unique index anti dobel — pola sama
  `stock_movements` & `customer_point_ledger`.
- **Hook di titik yang sudah ada.** Accrual dipicu saat order **paid/settled**
  (bukan saat dibuat), di transaksi yang sama dgn `ApplySaleTx`. Void → reverse.
- **Opt-in per tenant.** Loyalty program & poin diaktifkan owner (default mati untuk
  yang tak butuh — pola [[cash-drawer-feature]]). Promo sudah opt-in per kode.
- **Lintas mode.** Booking, POS, self-order web semua bisa accrue; sumber diseragamkan.

---

## 3. Keputusan desain (PERLU DIKETOK OWNER)

| # | Topik | Keputusan | Konsekuensi |
|---|---|---|---|
| D1 | **Scope loyalty** | **KETOK:** customer global; state loyalty **per-tenant** di entitas membership (`tenant_customer_memberships`/`_wallets`/`_ledger` per membership plan), **JANGAN** di `customers`. Default opt-out, opt-in **plan Pro**. | Ikut arsitektur `tenant-membership-implementation-plan.md`. Saldo per-(customer,tenant). |
| D1b | **Poin global lama** | **KETOK: PARKIR.** `customers.loyalty_points` + `customer_point_ledger` sekarang earn-only (booking, Rp10k=1pt) & **tak ada redeem** = broken. Bekukan (stop tampil sbg klaimable / atau freeze earn), fokus ke loyalty per-tenant. Redemption platform = roadmap terpisah. | Hindari broken promise. Tak dipakai sbg basis loyalty tenant. |
| D2 | **Basis earn poin (tenant)** | `floor(paid_amount / rate)` poin, `rate` per tenant (mis. Rp1.000 = 1 poin). Poin tenant DISIMPAN di wallet membership, bukan `customers.loyalty_points`. | Kolom setting `loyalty_point_rate` (per tenant). |
| D3 | **Stamp: apa yang dihitung** | **KETOK: sesuai usulan** — dukung dua mode via config: `count_mode=visit` (1 transaksi=1 stamp) & `count_mode=item` (item/kategori tertentu). | Config program: `count_mode`, `item_scope` (kategori/item id). |
| D4 | **Stamp reward** | **KETOK: sesuai usulan + config** — `reward_type=free_item|discount`, `reward_value` (item_id / nilai diskon), opsi `max_discount_amount`. Reward = **credit** (bukan auto-gratis di ke-5): issue → simpan → pakai transaksi berikut (audit/refund aman, per membership plan). | Wallet `reward_credits_available/reserved/redeemed`. |
| D5 | **Promo di POS** | Longgarkan redemption: `booking_id` jadi **nullable**, tambah `sales_order_id`. Constraint XOR (tepat satu terisi). | Migrasi ubah `tenant_promo_redemptions`; unique index per sumber. |
| D6 | **Kapan accrue** | Saat **paid/settled** (sejalan hook stok). Eligible = completed + paid/settled, bukan transaksi dibayar reward, bukan refund/cancel (per membership plan). Poin/stamp saat lunas. | Konsisten & idempoten. |
| D7 | **Reversal** | Void/refund order → reverse poin & stamp (event `purchase_reversed` / movement negatif), sejalan `ReturnSaleTx`. Reward: reserve→redeem→release bila gagal. | Unique index per (ref, event) cegah dobel. |
| D8 | **Segmentasi (Fase 3, plan Pro)** | RFM sederhana: `lapsed` = last_visit > N hari; `birthday`; `vip` = tier. Kampanye via WA engine. | `birthday` di customers (opsional) + job penjadwal. Gate **Pro**. |
| D9 | **Reward stack dgn promo?** | **TIDAK** — reward membership tak stack dgn promo (per membership plan); pilih salah satu per transaksi. | Validasi checkout: reward XOR promo. |
| D10 | **Reward/loyalty lintas-tenant?** | **TIDAK** — per-tenant murni (tenant A tak berlaku di B). | Sesuai D1. |

---

## 4. Fase 1 — Sambungkan yang sudah ada ke POS (murah, nilai instan, plan Pro)

**Target:** menyambung jalur yang putus TANPA tabel loyalty baru — dua nilai instan:

1. **Promo di POS** (D5): `tenant_promo_redemptions.booking_id` → nullable,
   tambah `sales_order_id`. `promo.Apply` terima `SalesOrderID`. UI apply-promo di
   sheet pembayaran POS (input kode → validasi → diskon).
2. **CRM hidup** (D6): wire `customer.IncrementStats` (yg selama ini TAK dipanggil)
   ke hook `sale` POS — bersebelahan `stock.ApplySaleTx` di `SettleCash` /
   `ApplyManualSettlementPaymentTx` / gateway → `total_visits/total_spent/last_visit/tier`
   jadi state hidup, bukan cuma hitung-ulang laporan. Void → reverse (D7).
3. **Attach pelanggan di POS**: UI cari/buat pelanggan (by phone) di kasir mobile.

**Poin & stamp per-tenant (D1/D2)** butuh wallet membership → **digabung ke Fase 2**
(hindari bikin tabel poin sementara yang dibuang). Fase 1 fokus promo + CRM stats.

**Kerasa:** "Bisa pakai promo di kasir; tiap pelanggan tercatat kunjungan, belanja,
& naik tier otomatis."

---

## 5. Fase 2 — Kartu stamp / membership reward (plan Pro)

**= implementasi `docs/tenant-membership-implementation-plan.md` v1.** Spec ini TIDAK
menduplikasi entitasnya; gunakan model domain di sana:
`tenant_membership_programs`, `tenant_customer_memberships`,
`tenant_membership_wallets`, `tenant_membership_ledger`.

**Target:** "beli 4 gratis ke-5" beneran jalan, per-tenant, customer global.

1. Program per tenant (`reward_mode=purchase_count`, `join_mode=auto`), + config
   `count_mode` (D3) & `reward_type` (D4).
2. Auto-join saat transaksi eligible pertama. Hook `sale`: `purchase_earned` →
   saat threshold → `reward_issued` (credit disimpan, **bukan** auto-gratis).
3. Checkout berikutnya: reserve → redeem reward credit (release bila gagal).
   Reward **tak stack dgn promo** (D9).
4. UI: progress + reward di app pelanggan & struk (QR/telp klaim) + admin editor.

**Gate: plan Pro** (koreksi dari draft membership plan yang menulis Scale).
**Kerasa:** mekanik retensi paling "wow" untuk F&B; pendorong utama upgrade Pro.

---

## 6. Fase 3 — CRM advance + otomasi retensi (moat, plan Pro)

**Target:** owner tak perlu inisiatif — sistem yang mengingatkan & menarik balik.

1. **Segmentasi** (D8): view/query RFM — `new`, `loyal`, `lapsed` (belum balik
   30/60 hari), `birthday`, `vip`.
2. **Kampanye tertarget** → kirim via WhatsApp engine ([[whatsapp-crm-leads]]):
   win-back lapsed, birthday reward, VIP perk. Template + penjadwal.
3. **Nudge berbasis data di dashboard**: "40 pelanggan berisiko hilang → kirim
   promo balik?", "Aktifkan poin: pelanggan balik lebih sering." (lihat gap
   aktivasi pos_only — tak ada titik penemuan CRM/loyalty saat ini).

---

## 7. Model data & DDL

### 7.1 Fase 1 — setting + promo POS (migrasi 000129)
```sql
-- Setting loyalty per tenant (opt-in).
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS loyalty_points_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS loyalty_point_rate integer NOT NULL DEFAULT 1000; -- Rp per 1 poin

-- Promo bisa dipakai di POS: booking_id nullable + sales_order_id, XOR.
ALTER TABLE tenant_promo_redemptions
  ALTER COLUMN booking_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS sales_order_id UUID REFERENCES sales_orders(id) ON DELETE CASCADE,
  ADD CONSTRAINT promo_redemption_source_xor
    CHECK ((booking_id IS NOT NULL) <> (sales_order_id IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS tenant_promo_redemptions_order_unique
  ON tenant_promo_redemptions (sales_order_id) WHERE sales_order_id IS NOT NULL;

-- Diskon promo di sales_orders (paralel bookings.promo_id).
ALTER TABLE sales_orders
  ADD COLUMN IF NOT EXISTS promo_id UUID REFERENCES tenant_promo_codes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS promo_code VARCHAR(64),
  ADD COLUMN IF NOT EXISTS discount_amount BIGINT NOT NULL DEFAULT 0;

-- Poin TENANT disimpan di wallet membership (D1), BUKAN customers.loyalty_points.
-- Poin global lama (customer_point_ledger) DIPARKIR (D1b) — tak disentuh di sini.
-- Entitas wallet/ledger membership dibuat di migrasi Fase 2 (membership plan);
-- bila poin tenant mau live sebelum Fase 2, tambahkan tabel poin per-tenant
-- minimal di sini. Rekomendasi: gabung Fase 1 poin ke rilis Fase 2 wallet.
```

> Catatan urutan: karena poin tenant (D2) idealnya tinggal di wallet membership,
> **poin accrual bisa digabung ke Fase 2** (saat wallet ada). Fase 1 tetap bisa
> rilis lebih dulu dgn 2 nilai instan yang tak butuh wallet: **promo-di-POS** (D5)
> + **wiring `IncrementStats`** (visit/spend/tier hidup) — keduanya tanpa tabel baru
> selain perubahan promo di atas.

### 7.2 Fase 2 — stamp/membership
**DDL memakai `docs/tenant-membership-implementation-plan.md`** (entitas
`tenant_membership_programs`, `tenant_customer_memberships`,
`tenant_membership_wallets`, `tenant_membership_ledger`). Tambahan spec ini di
program: kolom config `count_mode` (visit|item, D3), `item_scope` JSONB,
`reward_type` (free_item|discount, D4), `reward_value` JSONB, `max_discount_amount`.
Ledger idempoten via unique `(membership_id, ref_type, ref_id, event_type)` di
mana `ref_type`∈{sales_order,booking}. Migrasi baru saat Fase 2 dieksekusi
(nomor menyusul setelah 000129).

---

## 8. Hook point & idempotensi

- **Titik potong = order paid/settled**, di dalam tx yang sama dgn `stock.ApplySaleTx`
  (`sales/repository.go`: `SettleCash`, `ApplyManualSettlementPaymentTx`, gateway).
  Tambah interface opsional `loyalty.ApplySaleTx(tx, orderID)` (nil = modul mati),
  pola identik `stock`/`sales.repository.stock`.
- **Booking**: hook di `reservation/repository.go` (pola `ReturnBookingSaleTx`).
- **Idempotensi**: unique index per sumber — poin `(sales_order_id, 'earn')`, stamp
  `(card_id, ref_type, ref_id, reason)`. Aman dari retry/dobel-settle.
- **Reversal (D7)**: void/refund → movement negatif via `ReturnSaleTx` sibling.

---

## 9. API (endpoint + permission)

Permission baru: `loyalty.read`, `loyalty.manage` (owner default). **Semua endpoint
loyalty/membership/CRM di-gate plan Pro** — reuse feature flag yang sudah ada
(`FeatureMembershipEnabled`, `FeatureMembershipRewardRedeem`, `FeatureCrmBasic`,
`FeatureWhatsAppBroadcast` di `platform/access/plan.go`); petakan semua ke Pro.

Fase 1:
- `GET/PUT /admin/loyalty/settings` — enable + rate.
- `POST /sales-orders/:id/apply-promo` (atau param di settle) — redeem promo POS.
- `GET /admin/customers/:id` — sudah ada; tampilkan saldo poin per tenant.

Fase 2:
- `GET/POST/PUT/DELETE /admin/loyalty/programs` — CRUD program stamp.
- `GET /admin/customers/:id/stamps` — kartu stamp pelanggan.
- App pelanggan: `GET /customer/loyalty` — poin + kartu stamp lintas tenant favorit.

Fase 3:
- `GET /admin/crm/segments?type=lapsed|birthday|vip` — daftar tersegmen.
- `POST /admin/crm/campaigns` — buat kampanye → antre WA broadcast engine.

---

## 10. UI (admin + app pelanggan)

- **Admin (web + mobile paritas, [[mobile-web-parity]])**: Setelan Loyalty
  (enable, rate), editor Program Stamp, apply-promo di sheet bayar POS, saldo
  poin + kartu stamp di detail pelanggan, dashboard nudge retensi (Fase 3).
- **App pelanggan**: layar Poin (sudah ada rangka [[customer-features-buildout]]),
  Kartu Stamp (progress N/target), voucher reward, promo tersedia.
- **Struk**: cetak sisa poin + progress stamp + QR/telepon klaim.

---

## 11. Matriks per mode

| Fitur | booking_only | pos_only | booking_pos |
|---|---|---|---|
| Poin earn | booking (ada) + baru | **POS (baru)** | keduanya |
| Promo redeem | booking (ada) | **POS (baru)** | keduanya |
| Stamp card | booking | **POS** | keduanya |
| Segmentasi/kampanye | ✓ | ✓ | ✓ |

Fokus nilai terbesar = **pos_only** (jalur yang selama ini putus).

---

## 12. Edge case & test checklist

- Transaksi tanpa pelanggan → tak accrue, tak error.
- Dobel-settle / retry → poin & stamp tak dobel (unique index).
- Void/refund setelah accrue → reverse tepat (tak minus liar).
- Promo + poin bersamaan → urutan: diskon dulu, poin dari `paid_amount` setelah diskon.
- Stamp penuh → reward auto tepat sekali; siklus lanjut (`cycles_completed`).
- Ganti nomor telp pelanggan → saldo ikut (identitas by customer_id, bukan phone).
- Modul mati → semua hook no-op (nil interface), POS/booking tak terpengaruh.
- Test wajib: `TestTenantStructMapsEveryColumn` bila tambah kolom `tenants`
  ([[tenants-struct-select-star]] — regresi kolom baru).

---

## 13. Rollout / urutan implementasi

1. **Fase 1** (migrasi 000129): promo-di-POS + wiring `IncrementStats` (CRM stats
   hidup) + attach pelanggan. Auto-migrate saat merge ke main ([[deploy-auto-migrate]]).
2. **Fase 2**: membership/stamp (entitas membership plan) + poin per-tenant di wallet
   + hook + UI kartu.
3. **Fase 3**: segmentasi + kampanye WA + nudge dashboard.

Semua fase gate **plan Pro** (Scale tidak dipakai).

Mobile: commit dulu, push bila diminta ([[push-preference-mobile]]).
Setiap fase: `go build` + `go test ./...` + `flutter analyze` bersih sebelum merge.
