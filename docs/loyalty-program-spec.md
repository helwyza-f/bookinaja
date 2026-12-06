# Program Loyalti - Spec Modul Terpadu

Status: draft · Greenfield (belum ada tenant loyalti lama, tak perlu migrasi) · 2026-10-19

Dokumen ini menggantikan konsep "kartu stempel" lama. Loyalti disatukan jadi **satu
modul** `loyalty` dengan **satu abstraksi kartu** ber-`kind`. Menu lama "Kartu
stempel" menjadi **"Program Loyalti"**; di dalamnya tenant memilih satu tipe.

---

## 1. Prinsip

1. **Satu modul** - `backend/internal/loyalty`, `mobile/.../loyalty/`, web
   `/admin/settings/loyalty` + customer `/kartu`. Tidak ada modul `membership`
   terpisah atau sistem points berdiri sendiri.
2. **Satu tenant → satu program → satu `kind`.** `loyalty_programs.tenant_id`
   UNIQUE. Customer punya **satu kartu** per tenant.
3. **Satu mesin earn/redeem + satu ledger + satu QR** untuk semua tipe.
4. **Arsitektur sanggup 7 tipe sejak hari pertama**; logika tiap tipe
   di-implement bertahap. Tipe yang belum siap tampil "segera hadir" di pemilih.

---

## 2. Model data

