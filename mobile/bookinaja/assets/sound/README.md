# SFX Bookinaja

File audio pendek & lembut, format mp3 (mono, ~44.1kHz). Sudah terisi:

- success.mp3 - pembayaran/simpan sukses (~1.0 dtk, boleh sedikit "megah")
- error.mp3   - gagal (~0.5 dtk, halus & singkat)
- notify.mp3  - order/pesanan masuk (~1.0 dtk)

Panduan durasi: notify/error 0.4–0.7 dtk; success boleh 1.0–1.5 dtk (momen
"menang"). Branding: timbre bulat (marimba/bell) + sentuhan bubbly/air, pitch
naik = sukses/notify, turun = error.

Suara default OFF (bisa dinyalakan di Pengaturan > Umpan balik & suara).
Best-effort: file tak ada = diam (tak error).

WAV master + variasi audisi disimpan di `_src/` (gitignore, tak dibundel).
