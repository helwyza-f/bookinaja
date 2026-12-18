# SFX Bookinaja (ElevenLabs Sound Effects, dinormalisasi ffmpeg loudnorm)

Alert (selalu bunyi bila "Bunyi pesanan masuk" ON, merebut audio focus → musik dijeda):
- order_incoming.wav   - pesanan/booking baru, loop 4 dtk, berulang s/d disentuh (maks 30 dtk). WAV agar loop mulus.
- payment_received.mp3 - pembayaran diterima (~1.5 dtk)
- payment_review.mp3   - bukti transfer perlu dicek (~1.6 dtk)

SFX biasa (ikut tombol "Suara efek", bercampur musik):
- success.mp3, error.mp3, order_done.mp3, scan.mp3

Notifikasi push (app di background) memakai salinan:
- Android: android/app/src/main/res/raw/<name>.mp3 (channel bk_alert_*_v1)
- iOS: assets/sound/ios/<name>.caf → disalin ke Library/Sounds saat start
Nama & channel harus sama dgn backend/internal/push/sender.go.
Ganti suara notifikasi Android = naikkan versi id channel (suara channel tetap).
