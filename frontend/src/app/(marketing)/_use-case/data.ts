// Data landing page per use-case (SEO). Tiap entri dioptimasi untuk satu
// kelompok keyword dengan intent bisnis nyata di Indonesia. Ditampilkan oleh
// `UseCaseLanding` dan didaftarkan ke sitemap lewat `useCaseSlugs`.
//
// `signupMode` mengikuti app_mode aplikasi (lihat app/workspaces/new):
//   booking_pos | booking_only | pos_only

export type UseCaseMode = "booking_pos" | "booking_only" | "pos_only";

export type UseCaseFaq = { q: string; a: string };

export type UseCase = {
  slug: string;
  /** Kata target utama, dipakai di badge & label. */
  eyebrow: string;
  signupMode: UseCaseMode;
  // SEO
  seoTitle: string;
  seoDescription: string;
  keywords: string[];
  // Hero
  h1: string;
  subhead: string;
  // Isi
  audience: string[];
  painPoints: { title: string; body: string }[];
  features: string[];
  faqs: UseCaseFaq[];
  // Cross-link ke use-case lain (slug)
  related: string[];
};

export const useCases: UseCase[] = [
  // ── Pillar 1: KASIR / POS ────────────────────────────────────────────────
  {
    slug: "aplikasi-kasir",
    eyebrow: "Aplikasi Kasir / POS",
    signupMode: "pos_only",
    seoTitle: "Aplikasi Kasir (POS) Online untuk Cafe, Resto & Warung",
    seoDescription:
      "Aplikasi kasir (POS) Bookinaja untuk cafe, restoran, dan warung: catat pesanan, kelola menu, terima pembayaran, dan lihat laporan penjualan real-time. Mulai gratis.",
    keywords: [
      "aplikasi kasir",
      "aplikasi kasir online",
      "aplikasi POS",
      "software kasir cafe",
      "aplikasi kasir restoran",
      "aplikasi kasir warung",
    ],
    h1: "Aplikasi kasir (POS) online untuk semua jenis usaha",
    subhead:
      "Catat pesanan, kelola menu, terima pembayaran, dan pantau penjualan dari satu layar. Jalankan kasir saja — tanpa dipaksa pakai fitur yang tidak kamu butuhkan.",
    audience: [
      "Cafe & coffee shop",
      "Restoran & rumah makan",
      "Warung & cepat saji",
      "Bakery & kedai minuman/boba",
    ],
    painPoints: [
      {
        title: "Catatan penjualan masih manual",
        body: "Pesanan dicatat di buku atau nota, akhir hari susah cocokkan uang. Bookinaja mencatat tiap transaksi otomatis dan menutup kas dengan rapi.",
      },
      {
        title: "Menu & harga sering berubah",
        body: "Ubah menu, harga, dan stok kapan saja. Perubahan langsung tampil di layar kasir tanpa cetak ulang.",
      },
      {
        title: "Tidak tahu produk mana yang laku",
        body: "Laporan penjualan harian menunjukkan item terlaris, jam ramai, dan omzet — jadi keputusan tidak lagi menebak.",
      },
    ],
    features: [
      "Layar kasir cepat untuk pesanan dine-in & take away",
      "Manajemen menu, kategori, dan harga",
      "Sesi kas buka/tutup dengan rekap otomatis",
      "Pembayaran tunai & digital",
      "Laporan penjualan harian real-time",
      "Multi-staf dengan hak akses",
    ],
    faqs: [
      {
        q: "Apakah aplikasi kasir Bookinaja bisa dipakai tanpa fitur booking?",
        a: "Bisa. Pilih mode 'Kasir saja' saat membuat bisnis, sehingga aplikasi hanya menampilkan kasir dan menu tanpa reservasi.",
      },
      {
        q: "Apakah bisa dipakai di HP atau tablet?",
        a: "Bisa. Bookinaja berjalan di web, Android, dan iOS, jadi kasir bisa dioperasikan dari HP, tablet, maupun komputer.",
      },
      {
        q: "Apakah ada versi gratis?",
        a: "Ada. Kamu bisa mulai gratis lalu naik paket saat kebutuhan bertambah. Lihat halaman harga untuk detail.",
      },
    ],
    related: ["booking-kasir", "aplikasi-booking"],
  },

  // ── Pillar 2: BOOKING / RESERVASI ────────────────────────────────────────
  {
    slug: "aplikasi-booking",
    eyebrow: "Aplikasi Booking / Reservasi",
    signupMode: "booking_only",
    seoTitle: "Aplikasi Booking & Reservasi Online untuk Bisnis Jadwal",
    seoDescription:
      "Aplikasi booking online Bookinaja untuk studio, lapangan, gaming, dan sewa ruang: pelanggan pesan & bayar DP sendiri, jadwal unit rapi, tanpa bentrok. Mulai gratis.",
    keywords: [
      "aplikasi booking",
      "aplikasi reservasi online",
      "software booking",
      "aplikasi booking studio",
      "aplikasi booking lapangan",
      "sistem reservasi online",
    ],
    h1: "Aplikasi booking & reservasi online untuk bisnis berbasis jadwal",
    subhead:
      "Pelanggan pilih jadwal, isi data, dan bayar DP sendiri. Jadwal tiap unit langsung terkunci tanpa bentrok — kamu tinggal terima booking yang siap ditindaklanjuti.",
    audience: [
      "Studio foto & creative space",
      "Lapangan & sport center",
      "Gaming & rental",
      "Sewa ruang, office & social space",
    ],
    painPoints: [
      {
        title: "Booking lewat chat, sering bentrok",
        body: "Balas chat satu per satu dan jadwal tetap tabrakan. Bookinaja mengunci slot begitu dibayar, jadi tidak ada dobel booking.",
      },
      {
        title: "DP susah ditagih",
        body: "Pelanggan bayar DP saat memesan lewat pembayaran online, jadi no-show berkurang dan slot lebih pasti.",
      },
      {
        title: "Jadwal tersebar di banyak tempat",
        body: "Semua unit, sesi, dan durasi tampil dalam satu kalender operasional yang mudah dibaca tim.",
      },
    ],
    features: [
      "Halaman booking online untuk pelanggan",
      "Kalender jadwal per unit & sesi",
      "Pembayaran DP / penuh online",
      "Kunci slot otomatis anti-bentrok",
      "Notifikasi booking masuk",
      "Laporan okupansi & pendapatan",
    ],
    faqs: [
      {
        q: "Bisakah dipakai tanpa fitur kasir?",
        a: "Bisa. Pilih mode 'Reservasi saja' agar aplikasi fokus ke booking tanpa kasir atau menu.",
      },
      {
        q: "Apakah pelanggan perlu install aplikasi untuk booking?",
        a: "Tidak. Pelanggan cukup buka halaman booking bisnismu lewat browser, memilih jadwal, dan membayar.",
      },
      {
        q: "Jenis bisnis apa saja yang cocok?",
        a: "Cocok untuk bisnis berbasis jadwal/unit seperti studio, lapangan, gaming, dan sewa ruang.",
      },
    ],
    related: ["booking-kasir", "aplikasi-kasir"],
  },

  // ── Pillar 3: BOOKING + KASIR (HYBRID) ───────────────────────────────────
  {
    slug: "booking-kasir",
    eyebrow: "Booking + Kasir",
    signupMode: "booking_pos",
    seoTitle: "Aplikasi Booking + Kasir (POS) dalam Satu Sistem",
    seoDescription:
      "Bookinaja menyatukan reservasi dan kasir (POS) dalam satu aplikasi: pelanggan booking unit, lalu belanja makanan/minuman dibayar di kasir. Satu laporan, satu tim.",
    keywords: [
      "aplikasi booking dan kasir",
      "booking plus kasir",
      "aplikasi reservasi dan POS",
      "sistem booking kasir",
      "aplikasi kasir dan booking jadi satu",
    ],
    h1: "Booking dan kasir jalan bersamaan dalam satu aplikasi",
    subhead:
      "Pelanggan pesan unit lewat booking, lalu belanja makanan & minuman lewat kasir. Semua transaksi masuk ke satu laporan — tanpa dua aplikasi terpisah.",
    audience: [
      "Gaming hub dengan cafe",
      "Sport center dengan kantin",
      "Creative space dengan F&B",
      "Bisnis yang butuh reservasi + penjualan produk",
    ],
    painPoints: [
      {
        title: "Pakai dua aplikasi berbeda",
        body: "Satu untuk booking, satu untuk kasir, laporannya tidak nyambung. Bookinaja menyatukan keduanya dalam satu sistem dan satu laporan.",
      },
      {
        title: "Susah gabungkan tagihan",
        body: "Durasi main + makanan/minuman bisa dihitung dalam satu alur pembayaran, jadi kasir tidak repot.",
      },
      {
        title: "Butuh fleksibel sesuai musim",
        body: "Nyalakan booking, kasir, atau keduanya sesuai kebutuhan bisnis — tanpa pindah aplikasi.",
      },
    ],
    features: [
      "Reservasi unit + kasir dalam satu dashboard",
      "Gabungan durasi sewa dan pesanan F&B",
      "Mode fleksibel: aktifkan booking, kasir, atau keduanya",
      "Pembayaran online & di tempat",
      "Laporan gabungan penjualan + okupansi",
      "Kontrol tim & hak akses",
    ],
    faqs: [
      {
        q: "Apakah harus memakai booking dan kasir sekaligus?",
        a: "Tidak wajib. Bookinaja punya tiga mode: booking saja, kasir saja, atau booking + kasir. Kamu bisa mengubahnya sesuai kebutuhan.",
      },
      {
        q: "Contoh bisnis yang cocok pakai keduanya?",
        a: "Gaming hub yang juga menjual makanan, sport center dengan kantin, atau creative space dengan cafe.",
      },
      {
        q: "Apakah laporannya jadi satu?",
        a: "Ya. Penjualan kasir dan pendapatan booking tampil dalam laporan yang sama.",
      },
    ],
    related: ["aplikasi-booking", "aplikasi-kasir"],
  },

  // ── Turunan: KASIR CAFE ──────────────────────────────────────────────────
  {
    slug: "aplikasi-kasir-cafe",
    eyebrow: "Aplikasi Kasir Cafe",
    signupMode: "pos_only",
    seoTitle: "Aplikasi Kasir Cafe & Coffee Shop Online",
    seoDescription:
      "Aplikasi kasir khusus cafe & coffee shop: kelola menu kopi, catat pesanan cepat, tutup kas otomatis, dan pantau menu terlaris. Mulai gratis dengan Bookinaja.",
    keywords: [
      "aplikasi kasir cafe",
      "aplikasi kasir coffee shop",
      "software kasir kedai kopi",
      "POS cafe",
    ],
    h1: "Aplikasi kasir untuk cafe & coffee shop",
    subhead:
      "Layani antrean lebih cepat, kelola menu kopi & pastry, dan tutup kas tanpa hitung manual. Fokus ke kasir tanpa fitur yang tidak kamu pakai.",
    audience: [
      "Coffee shop & kedai kopi",
      "Cafe & dessert",
      "Bakery",
      "Kedai minuman & boba",
    ],
    painPoints: [
      {
        title: "Antrean menumpuk jam sibuk",
        body: "Layar kasir yang ringkas membuat pencatatan pesanan cepat, jadi antrean tidak menumpuk saat ramai.",
      },
      {
        title: "Menu musiman berubah-ubah",
        body: "Tambah menu musiman atau promo dalam hitungan detik dan langsung tampil di kasir.",
      },
      {
        title: "Bingung menu mana yang untung",
        body: "Laporan menu terlaris membantu menentukan menu andalan dan mana yang perlu dievaluasi.",
      },
    ],
    features: [
      "Layar kasir cepat untuk jam ramai",
      "Menu kopi, pastry, dan add-on",
      "Sesi kas dengan rekap otomatis",
      "Pembayaran tunai & digital",
      "Laporan menu terlaris & omzet harian",
    ],
    faqs: [
      {
        q: "Apakah cocok untuk coffee shop kecil?",
        a: "Sangat cocok. Kamu bisa mulai gratis dengan mode kasir saja dan hanya menampilkan fitur yang dibutuhkan.",
      },
      {
        q: "Bisa dipakai di tablet?",
        a: "Bisa. Bookinaja berjalan di web, Android, dan iOS.",
      },
    ],
    related: ["aplikasi-kasir", "booking-kasir"],
  },

  // ── Turunan: BOOKING LAPANGAN ────────────────────────────────────────────
  {
    slug: "aplikasi-booking-lapangan",
    eyebrow: "Aplikasi Booking Lapangan",
    signupMode: "booking_only",
    seoTitle: "Aplikasi Booking Lapangan Online (Futsal, Badminton, dll)",
    seoDescription:
      "Aplikasi booking lapangan online: pelanggan pesan jadwal futsal, badminton, atau court lain dan bayar DP sendiri. Jadwal anti-bentrok, laporan rapi. Mulai gratis.",
    keywords: [
      "aplikasi booking lapangan",
      "aplikasi sewa lapangan",
      "booking futsal online",
      "aplikasi booking badminton",
    ],
    h1: "Aplikasi booking lapangan online anti-bentrok",
    subhead:
      "Pelanggan lihat jadwal kosong, pesan, dan bayar DP sendiri. Slot terkunci otomatis sehingga tidak ada dobel booking di jam yang sama.",
    audience: [
      "Lapangan futsal & mini soccer",
      "Court badminton & tenis",
      "Sport center multi-lapangan",
      "GOR & fasilitas olahraga",
    ],
    painPoints: [
      {
        title: "Booking lewat chat ribet",
        body: "Tak perlu lagi balas chat satu per satu. Pelanggan memesan sendiri lewat halaman booking dan slot langsung terkunci.",
      },
      {
        title: "Sering bentrok jadwal",
        body: "Begitu slot dibayar, jam itu otomatis tertutup untuk pelanggan lain.",
      },
      {
        title: "Sulit pantau pendapatan",
        body: "Laporan okupansi dan pendapatan per lapangan membantu melihat jam ramai dan lapangan paling laku.",
      },
    ],
    features: [
      "Jadwal per lapangan & jam",
      "Booking + DP online mandiri",
      "Kunci slot otomatis anti-bentrok",
      "Notifikasi booking masuk",
      "Laporan okupansi per lapangan",
    ],
    faqs: [
      {
        q: "Apakah pelanggan perlu install aplikasi?",
        a: "Tidak. Cukup buka halaman booking lewat browser, pilih jam, dan bayar DP.",
      },
      {
        q: "Bisa untuk banyak lapangan sekaligus?",
        a: "Bisa. Kamu dapat mengatur beberapa lapangan/court dengan jadwal masing-masing.",
      },
    ],
    related: ["aplikasi-booking", "booking-kasir"],
  },
];

export const useCaseSlugs = useCases.map((u) => u.slug);

export function getUseCase(slug: string): UseCase | undefined {
  return useCases.find((u) => u.slug === slug);
}
