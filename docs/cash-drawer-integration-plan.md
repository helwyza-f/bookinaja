# Cash Drawer Integration - Design Plan

Rencana integrasi laci kas (cash drawer) untuk Bookinaja POS/Kasir. Ditulis
untuk skenario hardware **campur** (sebagian tenant punya laci nyambung ke
printer, sebagian tidak / belum tahu), jadi setelan dibuat fleksibel dengan
fallback yang aman.

Dua lapisan dibedakan tegas:

1. **Hardware layer** - cara laci fisik terbuka (pop). Kecil, mobile-only.
2. **Cash-management layer** - sesi kas / shift (float, cash in/out, variance,
   Z-report). Ini nilai bisnis sebenarnya; perlu backend.

---

## STATUS IMPLEMENTASI (Fase 1 + 2 - selesai)

Backend & mobile sudah diimplementasikan mengikuti rencana ini.

**Backend**
- Migrasi `000076` (kolom setelan di `tenants`) & `000077` (`cash_sessions`,
  `cash_movements` + unique index 1 shift/tenant).
- Modul `internal/cash` (model/repository/service/handler) + DI di `main.go`.
- Rute `adminArea/cash/*` gated `pos.read` (baca) & `pos.cash.settle` (tulis).
- `expected`/`variance` dihitung server. Audit log untuk buka laci & buka/tutup
  shift & kas masuk/keluar.

**Mobile**
- `ThermalPrinter.openDrawer(pin)` (ESC/POS kick lewat printer yang ada).
- Model/repo/controller `cash` + provider di `main.dart`.
- Layar **Setelan → Cash drawer** (`cash_drawer_settings_screen.dart`): toggle
  laci, pin 2/5, auto-open (tunai/cetak), tes buka laci, toggle sesi kas.
- Kasir: tombol **Kas** di header (muncul hanya bila fitur aktif) → sheet
  (`cash_session_sheet.dart`): buka laci, buka/tutup shift, kas masuk/keluar,
  ringkasan + variance saat tutup.
- Hook `sale` **decoupled & best-effort** di `pos_payment_sheet` (path settle
  existing tak disentuh): catat penjualan tunai bila shift terbuka + pop laci.

**Catatan cakupan:** hook otomatis (sale + pop) baru di **POS/Kasir**. Settle
tunai dari **booking** belum memicu pop/sale otomatis (bisa ditambah menyusul).

---

## PRINSIP UTAMA - opt-in, nol friksi

**Tidak semua bisnis punya cash drawer** (dan banyak yang tak butuh sesi kas).
Fitur ini **nice-to-have untuk yang punya saja**. Aturan yang mengikat seluruh
rencana ini:

- **Default MATI, semua lapisan.** Tenant baru & existing: `cash_drawer_enabled`
  dan `cash_session_enabled` = `false`. Tanpa aksi apa pun, POS berjalan persis
  seperti sekarang.
- **Nol jejak saat mati.** Kalau tidak diaktifkan → **tidak ada** tombol laci,
  banner shift, CTA "Buka shift", langkah checkout tambahan, atau kolom baru di
  layar mana pun. Bukan tombol abu-abu - benar-benar tidak dirender.
- **Dua lapisan independen.** Bisa pakai pop laci **tanpa** sesi kas, atau sesi
  kas **tanpa** hardware laci (hitung manual). Mengaktifkan satu tak memaksa yang
  lain.
- **Checkout tak pernah terblok.** Bayar tunai tetap satu ketuk. Sesi
  kas/shift **tidak wajib** untuk transaksi - kalau shift tak dibuka, penjualan
  tetap jalan; movement kas hanya dicatat bila kebetulan ada shift terbuka.
- **Discovery lewat Setelan, bukan dipaksakan.** Fitur ditemukan di
  Setelan → Nota/Printer → "Cash drawer" (kolaps, mati). Tak ada nag, tak ada
  onboarding paksa, tak ada empty-state yang menyuruh mengaktifkan.
- **Gagal = senyap & aman.** Printer tak ada / pin salah / laci nonaktif tak
  boleh menghasilkan error yang menghalangi transaksi. Maksimal toast ringan.

Ringkasnya: bisnis yang **tidak** punya laci kas seharusnya **tidak pernah tahu**
fitur ini ada kecuali mereka mencarinya.

---

## 0. Konteks yang sudah ada (dipakai ulang)

- **Printer thermal ESC/POS** sudah terintegrasi: [`thermal_printer.dart`](../mobile/bookinaja/lib/services/thermal_printer.dart)
  pakai `esc_pos_utils_plus` (punya `Generator.drawer(pin:)`) +
  `print_bluetooth_thermal` (`writeBytes`). Laci **nebeng koneksi printer ini**.
- **Setelan nota/printer** disimpan di objek Tenant (`printer_enabled`,
  `printer_status`, dst) via `/admin/receipt-settings` - laci ikut pola yang sama.
