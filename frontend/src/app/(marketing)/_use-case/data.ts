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
  /** Contoh susunan paket (opsional), tampil sebagai daftar harga contoh. */
  packages?: {
    title: string;
    intro: string;
    rows: { name: string; duration: string; note: string }[];
    extrasLabel: string;
    extras: string[];
  };
  /** Nama unit di mockup jadwal; default "Unit A/B/C". */
  mockupUnits?: [string, string, string];
  /** Slug artikel blog terkait. */
  articles?: string[];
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
      "Catat pesanan, kelola menu, terima pembayaran, dan pantau penjualan dari satu layar. Jalankan kasir saja, tanpa dipaksa pakai fitur yang tidak kamu butuhkan.",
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
        body: "Laporan penjualan harian menunjukkan item terlaris, jam ramai, dan omzet, jadi keputusan tidak lagi menebak.",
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
      "Pelanggan pilih jadwal, isi data, dan bayar DP sendiri. Jadwal tiap unit langsung terkunci tanpa bentrok, kamu tinggal terima booking yang siap ditindaklanjuti.",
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
      "Pelanggan pesan unit lewat booking, lalu belanja makanan & minuman lewat kasir. Semua transaksi masuk ke satu laporan, tanpa dua aplikasi terpisah.",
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
        body: "Nyalakan booking, kasir, atau keduanya sesuai kebutuhan bisnis, tanpa pindah aplikasi.",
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

  // ── Turunan: KASIR RESTORAN ──────────────────────────────────────────────
  {
    slug: "aplikasi-kasir-restoran",
    eyebrow: "Aplikasi Kasir Restoran",
    signupMode: "pos_only",
    seoTitle: "Aplikasi Kasir Restoran & Rumah Makan Online",
    seoDescription:
      "Aplikasi kasir untuk restoran & rumah makan: catat pesanan dine-in dan take away, kelola menu, tutup kas otomatis, dan lihat laporan penjualan. Mulai gratis.",
    keywords: [
      "aplikasi kasir restoran",
      "aplikasi kasir rumah makan",
      "software POS restoran",
      "aplikasi kasir warung makan",
    ],
    h1: "Aplikasi kasir untuk restoran & rumah makan",
    subhead:
      "Catat pesanan dine-in dan take away dengan cepat, kelola menu dan harga, lalu tutup kas tanpa hitung manual. Fokus ke kasir tanpa fitur berlebih.",
    audience: [
      "Restoran & rumah makan",
      "Warung makan & warteg",
      "Cepat saji",
      "Katering & dapur",
    ],
    painPoints: [
      {
        title: "Pesanan ramai susah dicatat",
        body: "Layar kasir yang cepat membantu mencatat banyak pesanan saat jam makan siang tanpa kacau.",
      },
      {
        title: "Menu & harga sering berubah",
        body: "Perbarui menu dan harga kapan saja, langsung tampil di kasir tanpa cetak ulang.",
      },
      {
        title: "Kas akhir hari tidak cocok",
        body: "Setiap transaksi tercatat otomatis dan sesi kas ditutup dengan rekap yang jelas.",
      },
    ],
    features: [
      "Kasir cepat untuk dine-in & take away",
      "Manajemen menu & kategori",
      "Sesi kas dengan rekap otomatis",
      "Pembayaran tunai & digital",
      "Laporan penjualan harian",
    ],
    faqs: [
      {
        q: "Apakah bisa untuk rumah makan kecil?",
        a: "Bisa. Mulai gratis dengan mode kasir saja, tampilkan hanya fitur yang dibutuhkan.",
      },
      {
        q: "Bisa dipakai di HP atau tablet?",
        a: "Bisa. Bookinaja berjalan di web, Android, dan iOS.",
      },
    ],
    related: ["aplikasi-kasir", "booking-kasir"],
  },

  // ── Turunan: BOOKING STUDIO ──────────────────────────────────────────────
  {
    slug: "aplikasi-booking-studio",
    eyebrow: "Aplikasi Booking Studio",
    signupMode: "booking_only",
    seoTitle: "Aplikasi Booking Studio Foto: Pilih Paket & Bayar DP",
    seoDescription:
      "Aplikasi booking studio foto: klien pilih ruang, paket, dan jam kosong, lalu bayar DP dari HP. Jadwal per ruang anti bentrok. Coba gratis 30 hari.",
    keywords: [
      "aplikasi booking studio",
      "aplikasi booking studio foto",
      "booking studio foto online",
      "aplikasi reservasi studio",
      "booking self photo studio",
    ],
    h1: "Aplikasi booking studio foto & creative space",
    subhead:
      "Klien memilih ruang, paket, dan jam yang kosong, lalu membayar DP sendiri. Jadwal tiap ruang terkunci otomatis sehingga tidak bentrok.",
    audience: [
      "Studio foto keluarga & wisuda",
      "Self photo studio",
      "Studio prewedding & produk",
      "Podcast, video & creative space",
    ],
    painPoints: [
      {
        title: "Admin menjawab pertanyaan yang sama",
        body: "Harga paket, isi paket, dan jam kosong ditanya berulang kali lewat DM dan WhatsApp.",
      },
      {
        title: "Dua klien dijanjikan jam yang sama",
        body: "Jadwal tercatat di chat, buku, dan ingatan admin, jadi ruang yang sama bisa terjual dua kali.",
      },
      {
        title: "Sudah pesan, tapi tidak datang",
        body: "Tanpa DP, slot akhir pekan bisa kosong padahal ada klien lain yang mau.",
      },
      {
        title: "Tambahan lupa ditagih",
        body: "Cetak foto, tambah orang, atau sewa properti dicatat terpisah, lalu terlewat saat pelunasan.",
      },
    ],
    features: [
      "Jadwal terpisah untuk tiap ruang studio",
      "Paket dengan durasi & harga sendiri",
      "Paket khusus jam tertentu, misalnya sesi pagi",
      "DP sesuai persentase yang kamu atur",
      "Slot terkunci otomatis, anti bentrok",
      "Tambahan seperti cetak foto & sewa properti",
      "Pertanyaan ke pelanggan saat booking",
      "Pindah jadwal tanpa membuat booking baru",
      "Laporan okupansi per ruang",
    ],
    faqs: [
      {
        q: "Bisa untuk beberapa ruang studio sekaligus?",
        a: "Bisa. Setiap ruang punya jadwal, paket, dan harga sendiri, jadi Studio A dan Studio B bisa dipesan di jam yang sama tanpa bentrok.",
      },
      {
        q: "Bisa membuat paket keluarga, wisuda, atau prewedding?",
        a: "Bisa. Buat paket di tiap ruang dengan nama, durasi, dan harga masing-masing. Paket juga bisa dibatasi ke jam tertentu, misalnya hanya sesi pagi.",
      },
      {
        q: "Bagaimana klien membayar DP?",
        a: "Kamu menentukan persentase DP dan cara bayarnya, misalnya transfer bank atau QRIS. Klien membayar dari halaman booking dan bisa mengunggah bukti bayar untuk kamu verifikasi.",
      },
      {
        q: "Apa yang terjadi kalau klien belum membayar DP?",
        a: "Slot ditahan 15 menit supaya klien sempat membayar. Kalau lewat tanpa pembayaran, jam itu terbuka lagi untuk klien lain.",
      },
      {
        q: "Bagaimana dengan klien yang tetap memesan lewat WhatsApp?",
        a: "Admin bisa memasukkan booking sendiri dari dashboard. Pesanan dari WhatsApp, datang langsung, dan halaman booking masuk ke jadwal yang sama.",
      },
      {
        q: "Klien perlu install aplikasi?",
        a: "Tidak. Klien cukup membuka link booking di browser HP, misalnya dari bio Instagram atau balasan WhatsApp.",
      },
    ],
    packages: {
      title: "Susun paket foto seperti di daftar hargamu",
      intro:
        "Setiap ruang bisa punya paket sendiri. Nama, durasi, dan harganya kamu yang tentukan. Contohnya seperti ini:",
      rows: [
        { name: "Self photo", duration: "30 menit", note: "Sesi singkat, cocok untuk 1 sampai 4 orang" },
        { name: "Foto keluarga", duration: "1 jam", note: "Ruang besar dengan pilihan latar" },
        { name: "Foto wisuda", duration: "1 jam", note: "Bisa dibatasi ke sesi pagi saja" },
        { name: "Prewedding", duration: "3 jam", note: "Waktu lebih panjang untuk ganti kostum" },
      ],
      extrasLabel: "Contoh tambahan yang bisa dipilih klien",
      extras: ["Cetak foto", "Tambah orang", "Sewa properti", "Makeup"],
    },
    mockupUnits: ["Studio A", "Studio B", "Studio C"],
    articles: [
      "aplikasi-booking-studio-foto",
      "cara-kelola-booking-studio-foto",
      "cara-menentukan-harga-sewa-per-jam",
    ],
    related: ["aplikasi-booking", "booking-kasir"],
  },

  // ── Turunan: BOOKING GAMING ──────────────────────────────────────────────
  {
    slug: "booking-gaming",
    eyebrow: "Booking Gaming Hub",
    signupMode: "booking_pos",
    seoTitle: "Aplikasi Booking & Kasir Gaming Hub / Rental PS & PC",
    seoDescription:
      "Aplikasi untuk gaming hub & rental PS/PC: kelola durasi main, booking unit, dan kasir makanan/minuman dalam satu sistem. Jadwal rapi, laporan gabungan. Mulai gratis.",
    keywords: [
      "aplikasi booking gaming",
      "aplikasi rental PS",
      "software gaming hub",
      "aplikasi kasir warnet gaming",
    ],
    h1: "Aplikasi booking & kasir untuk gaming hub",
    subhead:
      "Kelola durasi main tiap unit, terima booking, dan jual makanan/minuman lewat kasir, semua dalam satu sistem dan satu laporan.",
    audience: [
      "Gaming hub & rental PS",
      "Warnet & PC cafe",
      "VR & simulator",
      "Gaming hub dengan F&B",
    ],
    painPoints: [
      {
        title: "Durasi main dicatat manual",
        body: "Pantau durasi tiap unit dan hitung tagihan otomatis, tanpa catat di kertas.",
      },
      {
        title: "Booking dan kasir terpisah",
        body: "Durasi main dan pesanan F&B bisa digabung dalam satu alur pembayaran.",
      },
      {
        title: "Sulit lihat unit paling laku",
        body: "Laporan okupansi + penjualan menunjukkan unit dan menu terlaris.",
      },
    ],
    features: [
      "Kelola durasi & status tiap unit",
      "Booking unit + kasir F&B satu sistem",
      "Mode fleksibel: booking, kasir, atau keduanya",
      "Pembayaran online & di tempat",
      "Laporan gabungan okupansi + penjualan",
    ],
    faqs: [
      {
        q: "Apakah harus pakai kasir juga?",
        a: "Tidak wajib. Pilih mode booking saja, kasir saja, atau keduanya sesuai kebutuhan gaming hub-mu.",
      },
      {
        q: "Bisa untuk banyak unit PS/PC?",
        a: "Bisa. Atur banyak unit dengan status dan durasi masing-masing.",
      },
    ],
    related: ["booking-kasir", "aplikasi-booking"],
  },
  // ── Turunan: SALON & BARBERSHOP ──────────────────────────────────────────
  {
    slug: "aplikasi-booking-salon",
    eyebrow: "Aplikasi Booking Salon & Barbershop",
    signupMode: "booking_pos",
    seoTitle: "Aplikasi Booking Salon & Barbershop Online + Kasir",
    seoDescription:
      "Aplikasi booking salon, barbershop, dan nail/lash studio: pelanggan pilih jadwal & layanan sendiri, bayar DP, lalu kasir mencatat pelunasan dan produk. Coba gratis 30 hari.",
    keywords: [
      "aplikasi booking salon",
      "aplikasi booking barbershop",
      "sistem reservasi salon online",
      "aplikasi antrian barbershop",
      "aplikasi kasir salon",
    ],
    h1: "Aplikasi booking salon & barbershop",
    subhead:
      "Pelanggan memilih jadwal dan layanan sendiri lewat link booking, membayar DP, lalu pelunasan dan penjualan produk dicatat di kasir yang sama.",
    audience: [
      "Salon kecantikan",
      "Barbershop",
      "Nail, lash & brow studio",
      "Spa & refleksi",
    ],
    painPoints: [
      {
        title: "Antrian menumpuk di jam ramai",
        body: "Pelanggan memesan jam sendiri, jadi kursi terisi merata dan tidak ada yang menunggu lama tanpa kepastian.",
      },
      {
        title: "Booking lewat DM tercecer",
        body: "Semua reservasi masuk ke satu kalender, bukan tersebar di chat WhatsApp dan Instagram.",
      },
      {
        title: "Pelanggan tidak datang",
        body: "DP saat booking dan pengingat WhatsApp otomatis membantu mengurangi no-show.",
      },
    ],
    features: [
      "Jadwal per kursi / ruang treatment",
      "Booking + DP online mandiri",
      "Pengingat WhatsApp sebelum jadwal",
      "Kasir untuk pelunasan & jual produk",
      "Data & riwayat pelanggan",
      "Kartu stempel & member (Pro)",
    ],
    faqs: [
      {
        q: "Bisa untuk beberapa kursi atau kapster sekaligus?",
        a: "Bisa. Setiap kursi atau ruang treatment diatur sebagai unit dengan jadwal masing-masing, jadi booking tidak saling bentrok.",
      },
      {
        q: "Bisa jual produk seperti pomade atau skincare?",
        a: "Bisa. Mode booking + kasir memungkinkan pelunasan layanan dan penjualan produk tercatat di satu nota dan satu laporan.",
      },
      {
        q: "Pelanggan perlu install aplikasi?",
        a: "Tidak. Pelanggan cukup membuka link booking dari WhatsApp atau Instagram lewat browser.",
      },
    ],
    related: ["aplikasi-booking", "booking-kasir", "aplikasi-booking-studio"],
  },

  // ── Turunan: KASIR TOKO / RETAIL ─────────────────────────────────────────
  {
    slug: "aplikasi-kasir-toko",
    eyebrow: "Aplikasi Kasir Toko",
    signupMode: "pos_only",
    seoTitle: "Aplikasi Kasir Toko & Retail di HP, Stok, QRIS, Laporan",
    seoDescription:
      "Aplikasi kasir untuk toko, minimarket, dan retail: transaksi cepat di HP, stok otomatis berkurang, pembayaran tunai/QRIS, struk printer thermal, dan laporan harian. Coba gratis.",
    keywords: [
      "aplikasi kasir toko",
      "aplikasi kasir retail",
      "aplikasi kasir hp",
      "aplikasi stok barang toko",
      "aplikasi kasir dengan printer bluetooth",
    ],
    h1: "Aplikasi kasir toko & retail",
    subhead:
      "Catat penjualan dari HP atau tablet, stok berkurang otomatis, terima tunai atau QRIS, dan cetak struk lewat printer thermal Bluetooth.",
    audience: [
      "Toko kelontong & minimarket",
      "Toko fashion & aksesoris",
      "Toko oleh-oleh & bakery",
      "Toko perlengkapan & hobi",
    ],
    painPoints: [
      {
        title: "Stok tidak sesuai catatan",
        body: "Setiap barang terjual langsung mengurangi stok, dan stock opname mencatat selisih dengan jelas.",
      },
      {
        title: "Rekap kas harian makan waktu",
        body: "Buka kas, uang masuk/keluar, dan tutup buku harian tercatat otomatis per shift.",
      },
      {
        title: "Tidak tahu barang mana yang laku",
        body: "Laporan penjualan menunjukkan produk terlaris dan tren harian tanpa spreadsheet.",
      },
    ],
    features: [
      "Kasir cepat di HP / tablet",
      "Stok otomatis & stock opname (Pro)",
      "Tunai, transfer & QRIS",
      "Struk printer thermal Bluetooth",
      "Kas & tutup shift",
      "Laporan penjualan harian",
    ],
    faqs: [
      {
        q: "Perlu beli mesin kasir khusus?",
        a: "Tidak. Bookinaja berjalan di HP Android, tablet, atau browser laptop. Untuk struk cukup printer thermal Bluetooth.",
      },
      {
        q: "Bisa dipakai lebih dari satu kasir?",
        a: "Bisa di paket Pro, dengan akun staf dan hak akses terpisah sehingga kasir tidak bisa mengubah harga atau melihat laporan owner.",
      },
    ],
    related: ["aplikasi-kasir", "aplikasi-kasir-cafe", "aplikasi-kasir-restoran"],
  },

  // ── Turunan: RUANG MEETING / COWORKING ───────────────────────────────────
  {
    slug: "aplikasi-booking-ruang-meeting",
    eyebrow: "Aplikasi Booking Ruang Meeting",
    signupMode: "booking_only",
    seoTitle: "Aplikasi Booking Ruang Meeting, Coworking & Venue Online",
    seoDescription:
      "Aplikasi booking ruang meeting, coworking, aula, dan venue: tamu pilih jam sendiri, bayar DP, jadwal tiap ruang terkunci otomatis. Sinkron Google Calendar. Mulai gratis.",
    keywords: [
      "aplikasi booking ruang meeting",
      "sistem booking ruang rapat",
      "aplikasi booking coworking space",
      "aplikasi sewa aula",
      "booking venue online",
    ],
    h1: "Aplikasi booking ruang meeting & venue",
    subhead:
      "Tamu memilih ruang dan jam yang masih kosong, membayar DP, dan jadwal langsung terkunci, tanpa bolak-balik konfirmasi lewat chat.",
    audience: [
      "Ruang meeting & coworking",
      "Aula & ballroom",
      "Venue acara & workshop",
      "Ruang kelas & studio latihan",
    ],
    painPoints: [
      {
        title: "Ruang dipesan dua kali",
        body: "Begitu ruang dibooking dan DP masuk, jam itu tertutup untuk tamu lain.",
      },
      {
        title: "Konfirmasi manual lewat chat",
        body: "Tamu melihat ketersediaan sendiri di halaman booking, tim tinggal menyambut yang sudah pasti.",
      },
      {
        title: "Jadwal tidak terlihat tim",
        body: "Booking otomatis masuk ke Google Calendar tim, dan staff mendapat pengingat sebelum acara dimulai.",
      },
    ],
    features: [
      "Jadwal per ruang & per jam",
      "Booking + DP online mandiri",
      "Pertanyaan booking (jumlah peserta, keperluan)",
      "Sinkron Google Calendar",
      "Pengingat untuk staff",
      "Laporan okupansi per ruang",
    ],
    faqs: [
      {
        q: "Bisa menanyakan jumlah peserta saat booking?",
        a: "Bisa. Fitur pertanyaan booking memungkinkan kamu menanyakan hal seperti jumlah peserta atau keperluan acara, dan jawabannya tampil di detail booking.",
      },
      {
        q: "Bisa sewa per jam dan per hari?",
        a: "Bisa. Paket harga bisa diatur per jam, per sesi, atau per hari untuk setiap ruang.",
      },
    ],
    related: ["aplikasi-booking", "aplikasi-booking-studio", "aplikasi-booking-lapangan"],
  },

  // ── Turunan: RENTAL ALAT / BARANG ────────────────────────────────────────
  {
    slug: "aplikasi-booking-rental",
    eyebrow: "Aplikasi Rental & Persewaan",
    signupMode: "booking_only",
    seoTitle: "Aplikasi Rental & Persewaan Online, Kamera, Alat, Kostum",
    seoDescription:
      "Aplikasi untuk bisnis rental & persewaan: kamera, alat outdoor, kostum, sound system, dan lainnya. Pelanggan booking jadwal sewa sendiri, bayar DP, unit tidak dobel. Coba gratis.",
    keywords: [
      "aplikasi rental",
      "aplikasi persewaan barang",
      "aplikasi rental kamera",
      "sistem booking rental online",
      "software rental alat",
    ],
    h1: "Aplikasi rental & persewaan online",
    subhead:
      "Setiap unit sewaan punya jadwal sendiri. Pelanggan memilih tanggal dan durasi, membayar DP, dan unit otomatis tidak bisa disewa orang lain di waktu yang sama.",
    audience: [
      "Rental kamera & lensa",
      "Rental alat outdoor & camping",
      "Rental kostum & baju adat",
      "Rental sound system & alat acara",
    ],
    painPoints: [
      {
        title: "Satu unit disewa dua orang",
        body: "Jadwal tiap unit terkunci begitu disewa, jadi tidak ada lagi barang yang dijanjikan ke dua pelanggan.",
      },
      {
        title: "Catatan sewa di buku",
        body: "Siapa menyewa apa, kapan kembali, dan berapa sisa pembayaran tercatat rapi di satu sistem.",
      },
      {
        title: "Pelunasan terlupa",
        body: "DP dan pelunasan tercatat per booking, sehingga sisa tagihan selalu terlihat.",
      },
    ],
    features: [
      "Jadwal per unit sewaan",
      "Sewa per jam, per hari, atau per sesi",
      "Booking + DP online mandiri",
      "Catatan DP & pelunasan",
      "Data & riwayat penyewa",
      "Laporan unit paling laku",
    ],
    faqs: [
      {
        q: "Bisa untuk banyak unit dengan jenis yang sama?",
        a: "Bisa. Setiap unit diatur terpisah dan bisa dikelompokkan per kategori supaya pelanggan mudah memilih.",
      },
      {
        q: "Bisa sewa harian?",
        a: "Bisa. Durasi paket dapat diatur per jam, per sesi, maupun per hari.",
      },
    ],
    related: ["aplikasi-booking", "aplikasi-booking-studio", "booking-gaming"],
  },

  // ── Turunan: PESAN DI MEJA (QR ORDER) ────────────────────────────────────
  {
    slug: "aplikasi-qr-order-meja",
    eyebrow: "Aplikasi Pesan di Meja (QR Order)",
    signupMode: "pos_only",
    seoTitle: "Aplikasi QR Order / Self Order Pesan di Meja untuk Cafe & Resto",
    seoDescription:
      "Aplikasi self order untuk cafe & resto: pelanggan scan QR di meja, pilih menu, dan pesanan langsung masuk ke kasir. Tanpa install aplikasi. Bayar dulu atau bayar nanti. Coba gratis.",
    keywords: [
      "aplikasi qr order",
      "aplikasi self order restoran",
      "aplikasi pesan di meja",
      "menu qr code cafe",
      "self ordering system cafe",
    ],
    h1: "Aplikasi pesan di meja dengan QR",
    subhead:
      "Pelanggan scan QR di meja, melihat menu, dan memesan sendiri. Pesanan langsung masuk ke kasir, pelayan tidak perlu mencatat manual.",
    audience: [
      "Cafe & coffee shop",
      "Restoran & warung makan",
      "Food court & kedai",
      "Venue dengan F&B",
    ],
    painPoints: [
      {
        title: "Antri di kasir saat ramai",
        body: "Pelanggan memesan dari meja masing-masing, jadi antrian di kasir berkurang di jam sibuk.",
      },
      {
        title: "Pesanan salah catat",
        body: "Pelanggan memilih menu sendiri, sehingga pesanan masuk ke kasir persis seperti yang dipilih.",
      },
      {
        title: "Menu cetak cepat usang",
        body: "Harga dan menu diubah dari aplikasi, dan halaman menu QR langsung ikut berubah.",
      },
    ],
    features: [
      "QR per meja",
      "Menu online tanpa install aplikasi",
      "Pesanan langsung masuk kasir",
      "Bayar dulu atau bayar nanti",
      "Pembayaran tunai & QRIS",
      "Laporan menu terlaris",
    ],
    faqs: [
      {
        q: "Pelanggan perlu download aplikasi?",
        a: "Tidak. Pelanggan cukup scan QR dengan kamera HP, dan menu terbuka di browser.",
      },
      {
        q: "Bisa diatur bayar di awal atau setelah makan?",
        a: "Bisa. Alur pembayaran pesan di meja bisa diatur bayar dulu atau bayar belakangan sesuai kebiasaan tempatmu.",
      },
    ],
    related: ["aplikasi-kasir-cafe", "aplikasi-kasir-restoran", "aplikasi-kasir"],
  },
];

export const useCaseSlugs = useCases.map((u) => u.slug);

export function getUseCase(slug: string): UseCase | undefined {
  return useCases.find((u) => u.slug === slug);
}