```sql
CREATE TYPE loyalty_kind AS ENUM
  ('stamp','points','tier','coupon','balance','visit_pack','membership');

-- Satu program per tenant (UNIQUE memaksa satu tipe).
CREATE TABLE loyalty_programs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  kind        loyalty_kind NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  name        TEXT NOT NULL DEFAULT '',   -- nama tampil kartu
  brand_color TEXT NOT NULL DEFAULT '',   -- warna kartu (hex)
  config      JSONB NOT NULL DEFAULT '{}',-- skema per-kind (lihat §4)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Satu kartu per (tenant, customer).
CREATE TABLE loyalty_cards (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  program_id  UUID NOT NULL REFERENCES loyalty_programs(id) ON DELETE CASCADE,
  card_token  TEXT NOT NULL UNIQUE,       -- payload QR (opaque)
  counter     NUMERIC NOT NULL DEFAULT 0, -- makna ikut kind: stamps|points|balance|visits
  target      NUMERIC,                    -- x/target utk stamp & visit_pack
  tier_label  TEXT,                       -- utk tier
  status      TEXT,                       -- utk membership (active|expired|...)
  valid_until DATE,                       -- utk visit_pack & membership
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, customer_id)
);

-- Semua mutasi (audit + idempotensi). Satu ledger utk semua kind.
CREATE TABLE loyalty_ledger (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL,
  card_id         UUID NOT NULL REFERENCES loyalty_cards(id) ON DELETE CASCADE,
  customer_id     UUID NOT NULL,
  delta           NUMERIC NOT NULL,       -- + earn, - redeem
  unit            TEXT NOT NULL,          -- stamp|point|balance|visit
  reason          TEXT NOT NULL,          -- earn_booking|redeem_reward|topup|checkin|...
  ref_type        TEXT,                   -- booking|sale|manual
  ref_id          UUID,
  actor           TEXT,                   -- customer|staff:<id>|system
  idempotency_key TEXT UNIQUE,            -- cegah double accrual
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

Catatan desain:
- `counter` bermakna beda per kind, tapi disimpan satu kolom numerik supaya ledger &
  query seragam. `target` dipakai hanya stamp/visit (tampilan x/target).
- `tier`, `coupon`, `membership` menambah kolom semantik (`tier_label`, `status`,
  `valid_until`) alih-alih meng-abuse `counter`.
- Kupon yang dipegang customer disimpan terpisah (lihat §4.4) karena berbentuk
  koleksi, bukan counter.

---

## 3. Mesin bersama (service)

`backend/internal/loyalty`:
- `engine.go` - logika per-`kind` (satu switch): `accrue`, `redeemable`, `redeem`,
  `computeTier`. Murni → mudah diuji.
- `service.go`:
  - `Earn(ctx, tenantID, customerID, event)` - idempoten via `idempotency_key`.
    Baca `kind` program, terapkan accrual, tulis ledger, update `counter`.
  - `Redeem(ctx, cardToken, action, amount, actor)` - validasi & terapkan
    (reset stempel saat reward, potong poin/sesi/saldo, tandai kupon terpakai).
  - `CardFor(ctx, tenantID, customerID)` → bikin kartu bila belum ada (lazy),
    kembalikan state.
  - `UpsertProgram(ctx, tenantID, kind, config)` - set/ubah tipe & config.
- `repository.go` / `handler.go` / `model.go`.

**Titik earn** (satu panggilan, gantikan hook stempel + accrual poin lama):
dipanggil saat booking selesai/lunas dan sale selesai →
`loyalty.Earn(tenant, customer, {ref_type, ref_id, amount, kind_hint})`.

**Ganti tipe**: `UpsertProgram` dengan `kind` berbeda → reset `counter`/state kartu
(peringatan di UI), baris ledger lama tetap tersimpan sebagai riwayat.

---

## 4. Per tipe - konsep, config, earn/redeem, tampilan, implementasi

Tiap bagian memakai kerangka sama. "Kesulitan" & "Fase" memandu urutan rilis.

### 4.1 Stempel (`stamp`) - 🟢 termudah · **Fase 0**
- **Konsep:** kumpulkan stempel sampai target → dapat hadiah, lalu reset.
- **Config:** `{ target:10, trigger:"booking"|"sale"|"amount", min_amount?, reward_label:"Gratis 1 jam" }`.
- **Earn:** +1 per event memenuhi `trigger` (mis. tiap booking lunas; atau tiap
  kelipatan `min_amount`). `counter++`.
- **Redeem:** saat `counter >= target` → kartu "reward siap"; staff scan → tandai
  klaim, `counter -= target` (atau reset 0).
- **Kartu customer:** judul tenant · "7 / 10" · deret titik · QR.
- **Aksi kasir:** tombol "+1 stempel"; bila penuh → "Klaim hadiah".
- **Implementasi:** counter murni, tanpa uang/checkout. End-to-end tercepat;
  membuktikan arsitektur.

### 4.2 Poin (`points`) - 🟢 earn mudah / 🟡 redeem · **Fase 1**
- **Konsep:** kumpulkan poin dari belanja, tukar jadi diskon/hadiah.
- **Config:** `{ earn_rate:{per_amount:10000, points:1}, redeem:{ mode:"rp"|"catalog", rp_per_point?, catalog?:[{points, reward}] } }`.
- **Earn:** `points += floor(amount / per_amount) * points` saat transaksi lunas.
- **Redeem:** di checkout, tukar N poin → diskon Rp (atau item katalog). Perlu
  integrasi ke pricing/checkout (potong poin atomik, catat ledger `-N`).
- **Kartu customer:** "850 poin" · tombol "Tukar".
- **Aksi kasir:** "Tambah poin" (otomatis saat bayar) · "Tukar poin" di checkout.
- **Implementasi:** earn gampang; *redeem* yang bikin medium karena menyentuh
  perhitungan tagihan. Bisa dipecah: earn (Fase 1a) → redeem (Fase 1b).

### 4.3 Tier (`tier`) - 🟡 sedang · **Fase 2**
- **Konsep:** level status (mis. Silver/Gold/Platinum) dihitung dari akumulasi
  spend/poin/kunjungan pada jendela waktu; tiap tier punya benefit.
- **Config:** `{ basis:"spend"|"points"|"visits", window_days:365, tiers:[{name:"Gold", min:1000000, benefit:{discount_pct:10}}] }`.
- **Earn:** tak ada counter manual - `computeTier` jalan saat transaksi/periodik,
  set `tier_label`.
- **Redeem:** benefit **otomatis** (mis. Gold → diskon 10% via pricing audience).
- **Kartu customer:** "Gold · 1.200 lagi ke Platinum" (read-only).
- **Aksi kasir:** read-only; benefit menempel otomatis di harga.
- **Implementasi:** butuh agregasi + recompute + penerapan benefit ke pricing
  (bisa jembatan ke engine pricing/audience yang sudah ada). Read-only card mudah;
  "benefit nyata" yang bikin medium.

### 4.4 Kupon (`coupon`) - 🟡 sedang · **Fase 2**
- **Konsep:** kartu menampung voucher personal (mis. "20% off", "Gratis kopi").
- **Config:** `{ coupons:[{code?, label, effect, one_time:true, expires_days}], issuance:[{on:"birthday"|"after_n_visits"|"manual", ...}] }`.
- **Penyimpanan:** tabel pendamping `loyalty_coupons` (card_id, label, effect,
  status:issued|used|expired, expires_at). Bisa reuse modul `promo` untuk efeknya.
- **Earn (terbit):** aturan issuance menerbitkan voucher ke kartu.
- **Redeem:** tunjuk/scan di checkout → validasi & tandai `used`.
- **Kartu customer:** daftar kupon aktif + masa berlaku.
- **Aksi kasir:** scan → validasi → pakai.
- **Implementasi:** overlap dgn `promo`; perlu mesin issuance + lacak sekali-pakai.

### 4.5 Paket kunjungan (`visit_pack`) - 🟡 sedang · **Fase 3**
- **Konsep:** beli N sesi di muka (mis. 10 kelas/pertemuan), terpakai per kunjungan.
  (= prabayar GOR "99rb × pertemuan".)
- **Config:** `{ sessions:10, price: 792000, validity_days:90 }`.
- **Earn (beli):** transaksi sekali bayar (reuse checkout biasa) → `counter=sessions`,
  `target=sessions`, `valid_until=now+validity`.
- **Redeem:** tiap booking/check-in → `counter -= 1` (booking "dibayar" pakai sesi,
  bukan uang). Kedaluwarsa menonaktifkan sisa.
- **Kartu customer:** "7 / 10 sesi · s/d 14 Des".
- **Aksi kasir:** "Check-in · −1 sesi" · "Jual paket baru".
- **Implementasi:** "beli paket" = pembayaran sekali (lebih sederhana dari saldo),
  lalu konsumsi saat booking. Perlu kaitkan ke alur booking (booking boleh dibayar
  dengan sesi). Medium.

### 4.6 Saldo / prepaid (`balance`) - 🔴 paling berat · **Ditunda**
- **Konsep:** dompet nilai uang; top-up lalu bayar pakai saldo.
- **Config:** `{ topup_options:[50000,100000], bonus:[{min:100000, extra:10000}] }`.
- **Earn (top-up):** customer **membayar** untuk mengisi saldo → butuh payment
  gateway, ledger uang, bonus.
- **Redeem:** potong saldo saat bayar; perlu refund/withdrawal + rekonsiliasi.
- **Kenapa ditunda:** menyimpan **uang customer** → bergantung penuh pada stack
  pembayaran yang masih transisi (BYO gateway / xenPlatform review), plus aspek
  kepercayaan/legal & rekonsiliasi. Risiko tinggi. Tampil "segera hadir".

### 4.7 Membership / langganan (`membership`) - 🔴 berat (auto-renew) · **Ditunda**
- **Konsep:** status aktif berlangganan (bulanan/tahunan) dengan perks.
- **Config:** `{ price, period:"monthly"|"yearly", perks:{...}, auto_renew:true }`.
- **Earn (langganan):** bayar periode → `status=active`, `valid_until=now+period`.
- **Redeem:** perks/akses selama aktif.
- **Kenapa ditunda:** `auto_renew` = recurring billing + scheduler + dunning,
  bergantung stack bayar. Versi **manual-renew** sebetulnya sedang (status + tanggal
  + bayar manual) - bisa dipertimbangkan lebih awal bila diperlukan. Default: tunda.

---

## 5. API

### Admin (gated: fitur plan loyalti + `PermissionSettingsContent`)
```
GET    /admin/loyalty/program           -> program tenant (kind + config) | null
PUT    /admin/loyalty/program           -> set/ubah kind + config + active
GET    /admin/loyalty/cards             -> daftar pemegang kartu (+ state)
POST   /admin/loyalty/scan              -> { card_token, action, amount? }
                                           earn/redeem (check-in, +stempel, tukar, dst)