- **Permission POS** sudah ada: `pos.read`, `pos.order.add`, `pos.checkout`,
  `pos.cash.settle` ([`permissions.dart`](../mobile/bookinaja/lib/models/permissions.dart)
  ⟷ `internal/tenant/permissions.go`).
- **Expenses** sudah ada (`000007_expenses`) - referensi pola tabel keuangan;
  cash-out shift bisa opsional tertaut ke expense.
- **Audit log** tersedia (dipakai `UpdateReceiptSettings`) - tiap buka laci &
  buka/tutup shift dicatat.

---

## 1. Hardware layer - pop laci

### Mekanisme
Laci **tidak** terhubung ke HP/tablet. Ia colok ke printer via port RJ11/RJ12
("DK"). App kirim ESC/POS kick command ke printer → printer memberi pulsa ke pin
→ solenoid membuka laci (per pegas).

```
App → gen.drawer(pin) bytes → writeBytes → Printer → pulsa RJ11 → solenoid → laci pop
```

Command: `ESC p m t1 t2` (`0x1B 0x70 …`). `m` = pin (0 = pin2, 1 = pin5).
Beda merek pakai pin berbeda → **pin harus bisa dipilih di setelan**.

### Setelan (disimpan di Tenant, ikut receipt-settings)
Kolom baru di `tenants` (migration lanjutan, mis. `000076`):

| kolom | tipe | default | arti |
|---|---|---|---|
| `cash_drawer_enabled` | bool | false | fitur laci aktif utk tenant ini |
| `cash_drawer_pin` | smallint | 2 | 2 atau 5 (sesuai merek) |
| `cash_drawer_open_on_cash` | bool | true | auto-pop saat pembayaran **tunai** (hanya berlaku bila `cash_drawer_enabled`) |
| `cash_drawer_open_on_print` | bool | false | auto-pop saat cetak struk |
| `cash_session_enabled` | bool | false | aktifkan lapisan sesi kas/shift (independen dari hardware laci) |

> **Semua default menonaktifkan fitur.** `cash_drawer_enabled=false` **dan**
> `cash_session_enabled=false` = perilaku POS identik dengan sekarang. Kedua
> toggle independen. Perlakukan key absen sebagai default (pola sama seperti
> `receipt_show_addons`) supaya client lama tak meng-flip apa pun.

Round-trip lewat handler yang sama (`UpdateReceiptSettings`), perlakukan key
absen sebagai default (pola sama seperti `receipt_show_addons`).

### Mobile
- Tambah `ThermalPrinter.openDrawer({int pin})`:
  ```dart
  Future<bool> openDrawer({int pin = 2}) async {
    if (!await isConnected) return false;
    final gen = Generator(PaperSize.mm58, await CapabilityProfile.load());
    final d = pin == 5 ? PosDrawer.pin5 : PosDrawer.pin2;
    return PrintBluetoothThermal.writeBytes(gen.drawer(pin: d));
  }
  ```
- **Tombol "Buka laci"** manual di Kasir/POS - gated `pos.cash.settle`, tiap
  tekan → audit log (siapa, kapan, alasan opsional).
- **Auto-pop**: panggil `openDrawer` saat checkout tunai sukses (jika
  `open_on_cash`) dan/atau saat cetak struk (jika `open_on_print`).
- **Fallback aman** (hardware "belum tahu / campur"):
  - Printer tak terhubung / `cash_drawer_enabled=false` → tombol tersembunyi
    atau nonaktif dengan hint ("Hubungkan printer & aktifkan laci di Setelan").
  - Tidak ada auto-retry membabi buta; sekali gagal → toast, jangan spam.
  - Setelan punya tombol **"Tes buka laci"** (seperti "Cetak tes").

### Estimasi Fase 1
Kecil - service + setelan + tombol + audit hook. ~1 hari, tanpa backend selain
4 kolom setelan.

---

## 2. Cash-management layer - sesi kas / shift

Ini "mekanisme cash drawer" dalam arti POS sesungguhnya: mengikat uang fisik di
laci ke catatan sistem agar selisih ketahuan.

> **Sepenuhnya opsional & tak memblok.** Lapisan ini hanya muncul bila
> `cash_session_enabled=true`. Bila mati: tak ada banner shift, tak ada CTA, dan
> checkout tunai tetap satu ketuk. Bila hidup pun, membuka shift **tidak wajib**
> untuk bertransaksi - `cash_movements(kind='sale')` hanya ditulis kalau
> kebetulan ada shift terbuka; kalau tidak, penjualan tetap jalan tanpa halangan.

### Alur

| Momen | Aksi | Efek kas |
|---|---|---|
| **Buka shift** | kasir input **modal awal (float)** | `expected = float` |
| **Penjualan tunai** | laci pop, transaksi tercatat | `expected += tunai_diterima` |
| **Kembalian** | dicatat bagian transaksi | (net sudah benar) |
| **Cash in** | setor kas non-penjualan + alasan | `expected += jumlah` |
| **Cash out** | ambil kas (mis. beli galon) + alasan | `expected -= jumlah` |
| **Buka laci manual** | tanpa transaksi | audit saja |
| **Tutup shift** | kasir input **kas fisik terhitung** | `variance = counted − expected` |

