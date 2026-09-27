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

| # | Topik | Opsi / usulan default | Konsekuensi |
|---|---|---|---|
| D1 | **Poin scope** | Usul: **poin per-tenant** (tenant sendiri yang punya program), BUKAN platform-global. `customer_point_ledger` yang ada global — pilih: (a) reuse + selalu isi `tenant_id` & saldo dihitung per tenant, atau (b) tabel baru `loyalty_point_ledger` per tenant. | (a) hemat, tapi campur dgn poin booking lama; (b) bersih tapi migrasi data. **Usul: (a)** dgn saldo per-(customer,tenant). |
| D2 | **Basis earn poin** | Usul: `floor(paid_amount / rate)` poin, `rate` per tenant (mis. Rp1.000 = 1 poin). | Perlu kolom setting `loyalty_point_rate`. |
| D3 | **Stamp: apa yang dihitung** | Per **transaksi** (1 kunjungan = 1 stamp) ATAU per **item/kategori** (beli kopi apa pun = 1 stamp). Usul: dua-duanya didukung via `count_mode`. | Config program: `count_mode=visit|item`, `item_scope` (kategori/item id). |
| D4 | **Stamp reward** | Reward = **item gratis** (mis. kopi ke-5) atau **diskon**. Usul: dukung `reward_type=free_item|discount`. | Saat cukup stamp → generate voucher/redeem otomatis di transaksi berikut. |
| D5 | **Promo di POS** | Longgarkan redemption: `booking_id` jadi **nullable**, tambah `sales_order_id`. Constraint XOR (tepat satu terisi). | Migrasi ubah `tenant_promo_redemptions`; unique index per sumber. |
| D6 | **Kapan accrue** | Saat **paid/settled** (sejalan hook stok). DP/partial: poin dari `paid_amount` bertahap atau saat lunas? Usul: **saat lunas** (hindari reversal rumit). | Konsisten & idempoten. |
| D7 | **Reversal** | Void/refund order → reverse poin & stamp (movement negatif), sejalan `ReturnSaleTx`. | Unique index per (ref, kind) cegah dobel-reverse. |
| D8 | **Segmentasi (Fase 3)** | RFM sederhana: `lapsed` = last_visit > N hari; `birthday`; `vip` = tier. Kampanye kirim via WA engine. | Butuh `birthday` di customers (opsional) + job penjadwal. |
| D9 | **Redeem lintas-tenant?** | Poin/stamp **tidak** lintas tenant (tenant A tak bisa dipakai di tenant B). | Sesuai D1 per-tenant. |

---

## 4. Fase 1 — Sambungkan promo + poin ke POS (murah, nilai instan)

**Target:** belanja kasir menghasilkan poin & bisa pakai kode promo — tanpa fitur
baru, hanya menyambung yang putus.

1. **Promo di POS** (D5): `tenant_promo_redemptions.booking_id` → nullable,
   tambah `sales_order_id`. `promo.Apply` terima `SalesOrderID`. UI apply-promo di
   sheet pembayaran POS (input kode → validasi → diskon).
2. **Loyalty accrual POS** (D2, D6): hook baru `loyalty.ApplySaleTx(tx, orderID)`
   dipanggil bersebelahan `stock.ApplySaleTx` di `SettleCash` /
   `ApplyManualSettlementPaymentTx` / gateway. Award poin ke ledger + update
   `total_visits/total_spent/last_visit/tier` (panggil/gabung `IncrementStats`).
3. **Attach pelanggan di POS**: UI cari/buat pelanggan (by phone) di kasir mobile.

**Kerasa:** "Pelanggan dapat poin & bisa pakai promo di kasir."

---

## 5. Fase 2 — Kartu stamp / punch card

**Target:** "beli 4 gratis ke-5" beneran jalan.

1. Tabel `loyalty_programs` (config) + `loyalty_stamp_cards` (progress per customer).
2. Hook `sale`: tambah stamp sesuai `count_mode` (D3); saat penuh → reward (D4)
   auto-generate voucher/redeem di transaksi berikut.
3. UI: kartu stamp di app pelanggan (progress N/target) + di struk (QR/telp klaim) +
   admin editor program.

**Kerasa:** mekanik retensi paling "wow" untuk F&B; gampang dijual ke tenant.

---

## 6. Fase 3 — CRM advance + otomasi retensi (moat)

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

-- Poin per-tenant: reuse customer_point_ledger (D1a), earn dari sales_order.
ALTER TABLE customer_point_ledger
  ADD COLUMN IF NOT EXISTS sales_order_id UUID REFERENCES sales_orders(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS customer_point_ledger_order_earn_once
  ON customer_point_ledger (sales_order_id, event_type)
  WHERE sales_order_id IS NOT NULL AND event_type = 'earn';
```

### 7.2 Fase 2 — stamp (migrasi berikutnya, mis. 000130)
```sql
CREATE TABLE loyalty_programs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  kind VARCHAR(16) NOT NULL DEFAULT 'stamp',      -- stamp | points
  count_mode VARCHAR(16) NOT NULL DEFAULT 'visit', -- visit | item  (D3)
  item_scope JSONB,                                -- kategori/item id bila count_mode=item
  target INTEGER NOT NULL,                          -- mis. 5 (beli 4 gratis ke-5)
  reward_type VARCHAR(16) NOT NULL,                -- free_item | discount (D4)
  reward_value JSONB NOT NULL,                     -- item_id / diskon
  is_active boolean NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE loyalty_stamp_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id UUID NOT NULL REFERENCES loyalty_programs(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  stamps INTEGER NOT NULL DEFAULT 0,
  cycles_completed INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (program_id, customer_id)
);

-- Ledger stamp (idempoten per sumber transaksi).
CREATE TABLE loyalty_stamp_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id UUID NOT NULL REFERENCES loyalty_stamp_cards(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  delta INTEGER NOT NULL,                          -- +1 earn, -N redeem, reverse negatif
  reason VARCHAR(24) NOT NULL,                     -- earn | redeem | reverse
  ref_type VARCHAR(24),                            -- sales_order | booking
  ref_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX loyalty_stamp_movements_ref_once
  ON loyalty_stamp_movements (card_id, ref_type, ref_id, reason)
  WHERE ref_id IS NOT NULL;
```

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

Permission baru: `loyalty.read`, `loyalty.manage` (owner default).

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

1. **Fase 1** (migrasi 000129): promo POS + poin accrual POS + attach pelanggan.
   Auto-migrate saat merge ke main ([[deploy-auto-migrate]]).
2. **Fase 2**: tabel stamp + hook + UI kartu.
3. **Fase 3**: segmentasi + kampanye WA + nudge dashboard.

Mobile: commit dulu, push bila diminta ([[push-preference-mobile]]).
Setiap fase: `go build` + `go test ./...` + `flutter analyze` bersih sebelum merge.
