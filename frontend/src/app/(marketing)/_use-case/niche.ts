// Konten spesifik per niche untuk halaman Solusi: hook hero berbasis hasil
// dan "sehari di bisnismu" (contoh alur kerja, BUKAN testimoni). Hanya klaim
// fitur yang memang ada di data.ts/solutions.ts. Slug tanpa entri di sini
// memakai h1/subhead generik dari data.ts.

export type NicheMoment = {
  time: string;
  /** Situasi/masalah nyata di jam itu. */
  situation: string;
  /** Yang dikerjakan Bookinaja. */
  fix: string;
};

export type NicheContent = {
  h1: string;
  subhead: string;
  /** Nama bisnis contoh untuk judul alur, mis. "rental PS". */
  dayLabel: string;
  day: NicheMoment[];
};

export const NICHE: Record<string, NicheContent> = {
  "booking-gaming": {
    h1: "Aplikasi rental PS & gaming hub: jam main, booking, dan jajan beres di satu tagihan",
    subhead:
      "Tidak perlu lagi catat jam main di kertas atau hitung jajan terpisah. Tiap unit tercatat durasinya, perpanjangan tinggal klik, dan F&B langsung masuk ke tagihan yang sama.",
    dayLabel: "rental PS / gaming hub",
    day: [
      {
        time: "10.00",
        situation: "Ada yang chat tanya PS5 VIP kosong jam 7 malam.",
        fix: "Kamu kirim link booking. Dia pilih unit & jam sendiri, bayar DP, unit langsung terkunci.",
      },
      {
        time: "15.00",
        situation: "Unit 3 minta tambah 1 jam di tengah main.",
        fix: "Perpanjang durasi dari layar unit, tagihan ikut bertambah otomatis.",
      },
      {
        time: "16.30",
        situation: "Pemain pesan mie & es teh sambil main.",
        fix: "Pesanan F&B ditempel ke sesi unit itu. Bayar sekali di akhir, tanpa nota terpisah.",
      },
      {
        time: "23.00",
        situation: "Tutup toko, mau tahu hari ini dapat berapa.",
        fix: "Laporan gabungan sewa unit + F&B sudah jadi, lengkap dengan unit paling laku.",
      },
    ],
  },
  "aplikasi-booking-studio": {
    h1: "Aplikasi booking studio foto & musik: klien pilih sesi dan bayar DP sendiri",
    subhead:
      "Berhenti cocokkan jadwal lewat DM. Klien lihat sesi kosong per ruang, bayar DP online, dan sesi langsung terkunci. Kamu fokus ke pemotretan atau rekaman.",
    dayLabel: "studio",
    day: [
      {
        time: "08.00",
        situation: "Tiga klien DM minta sesi Sabtu di jam yang mirip.",
        fix: "Semua diarahkan ke link booking. Siapa cepat bayar DP, sesi itu terkunci untuknya.",
      },
      {
        time: "11.00",
        situation: "Studio A dan Studio B dipakai bersamaan.",
        fix: "Tiap ruang punya jadwal sendiri, tim lihat semuanya di satu kalender.",
      },
      {
        time: "14.00",
        situation: "Klien datang, sisa pembayaran harus dilunasi.",
        fix: "DP sudah tercatat di booking-nya, tinggal lunasi sisanya tanpa buka catatan lain.",
      },
      {
        time: "21.00",
        situation: "Mau evaluasi ruang mana yang paling sering dipakai.",
        fix: "Laporan okupansi per ruang menunjukkan jam & ruang paling laku.",
      },
    ],
  },
  "aplikasi-booking-lapangan": {
    h1: "Aplikasi booking lapangan futsal, badminton & mini soccer tanpa dobel jadwal",
    subhead:
      "Tim pelanggan lihat jam kosong tiap lapangan dan bayar DP sendiri. Slot terkunci begitu dipesan, jadi tidak ada lagi dua tim datang di jam yang sama.",
    dayLabel: "lapangan",
    day: [
      {
        time: "09.00",
        situation: "Kapten tim tanya jam kosong malam ini di grup WhatsApp.",
        fix: "Kirim link booking. Dia lihat sendiri jam kosong per lapangan dan pesan langsung.",
      },
      {
        time: "12.00",
        situation: "Dua tim incar Lapangan 1 jam 20.00.",
        fix: "Yang bayar DP duluan dapat slotnya, slot langsung terkunci untuk yang lain.",
      },
      {
        time: "18.00",
        situation: "Kamu sedang di luar, takut ada booking terlewat.",
        fix: "Notifikasi booking baru masuk ke HP, jadwal bisa dicek dari mana saja.",
      },
      {
        time: "23.00",
        situation: "Mau tahu lapangan mana yang paling menghasilkan.",
        fix: "Laporan okupansi & pendapatan per lapangan siap dibuka.",
      },
    ],
  },
  "aplikasi-booking-salon": {
    h1: "Aplikasi booking salon, barbershop & spa: jadwal rapi, pelanggan tidak lupa datang",
    subhead:
      "Pelanggan ambil jadwal sendiri, bayar DP, dan diingatkan lewat WhatsApp sebelum datang. Pelunasan dan jual produk langsung dari kasir yang sama.",
    dayLabel: "salon / barbershop",
    day: [
      {
        time: "07.30",
        situation: "Belum buka, DM sudah penuh tanya slot potong rambut.",
        fix: "Link booking di bio menjawab semuanya: pelanggan pilih kursi & jam kosong sendiri.",
      },
      {
        time: "10.00",
        situation: "Pelanggan jam 10 sering lupa datang.",
        fix: "DP di awal plus pengingat WhatsApp sebelum jadwal mengurangi yang tidak datang.",
      },
      {
        time: "13.00",
        situation: "Selesai treatment, pelanggan beli pomade/serum.",
        fix: "Pelunasan jasa dan produk diproses sekaligus di kasir.",
      },
      {
        time: "20.00",
        situation: "Mau tahu siapa pelanggan setia bulan ini.",
        fix: "Data & riwayat tiap pelanggan tersimpan, plus kartu stempel/member di paket Pro.",
      },
    ],
  },
  "aplikasi-booking-rental": {
    h1: "Aplikasi rental kamera, alat & kendaraan: tanggal sewa tidak pernah bentrok",
    subhead:
      "Tiap unit sewaan punya jadwalnya sendiri, per jam atau per hari. Penyewa pesan dan bayar DP online, sisa pembayaran tercatat sampai lunas.",
    dayLabel: "rental",
    day: [
      {
        time: "09.00",
        situation: "Penyewa tanya kamera A7 III kosong tanggal 20–22?",
        fix: "Kalender unit menunjukkan tanggal kosong. Penyewa booking & bayar DP lewat link.",
      },
      {
        time: "11.00",
        situation: "Ada yang mau sewa unit yang sama di tanggal bentrok.",
        fix: "Tanggal yang sudah disewa otomatis tidak bisa dipesan lagi.",
      },
      {
        time: "16.00",
        situation: "Unit dikembalikan, sisa bayar belum lunas.",
        fix: "Sisa pembayaran terlihat di booking, pelunasan tercatat tanpa nota manual.",
      },
      {
        time: "21.00",
        situation: "Bingung unit mana yang perlu ditambah.",
        fix: "Laporan unit paling laku menunjukkan yang paling sering disewa.",
      },
    ],
  },
  "aplikasi-kasir-cafe": {
    h1: "Aplikasi kasir cafe & coffee shop yang cepat di jam ramai",
    subhead:
      "Pilih menu, tambah opsi, terima QRIS atau tunai, selesai dalam hitungan detik. Tutup kas tanpa hitung ulang, dan tahu menu mana yang paling untung.",
    dayLabel: "cafe",
    day: [
      {
        time: "07.30",
        situation: "Buka toko, kas awal harus dicatat.",
        fix: "Buka sesi kas di aplikasi, semua transaksi hari ini tercatat ke sesi itu.",
      },
      {
        time: "12.00",
        situation: "Antrean makan siang mengular.",
        fix: "Layar kasir cepat: pilih menu & add-on, bayar QRIS/tunai, pesanan berikutnya.",
      },
      {
        time: "15.00",
        situation: "Menu musiman mau diganti harganya.",
        fix: "Ubah menu & harga dari HP, layar kasir langsung ikut.",
      },
      {
        time: "22.00",
        situation: "Tutup kas, uang laci harus cocok.",
        fix: "Rekap otomatis per metode bayar, plus laporan menu terlaris & omzet hari ini.",
      },
    ],
  },
  "aplikasi-kasir": {
    h1: "Aplikasi kasir (POS) online: jualan cepat, kas cocok, laporan jadi sendiri",
    subhead:
      "Untuk cafe, warung, resto, sampai kedai minuman. Catat pesanan dari HP atau tablet, terima tunai & digital, dan tutup kas tanpa hitung ulang di buku.",
    dayLabel: "usaha",
    day: [
      { time: "08.00", situation: "Buka toko, kas awal masih ditulis di buku.", fix: "Buka sesi kas di aplikasi, semua transaksi hari ini masuk ke sesi itu." },
      { time: "12.00", situation: "Jam makan siang, pesanan dine-in & bungkus bercampur.", fix: "Layar kasir cepat untuk dine-in & take away, bayar tunai atau digital." },
      { time: "16.00", situation: "Staf shift sore masuk, takut salah pegang kas.", fix: "Tiap staf punya akun dengan hak akses sendiri, transaksi tercatat atas namanya." },
      { time: "21.00", situation: "Tutup toko, uang laci harus cocok.", fix: "Rekap kas otomatis per metode bayar, laporan penjualan hari ini langsung ada." },
    ],
  },
  "aplikasi-booking": {
    h1: "Aplikasi booking online: pelanggan pesan & bayar DP sendiri, jadwal tidak bentrok",
    subhead:
      "Untuk studio, lapangan, gaming, sampai sewa ruang. Bagikan satu link, pelanggan pilih jadwal kosong dan bayar DP, slot langsung terkunci.",
    dayLabel: "bisnis",
    day: [
      { time: "07.00", situation: "Bangun tidur, chat tanya jadwal sudah menumpuk.", fix: "Link booking menjawab semuanya, pelanggan lihat jam kosong sendiri." },
      { time: "11.00", situation: "Dua pelanggan incar slot yang sama.", fix: "Yang bayar DP duluan dapat slotnya, slot langsung terkunci untuk yang lain." },
      { time: "15.00", situation: "Kamu sedang di luar, takut booking terlewat.", fix: "Notifikasi booking baru masuk, kalender bisa dibuka dari HP." },
      { time: "22.00", situation: "Mau tahu unit mana yang paling menghasilkan.", fix: "Laporan okupansi & pendapatan per unit siap dibuka." },
    ],
  },
  "booking-kasir": {
    h1: "Aplikasi booking + kasir untuk bisnis sewa yang juga jualan F&B",
    subhead:
      "Gaming hub dengan cafe, sport center dengan kantin, creative space dengan minuman. Sewa unit dan jajan masuk ke satu tagihan, satu laporan, satu aplikasi.",
    dayLabel: "venue",
    day: [
      { time: "10.00", situation: "Pelanggan booking unit lewat chat.", fix: "Dia booking & bayar DP sendiri lewat link, unit langsung terkunci." },
      { time: "14.00", situation: "Pelanggan pesan minuman sambil pakai unit.", fix: "Pesanan F&B ditempel ke booking-nya, bayar sekali di akhir." },
      { time: "17.00", situation: "Kasir kantin dan admin booking pakai sistem berbeda.", fix: "Satu dashboard untuk keduanya, dengan hak akses per anggota tim." },
      { time: "23.00", situation: "Uang sewa dan F&B harus direkap terpisah.", fix: "Laporan gabungan okupansi + penjualan F&B sudah jadi." },
    ],
  },
  "aplikasi-kasir-restoran": {
    h1: "Aplikasi kasir restoran & rumah makan: pesanan cepat, tutup kas tanpa selisih",
    subhead:
      "Catat pesanan dine-in & take away lengkap dengan catatan, kelola menu dari satu tempat, dan lihat selisih kas tunai & non-tunai per shift.",
    dayLabel: "restoran",
    day: [
      { time: "10.00", situation: "Menu hari ini ada yang habis dan ada harga baru.", fix: "Ubah menu & harga sekali, layar kasir langsung ikut." },
      { time: "12.30", situation: "Meja penuh, pesanan bungkus juga antre.", fix: "Kasir cepat untuk dine-in & take away, catatan pesanan ikut tercatat." },
      { time: "16.00", situation: "Ganti shift kasir.", fix: "Tutup sesi kas dengan rekap tunai & non-tunai, selisih langsung kelihatan." },
      { time: "21.30", situation: "Mau tahu menu yang paling laku minggu ini.", fix: "Laporan penjualan harian menunjukkan menu terlaris & omzet." },
    ],
  },
  "aplikasi-kasir-toko": {
    h1: "Aplikasi kasir toko & minimarket: stok berkurang sendiri tiap barang terjual",
    subhead:
      "Kasir dari HP atau tablet, terima tunai, transfer & QRIS, cetak struk lewat printer thermal Bluetooth, dan stok selalu tahu sisa berapa.",
    dayLabel: "toko",
    day: [
      { time: "08.00", situation: "Buka toko, kas awal dicatat.", fix: "Buka shift kas di aplikasi, semua penjualan masuk ke shift itu." },
      { time: "11.00", situation: "Pembeli minta struk, bayar pakai QRIS.", fix: "Terima QRIS/tunai/transfer, struk dicetak di printer thermal Bluetooth." },
      { time: "15.00", situation: "Tidak tahu barang mana yang mulai habis.", fix: "Stok berkurang otomatis tiap terjual, cocokkan lewat stock opname (Pro)." },
      { time: "21.00", situation: "Tutup toko, mau rekap hari ini.", fix: "Tutup shift: rekap kas per metode bayar dan barang terlaris hari ini." },
    ],
  },
  "aplikasi-booking-ruang-meeting": {
    h1: "Aplikasi booking ruang meeting, aula & coworking tanpa pemesanan ganda",
    subhead:
      "Tamu pilih ruang & jam, isi keperluan dan jumlah peserta, lalu bayar DP sendiri. Jadwal terkunci dan bisa disinkronkan ke Google Calendar tim.",
    dayLabel: "venue",
    day: [
      { time: "08.00", situation: "Ada email & chat minta pakai aula minggu depan.", fix: "Kirim link booking, tamu pilih ruang & jam kosong sendiri." },
      { time: "10.00", situation: "Perlu tahu jumlah peserta dan keperluan acara.", fix: "Pertanyaan booking (peserta, keperluan) diisi tamu saat memesan." },
      { time: "13.00", situation: "Tim takut lupa jadwal setup ruang.", fix: "Jadwal tersinkron ke Google Calendar, staf dapat pengingat." },
      { time: "18.00", situation: "Mau tahu ruang mana yang paling sering dipakai.", fix: "Laporan okupansi per ruang siap dibuka." },
    ],
  },
  "aplikasi-qr-order-meja": {
    h1: "QR order di meja: pelanggan pesan sendiri, pesanan langsung masuk kasir",
    subhead:
      "Pelanggan scan QR di meja, lihat menu tanpa install aplikasi, lalu pesan. Pesanan masuk ke kasir persis seperti yang dipilih, bayar di depan atau belakangan.",
    dayLabel: "cafe / resto",
    day: [
      { time: "11.00", situation: "Pelayan bolak-balik antar buku menu dan catat pesanan.", fix: "Pelanggan scan QR di meja dan pesan sendiri dari HP-nya." },
      { time: "12.30", situation: "Pesanan salah catat saat ramai.", fix: "Pesanan masuk ke kasir persis seperti yang dipilih pelanggan." },
      { time: "15.00", situation: "Menu habis tapi masih dipesan.", fix: "Ubah menu atau stok sekali, menu online langsung ikut." },
      { time: "21.00", situation: "Mau tahu menu yang paling sering dipesan.", fix: "Laporan menu terlaris dari semua pesanan, kasir maupun QR." },
    ],
  },
};
