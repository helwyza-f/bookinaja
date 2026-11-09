# Naskah Voiceover — Demo Booking Bookinaja (vertical, ~17,6 detik)

Durasi video: 528 frame @ 30fps = **17,6 detik**.
Nada bicara: **santai, ramah, percaya diri** — seperti ngobrol ke sesama pemilik usaha. Jangan buru-buru, jangan kaku.

---

## Naskah + timing (ikut yang muncul di layar)

| Waktu | Yang di layar | Kalimat (ucapkan) |
|-------|---------------|-------------------|
| 0:00 – 0:03 | HP + header "Kopi Senja" | "Pelanggan cukup buka link booking kamu." |
| 0:03 – 0:07 | Pilih tanggal & jam, tamu | "Pilih tanggal, pilih jam, isi jumlah tamu — semua dari HP." |
| 0:07 – 0:10 | Centang hijau "Booking berhasil" | "Sekali tap, bookingnya langsung jadi." |
| 0:10 – 0:14,5 | Kartu ringkasan booking | "Dan otomatis masuk ke dashboard kamu — lengkap tanggal, jam, dan jumlah tamunya." |
| 0:15 – 0:17,5 | Logo + CTA | "Bookinaja. Kelola booking dari HP — mulai gratis hari ini." |

> Total kira-kira 45 kata. Kalau terasa mepet, boleh buang kata "semua dari HP" di baris ke-2.

---

## Cara 1 — Rekam suara sendiri (PALING natural, gratis) ✅ disarankan

1. Pakai **Voice Recorder** / **Perekam Suara** di HP, di ruangan sepi (kamar + lemari baju = akustik bagus, kurangi gema).
2. Dekatkan mulut ~15 cm dari mic, bicara santai. Rekam tiap baris 2–3 kali, ambil yang paling luwes.
3. Dengar sambil putar videonya (buka Studio) biar pas timing-nya.
4. Export jadi **mp3** atau **m4a**, simpan ke: `marketing/video/public/vo.mp3`

## Cara 2 — TTS yang tidak kedengaran robot

Kalau tetap mau pakai mesin, yang paling natural untuk Bahasa Indonesia saat ini:
- **ElevenLabs** (elevenlabs.io) → model **Multilingual v2** → pilih voice yang support Indonesia. Setting: *Stability* ~40–50%, *Similarity* ~75%, *Style* sedikit. Tambahkan koma & titik di naskah biar jedanya natural.
- Alternatif: **Microsoft Azure TTS** voice `id-ID-GadisNeural` / `id-ID-ArdiNeural` (cukup halus).
- Hindari Google Translate TTS (paling robot).

Export mp3 → simpan ke `marketing/video/public/vo.mp3`

---

## Setelah file suara siap

1. Taruh file di `marketing/video/public/vo.mp3`
2. Buka `marketing/video/src/config.ts`, ubah:
   ```ts
   export const VOICEOVER_FILE: string | null = "vo.mp3";
   ```
3. Render ulang: `npm run render:demo` — suara otomatis ikut.

(Bilang saja ke aku kalau filenya sudah ada, nanti aku yang pasang + sinkronkan timing-nya.)
