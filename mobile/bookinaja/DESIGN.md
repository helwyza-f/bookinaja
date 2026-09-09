# Bookinaja Mobile — Design System

> Sumber kebenaran design untuk **app mobile (Flutter)**. Berbeda dari
> [`/DESIGN.md`](../../DESIGN.md) di root yang mendokumentasikan **web frontend**
> (shadcn/ui, token oklch). Dokumen ini mencerminkan sistem yang **dipakai
> sekarang**, terpusat di [`lib/theme.dart`](lib/theme.dart) (class `BK`,
> `BKText`, dan komponen inti). Ini adalah **baseline** — titik awal untuk
> revamp.

Prinsip inti (tertulis di kode): **"sinyal, bukan dekorasi"** — warna dan
elevasi dipakai untuk menyampaikan status/hierarki, bukan sekadar hiasan.

---

## 1. Warna (tokens)

Semua warna adalah `const Color` di class `BK`. **Light-only** — belum ada dark mode.

### Brand & aksi
| Token | Hex | Peran |
|---|---|---|
| `accent` | `#2F6BFF` | Primary — biru **Booking**, tombol utama, tautan, state aktif |
| `accentSoft` | `#E7EFFF` | Latar lembut aksen (chip, indikator nav) |
| `makan` | `#F5730A` | Sekunder — oranye **Makan / F&B self-order**, membedakan sub-flow dine-in |
| `makanSoft` | `#FDEEDD` | Latar lembut Makan |

Dua "persona warna" konsisten: **biru = Booking**, **oranye = Makan**.

### Aksen turunan, reward & overlay
| Token | Hex | Peran |
|---|---|---|
| `accentGradTop` | `#7AA2FF` | Ujung terang gradient aksen |
| `accentDeep` | `#1C47C9` | Ujung gelap / pressed |
| `accentGradient` | `[accent, accentGradTop]` | List siap-pakai untuk hero/kartu aksi |
| `shadowAccent` | `#332F6BFF` | Shadow biru di bawah elemen aksen |
| `gold` / `goldSoft` | `#B8860B` / `#FBE2B0` | Loyalty / poin reward (tier) |
| `scrim` / `scrimStrong` | `#33000000` / `#AA000000` | Gradasi hitam di atas foto / backdrop |
| `onImage` / `onImageSoft` | `#EAFFFFFF` / `#33FFFFFF` | Teks / glass di atas gambar / warna pekat |

### Status (pasangan fg + soft-bg)
| Token | fg | soft-bg | Makna |
|---|---|---|---|
| `live` | `#12B76A` | `#E2F6EC` | Sukses / aktif / lunas / online |
| `pend` | `#F5A524` | `#FDF1DC` | Menunggu / perlu tindakan |
| `crit` | `#F04438` | `#FDE5E3` | Error / kritis / batal |

### Netral (permukaan & teks)
| Token | Hex | Peran |
|---|---|---|
| `bg` | `#EEF1F6` | Latar scaffold (abu sangat muda) |
| `card` | `#FFFFFF` | Permukaan kartu utama |
| `card2` | `#F3F5F9` | Permukaan sekunder / inset |
| `line` | `#E2E6EE` | Border / pemisah |
| `ink` | `#0D1526` | Teks utama |
| `ink2` | `#475069` | Teks sekunder / body |
| `ink3` | `#8A93A8` | Teks tersier / caption / hint |

---

## 2. Tipografi

Font: **Roboto** (default sistem). Skala kanonik di `BKText`:

| Style | Size | Weight | Warna | Pakai untuk |
|---|---|---|---|---|
| `h1` | 22 | w800 | ink | Judul layar |
| `h2` | 18 | w800 | ink | Judul section |
| `h3` | 15.5 | w800 | ink | Judul kartu |
| `body` | 13.5 | w500 | ink2 | Teks isi |
| `bodyStrong` | 13.5 | w700 | ink | Teks isi tebal |
| `caption` | 12 | w500 | ink3 | Keterangan |
| `label` | 11 | w700 (+1 tracking) | ink3 | Label kaps/eyebrow |

Kecenderungan: heading **sangat tebal (w800)**, body sedang (w500), line-height
rapat (1.15–1.4).

---

## 3. Spacing & bentuk

**Spacing** — kelipatan 4:
`s1=4` · `s2=8` · `s3=12` · `s4=16` · `s5=24` · `s6=32`

**Radius** — skala kanonik. Nilai off-scale (9/11/13/15/17) bulatkan ke rung terdekat saat file disentuh:
| Token | Nilai | Pakai |
|---|---|---|
| `r8` | 8 | Badge/chip mungil |
| `r10` | 10 | — |
| `rSm` | 12 | Chip, thumbnail (serap 11/13) |
| `r14` | 14 | — |
| `r16` | 16 | — |
| `radius` | 18 | **Default kartu** |
| `r20` | 20 | — |
| `r22` | 22 | — |
| `rLg` | 24 | Sheet, kartu besar |
| `rPill` | 999 | Pill / tombol bulat |

