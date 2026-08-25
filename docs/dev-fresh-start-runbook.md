# Dev/Staging Fresh Start — Runbook

> Untuk **reset total data** di server dev/staging (bukan produksi) dan mulai
> bersih. Jalankan **sendiri di server** (SSH milikmu). Semua perintah asumsi
> stack `docker compose` (service: `bookinaja_db`, `bookinaja_redis`,
> `bookinaja_api`, `bookinaja_fe`; volume DB `bookinaja_postgres_data`).
>
> ⚠️ Ini **menghapus seluruh data**. Pastikan environment dev/staging, bukan
> produksi. Migrasi otomatis dijalankan ulang oleh `api` saat boot → skema
> terbentuk lagi, data kosong.

## 0. Prasyarat keamanan
- **Ganti password server** yang sempat tertempel di chat, dan beralih ke
  **SSH key** (nonaktifkan login password bila bisa).
- Pastikan kamu di direktori yang berisi `docker-compose.yml`.

## 1. (Disarankan) Backup dulu
```bash
docker exec bookinaja_db pg_dump -U devuser bookinaja_db > backup_$(date +%F_%H%M).sql
```

## 2. Cari nama volume DB yang tepat
Nama volume sering diprefiks nama folder project (mis. `bookinaja_bookinaja_postgres_data`).
```bash
docker volume ls | grep postgres
```

## 3. Reset
```bash
# stop stack
docker compose down

# hapus volume DB (WIPE semua data Postgres) — pakai nama dari langkah 2
docker volume rm <nama_volume_postgres>

# nyalakan lagi → api re-run migrations pada DB kosong
docker compose up -d
```

## 4. Bersihkan cache Redis (feed discover dll.)
```bash
docker exec bookinaja_redis redis-cli FLUSHALL
```

## 5. Verifikasi
```bash
# cek migrasi & service
docker compose logs -f bookinaja_api | head -50
# cek discover kosong (belum ada tenant lengkap)
curl -s http://localhost:<api_port>/api/v1/public/tenants
```

## Catatan
- Setelah reset, **Jelajah/Discover akan kosong** sampai ada tenant yang lolos
  kriteria "lengkap" (lihat gating di §Kriteria). Ini memang perilaku yang
  diinginkan.
- Kalau hanya mau feed refresh **tanpa** wipe data: cukup langkah **4**
  (FLUSHALL) — filter gating baru langsung terpakai di query berikutnya.

## Kriteria "tenant lengkap" (gating discover)
Diberlakukan di `ListPublicTenants` (`backend/internal/tenant/repository.go`).
Tenant baru **muncul di Jelajah (web + mobile)** hanya bila SEMUA terpenuhi:
1. `is_published = true` (owner memilih publish),
2. punya **≥1 resource** (belum dihapus) dengan **≥1 paket** (`resource_items`),
3. **nomor WhatsApp terisi**.

Mudah diperketat lagi nanti (mis. wajib logo/banner, metode pembayaran aktif,
jam buka valid) dengan menambah kondisi `AND ...` di WHERE query yang sama.
