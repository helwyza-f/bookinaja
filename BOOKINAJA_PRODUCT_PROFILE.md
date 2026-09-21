# BOOKINAJA — DOKUMEN PROFIL PRODUK LENGKAP (PRODUCT SPECIFICATION & PROFILE)

> **Spesifikasi Produk Resmi & Profil Teknis-Operasional Bookinaja**  
> *Versi: 3.0 (Full Product Specification)*  
> *Status: Dokumentasi Internal & Profil Produk Resmi*

---

## 📑 DAFTAR ISI
1. [Identitas & Konsep Utama Produk](#1-identitas--konsep-utama-produk)
2. [Taksonomi Kategori Bisnis & Dual-Engine Mode](#2-taksonomi-kategori-bisnis--dual-engine-mode)
3. [Rincian Modul & Fitur Produk (Feature Modules)](#3-rincian-modul--fitur-produk-feature-modules)
   - 3.1 [Booking & Reservation Engine](#31-booking--reservation-engine)
   - 3.2 [Customer Self-Service Portal & WebApp](#32-customer-self-service-portal--webapp)
   - 3.3 [POS (Point of Sale) & F&B Dine-In System](#33-pos-point-of-sale--fb-dine-in-system)
   - 3.4 [Manual Payment Verification & Billing Ledger](#34-manual-payment-verification--billing-ledger)
   - 3.5 [Staff Governance & Audit Trail System](#35-staff-governance--audit-trail-system)
   - 3.6 [GaaS (Goal-as-a-Service) AI Assistant Layer](#36-gaas-goal-as-a-service-ai-assistant-layer)
4. [Spesifikasi Teknologi & Infrastruktur (Tech Stack)](#4-spesifikasi-teknologi--infrastruktur-tech-stack)
5. [Struktur Plan, Pricing & Matriks Fitur (Feature Matrix)](#5-struktur-plan-pricing--matriks-fitur-feature-matrix)

---

## 1. IDENTITAS & KONSEP UTAMA PRODUK

### 1.1 Deskripsi Produk
**Bookinaja** adalah **Multi-Tenant SaaS Operating System All-in-One** yang dirancang khusus untuk bisnis berbasis slot waktu, reservasi tempat/resource, serta transaksi operasional kasir (POS) dan F&B di Indonesia.

Bookinaja menggabungkan dua dunia yang sebelumnya terpisah: **Engine Booking Reservasi Presisi** dan **Sistem Kasir POS Terpadu**. Platform ini memungkinkan pemilik usaha (merchant/tenant) mengelola seluruh siklus operasional harian — mulai dari calon pelanggan yang memilih slot jadwal, verifikasi uang muka (DP), penggunaan sesi real-time, pemesanan makanan/minuman dari meja/seat, hingga pelaporan keuangan dan audit aktivitas staf.

### 1.2 Pilar Utama Produk
1. **Multi-Tenant Software Engine**: Setiap tenant mendapatkan portal web tersendiri, ruang kerja (workspace) terisolasi, serta konfigurasi operasional yang independen.
2. **Frictionless Customer Experience**: Pelanggan dapat langsung mengecek ketersediaan slot jadwal secara real-time dan melakukan pemesanan tanpa perlu konfirmasi manual berulang-ulang.
3. **Operational Peace of Mind**: Memberikan visibilitas 100% kepada pemilik bisnis (owner) atas segala bentuk transaksi, perubahan harga, dan aktivitas kasir melalui sistem jejak audit (*audit trail*).
4. **Dual-Mode Versatility**: Mampu melayani bisnis persewaan tempat/unit murni, bisnis F&B/kuliner murni, maupun bisnis kombinasi (hybrid).

---

## 2. TAKSONOMI KATEGORI BISNIS & DUAL-ENGINE MODE

Bookinaja mengoperasikan bisnis dalam **dua model utama** yang ditentukan oleh konfigurasi `app_mode` pada tingkat tenant:

```mermaid
flowchart TD
    A["Tenant Configuration (app_mode)"] --> B["booking_only"]
    A --> C["pos_only"]
    A --> D["booking_pos (Hybrid)"]

    B --> B1["Kategori Booking:<br>• Gaming & Rental (PS/PC Lounge)<br>• Olahraga & Lapangan (Badminton/Futsal/Padel)<br>• Studio Kreatif (Foto/Musik/Podcast)<br>• Ruang Sosial & Meeting Room"]
    C --> C1["Kategori F&B:<br>• Cafe & Coffee Shop<br>• Restoran & Rumah Makan<br>• Fast Food / Cepat Saji<br>• Bakery & Dessert<br>• Kedai Minuman / Boba"]
    D --> D1["Kategori Hybrid:<br>• Venue Sewa dengan Layanan F&B di Meja/Seat<br>• Gaming Lounge + Cafe Dine-in"]
```

### 2.1 Pemetaan Mode Operasional (`app_mode`)

| Mode Operasional | Perilaku Sistem & Tampilan | Cocok Untuk Kategori |
|---|---|---|
| **`booking_only`** | Mengaktifkan modul Kalender Booking, Manajemen Slot Waktu, Resource Management, dan Form Upload DP Transfer. | Gaming Lounge, Lapangan Olahraga, Studio Foto/Musik, Meeting Room. |
| **`pos_only`** | Mengaktifkan modul Kasir POS F&B, Manajemen Meja/Dine-in, Katalog Menu Makanan/Minuman, dan Pesan via QR Meja. | Cafe, Coffee Shop, Restoran, Kedai Minuman, Bakery. |
| **`booking_pos`** | Mengaktifkan **seluruh modul**: Pelanggan menyewa slot unit/ruangan sekaligus dapat memesan F&B dari tempat mereka. | PlayStation Cafe, Billiard & Sports Bar, Studio + Cafe. |

---

## 3. RINCIAN MODUL & FITUR PRODUK (FEATURE MODULES)

### 3.1 Booking & Reservation Engine
* **Visual Calendar Grid**: Tampilan kalender intuitif (mode harian/mingguan/bulanan) yang menampilkan ketersediaan slot waktu secara visual.
* **Resource & Capacity Management**: Pengaturan unit fisik (misal: Lapangan 1, PS5 VIP Room 2, Studio Podcast A) beserta batas kapasitas dan spesifikasinya.
* **Flexible Pricing Rules**: Pengaturan tarif sewa dinamis berdasarkan:
  * Hari (*Weekday vs Weekend*).
  * Jam (*Happy Hour siang vs Jam malam prime-time*).
  * Paket durasi (Sewa per jam, per 2 jam, atau harian).
* **Collision Prevention (Anti-Overbooking)**: Algoritma *distributed locking* pada Redis yang mencegah dua pelanggan melakukan pemesanan di slot detik yang sama.
* **Buffer Time & Session Prep**: Pengaturan waktu jeda otomatis antar-sesi (misal: jeda 15 menit untuk pembersihan ruangan sebelum sesi berikutnya).

### 3.2 Customer Self-Service Portal & WebApp
* **Tenant Subdomain & Branded Booking Page**: Setiap tenant memperoleh halaman booking publik dengan alamat kustom (misal: `namabisnis.bookinaja.com`).
* **Live Slot Availability Checker**: Pelanggan dapat melihat jam berapa saja yang masih kosong tanpa harus bertanya via chat WhatsApp.
* **Add-on & Service Bundling**: Pelanggan dapat menambah item sewa tambahan saat checkout (misal: tambah raket badminton, tambah mic podcast, atau paket snack).
* **Live Session Status Tracking**: Pelanggan dapat memantau status sesi yang sedang berjalan dan melihat sisa waktu penggunaan.

### 3.3 POS (Point of Sale) & F&B Dine-In System
* **Responsive Cashier Interface**: Interface kasir yang cepat dan mendukung penggunaan layar sentuh (*touchscreen*), tablet, desktop, maupun smartphone.
* **Table & Seat QR Ordering ("Pesan di Meja")**:
  * Cetak QR Code unik per meja/kursi/ruangan.
  * Pelanggan memindai QR Code menggunakan smartphone untuk melihat menu F&B, memilih pesanan, dan mengirim pesanan langsung ke layar kasir/dapur.
* **Unified Order Bill**: Penggabungan tagihan sewa tempat/sesi dengan pemesanan makanan/minuman dalam satu nota pembayaran akhir.
* **Bluetooth Thermal Printer Integration**: Dukungan cetak struk nota fisik via printer thermal Bluetooth (ukuran 58mm & 80mm) menggunakan perintah ESC/POS dari aplikasi mobile/web.

### 3.4 Manual Payment Verification & Billing Ledger
* **Manual Transfer & QRIS Workflow**:
  * Menampilkan detail nomor rekening bank dan gambar QRIS milik merchant secara langsung di halaman checkout.
  * Form upload bukti transfer (foto/screenshot) khusus untuk pelanggan.
* **Kasir/Admin Verification Queue**:
  * Antrean verifikasi pembayaran masuk ke dashboard admin/kasir secara real-time (`Pending Verification`).
  * Admin memeriksa gambar bukti bayar dan melakukan konfirmasi 1-klik (`Approved` / `Rejected`).
* **DP & Settlement Ledger (Pencatatan Pelunasan)**:
  * Pelacakan status pembayaran yang tepat: `Unpaid`, `DP Paid (Partial)`, `Fully Paid`, atau `Refunded`.
  * Menghitung sisa tagihan yang harus dilunasi pelanggan saat sesi berakhir di lokasi.

### 3.5 Staff Governance & Audit Trail System
* **Role-Based Access Control (RBAC)**:
  * `Owner`: Akses penuh ke seluruh fitur, laporan keuangan, pengaturan tarif, dan kelola akun staf.
  * `Admin / Manajer`: Akses ke manajemen booking, verifikasi pembayaran, dan stok.
  * `Kasir / Operator`: Akses terbatas untuk input transaksi kasir, verifikasi pembayaran, dan aktivasi sesi.
* **Audit Timeline ("Who Did What and When")**:
  * Mencatat seluruh aktivitas sensitif ke dalam log yang tidak dapat diubah (misal: pembatalan booking, diskon manual kasir, perubahan harga, persetujuan pembayaran).
  * Mencegah kecurangan internal (fraud kasir).

### 3.6 GaaS (Goal-as-a-Service) AI Assistant Layer
* **AI Revenue Assistant**: Menganalisis histori okupansi bisnis dan mendeteksi slot jam-jam sepi (misal: Weekday jam 09.00 - 13.00), lalu memberikan usulan promo otomatis.
* **Owner Approval Engine**: AI bertindak sebagai perencana (*planner*) dan mengirimkan notifikasi usulan ke WhatsApp/Web Command Center milik Owner. Tindakan baru dieksekusi setelah Owner menekan tombol *Setuju (YA)*.

---

## 4. SPESIFIKASI TEKNOLOGI & INFRASTRUKTUR (TECH STACK)

```mermaid
graph TB
    subgraph Client Layer
        MOB["Mobile App (Flutter)"]
        WEB["Tenant WebApp (Next.js 15)"]
        ADM["Platform Admin (Next.js 15)"]
    end

    subgraph API & Gateway Layer
        GW["Go API Gateway & Middleware"]
        WS["WebSocket Server (Realtime)"]
    end

    subgraph Core Application Services (Go Backend)
        AUTH["Module Auth & Tenant"]
        RES["Module Reservation & Resource"]
        POS["Module POS & F&B Tables"]
        PAY["Module Billing & Manual Payment"]
        AUDIT["Module Audit Timeline"]
        AI["Module Agent Gateway"]
    end

    subgraph Storage & Infrastructure
        PG[("PostgreSQL 16 + pgvector")]
        RD[("Redis (Session & Lock)")]
        S3[("Object Storage (Bukti Transfer)")]
    end

    MOB & WEB & ADM --> GW
    WEB & MOB <--> WS
    GW --> AUTH & RES & POS & PAY & AUDIT & AI
    PAY --> S3
    AUTH & RES & POS & PAY & AUDIT & AI --> PG
    AUTH & RES & POS & PAY & AUDIT & AI --> RD
```

### 4.1 Tabel Arsitektur Teknologi

| Komponen | Spesifikasi Teknologi | Fungsi & Peran Utama |
|---|---|---|
| **Backend Service** | **Go (Golang) v1.22+** | Micro-monolith architecture, RESTful API, high-concurrency event handler via Goroutines. |
| **Frontend Web** | **Next.js 15, React 19, Tailwind CSS, Shadcn UI** | App Router, Server-Side Rendering (SSR), OKLCH Color Palette System, Responsive UI design system. |
| **Mobile Application** | **Flutter (Dart)** | Cross-platform (Android & iOS), kamera bawaan untuk upload bukti bayar & scan QR, Bluetooth Thermal Printer ESC/POS driver. |
| **Database Inti** | **PostgreSQL 16 + pgvector** | Transaksi ACID untuk booking dan ledger keuangan, vector store untuk AI knowledge retrieval. |
| **Caching & Locking** | **Redis** | Storage sesi sementara, distributed locks (mencegah *race condition* booking bentrok). |
| **Komunikasi Real-time** | **WebSocket** | Sinkronisasi status jadwal dan antrean verifikasi pembayaran kasir secara instan. |
| **Media Storage** | **Object Storage (S3-compatible / Local Storage)** | Menyimpan file foto bukti transfer pembayaran yang diunggah pelanggan. |

---

## 5. STRUKTUR PLAN, PRICING & MATRIKS FITUR (FEATURE MATRIX)

### 5.1 Skema Harga & Monetisasi

| Parameter | 3-Month Free Trial | Paket Starter | Paket Pro | Paket Scale *(Coming Soon)* |
|---|---|---|---|---|
| **Harga Opsi Tahunan** | Rp 0 | **Rp 75.000 / bln** *(Rp 890k/thn)* | **Rp 125.000 / bln** *(Rp 1,49jt/thn)* | Rp 250.000 / bln |
| **Harga Opsi Bulanan** | Rp 0 | **Rp 99.000 / bln** | **Rp 199.000 / bln** | Rp 349.000 / bln |
| **Masa Berlaku** | 90 Hari Full | Berlangganan | Berlangganan | Berlangganan |
| **Target Merchant** | Evaluasi & Adopsi | Owner Solo / Bisnis Kecil | Bisnis dengan Tim Kasir | Multi-Branch / Enterprise |

---

### 5.2 Matriks Fitur Lengkap per Plan (Feature Matrix)

| Fitur Produk | Free Trial (90 Hari) | Starter Plan | Pro Plan | Scale Plan |
|---|:---:|:---:|:---:|:---:|
| **Dashboard Admin & Kalender Booking** | Yes | Yes | Yes | Yes |
| **Resource & Unit Management** | Yes | Yes | Yes | Yes |
| **Website Booking Sendiri (Subdomain)** | Yes | Yes | Yes | Yes |
| **Form Upload Bukti Transfer Customer** | Yes | Yes | Yes | Yes |
| **Dashboard Verifikasi Pembayaran 1-Klik** | Yes | Yes | Yes | Yes |
| **Laporan Omzet & Pendapatan Dasar** | Yes | Yes | Yes | Yes |
| **Jumlah Akun Pengelola** | 1 Owner | 1 Owner | Multi-Staff (Unlimited) | Multi-Staff (Unlimited) |
| **Role-Based Access (Owner, Admin, Kasir)** | No | No | Yes | Yes |
| **POS Kasir F&B Lengkap** | No | No | Yes | Yes |
| **Mode Pesan di Meja (QR Dine-In)** | No | No | Yes | Yes |
| **Audit Timeline ("Siapa Buat Apa")** | No | No | Yes | Yes |
| **Auto Payment Gateway Ready (QRIS/VA)** | No | No | Yes | Yes |
| **WhatsApp Booking Notification / Reminder** | No | No | Yes | Yes |
| **AI Revenue & Ops Assistant (GaaS)** | No | No | No | Yes |
| **Multi-Branch / Multi-Outlet Management** | No | No | No | Yes |
| **Membership & Customer Loyalty Engine** | No | No | No | Yes |

---

*Dokumen Spesifikasi Produk Bookinaja ini menjadi acuan resmi untuk pengembangan teknis, penataan fitur, dan operasional bisnis.*