**Elevasi** — 3 tingkat, shadow halus biru-gelap (`#0D1526` transparan):
- `elev1` — blur 10, y+2 (kartu diam)
- `elev2` — blur 18, y+6 (kartu terangkat / hover)
- `elev3` — blur 28, y+12 (sheet / modal / nav mengambang)

---

## 4. Komponen inti (di `theme.dart`)

| Komponen | Fungsi |
|---|---|
| `BKButton` | Button bertoken (ganti `styleFrom` ad-hoc). `variant` solid/soft/outline/ghost × `tone` primary/neutral/danger/success/makan × `size` sm/md/lg; `expand`, `loading`, `icon`. Pintasan `.primary` `.secondary` `.ghost` `.danger`. Handle pressed/disabled otomatis |
| `BKCard` | Kartu — default (putih+border), `.inset` (card2), `.elevated` (elev2), `.outline(tone)` (highlight). API lama `color:`/`border:` tetap jalan |
| `BKTone` | Sumbu peran warna lintas komponen: `primary` `neutral` `danger` `success` `makan` |
| `Pill` | Badge status: `.live` `.pend` `.crit` `.acc` `.mut`; varian `live` dengan titik berdenyut |
| `StateView` | Empty / error state seragam — badge ikon **atau maskot**, judul, hint, aksi |
| `LoadingList` | Skeleton daftar (kartu 68px) saat memuat |
| `BKSkeleton` | Placeholder shimmer (sweep gradient) — pengganti spinner |

Komponen UI lain (di `lib/ui/` & `lib/widgets/`): `app_shell` (NavigationBar
admin + tombol aksi tengah), `floating_pill_nav` / `customer_floating_nav` (nav
mengambang customer), `detail_kit`, `auth_kit`, `session_widgets`,
`fulfillment_stepper`, `mascot`, `status` (sheet hasil), `toast`, `skeletons`.

Sistem **emotional UX** (maskot + haptic + suara) — lihat
[`docs/emotional-ux-progress.md`](docs/emotional-ux-progress.md). Infra jadi;
aset (gambar maskot, file suara) belum lengkap → fallback ikon.

---

## 5. Navigasi & mode

App **sadar-mode** (`app_mode` di `booking_form_config`) & **sadar-izin** (RBAC
`Perm.*`). Bottom nav admin berubah isi per mode:
- **booking_only / booking_pos** — Home · Booking · Operasi/POS · Lainnya
- **pos_only** — Home · Pesanan · Laporan · Lainnya

Tombol aksi utama mengambang di tengah nav. Customer memakai **floating pill
nav** terpisah.

---

## 6. Angka & tanggal (helper)

- `rupiah(int)` → `1.234.000` (pemisah ribuan titik, tanpa "Rp").
- `bkDateShort(DateTime?)` → `Hari ini` / `Besok` / `Kemarin` / `Sen, 25 Agu`.

---

## 7. Enforcement (pagar)

Seluruh app **wajib pakai token** dari `theme.dart` — supaya ganti tema/warna
cukup di satu tempat. Dijaga oleh [`tool/check_design.sh`](tool/check_design.sh):

- **Warna (strict)** — `Color(0x…)` literal **dilarang** di `lib/` (kecuali
  `theme.dart`). Pakai `BK.*`. One-off sah (brand Google, scrim ber-alpha,
  permukaan gelap) beri penanda `// design-ok: <alasan>`. Pelanggaran → exit 1.
- **Radius / TextStyle (warn)** — dihitung & dilaporkan; target `BK.r*` /
  `BKText.*`. Belum memblok (migrasi bertahap).

Terpasang sebagai git pre-commit hook (sumber:
[`tool/hooks/pre-commit`](tool/hooks/pre-commit)). Pasang di mesin lain:
```bash
cp mobile/bookinaja/tool/hooks/pre-commit .git/hooks/ && chmod +x .git/hooks/pre-commit
```

Status saat ini: **warna mentah = 0** ✅. Radius ~616 & TextStyle ~952 masih
menunggu migrasi (wave berikutnya).

## 8. Catatan revamp (TODO)

Diisi saat arah revamp disepakati. Kandidat area:
- [ ] Dark mode (sistem sekarang light-only).
- [ ] Skala tipografi & font brand (masih Roboto default).
- [ ] Konsistensi elevasi vs border (banyak kartu pakai border, bukan shadow).
- [ ] Token semantik (mis. `surface`, `onSurface`) vs token mentah.
- [ ] Motion / transisi terstandar.
