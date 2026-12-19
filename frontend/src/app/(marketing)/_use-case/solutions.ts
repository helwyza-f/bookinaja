// Pasangan "sesudah pakai Bookinaja" untuk tiap pain point di data.ts
// (urutan sama dengan painPoints). Dipisah supaya data.ts tetap ringkas.
export const SOLUTIONS: Record<string, string[]> = {
  "aplikasi-kasir": [
    "Tiap transaksi tercatat otomatis, kas ditutup per shift lengkap dengan rekap per metode bayar.",
    "Ubah menu & harga dari HP kapan saja, layar kasir langsung ikut, tanpa cetak ulang.",
    "Laporan harian menunjukkan menu terlaris, jam ramai, dan omzet secara real-time.",
  ],
  "aplikasi-booking": [
    "Pelanggan pesan sendiri lewat link booking; slot yang sudah diambil langsung terkunci.",
    "DP dibayar saat booking, jadi jadwal hanya terisi oleh pelanggan yang serius.",
    "Semua jadwal unit ada di satu kalender yang bisa dibuka owner & staf dari mana saja.",
  ],
  "booking-kasir": [
    "Booking unit dan kasir F&B ada di satu aplikasi dengan satu login.",
    "Pesanan makanan bisa ditempel ke booking, jadi pelanggan bayar sekali di akhir.",
    "Aktifkan booking, kasir, atau keduanya, ganti mode kapan saja tanpa pindah aplikasi.",
  ],
  "aplikasi-kasir-cafe": [
    "Layar kasir dirancang untuk jam ramai: pilih menu, opsi, bayar, selesai dalam hitungan detik.",
    "Tambah, sembunyikan, atau ubah harga menu musiman langsung dari HP.",
    "Pasang resep per menu untuk tahu modal & untung tiap gelas yang terjual.",
  ],
  "aplikasi-booking-lapangan": [
    "Pelanggan lihat jam kosong dan pesan sendiri lewat link, tanpa tanya-jawab di chat.",
    "Slot per lapangan terkunci otomatis begitu dipesan, jadi tidak mungkin dobel.",
    "Laporan okupansi & pendapatan per lapangan tersedia kapan saja.",
  ],
  "aplikasi-kasir-restoran": [
    "Catat pesanan dine-in & take away dengan cepat, termasuk catatan dan opsi menu.",
    "Kelola menu, kategori, dan harga dari satu tempat, kasir langsung ikut.",
    "Tutup kas per shift dengan rekap tunai & non-tunai, selisih langsung kelihatan.",
  ],
  "aplikasi-booking-studio": [
    "Kirim satu link. Klien melihat ruang, paket, harga, dan jam kosong sendiri.",
    "Tiap ruang punya jadwal sendiri. Sesi yang sudah dipesan tertutup untuk klien lain.",
    "Klien membayar DP saat memesan. Slot yang tidak dibayar terbuka lagi otomatis.",
    "Tambahan masuk ke tagihan booking yang sama, jadi sisa bayarnya sudah pas saat pelunasan.",
  ],
  "booking-gaming": [
    "Durasi main tiap unit tercatat sistem, lengkap dengan perpanjangan waktu.",
    "Booking unit dan jajan F&B masuk ke satu tagihan dan satu laporan.",
    "Laporan menunjukkan unit paling laku dan jam paling ramai.",
  ],
  "aplikasi-booking-salon": [
    "Pelanggan ambil jadwal sendiri, jadi antrean tersebar rata sepanjang hari.",
    "Semua booking masuk ke satu kalender, bukan tercecer di DM dan chat.",
    "DP di awal dan pengingat sebelum jadwal mengurangi pelanggan yang tidak datang.",
  ],
  "aplikasi-kasir-toko": [
    "Stok berkurang otomatis setiap barang terjual, dan bisa dicocokkan lewat stock opname.",
    "Tutup shift menghasilkan rekap kas per metode bayar dalam satu klik.",
    "Laporan harian menunjukkan barang terlaris dan omzet tiap hari.",
  ],
  "aplikasi-booking-ruang-meeting": [
    "Jadwal per ruang terkunci otomatis begitu dipesan, tidak ada pemesanan ganda.",
    "Tamu pesan & bayar DP sendiri; konfirmasi masuk otomatis tanpa bolak-balik chat.",
    "Kalender bersama untuk tim, bisa disinkronkan ke Google Calendar.",
  ],
  "aplikasi-booking-rental": [
    "Tiap unit sewaan punya jadwal sendiri; tanggal yang sudah disewa tidak bisa dipesan lagi.",
    "Semua sewa tercatat digital lengkap dengan data penyewa dan riwayatnya.",
    "Sisa pembayaran terlihat di tiap booking, jadi pelunasan tidak terlewat.",
  ],
  "aplikasi-qr-order-meja": [
    "Pelanggan pesan dari meja lewat scan QR, kasir tinggal memproses pesanan.",
    "Pesanan dipilih sendiri oleh pelanggan dan masuk ke kasir persis seperti yang dipilih.",
    "Menu online selalu sesuai data terbaru, ubah harga atau stok, langsung tampil.",
  ],
};