```

### Customer
```
GET    /me/loyalty/cards                -> semua kartu lintas tenant (dompet bertumpuk)
GET    /public/loyalty/card?tenant_id=  -> satu kartu di tenant tsb (DTO seragam)
```

---

## 6. DTO seragam - `LoyaltyCardView`

Satu bentuk untuk 7 tipe; UI render dari sini.
```jsonc
{
  "kind": "visit_pack",
  "tenant_name": "GOR Bandara Odessa",
  "brand_color": "#2E2A6B",
  "primary":   { "value": "7", "label": "SESI TERSISA" },
  "secondary": "/ 10",
  "progress":  { "current": 7, "target": 10 },   // null bila tak relevan
  "tier_label": null,
  "status": null,
  "valid_until": "2026-12-14",
  "coupons": [],                                   // hanya kind=coupon
  "qr_token": "…",
  "cardholder": "Sophie M."
}
```

---

## 7. Surface & UI

| Surface | Lokasi | Isi |
|---|---|---|
| **Admin - Program Loyalti** | web `/admin/settings/loyalty`, mobile `more_hub` | pemilih tipe (info singkat tiap tipe) + form config adaptif + peringatan ganti-tipe. Ganti nama entri "Kartu stempel". |
| **Customer - Kartu Saya** | mobile + web `/kartu` | dompet bertumpuk (satu kartu/tenant) + kartu terbuka (render per-kind + QR). |
| **Kasir - Scan** | web/mobile kasir | panel hasil scan: state kartu + tombol aksi adaptif (check-in/+stempel/tambah poin/potong saldo/pakai kupon). |

Pemilih tipe menampilkan info singkat 1 baris tiap tipe (dari §4). Tipe berstatus
"segera hadir" tampil nonaktif.

---

## 8. Fase implementasi

- **Fase 0** - fondasi modul `loyalty` + migrasi (programs/cards/ledger + enum) +
  setting "Program Loyalti" (pemilih tipe) + mesin Earn/Redeem + endpoint scan +
  **tipe `stamp` jalan penuh** (config → earn hook → kartu customer → scan kasir).
  Tipe lain ter-scaffold (enum + config schema), logika "segera hadir".
- **Fase 1** - `points` (1a earn, 1b redeem di checkout).
- **Fase 2** - `coupon` + `tier` (+ jembatan benefit tier ke pricing).
- **Fase 3** - `visit_pack` (sekalian tuntaskan prabayar GOR).
- **Ditunda** - `balance` & `membership (auto-renew)` sampai stack pembayaran settle
  (xenPlatform live).

---

## 9. Keputusan & risiko

- **Satu tipe per tenant** (disepakati) - model bersih, tak perlu N-kartu.
- **Ganti tipe** = reset progress + arsip ledger (konversi tidak dilakukan).
- **Tier vs CRM `customers.tier`**: tier loyalti adalah `kind` kartu bila dipilih;
  `customers.tier` tetap atribut segmentasi CRM terpisah (hindari dobel makna).
- **Member pricing (`tenant_members`)** tetap di modul **pricing** (soal diskon,
  bukan kartu). Jembatan opsional nanti: "punya kartu/tier tertentu" → audience
  member.
- **Ketergantungan pembayaran**: semua tipe yang menahan/menarik uang (`balance`,
  `membership` auto-renew) menunggu stack bayar; jangan dipaksa lebih awal.
- **Idempotensi earn** wajib (ledger `idempotency_key`) agar retry/duplikat event
  tak menggandakan accrual.
