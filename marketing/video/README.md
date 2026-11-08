# Bookinaja — Video Marketing & Demo (Remotion)

Video dibuat **dari kode** (Remotion → render `.mp4` asli). Satu codebase bisa
menghasilkan banyak versi tanpa aplikasi edit video. Folder ini terpisah dari
`backend/`, `frontend/`, dan `mobile/`.

> `node_modules/` dan `out/` **tidak** ikut Git (lihat `.gitignore`). Setelah
> clone, jalankan `npm install` untuk mengembalikannya. Yang di-commit hanya
> source (~1 MB).

---

## 1. Persiapan (sekali saja)

```bash
cd marketing/video
npm install
```

Butuh Node 18+. Remotion membawa Chromium & ffmpeg sendiri (tak perlu install
ffmpeg manual).

## 2. Buka studio (preview + edit sambil lihat)

```bash
npm run dev
```

Buka `http://localhost:3000`. Panel kiri = daftar komposisi. Tekan ▶ untuk
putar, geser timeline untuk loncat ke detik mana pun. Studio ini **read-only**
untuk konten — untuk mengubah teks/warna/tempo, edit file sumber (di bawah),
simpan, lalu **refresh** browser (live reload).

## 3. Render jadi mp4

```bash
npm run render:demo    # ShotDemoVertical  -> out/bookinaja-demo-booking-9x16.mp4
npm run render:intro   # IntroVertical     -> out/bookinaja-intro-9x16.mp4
npm run render:all      # keduanya
```

Hasil ada di `out/`. Semua **vertical 9:16** (1080×1920) untuk IG/TikTok/Status/WA.

---

## 4. Komposisi yang ada

| ID | Isi | File |
|----|-----|------|
| `IntroVertical` | Logo reveal (logo asli) + tagline + CTA, 15 dtk | `src/Intro.tsx` |
| `ShotDemoVertical` | Demo booking pakai screenshot app asli (Playdate Station), geser ala navigasi app | `src/ShotDemo.tsx` |

---

## 5. Cara mengubah (yang paling sering)

### Teks, warna, logo
- Warna brand: `src/theme.ts`
- Teks CTA / logo reveal: `src/scenes/Scenes.tsx`
- Logo: ganti file `public/logo-frameless.webp`

### Demo booking — ganti screenshot & tempo (`src/ShotDemo.tsx`)
Array `BEATS` mengatur tiap layar:

```ts
{ src: "shots/04-slot.png", cap: "Pilih jam & durasi main", tap: [70, 560], hold: 92 },
```

- `src` — file screenshot di `public/shots/`
- `cap` — caption yang muncul di atas HP
- `tap` — posisi kursor "menekan" (koordinat layar HP 360×780)
- `hold` — **lama diam di layar ini (frame; 30 = 1 detik)** ← atur tempo di sini.
  Layar padat (pilih jam, form) = `hold` besar; layar simpel = kecil.
- `TRANS` (di atas array) — kecepatan geser antar-layar, konsisten untuk semua.

Ganti screenshot: taruh file baru di `public/shots/`, sesuaikan nama di `src`.

---

## 6. Pakai REKAMAN LAYAR asli (opsional, paling mulus)

Kalau punya screen recording flow asli (video), itu bisa dipakai menggantikan
screenshot dan **temponya tetap bisa di-tweak**:

1. Taruh video di `public/` (mis. `public/record.mp4`).
2. Pakai `<OffthreadVideo>` dari Remotion di komposisi.
3. Kontrol tempo:
   - `playbackRate` — percepat/perlambat keseluruhan.
   - Potong bagian membosankan (scroll/ketik/loading) + tahan di momen penting.
   - Bisa variable speed (fast-forward bagian tertentu, normal di klimaks).

> Tips rekam: santai & agak pelan, diam 1–2 detik di layar penting, satu take
> lurus. Lebih gampang dipercepat daripada diperlambat.

(Bilang ke tim/Claude kalau sudah ada rekamannya — tinggal dipasang & diatur.)

---

## 7. Voiceover (opsional)

1. Rekam/siapkan `public/vo.mp3` (naskah di `NASKAH-VOICEOVER.md`).
2. Set di `src/config.ts`: `export const VOICEOVER_FILE = "vo.mp3";`
3. `npm run render:demo` — suara otomatis ikut.

---

## ⚠️ Catatan privasi

Beberapa screenshot pembayaran memuat **no. rekening & no. WhatsApp asli**.
Sensor/ganti dulu sebelum video disebar publik.