Non-tunai (QRIS/transfer) **tidak** menyentuh `expected` laci - hanya tunai.

### Skema DB (migration `000077`, sesuaikan nomor)

```sql
CREATE TABLE cash_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    opened_by UUID NOT NULL REFERENCES users(id),
    closed_by UUID REFERENCES users(id),
    opening_float BIGINT NOT NULL DEFAULT 0,
    expected_amount BIGINT NOT NULL DEFAULT 0,  -- dihitung server saat close
    counted_amount BIGINT,                      -- input kasir saat close
    variance BIGINT,                            -- counted - expected
    status VARCHAR(20) NOT NULL DEFAULT 'open', -- open | closed
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at TIMESTAMPTZ,
    note TEXT DEFAULT ''
);
CREATE UNIQUE INDEX uniq_open_session_per_tenant
    ON cash_sessions(tenant_id) WHERE status = 'open'; -- 1 shift terbuka/tenant

CREATE TABLE cash_movements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id UUID NOT NULL REFERENCES cash_sessions(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL,      -- sale | change | cash_in | cash_out | drawer_open
    amount BIGINT NOT NULL DEFAULT 0,
    booking_id UUID,                -- kalau dari transaksi
    reason TEXT DEFAULT '',
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_cash_mov_session ON cash_movements(session_id, created_at);
```

> Catatan: `uniq_open_session_per_tenant` menjaga hanya satu shift terbuka per
> tenant (mirip pola EXCLUDE anti double-booking yang sudah dipakai). Kalau
> nanti multi-kasir/multi-laci, ganti scope ke per-user/per-device.

### Endpoint (internal, gated)

| Method | Path | Perm | Fungsi |
|---|---|---|---|
| GET | `/admin/cash/session/current` | `pos.read` | shift terbuka + ringkas |
| POST | `/admin/cash/session/open` | `pos.cash.settle` | buka shift (float) |
| POST | `/admin/cash/session/close` | `pos.cash.settle` | tutup + counted → variance |
| POST | `/admin/cash/movement` | `pos.cash.settle` | cash_in / cash_out / drawer_open |
| GET | `/admin/cash/session/:id/report` | `reports.read` | Z-report |

`expected_amount` **dihitung server** saat close (float + Σsale_tunai + Σcash_in
− Σcash_out) - jangan percaya angka dari client. Checkout tunai yang sudah ada
otomatis menulis `cash_movements(kind='sale')` ke shift terbuka.

### Mobile UI
- **Banner shift** di Kasir: "Shift dibuka 08:00 · modal Rp 200.000" atau CTA
  "Buka shift" kalau belum ada.
- **Sheet Cash in/out** dengan alasan.
- **Layar tutup shift**: tampilkan expected (dari server), input counted,
  tampilkan variance (hijau=pas, merah=selisih), cetak Z-report + pop laci.
- Semua gated `pos.cash.settle`; read-only staff lihat status saja.

### Integrasi ke fitur lain
- Cash-out bisa opsional bikin **expense** (kategori "Kas Keluar") agar masuk
  analisis profit yang sudah ada.
- Z-report muncul di Laporan (`reports.read`).

### Estimasi Fase 2
Sedang - 2 tabel + 5 endpoint + service (hitung expected, hook checkout tunai) +
3–4 layar mobile. Beberapa hari.

---

## 3. Urutan rilis yang disarankan

1. **Fase 1** (hardware pop + setelan + tombol manual + audit) - cepat, langsung
   berguna, tak bergantung backend besar.
2. **Fase 2** (sesi kas/shift) - dibangun di atas Fase 1; auto-pop saat checkout
   tunai sekalian menulis `cash_movements`.
3. **Paritas web** (opsional) - halaman POS web ikut tombol laci & shift bila
   diperlukan; hardware pop di web butuh WebUSB/Bluetooth (lebih terbatas),
   jadi kemungkinan web hanya sisi manajemen kas, hardware pop khusus mobile.

---

## 4. Edge cases & guardrail

- **Tanpa printer / laci nonaktif** → sembunyikan aksi hardware, jangan error;
  manajemen kas tetap jalan (buka laci pakai kunci fisik).
- **Pin salah** → laci tak bukа; sediakan "Tes buka laci" + pilihan pin 2/5.
- **Shift ganda** → dicegah unique index; UI blokir "Buka shift" kalau sudah ada.
- **Buka laci = peristiwa sensitif** → selalu audit log (anti kebocoran kas).
- **Jangan** auto-pop untuk pembayaran non-tunai kecuali diminta.
- **Uang server-authoritative** → `expected` & `variance` dihitung backend.
```
