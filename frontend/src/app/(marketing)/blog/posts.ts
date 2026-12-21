// Artikel blog untuk trafik long-tail SEO. Konten data-driven (tanpa MDX)
// supaya ringan dan type-safe. Dirender oleh blog/[slug]/page.tsx dan
// didaftarkan ke sitemap lewat `blogSlugs`.

export type Block =
  | {
      type: "p";
      text: string;
      /** Tautan internal di akhir paragraf (tidak dirender di paragraf pembuka). */
      link?: { href: string; label: string };
    }
  | { type: "h2"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] };

export type BlogFaq = { q: string; a: string };

export type BlogPost = {
  slug: string;
  title: string;
  description: string;
  keywords: string[];
  /** ISO date, mis. "2026-09-25" */
  datePublished: string;
  dateModified?: string;
  readingMinutes: number;
  /** Ringkasan 1-2 kalimat untuk kartu daftar. */
  excerpt: string;
  body: Block[];
  faqs?: BlogFaq[];
  /** CTA opsional: arahkan ke landing use-case terkait. */
  ctaHref?: string;
  ctaLabel?: string;
};

export const blogPosts: BlogPost[] = [
  {
    slug: "cara-kelola-booking-studio-foto",
    title: "Cara Kelola Booking Studio Foto biar Tidak Bentrok",
    description:
      "Panduan praktis mengelola jadwal booking studio foto agar tidak dobel booking: dari catat manual, DP, sampai pakai aplikasi booking online.",
    keywords: [
      "cara kelola booking studio",
      "booking studio foto",
      "jadwal studio bentrok",
      "aplikasi booking studio",
    ],
    datePublished: "2026-09-25",
    readingMinutes: 5,
    excerpt:
      "Dobel booking dan DP yang susah ditagih adalah masalah klasik studio foto. Ini cara merapikannya langkah demi langkah.",
    body: [
      {
        type: "p",
        text: "Studio foto yang mulai ramai biasanya menghadapi masalah yang sama: jadwal bentrok, DP susah ditagih, dan tim repot membalas chat satu per satu. Artikel ini membahas cara mengelola booking studio foto secara bertahap, dari yang paling sederhana sampai otomatis.",
      },
      { type: "h2", text: "1. Satukan jadwal di satu tempat" },
      {
        type: "p",
        text: "Masalah dobel booking hampir selalu berasal dari jadwal yang tersebar, ada yang di chat, ada di buku, ada di kepala. Langkah pertama adalah memindahkan semua sesi ke satu kalender yang bisa dilihat seluruh tim secara real-time.",
      },
      { type: "h2", text: "2. Wajibkan DP saat memesan" },
      {
        type: "p",
        text: "No-show paling sering terjadi ketika pelanggan memesan tanpa komitmen. Dengan mewajibkan DP saat booking, slot yang terisi lebih pasti dan pendapatan lebih stabil.",
      },
      { type: "h2", text: "3. Biarkan pelanggan memesan sendiri" },
      {
        type: "p",
        text: "Alih-alih membalas chat manual, sediakan halaman booking online. Pelanggan memilih sesi yang masih kosong, mengisi data, dan membayar DP sendiri. Slot langsung terkunci begitu dibayar sehingga tidak mungkin dobel.",
        link: { href: "/aplikasi-booking-studio", label: "Lihat cara kerja aplikasi booking studio foto." },
      },
      {
        type: "ul",
        items: [
          "Jadwal per ruang studio terlihat jelas",
          "Slot terkunci otomatis setelah DP masuk",
          "Tim tinggal menindaklanjuti booking yang sudah pasti",
        ],
      },
      { type: "h2", text: "4. Pantau okupansi untuk ambil keputusan" },
      {
        type: "p",
        text: "Setelah jadwal rapi, lihat laporan okupansi: jam berapa paling ramai, ruang mana paling laku, dan kapan sepi. Data ini membantu menentukan harga sesi dan promo yang tepat.",
      },
    ],
    faqs: [
      {
        q: "Bagaimana cara menghindari dobel booking studio?",
        a: "Gunakan satu kalender terpusat dan sistem yang mengunci slot otomatis begitu dibayar, sehingga slot yang sama tidak bisa dipesan dua kali.",
      },
      {
        q: "Apakah perlu aplikasi khusus untuk booking studio?",
        a: "Untuk skala kecil, kalender manual bisa cukup. Saat pesanan bertambah, aplikasi booking online seperti Bookinaja menghemat waktu dan mengurangi kesalahan.",
      },
    ],
    ctaHref: "/aplikasi-booking-studio",
    ctaLabel: "Lihat aplikasi booking studio",
  },
  {
    slug: "cara-memilih-aplikasi-kasir-cafe",
    title: "Cara Memilih Aplikasi Kasir Cafe yang Tepat",
    description:
      "Tips memilih aplikasi kasir (POS) untuk cafe & coffee shop: fitur wajib, kecepatan, laporan penjualan, dan biaya. Plus checklist singkat.",
    keywords: [
      "cara memilih aplikasi kasir cafe",
      "aplikasi kasir cafe",
      "POS coffee shop",
      "software kasir kedai kopi",
    ],
    datePublished: "2026-09-25",
    readingMinutes: 6,
    excerpt:
      "Tidak semua aplikasi kasir cocok untuk cafe. Ini fitur wajib yang perlu kamu cek sebelum memilih.",
    body: [
      {
        type: "p",
        text: "Aplikasi kasir yang tepat membuat cafe berjalan lebih cepat dan uang lebih mudah dicocokkan. Sebaliknya, aplikasi yang terlalu rumit justru memperlambat antrean. Berikut hal-hal yang perlu diperhatikan saat memilih.",
      },
      { type: "h2", text: "Kecepatan di jam sibuk" },
      {
        type: "p",
        text: "Cafe ramai pada jam tertentu. Layar kasir harus ringkas: pilih menu, tambah ke pesanan, dan bayar dalam beberapa ketukan. Uji langsung dengan simulasi pesanan sebelum memutuskan.",
      },
      { type: "h2", text: "Manajemen menu yang fleksibel" },
      {
        type: "p",
        text: "Menu cafe sering berubah, ada menu musiman, promo, dan add-on. Pastikan kamu bisa menambah atau mengubah menu dan harga sendiri tanpa ribet.",
      },
      { type: "h2", text: "Sesi kas & laporan penjualan" },
      {
        type: "p",
        text: "Fitur buka/tutup kas dengan rekap otomatis mencegah selisih di akhir hari. Laporan menu terlaris membantu menentukan menu andalan.",
      },
      {
        type: "ul",
        items: [
          "Layar kasir cepat untuk jam ramai",
          "Bisa ubah menu & harga sendiri",
          "Sesi kas dengan rekap otomatis",
          "Laporan penjualan harian & menu terlaris",
          "Jalan di HP, tablet, atau komputer",
        ],
      },
      { type: "h2", text: "Biaya yang masuk akal" },
      {
        type: "p",
        text: "Mulailah dari kebutuhan nyata. Aplikasi yang menawarkan versi gratis untuk mulai dan paket berbayar saat berkembang biasanya lebih aman untuk cafe baru.",
      },
    ],
    faqs: [
      {
        q: "Fitur apa yang wajib ada di aplikasi kasir cafe?",
        a: "Kasir cepat, manajemen menu, sesi kas dengan rekap otomatis, dan laporan penjualan harian adalah fitur inti yang wajib ada.",
      },
      {
        q: "Apakah aplikasi kasir cafe bisa dipakai tanpa fitur booking?",
        a: "Bisa. Bookinaja punya mode 'Kasir saja' sehingga hanya menampilkan kasir dan menu.",
      },
    ],
    ctaHref: "/aplikasi-kasir-cafe",
    ctaLabel: "Lihat aplikasi kasir cafe",
  },
  {
    slug: "booking-kasir-atau-keduanya",
    title: "Booking, Kasir, atau Keduanya? Cara Menentukan Mode Bisnismu",
    description:
      "Bingung pilih aplikasi booking atau kasir? Panduan menentukan mode yang tepat untuk bisnismu, reservasi saja, kasir saja, atau booking + kasir.",
    keywords: [
      "aplikasi booking atau kasir",
      "booking dan kasir jadi satu",
      "sistem reservasi dan POS",
      "mode aplikasi bisnis",
    ],
    datePublished: "2026-09-25",
    readingMinutes: 4,
    excerpt:
      "Sebagian bisnis butuh booking, sebagian butuh kasir, sebagian butuh dua-duanya. Ini cara memilih yang pas.",
    body: [
      {
        type: "p",
        text: "Salah satu keputusan awal saat memilih sistem operasional adalah: apakah bisnismu butuh booking, kasir, atau keduanya? Menjawab ini di awal menghemat biaya dan menghindari fitur yang tidak terpakai.",
      },
      { type: "h2", text: "Pilih Reservasi saja jika…" },
      {
        type: "p",
        text: "Bisnismu berbasis jadwal atau unit, dan pelanggan membayar untuk waktu/sesi. Contoh: studio foto, lapangan, gaming hub tanpa F&B, sewa ruang. Yang kamu butuhkan adalah jadwal anti-bentrok dan DP online.",
      },
      { type: "h2", text: "Pilih Kasir saja jika…" },
      {
        type: "p",
        text: "Bisnismu menjual produk yang dibayar di tempat tanpa reservasi. Contoh: cafe, restoran, warung, bakery. Yang kamu butuhkan adalah kasir cepat, manajemen menu, dan laporan penjualan.",
      },
      { type: "h2", text: "Pilih Booking + Kasir jika…" },
      {
        type: "p",
        text: "Bisnismu menggabungkan reservasi dan penjualan produk. Contoh: gaming hub dengan cafe, sport center dengan kantin, creative space dengan F&B. Kamu ingin durasi sewa dan pesanan makanan masuk ke satu laporan.",
      },
      {
        type: "ul",
        items: [
          "Reservasi saja → bisnis berbasis jadwal/unit",
          "Kasir saja → jual produk, bayar di tempat",
          "Booking + Kasir → gabungan keduanya, satu laporan",
        ],
      },
      { type: "h2", text: "Tidak yakin? Mulai dari yang paling dibutuhkan" },
      {
        type: "p",
        text: "Kamu tidak harus memutuskan selamanya. Di Bookinaja, mode bisa diubah seiring bisnis berkembang, mulai dari satu mode, lalu aktifkan yang lain saat dibutuhkan.",
      },
    ],
    faqs: [
      {
        q: "Apakah harus memilih booking dan kasir sekaligus?",
        a: "Tidak. Kamu bisa memakai satu mode saja dan menambah mode lain nanti saat kebutuhan berubah.",
      },
      {
        q: "Bisnis seperti apa yang butuh booking + kasir?",
        a: "Bisnis yang menggabungkan reservasi dan penjualan produk, misalnya gaming hub dengan cafe atau sport center dengan kantin.",
      },
    ],
    ctaHref: "/booking-kasir",
    ctaLabel: "Lihat solusi booking + kasir",
  },
  {
    slug: "aplikasi-booking-studio-foto",
    title: "Aplikasi Booking Studio Foto: Fitur Wajib & Cara Memilihnya",
    description:
      "Panduan memilih aplikasi booking studio foto: fitur yang wajib ada (jadwal per ruang, DP online, anti dobel booking, pengingat), contoh alur, dan kesalahan yang sering terjadi.",
    keywords: [
      "aplikasi booking studio foto",
      "aplikasi reservasi studio foto",
      "sistem booking studio foto online",
      "software studio foto",
      "aplikasi jadwal studio foto",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 7,
    excerpt:
      "Studio foto butuh lebih dari kalender biasa. Ini daftar fitur yang benar-benar dipakai sehari-hari dan cara menilai aplikasi booking studio sebelum berlangganan.",
    body: [
      {
        type: "p",
        text: "Aplikasi booking studio foto adalah sistem yang membuat pelanggan bisa melihat jadwal kosong, memilih sesi, mengisi data, dan membayar DP sendiri, tanpa harus chat admin. Bagi studio, aplikasi ini menggantikan buku jadwal, spreadsheet, dan rekap transfer manual.",
      },
      { type: "h2", text: "Kenapa studio foto butuh aplikasi booking khusus" },
      {
        type: "p",
        text: "Studio foto punya karakter yang berbeda dari bisnis lain: satu studio bisa punya beberapa ruang (misalnya studio 1, studio 2A, 2B), tiap ruang punya paket berbeda (sesi 1 jam, 2 jam, pagi, siang, malam, full day), dan hampir semua pelanggan memesan lewat WhatsApp atau Instagram. Tanpa sistem, risiko terbesar adalah dua pelanggan dijanjikan jam yang sama.",
      },
      { type: "h2", text: "Fitur wajib aplikasi booking studio foto" },
      {
        type: "ul",
        items: [
          "Jadwal per ruang, setiap ruang studio punya kalender sendiri sehingga tidak saling tabrakan.",
          "Paket sesi yang fleksibel, durasi dan harga berbeda per paket, termasuk paket yang hanya tersedia di jam tertentu (misalnya sesi pagi).",
          "Booking & DP online mandiri, pelanggan membayar DP saat memesan sehingga slot langsung terkunci.",
          "Anti dobel booking, begitu sesi terkonfirmasi, jam tersebut tertutup untuk pelanggan lain.",
          "Pertanyaan saat booking, misalnya jenis pemotretan (prewedding, wisuda, keluarga) atau jumlah orang, supaya tim bisa bersiap.",
          "Pengingat otomatis, ke pelanggan sebelum sesi, dan ke tim studio supaya ruang siap tepat waktu.",
          "Kasir untuk pelunasan & tambahan, biaya tambahan per jam, cetak foto, atau sewa properti tercatat di satu nota.",
          "Laporan okupansi, ruang mana paling laku dan jam mana paling ramai.",
        ],
      },
      { type: "h2", text: "Contoh alur booking yang rapi" },
      {
        type: "ul",
        items: [
          "Pelanggan membuka link booking dari bio Instagram atau balasan WhatsApp.",
          "Memilih ruang studio, paket sesi, tanggal, dan jam yang masih kosong.",
          "Menjawab pertanyaan singkat (jenis pemotretan, jumlah orang) dan membayar DP.",
          "Slot terkunci, tim mendapat notifikasi, dan sesi muncul di kalender studio.",
          "Sebelum sesi, pelanggan dan tim menerima pengingat. Di studio, kasir mencatat pelunasan dan tambahan.",
        ],
      },
      { type: "h2", text: "Kesalahan umum saat memilih aplikasi" },
      {
        type: "p",
        text: "Kesalahan yang paling sering adalah memilih kalender umum yang tidak mengunci slot setelah dibayar, atau aplikasi yang mengharuskan pelanggan install aplikasi dulu. Untuk studio foto, halaman booking sebaiknya cukup dibuka lewat browser, karena pelanggan datang dari tautan WhatsApp dan Instagram.",
      },
      { type: "h2", text: "Bookinaja untuk studio foto" },
      {
        type: "p",
        text: "Bookinaja menyediakan semua fitur di atas dalam satu sistem: jadwal per ruang, paket dengan jam tertentu, DP online, pertanyaan booking, pengingat untuk pelanggan dan staff, kasir, serta laporan. Owner bisa mengelola semuanya dari web maupun aplikasi Android, dan bisa mencoba gratis 30 hari.",
        link: { href: "/aplikasi-booking-studio", label: "Lihat halaman aplikasi booking studio Bookinaja." },
      },
    ],
    faqs: [
      {
        q: "Apa aplikasi booking studio foto yang bisa DP online?",
        a: "Bookinaja memungkinkan pelanggan memilih sesi dan membayar DP online saat memesan, lalu slot studio otomatis terkunci sehingga tidak bisa dipesan orang lain.",
      },
      {
        q: "Apakah pelanggan studio harus install aplikasi?",
        a: "Tidak. Pelanggan cukup membuka link booking studio lewat browser HP dari WhatsApp atau Instagram.",
      },
      {
        q: "Bisa untuk studio dengan beberapa ruang?",
        a: "Bisa. Setiap ruang diatur sebagai unit sendiri dengan paket dan jadwal masing-masing, dan urutan paket bisa diatur sesuai keinginan.",
      },
    ],
    ctaHref: "/aplikasi-booking-studio",
    ctaLabel: "Lihat aplikasi booking studio",
  },
  {
    slug: "cara-membuat-link-booking-online",
    title: "Cara Membuat Link Booking Online untuk WhatsApp & Instagram",
    description:
      "Langkah membuat link booking online yang bisa ditaruh di bio Instagram dan dibagikan lewat WhatsApp, supaya pelanggan bisa reservasi sendiri tanpa chat admin.",
    keywords: [
      "cara membuat link booking online",
      "link reservasi online",
      "link booking instagram",
      "form booking online whatsapp",
      "halaman booking online gratis",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 5,
    excerpt:
      "Link booking di bio Instagram dan WhatsApp bisa memotong waktu balas chat drastis. Ini cara membuatnya dan apa saja yang harus ada di halaman booking.",
    body: [
      {
        type: "p",
        text: "Link booking online adalah satu alamat web yang bisa dibuka pelanggan untuk melihat jadwal kosong, memilih layanan, dan memesan sendiri. Link ini biasanya ditaruh di bio Instagram, Google Business Profile, dan dikirim sebagai balasan cepat di WhatsApp.",
      },
      { type: "h2", text: "Kenapa form Google saja tidak cukup" },
      {
        type: "p",
        text: "Form biasa hanya mengumpulkan data, tidak tahu jam mana yang sudah terisi. Akibatnya admin tetap harus mengecek manual dan membalas satu per satu, dan risiko dobel booking tetap ada. Link booking yang baik terhubung langsung ke jadwal sehingga jam yang sudah dipesan otomatis tidak bisa dipilih lagi.",
      },
      { type: "h2", text: "Isi halaman booking yang ideal" },
      {
        type: "ul",
        items: [
          "Daftar layanan atau unit beserta harga dan durasinya.",
          "Pilihan tanggal dan jam yang hanya menampilkan slot kosong.",
          "Form data singkat (nama, nomor WhatsApp) dan pertanyaan tambahan bila perlu.",
          "Pembayaran DP atau lunas, misalnya lewat QRIS.",
          "Halaman konfirmasi dan detail booking yang bisa dibuka kembali oleh pelanggan.",
        ],
      },
      { type: "h2", text: "Langkah membuat link booking dengan Bookinaja" },
      {
        type: "ul",
        items: [
          "Daftar gratis dan pilih mode Booking (atau Booking + Kasir).",
          "Tambahkan unit/ruang/layanan beserta paket harga dan jam operasional.",
          "Lengkapi profil bisnis: alamat, titik peta, dan foto.",
          "Salin link booking bisnismu, lalu pasang di bio Instagram dan balasan cepat WhatsApp.",
        ],
      },
      {
        type: "p",
        text: "Setelah itu, setiap booking yang masuk langsung tampil di kalender admin dan aplikasi Android, lengkap dengan status pembayarannya.",
      },
    ],
    faqs: [
      {
        q: "Apakah link booking bisa dibuka tanpa aplikasi?",
        a: "Bisa. Link booking Bookinaja dibuka lewat browser biasa di HP maupun laptop.",
      },
      {
        q: "Bisa minta DP lewat link booking?",
        a: "Bisa. Pelanggan membayar DP saat memesan, dan slot langsung terkunci setelah pembayaran tercatat.",
      },
    ],
    ctaHref: "/aplikasi-booking",
    ctaLabel: "Lihat aplikasi booking online",
  },
  {
    slug: "cara-mengurangi-no-show-pelanggan",
    title: "7 Cara Mengurangi No-Show Pelanggan untuk Bisnis Booking",
    description:
      "Pelanggan sudah booking tapi tidak datang? Ini 7 cara mengurangi no-show: DP saat booking, pengingat WhatsApp, kebijakan reschedule, dan lainnya.",
    keywords: [
      "cara mengurangi no show",
      "pelanggan tidak datang booking",
      "kebijakan dp booking",
      "pengingat booking whatsapp",
      "no show reservasi",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 6,
    excerpt:
      "No-show berarti slot kosong yang sebenarnya bisa dijual. Tujuh langkah ini bisa diterapkan di studio, lapangan, salon, maupun ruang sewa.",
    body: [
      {
        type: "p",
        text: "No-show adalah pelanggan yang sudah memesan tapi tidak datang tanpa kabar. Untuk bisnis berbasis jadwal, studio foto, lapangan, salon, ruang meeting, setiap no-show adalah pendapatan yang hilang karena slot itu bisa saja dijual ke orang lain.",
      },
      { type: "h2", text: "1. Wajibkan DP saat booking" },
      {
        type: "p",
        text: "Pelanggan yang sudah membayar DP jauh lebih kecil kemungkinannya untuk tidak datang. Besaran DP bisa disesuaikan, misalnya 25–50% dari harga, dan bisa berbeda per unit atau layanan.",
      },
      { type: "h2", text: "2. Kirim pengingat otomatis" },
      {
        type: "p",
        text: "Banyak no-show terjadi karena lupa, bukan sengaja. Pengingat WhatsApp beberapa menit atau jam sebelum jadwal membantu pelanggan datang tepat waktu.",
      },
      { type: "h2", text: "3. Permudah reschedule" },
      {
        type: "p",
        text: "Pelanggan yang berhalangan lebih baik memindah jadwal daripada menghilang. Sediakan cara reschedule yang jelas, sehingga slot lama bisa dijual lagi.",
      },
      { type: "h2", text: "4. Tulis kebijakan dengan jelas" },
      {
        type: "p",
        text: "Cantumkan aturan DP hangus, batas reschedule, dan toleransi keterlambatan di halaman booking. Aturan yang terlihat sejak awal mengurangi perdebatan.",
      },
      { type: "h2", text: "5. Batasi waktu tahan slot" },
      {
        type: "p",
        text: "Booking yang belum dibayar sebaiknya tidak mengunci slot terlalu lama. Lepaskan otomatis bila pembayaran tidak masuk dalam batas waktu tertentu.",
      },
      { type: "h2", text: "6. Kenali pelanggan langganan" },
      {
        type: "p",
        text: "Riwayat kunjungan membantu membedakan pelanggan setia dan pelanggan yang sering tidak datang, sehingga kebijakan DP bisa disesuaikan.",
      },
      { type: "h2", text: "7. Siapkan tim lewat pengingat internal" },
      {
        type: "p",
        text: "Pengingat juga penting untuk tim: notifikasi ke HP staff sebelum sesi dimulai memastikan ruang dan peralatan siap, sehingga pelanggan tidak menunggu.",
      },
      {
        type: "p",
        text: "Bookinaja mendukung DP saat booking, pengingat WhatsApp ke pelanggan, pelepasan otomatis booking yang tidak dibayar, riwayat pelanggan, dan pengingat sesi untuk staff.",
      },
    ],
    faqs: [
      {
        q: "Berapa DP yang ideal untuk booking?",
        a: "Umumnya 25–50% dari harga sesi. Untuk sesi panjang atau slot favorit, DP lebih besar membantu mengurangi pembatalan mendadak.",
      },
      {
        q: "Apakah pengingat WhatsApp bisa otomatis?",
        a: "Bisa. Di Bookinaja, pelanggan menerima pengingat otomatis menjelang jadwal booking.",
      },
    ],
    ctaHref: "/aplikasi-booking",
    ctaLabel: "Coba booking dengan DP",
  },
  {
    slug: "cara-mencegah-double-booking",
    title: "Cara Mencegah Double Booking Lapangan, Studio & Ruang Sewa",
    description:
      "Double booking terjadi ketika satu jadwal dijanjikan ke dua pelanggan. Ini penyebab paling umum dan cara mencegahnya dengan kunci slot otomatis.",
    keywords: [
      "double booking",
      "cara mencegah double booking",
      "jadwal lapangan bentrok",
      "booking futsal bentrok",
      "sistem anti double booking",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 5,
    excerpt:
      "Double booking hampir selalu berasal dari jadwal yang tersebar di banyak tempat. Ini cara menghentikannya dari akarnya.",
    body: [
      {
        type: "p",
        text: "Double booking adalah kondisi ketika satu unit, lapangan, ruang studio, atau ruang meeting, dijanjikan ke dua pelanggan di jam yang sama. Akibatnya bukan hanya pelanggan kecewa, tapi juga reputasi bisnis ikut turun.",
      },
      { type: "h2", text: "Penyebab paling umum" },
      {
        type: "ul",
        items: [
          "Jadwal dicatat di beberapa tempat sekaligus: chat, buku, dan kepala admin.",
          "Lebih dari satu admin menerima booking tanpa melihat jadwal yang sama.",
          "Booking dianggap pasti padahal belum dibayar, lalu orang lain dijanjikan jam yang sama.",
          "Durasi sesi berbeda-beda sehingga sulit menghitung jam yang masih kosong.",
        ],
      },
      { type: "h2", text: "Cara mencegahnya" },
      {
        type: "ul",
        items: [
          "Gunakan satu kalender bersama yang dilihat semua admin secara real-time.",
          "Tentukan aturan: slot baru dianggap terkunci setelah DP masuk atau dikonfirmasi.",
          "Biarkan sistem menghitung slot kosong berdasarkan durasi paket.",
          "Sediakan halaman booking online yang hanya menampilkan jam yang benar-benar tersedia.",
        ],
      },
      { type: "h2", text: "Cara Bookinaja mengunci slot" },
      {
        type: "p",
        text: "Di Bookinaja, booking yang masih menunggu pembayaran tidak memblokir slot selamanya. Begitu sebuah booking terkonfirmasi, database menolak booking lain yang beririsan di unit yang sama, sehingga dobel booking tidak mungkin terjadi, bahkan jika dua pelanggan menekan tombol bayar di detik yang sama.",
      },
    ],
    faqs: [
      {
        q: "Apakah booking yang belum dibayar mengunci jadwal?",
        a: "Di Bookinaja, booking pending tidak mengunci slot secara permanen; yang pertama terkonfirmasi yang mendapatkan slot, dan booking yang tidak dibayar dilepas otomatis.",
      },
      {
        q: "Bisa untuk beberapa lapangan atau ruang sekaligus?",
        a: "Bisa. Setiap lapangan atau ruang punya jadwal terpisah, jadi booking di satu unit tidak memengaruhi unit lain.",
      },
    ],
    ctaHref: "/aplikasi-booking-lapangan",
    ctaLabel: "Lihat aplikasi booking lapangan",
  },
  {
    slug: "cara-menghitung-hpp-menu-cafe",
    title: "Cara Menghitung HPP Menu Cafe (dengan Contoh) & Otomatiskannya",
    description:
      "Panduan menghitung HPP (harga pokok penjualan) menu cafe dari resep: contoh perhitungan kopi susu, cara menentukan harga jual, dan cara mengotomatiskan stok bahan.",
    keywords: [
      "cara menghitung hpp menu cafe",
      "hpp kopi susu",
      "menghitung harga pokok menu",
      "food cost cafe",
      "aplikasi stok bahan baku cafe",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 7,
    excerpt:
      "HPP menentukan apakah menu benar-benar untung. Ini cara menghitungnya dari resep, contoh angka, dan cara agar stok bahan berkurang otomatis setiap terjual.",
    body: [
      {
        type: "p",
        text: "HPP (harga pokok penjualan) menu adalah total biaya bahan yang dipakai untuk membuat satu porsi. Tanpa tahu HPP, harga jual hanya tebakan, dan menu yang ramai belum tentu menguntungkan.",
      },
      { type: "h2", text: "Langkah menghitung HPP per menu" },
      {
        type: "ul",
        items: [
          "Tulis resep per porsi: bahan apa saja dan berapa takarannya.",
          "Hitung harga per satuan bahan, misalnya harga per gram atau per ml.",
          "Kalikan takaran dengan harga per satuan untuk setiap bahan.",
          "Jumlahkan semua bahan, itulah HPP per porsi.",
        ],
      },
      { type: "h2", text: "Contoh: kopi susu gula aren" },
      {
        type: "ul",
        items: [
          "Espresso 18 g kopi × Rp200/g = Rp3.600",
          "Susu 150 ml × Rp22/ml = Rp3.300",
          "Gula aren cair 20 ml × Rp40/ml = Rp800",
          "Cup, tutup, sedotan = Rp1.500",
          "Total HPP ≈ Rp9.200 per cup",
        ],
      },
      {
        type: "p",
        text: "Jika target food cost 30–35%, harga jual yang wajar berada di kisaran Rp26.000–Rp31.000. Angka di atas hanya contoh; gunakan harga bahan dari pemasokmu sendiri.",
      },
      { type: "h2", text: "Kenapa HPP perlu dipantau terus" },
      {
        type: "p",
        text: "Harga bahan berubah, takaran barista bisa bergeser, dan ada bahan yang terbuang. Karena itu stok perlu dicocokkan dengan penjualan secara berkala lewat stock opname.",
      },
      { type: "h2", text: "Mengotomatiskan stok dan HPP" },
      {
        type: "p",
        text: "Di Bookinaja (paket Pro), setiap menu bisa diberi resep. Saat menu terjual di kasir, bahan baku berkurang otomatis sesuai takaran, HPP tercatat, dan stock opname menunjukkan selisih antara stok sistem dan stok fisik.",
      },
    ],
    faqs: [
      {
        q: "Berapa persen food cost yang ideal untuk cafe?",
        a: "Banyak cafe menargetkan food cost sekitar 25–35% dari harga jual, tergantung konsep dan jenis menunya.",
      },
      {
        q: "Apakah stok bahan bisa berkurang otomatis saat menu terjual?",
        a: "Bisa. Dengan fitur stok & resep di Bookinaja, bahan baku terpotong otomatis setiap menu terjual di kasir.",
      },
    ],
    ctaHref: "/kalkulator-hpp",
    ctaLabel: "Coba kalkulator HPP gratis",
  },
  {
    slug: "cara-terima-pembayaran-qris-umkm",
    title: "Cara Terima Pembayaran QRIS untuk UMKM & Mencatatnya Otomatis",
    description:
      "Panduan menerima pembayaran QRIS untuk UMKM, cafe, dan bisnis booking: keuntungan QRIS, cara memakainya di kasir dan untuk DP booking, serta pencatatan otomatis.",
    keywords: [
      "cara terima pembayaran qris",
      "qris untuk umkm",
      "kasir qris",
      "pembayaran dp qris",
      "aplikasi kasir qris",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 5,
    excerpt:
      "QRIS memudahkan pelanggan membayar dari aplikasi bank atau e-wallet apa pun. Tantangannya ada di pencatatan, ini cara agar setiap pembayaran langsung tercatat.",
    body: [
      {
        type: "p",
        text: "QRIS (Quick Response Code Indonesian Standard) adalah standar QR pembayaran nasional dari Bank Indonesia. Dengan satu kode QR, pelanggan bisa membayar dari aplikasi bank atau e-wallet mana pun.",
      },
      { type: "h2", text: "Keuntungan QRIS untuk bisnis" },
      {
        type: "ul",
        items: [
          "Pelanggan tidak perlu membawa uang tunai.",
          "Tidak perlu menyiapkan uang kembalian.",
          "Bisa dipakai untuk pembayaran di kasir maupun DP booking online.",
        ],
      },
      { type: "h2", text: "Masalah yang sering muncul" },
      {
        type: "p",
        text: "Masalah terbesar bukan menerima QRIS, tapi mencocokkan pembayaran dengan transaksi. Owner sering harus membuka mutasi satu per satu untuk memastikan pembayaran sudah masuk, terutama untuk DP booking yang dibayar dari jauh.",
      },
      { type: "h2", text: "Mencatat QRIS otomatis" },
      {
        type: "p",
        text: "Bookinaja mencatat metode pembayaran di setiap transaksi kasir dan booking, tunai, transfer, maupun QRIS, sehingga laporan harian langsung menunjukkan total per metode, dan status DP booking terlihat tanpa rekap manual.",
      },
    ],
    faqs: [
      {
        q: "Bisa terima DP booking lewat QRIS?",
        a: "Bisa. Pelanggan dapat membayar DP booking dengan QRIS, dan statusnya tercatat di detail booking.",
      },
      {
        q: "Apakah laporan memisahkan tunai dan QRIS?",
        a: "Ya. Laporan penjualan Bookinaja menampilkan rekap per metode pembayaran.",
      },
    ],
    ctaHref: "/aplikasi-kasir",
    ctaLabel: "Lihat aplikasi kasir",
  },
  {
    slug: "cara-kerja-qris-otomatis-bookinaja",
    title: "Cara Kerja QRIS Otomatis Bookinaja: Lunas Tercatat Sendiri, Cair Otomatis atau Tarik Kapan Saja",
    description:
      "Penjelasan lengkap QRIS otomatis (Bookinaja Pay): cara pelanggan membayar, kenapa ada kode verifikasi, biaya 0,7%, pencairan otomatis atau tarik kapan saja, refund, dan cara mengaktifkannya.",
    keywords: [
      "qris otomatis",
      "qris dinamis umkm",
      "bookinaja pay",
      "qris lunas otomatis",
      "biaya qris 0,7%",
      "tarik saldo qris",
    ],
    datePublished: "2026-12-18",
    dateModified: "2026-12-21",
    readingMinutes: 6,
    excerpt:
      "Pelanggan scan, bayar, dan pesanan langsung lunas tanpa kasir mengecek mutasi. Begini cara kerja QRIS otomatis, biayanya, dan kapan uangnya cair.",
    body: [
      {
        type: "p",
        text: "QRIS biasa (statis) membuat kasir harus mengecek mutasi atau notifikasi setiap kali pelanggan bilang sudah bayar. QRIS otomatis di Bookinaja menghilangkan langkah itu: setiap pembayaran dicocokkan sendiri dan pesanan langsung berstatus lunas.",
      },
      { type: "h2", text: "Alurnya dalam 4 langkah" },
      {
        type: "ul",
        items: [
          "Kasir memilih \"QRIS otomatis\" saat bayar, atau pelanggan memesan dari QR meja / halaman online bisnismu.",
          "Bookinaja membuat QR khusus untuk tagihan itu, lengkap dengan nominal yang harus dibayar. Pelanggan tidak perlu mengetik nominal.",
          "Pelanggan scan dengan aplikasi bank atau e-wallet apa pun, lalu membayar.",
          "Beberapa detik kemudian layar kasir dan pelanggan berubah menjadi Lunas, pesanan masuk ke laporan, dan saldo bisnismu bertambah.",
        ],
      },
      { type: "h2", text: "Kenapa nominalnya sedikit berbeda?" },
      {
        type: "p",
        text: "Supaya setiap pembayaran bisa dikenali otomatis, nominal QR ditambah kode verifikasi kecil (Rp1 sampai Rp999), misalnya tagihan Rp25.000 menjadi Rp25.318. Angkanya tertera jelas di layar sebelum pelanggan membayar. Kode verifikasi dibayar pelanggan dan tidak mengurangi pendapatanmu: yang dicatat sebagai penjualan tetap Rp25.000.",
      },
      { type: "h2", text: "Biaya" },
      {
        type: "ul",
        items: [
          "0,7% per transaksi yang lunas, sesuai rata-rata MDR QRIS nasional.",
          "Tidak ada biaya daftar, biaya bulanan, atau biaya pencairan.",
          "Contoh: penjualan Rp100.000 → saldo yang masuk Rp99.300.",
        ],
      },
      { type: "h2", text: "Kapan uangnya cair?" },
      {
        type: "ul",
        items: [
          "Otomatis H+1: semua pembayaran hari ini dicairkan ke rekening bank atau e-wallet tujuanmu besok, paling lambat pukul 12.00 WIB.",
          "Tarik kapan saja: butuh dana lebih cepat? Tekan \"Tarik sekarang\" di menu Bookinaja Pay, termasuk untuk transaksi hari ini. Gratis, nominalnya bisa kamu tentukan sendiri.",
          "Minimal pencairan Rp10.000. Saldo di bawah itu tidak hilang, tetapi ikut pencairan berikutnya setelah terkumpul.",
        ],
      },
      {
        type: "p",
        text: "Di menu Bookinaja Pay (web maupun aplikasi) kamu bisa melihat saldo, uang masuk hari ini dan bulan ini, status setiap transaksi (sudah cair atau menunggu cair), serta riwayat pencairan lengkap dengan bukti transfernya.",
      },
      { type: "h2", text: "Kalau pelanggan sudah bayar tapi status belum berubah" },
      {
        type: "p",
        text: "Sesekali notifikasi dari jaringan pembayaran bisa terlambat. Bookinaja mengecek ulang pembayaran secara berkala, jadi biasanya status menyusul sendiri dalam beberapa menit. Kalau mendesak, pelanggan bisa menekan \"Sudah bayar, tapi status belum berubah?\" dan mengunggah bukti, lalu kasir mengonfirmasi.",
      },
      { type: "h2", text: "Pembatalan & refund" },
      {
        type: "p",
        text: "Pengembalian dana ke pelanggan dilakukan langsung oleh bisnismu (tunai atau transfer) dan dicatat dari detail pesanan, sehingga saldo dan laporan tetap rapi. Biaya transaksi 0,7% tidak dikembalikan.",
      },
      { type: "h2", text: "Cara mengaktifkan" },
      {
        type: "ul",
        items: [
          "Buka Pengaturan → Pembayaran → Bookinaja Pay di web atau aplikasi.",
          "Isi data pemilik dan tujuan pencairan (rekening bank atau e-wallet), lalu setujui syarat & ketentuan.",
          "Tim Bookinaja memverifikasi data. Setelah terverifikasi, QRIS otomatis langsung muncul di kasir dan halaman pesan online.",
          "Kamu bisa mengatur QRIS otomatis aktif untuk kasir, pesanan online, atau keduanya.",
        ],
      },
    ],
    faqs: [
      {
        q: "Apakah pelanggan butuh aplikasi khusus?",
        a: "Tidak. Semua aplikasi bank dan e-wallet yang mendukung QRIS bisa dipakai.",
      },
      {
        q: "Uangnya masuk ke rekening siapa dulu?",
        a: "Pembayaran diterima di rekening Bookinaja, langsung dicatat sebagai saldo milik bisnismu, lalu dicairkan otomatis H+1 ke tujuan cairmu, atau kapan saja saat kamu menarik saldo.",
      },
      {
        q: "Bisa tarik saldo sebelum H+1?",
        a: "Bisa. Tekan \"Tarik sekarang\" di menu Bookinaja Pay, isi nominal (minimal Rp10.000), dan tim Bookinaja mentransfer ke tujuan cairmu. Gratis.",
      },
      {
        q: "Kenapa saldo kecil belum dicairkan?",
        a: "Pencairan minimal Rp10.000. Saldo di bawah itu tetap aman dan ikut pencairan berikutnya setelah terkumpul.",
      },
      {
        q: "Apakah QRIS statis milikku masih bisa dipakai?",
        a: "Bisa. QRIS otomatis hanya pilihan tambahan; metode lain seperti tunai, QRIS statis, atau EDC tetap tersedia.",
      },
      {
        q: "Di mana syarat & ketentuan lengkapnya?",
        a: "Lihat halaman Syarat & Ketentuan Bookinaja Pay di bookinaja.com/terms/bookinaja-pay.",
      },
    ],
    ctaHref: "/terms/bookinaja-pay",
    ctaLabel: "Baca syarat & ketentuan",
  },
  {
    slug: "cara-tutup-shift-kasir",
    title: "Cara Tutup Shift Kasir & Tutup Buku Harian tanpa Selisih",
    description:
      "Langkah tutup shift kasir yang rapi: buka kas dengan modal awal, catat uang masuk/keluar, hitung uang fisik, dan cocokkan dengan sistem agar selisih ketahuan.",
    keywords: [
      "cara tutup shift kasir",
      "tutup buku harian kasir",
      "selisih kas kasir",
      "laporan shift kasir",
      "rekap kas harian",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 5,
    excerpt:
      "Selisih kas biasanya bukan karena curang, tapi karena pencatatan yang longgar. Ini prosedur tutup shift sederhana yang bisa langsung dipakai.",
    body: [
      {
        type: "p",
        text: "Tutup shift adalah proses mencocokkan uang fisik di laci kasir dengan catatan penjualan sistem di akhir shift atau akhir hari. Prosedur yang konsisten membuat selisih cepat ketahuan dan mudah dilacak.",
      },
      { type: "h2", text: "Prosedur tutup shift" },
      {
        type: "ul",
        items: [
          "Buka kas di awal shift dengan mencatat modal awal (uang kembalian).",
          "Catat setiap uang keluar non-penjualan, misalnya beli es batu atau galon.",
          "Di akhir shift, hitung uang tunai fisik di laci.",
          "Bandingkan dengan perhitungan sistem: modal awal + penjualan tunai − uang keluar.",
          "Catat selisih (jika ada) beserta alasannya, lalu tutup sesi kas.",
        ],
      },
      { type: "h2", text: "Kenapa harus dicatat per shift" },
      {
        type: "p",
        text: "Jika kas hanya dihitung sekali sehari padahal ada dua kasir, selisih sulit ditelusuri ke shift tertentu. Pencatatan per sesi kas membuat tanggung jawab jelas.",
      },
      { type: "h2", text: "Otomatiskan dengan sesi kas" },
      {
        type: "p",
        text: "Bookinaja menyediakan sesi kas: buka kas dengan modal awal, catat uang masuk/keluar, dan tutup sesi dengan perhitungan selisih otomatis. Owner juga bisa mewajibkan tutup buku harian dan mendapat pengingat bila kas hari sebelumnya belum ditutup.",
      },
    ],
    faqs: [
      {
        q: "Apa penyebab selisih kas paling umum?",
        a: "Uang keluar yang tidak dicatat, kembalian yang salah, dan transaksi non-tunai yang tercatat sebagai tunai.",
      },
      {
        q: "Bisa diingatkan kalau lupa tutup buku?",
        a: "Bisa. Bookinaja mengirim pengingat ke staff bila sesi kas hari sebelumnya masih terbuka.",
      },
    ],
    ctaHref: "/aplikasi-kasir",
    ctaLabel: "Lihat aplikasi kasir",
  },
  {
    slug: "program-loyalti-kartu-stempel",
    title: "Program Loyalti Kartu Stempel Digital untuk Cafe, Salon & Studio",
    description:
      "Cara membuat program loyalti kartu stempel digital yang membuat pelanggan kembali: contoh skema hadiah, kesalahan umum, dan cara menjalankannya tanpa kartu kertas.",
    keywords: [
      "program loyalti pelanggan",
      "kartu stempel digital",
      "loyalty card cafe",
      "cara membuat program member",
      "aplikasi loyalty umkm",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 5,
    excerpt:
      "Mendapatkan pelanggan baru lebih mahal daripada membuat pelanggan lama kembali. Kartu stempel digital adalah cara paling sederhana untuk memulainya.",
    body: [
      {
        type: "p",
        text: "Kartu stempel adalah program loyalti paling sederhana: setiap transaksi memberi satu stempel, dan setelah jumlah tertentu pelanggan mendapat hadiah. Versi digitalnya menghilangkan masalah kartu kertas yang hilang atau lupa dibawa.",
      },
      { type: "h2", text: "Contoh skema yang mudah dipahami" },
      {
        type: "ul",
        items: [
          "Cafe: beli 9 minuman, gratis 1 minuman ke-10.",
          "Barbershop: 5 kali potong, potongan ke-6 gratis.",
          "Studio foto: 3 kali sesi, sesi berikutnya diskon atau bonus cetak.",
        ],
      },
      { type: "h2", text: "Kesalahan umum" },
      {
        type: "ul",
        items: [
          "Target terlalu jauh sehingga pelanggan tidak termotivasi.",
          "Hadiah tidak jelas atau berubah-ubah.",
          "Stempel dicatat manual sehingga mudah lupa atau disalahgunakan.",
        ],
      },
      { type: "h2", text: "Menjalankan loyalti digital" },
      {
        type: "p",
        text: "Di Bookinaja (paket Pro), stempel dan poin bertambah otomatis dari transaksi kasir maupun booking, pelanggan bisa melihat progresnya, dan hadiah ditebus langsung saat transaksi berikutnya.",
      },
    ],
    faqs: [
      {
        q: "Apakah pelanggan perlu kartu fisik?",
        a: "Tidak. Kartu stempel tersimpan digital di data pelanggan, berdasarkan nomor WhatsApp.",
      },
      {
        q: "Bisa dipakai untuk booking dan kasir sekaligus?",
        a: "Bisa. Stempel bertambah baik dari transaksi kasir maupun booking.",
      },
    ],
    ctaHref: "/booking-kasir",
    ctaLabel: "Lihat booking + kasir",
  },
  {
    slug: "cara-menentukan-harga-sewa-per-jam",
    title: "Cara Menentukan Harga Sewa Studio & Lapangan per Jam",
    description:
      "Cara menentukan harga sewa per jam untuk studio foto, lapangan, dan ruang: hitung biaya tetap, target okupansi, paket sesi, dan harga jam sibuk vs jam sepi.",
    keywords: [
      "cara menentukan harga sewa studio",
      "harga sewa studio foto per jam",
      "harga sewa lapangan per jam",
      "harga jam sibuk",
      "paket sesi studio",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 6,
    excerpt:
      "Harga sewa per jam yang tepat menutup biaya tetap di okupansi realistis. Ini cara menghitungnya dan menyusun paket sesi yang mudah dipilih pelanggan.",
    body: [
      {
        type: "p",
        text: "Harga sewa per jam yang sehat harus menutup biaya tetap (sewa tempat, listrik, gaji, cicilan alat) pada tingkat okupansi yang realistis, bukan asumsi studio selalu penuh.",
      },
      { type: "h2", text: "Rumus sederhana" },
      {
        type: "ul",
        items: [
          "Hitung total biaya tetap per bulan.",
          "Tentukan jam operasional per bulan (misalnya 12 jam × 30 hari = 360 jam).",
          "Tentukan target okupansi realistis, misalnya 40%: 360 × 40% = 144 jam terjual.",
          "Harga minimum per jam = biaya tetap ÷ jam terjual, lalu tambahkan margin keuntungan.",
        ],
      },
      { type: "h2", text: "Susun paket, bukan hanya harga per jam" },
      {
        type: "p",
        text: "Pelanggan lebih mudah memilih paket: sesi 1 jam, 2 jam, setengah hari (pagi/siang/malam), dan full day. Paket panjang biasanya diberi harga per jam yang lebih murah untuk mendorong durasi lebih lama. Urutkan paket secara logis, misalnya dari durasi pendek ke panjang, supaya pelanggan tidak bingung.",
      },
      { type: "h2", text: "Bedakan jam sibuk dan jam sepi" },
      {
        type: "p",
        text: "Harga yang sama sepanjang hari membuat jam ramai cepat penuh sementara jam sepi kosong. Harga lebih tinggi di jam sibuk dan lebih rendah di jam sepi membantu meratakan okupansi.",
      },
      { type: "h2", text: "Mengatur paket & harga di Bookinaja" },
      {
        type: "p",
        text: "Di Bookinaja, setiap unit bisa punya banyak paket dengan durasi dan harga berbeda, paket bisa dibatasi pada jam tertentu (misalnya hanya pagi), urutannya bisa diatur sesuai keinginan, dan paket Pro mendukung harga fleksibel untuk jam sibuk maupun happy hour.",
        link: { href: "/aplikasi-booking-studio", label: "Lihat contoh paket di aplikasi booking studio." },
      },
    ],
    faqs: [
      {
        q: "Apakah paket sesi pagi bisa dibatasi hanya di jam pagi?",
        a: "Bisa. Di Bookinaja, paket bisa dikunci ke jam tertentu sehingga hanya bisa dipilih pada rentang waktu itu.",
      },
      {
        q: "Bisa mengatur urutan paket yang tampil ke pelanggan?",
        a: "Bisa. Urutan paket diatur dengan drag & drop dari web maupun aplikasi Android.",
      },
    ],
    ctaHref: "/aplikasi-booking-studio",
    ctaLabel: "Lihat aplikasi booking studio",
  },
  {
    slug: "sistem-reservasi-salon-barbershop",
    title: "Sistem Reservasi Salon & Barbershop: Antrian Rapi tanpa Chat",
    description:
      "Cara menjalankan sistem reservasi salon dan barbershop: booking online per kursi, DP, pengingat WhatsApp, dan menggabungkan walk-in dengan reservasi.",
    keywords: [
      "sistem reservasi salon",
      "booking barbershop online",
      "antrian barbershop",
      "aplikasi reservasi salon",
      "booking potong rambut online",
    ],
    datePublished: "2026-11-14",
    readingMinutes: 5,
    excerpt:
      "Barbershop dan salon sering kewalahan di akhir pekan. Reservasi online per kursi membuat antrian lebih adil dan pendapatan lebih terprediksi.",
    body: [
      {
        type: "p",
        text: "Salon dan barbershop biasanya melayani dua jenis pelanggan: yang reservasi dan yang datang langsung (walk-in). Tanpa sistem, keduanya sering bertabrakan dan pelanggan menunggu tanpa kepastian.",
      },
      { type: "h2", text: "Prinsip sistem reservasi yang baik" },
      {
        type: "ul",
        items: [
          "Jadwal per kursi atau per kapster, bukan satu antrian besar.",
          "Durasi layanan jelas (potong 30 menit, coloring 2 jam) agar slot dihitung otomatis.",
          "DP untuk layanan panjang supaya tidak ada yang batal mendadak.",
          "Pengingat WhatsApp menjelang jadwal.",
          "Walk-in tetap bisa dicatat di slot yang masih kosong.",
        ],
      },
      { type: "h2", text: "Menggabungkan reservasi dan kasir" },
      {
        type: "p",
        text: "Setelah layanan selesai, pelunasan dan penjualan produk (pomade, shampoo, skincare) idealnya tercatat di nota yang sama, sehingga laporan harian mencerminkan pendapatan layanan dan produk sekaligus.",
      },
      {
        type: "p",
        text: "Bookinaja mendukung semua itu dalam mode Booking + Kasir: jadwal per kursi, DP online, pengingat WhatsApp, kasir, data pelanggan, serta kartu stempel untuk pelanggan langganan.",
      },
    ],
    faqs: [
      {
        q: "Bagaimana dengan pelanggan yang datang langsung?",
        a: "Walk-in tetap bisa dicatat oleh admin di slot yang masih kosong, jadi jadwal tetap satu.",
      },
      {
        q: "Bisa memberi hadiah untuk pelanggan langganan?",
        a: "Bisa. Kartu stempel digital (paket Pro) memberi hadiah otomatis setelah jumlah kunjungan tertentu.",
      },
    ],
    ctaHref: "/aplikasi-booking-salon",
    ctaLabel: "Lihat aplikasi booking salon",
  },
  {
    slug: "majoo-vs-bookinaja",
    title: "Majoo vs Bookinaja: Mana yang Cocok untuk Bisnismu? (2026)",
    description:
      "Perbandingan Majoo dan Bookinaja: harga, fitur kasir, booking online, DP, dan jenis bisnis yang paling cocok. Panduan jujur untuk memilih aplikasi.",
    keywords: [
      "majoo vs bookinaja",
      "alternatif majoo",
      "harga majoo",
      "aplikasi kasir selain majoo",
      "majoo untuk booking",
    ],
    datePublished: "2026-12-08",
    readingMinutes: 6,
    excerpt:
      "Majoo kuat untuk kasir F&B dan retail multi-outlet. Bookinaja dibuat untuk bisnis yang hidup dari jadwal: booking, DP, dan kasir di satu aplikasi.",
    body: [
      {
        type: "p",
        text: "Majoo adalah salah satu aplikasi kasir (POS) paling dikenal di Indonesia. Bookinaja adalah aplikasi booking dan kasir untuk bisnis berbasis jadwal seperti studio, rental, lapangan, salon, dan cafe. Keduanya bagus, tetapi untuk kebutuhan yang berbeda. Artikel ini membantu kamu memilih dengan jujur.",
      },
      { type: "h2", text: "Ringkasan singkat" },
      {
        type: "ul",
        items: [
          "Pilih Majoo jika bisnismu murni kasir F&B atau retail dengan banyak outlet dan butuh ekosistem lengkap (payroll, akuntansi, marketplace).",
          "Pilih Bookinaja jika bisnismu menjual waktu atau slot: pelanggan perlu booking jadwal, bayar DP, lalu kamu juga butuh kasir untuk penjualan di tempat.",
          "Jika kamu cafe kecil yang hanya butuh kasir, keduanya bisa; bandingkan harga dan kemudahan pakai.",
        ],
      },
      { type: "h2", text: "Perbandingan harga" },
      {
        type: "p",
        text: "Per Desember 2026, paket Majoo dimulai dari sekitar Rp249.000 per outlet per bulan (Starter), naik ke Advance dan Prime untuk fitur yang lebih lengkap, belum termasuk PPN, dan beberapa fitur tersedia sebagai add-on terpisah. Harga bisa berubah, jadi selalu cek halaman harga resmi Majoo.",
      },
      {
        type: "p",
        text: "Bookinaja dimulai dari Rp99.999 per bulan (Starter) dan Rp299.999 per bulan (Pro), dengan harga tahunan yang lebih hemat (Pro Rp2.999.999 per tahun). Semua fitur Pro bisa dicoba gratis 30 hari tanpa kartu kredit.",
      },
      { type: "h2", text: "Booking online & DP" },
      {
        type: "p",
        text: "Inilah perbedaan terbesar. Majoo berfokus pada transaksi kasir. Bookinaja dibangun dari jadwal: setiap unit (ruang studio, lapangan, konsol PS, kursi salon) punya kalender sendiri, pelanggan memesan lewat link booking, membayar DP, dan slot langsung terkunci sehingga tidak ada dobel booking.",
      },
      {
        type: "ul",
        items: [
          "Link booking untuk bio Instagram dan WhatsApp",
          "DP otomatis dan pelunasan di kasir",
          "Paket durasi (1 jam, 2 jam, setengah hari) dan harga jam sibuk",
          "Pengingat WhatsApp untuk mengurangi no-show",
        ],
      },
      { type: "h2", text: "Kasir, stok, dan laporan" },
      {
        type: "p",
        text: "Untuk kasir harian, keduanya menyediakan pencatatan penjualan, metode bayar termasuk QRIS, laporan penjualan, dan tutup shift. Bookinaja Pro menambahkan stok dan resep (bahan terpotong otomatis), akun staf dengan hak akses, serta loyalti kartu stempel. Majoo unggul untuk kebutuhan operasional skala besar seperti multi-outlet kompleks dan modul HR.",
      },
      { type: "h2", text: "Jenis bisnis yang paling cocok" },
      {
        type: "ul",
        items: [
          "Studio foto, rental kamera, rental PS, lapangan futsal/badminton, ruang meeting: Bookinaja",
          "Salon, barbershop, dan klinik dengan reservasi: Bookinaja",
          "Cafe dengan reservasi meja atau ruang acara: Bookinaja",
          "Restoran atau retail multi-cabang yang hanya butuh kasir dan ekosistem ERP: Majoo",
        ],
      },
      { type: "h2", text: "Kesimpulan" },
      {
        type: "p",
        text: "Tidak ada aplikasi yang terbaik untuk semua bisnis. Kalau pendapatanmu bergantung pada jadwal dan kamu lelah membalas chat booking satu per satu, Bookinaja dirancang untuk itu, dengan harga yang lebih ringan untuk UMKM. Coba gratis 30 hari dan bandingkan sendiri alurnya.",
      },
    ],
    faqs: [
      {
        q: "Apakah Bookinaja lebih murah dari Majoo?",
        a: "Untuk paket awal, ya. Bookinaja mulai Rp99.999 per bulan, sedangkan Majoo mulai sekitar Rp249.000 per outlet per bulan (per Desember 2026, belum PPN). Bandingkan juga fitur yang kamu butuhkan, bukan hanya harga.",
      },
      {
        q: "Bisakah pindah dari Majoo ke Bookinaja?",
        a: "Bisa. Data produk dan pelanggan bisa disiapkan ulang saat setup, dan tim Bookinaja membantu proses awal lewat WhatsApp.",
      },
      {
        q: "Apakah Bookinaja punya aplikasi Android?",
        a: "Ya. Bookinaja bisa dipakai lewat web dan aplikasi Android untuk owner dan staf.",
      },
    ],
    ctaHref: "/aplikasi-booking",
    ctaLabel: "Lihat fitur booking Bookinaja",
  },
  {
    slug: "aplikasi-kasir-terbaik-umkm",
    title: "10 Aplikasi Kasir Terbaik di Indonesia 2026: Harga & Kelebihan",
    description: "Perbandingan 10 aplikasi kasir di Indonesia 2026: Majoo, Moka, Pawoon, Olsera, Qasir, Kasir Pintar, iREAP, Loyverse, ESB, dan Bookinaja, lengkap dengan harga resmi.",
    keywords: ["aplikasi kasir terbaik", "10 aplikasi kasir terbaik", "aplikasi kasir terbaik 2026", "aplikasi kasir umkm terbaik", "perbandingan aplikasi kasir"],
    datePublished: "2026-12-08",
    dateModified: "2026-12-19",
    readingMinutes: 8,
    excerpt: "Sepuluh aplikasi kasir, harga dari situs resminya, dan jenis usaha yang paling cocok untuk masing-masing.",
    body: [
      { type: "p", text: "Aplikasi kasir terbaik adalah yang cocok dengan cara usahamu berjalan, bukan yang paling terkenal. Daftar ini disusun tim Bookinaja, dan Bookinaja ikut di dalamnya. Karena itu urutannya bukan peringkat, dan harga diambil dari situs resmi tiap aplikasi pada 19 Desember 2026." },
      { type: "h2", text: "Ringkasan harga 10 aplikasi kasir" },
      { type: "table", head: ["Aplikasi", "Harga mulai", "Versi gratis", "Cocok untuk"], rows: [["Majoo", "Rp249.000 per outlet/bulan", "Tidak tercantum", "F&B dan retail yang butuh modul lengkap"], ["Moka POS", "Rp299.000 per outlet/bulan", "Uji coba 14 hari", "Cafe dan restoran"], ["Pawoon", "Rp299.000 per outlet/bulan (Pro)", "Ada, 7 transaksi per hari", "Usaha yang baru mulai mencatat"], ["Olsera", "Rp1.288.000 per tahun (harga promo)", "Uji coba 14 hari", "Toko dan F&B"], ["Qasir", "Rp699.000 per tahun", "Uji coba 7 hari", "Warung dan toko kecil"], ["Kasir Pintar", "Rp666.000 per tahun", "Ada, hingga 1.000 barang", "Toko dengan satu kasir"], ["iREAP POS Pro", "Rp99.000 per bulan", "Uji coba 14 hari", "Retail dan distributor"], ["Loyverse", "Gratis, fitur tambahan berbayar", "Ada", "Usaha kecil yang butuh fitur dasar"], ["ESB POS", "Rp0 dengan syarat, Advanced Rp499.000/bulan", "Ada, dengan syarat", "Restoran"], ["Bookinaja", "Rp99.999 per bulan", "Uji coba 30 hari", "Usaha yang menerima booking"]] },
      { type: "h2", text: "1. Majoo" },
      { type: "p", text: "Majoo menyediakan kasir, pencatatan keuangan, dan pengelolaan karyawan dalam paket bertingkat: Rp249.000, Rp499.000, dan Rp999.000 per outlet per bulan. Paket tertinggi mencakup penggajian. Cocok kalau kamu ingin banyak modul dari satu penyedia dan siap membayar per outlet." },
      { type: "h2", text: "2. Moka POS" },
      { type: "p", text: "Moka punya tiga paket: Basic Rp299.000, Pro Rp499.000, dan Enterprise Rp799.000 per outlet per bulan. Ada uji coba gratis 14 hari. Cocok untuk cafe dan restoran yang mencari sistem kasir yang sudah lama dipakai banyak usaha.", link: {"href": "/blog/alternatif-moka-pos", "label": "Baca alternatif Moka POS."} },
      { type: "h2", text: "3. Pawoon" },
      { type: "p", text: "Pawoon punya versi gratis untuk satu outlet dengan batas 7 transaksi per hari dan laporan standar. Paket Pro tercantum Rp299.000 per outlet per bulan dengan transaksi tanpa batas. Versi gratisnya cukup untuk mencoba, tetapi cepat penuh kalau usahamu mulai ramai." },
      { type: "h2", text: "4. Olsera" },
      { type: "p", text: "Olsera dibayar tahunan. Harga promonya Rp1.288.000 untuk Basic, Rp1.988.000 untuk Premium, dan Rp2.688.000 untuk Pro. Paket Basic berjalan di Android dan Windows. Perhatikan bahwa harga normalnya lebih tinggi, jadi tanyakan harga perpanjangan sebelum membeli." },
      { type: "h2", text: "5. Qasir" },
      { type: "p", text: "Qasir sekarang menawarkan uji coba 7 hari, lalu paket Pro Rp699.000 dan Pro Plus Rp1.199.000 per tahun sebelum pajak. Jumlah akun staf tidak dibatasi. Cocok untuk warung dan toko kecil yang ingin biaya tahunan ringan." },
      { type: "h2", text: "6. Kasir Pintar" },
      { type: "p", text: "Versi gratisnya menampung hingga 1.000 barang untuk satu pengguna, dengan 3 laporan standar dan tanda air di struk. Paket Pro tercantum Rp666.000 per tahun dan menyertakan 5 akun staf. Versi desktop dan iOS dijual dalam paket terpisah." },
      { type: "h2", text: "7. iREAP POS Pro" },
      { type: "p", text: "iREAP memakai harga per perangkat: Rp99.000 per bulan atau Rp500.000 per tahun. Ada aplikasi untuk kasir dan untuk salesman, jadi menarik bagi retail atau distributor yang punya tenaga penjual di lapangan." },
      { type: "h2", text: "8. Loyverse" },
      { type: "p", text: "Kasir, stok dasar, dan program loyalti Loyverse gratis, dengan riwayat laporan 31 hari. Fitur lanjutan dibayar terpisah dalam dolar, misalnya manajemen karyawan 5 dolar AS per karyawan per bulan. Hitung dulu totalnya kalau kamu butuh beberapa tambahan sekaligus." },
      { type: "h2", text: "9. ESB POS" },
      { type: "p", text: "ESB berfokus pada usaha kuliner. Paket Basic tercantum mulai Rp0 dengan syarat tertentu untuk restoran yang belum punya cabang, dan paket Advanced mulai Rp499.000 per bulan untuk restoran multi-cabang." },
      { type: "h2", text: "10. Bookinaja" },
      { type: "p", text: "Bookinaja menggabungkan booking online, DP, dan kasir. Pelanggan memilih jadwal lewat link, membayar DP, lalu pelunasan dan penjualan tambahan masuk ke catatan yang sama. Starter Rp99.999 per bulan untuk satu akun owner, Pro Rp299.999 per bulan dengan akun staf dan stok. Kalau usahamu tidak menerima booking dan punya banyak outlet, aplikasi lain di daftar ini bisa lebih pas.", link: {"href": "/booking-kasir", "label": "Lihat cara kerja booking dan kasir Bookinaja."} },
      { type: "h2", text: "Cara memilih sesuai usahamu" },
      { type: "ul", items: ["Baru mulai dan transaksi masih sedikit: coba versi gratis Kasir Pintar, Loyverse, atau Pawoon.", "Warung atau toko kecil dengan anggaran tahunan: bandingkan Qasir, Kasir Pintar, dan iREAP.", "Cafe atau restoran: bandingkan Moka, Majoo, Olsera, dan ESB.", "Studio, lapangan, salon, rental PS, atau usaha lain yang menjual jadwal: coba Bookinaja.", "Punya beberapa outlet: kalikan harga per outlet dulu, karena totalnya bisa jauh berbeda."] },
      { type: "h2", text: "Cek ini sebelum membayar" },
      { type: "ul", items: ["Harga perpanjangan setelah masa promo selesai.", "Apakah harga dihitung per outlet, per perangkat, atau per akun.", "Batas produk, transaksi, dan akun staf.", "Printer dan perangkat yang didukung.", "Cara mengambil datamu kalau nanti pindah aplikasi."] },
    ],
    faqs: [
      { q: "Apa aplikasi kasir terbaik yang gratis?", a: "Kasir Pintar, Loyverse, dan Pawoon mencantumkan versi gratis per Desember 2026. Batasannya berbeda: Pawoon 7 transaksi per hari, Kasir Pintar hingga 1.000 barang untuk satu pengguna, dan Loyverse menyimpan laporan 31 hari." },
      { q: "Berapa harga aplikasi kasir per bulan?", a: "Di daftar ini, paket berbayar berkisar dari sekitar Rp42.000 per bulan jika dibayar tahunan sampai Rp999.000 per outlet per bulan, tergantung fitur." },
      { q: "Aplikasi kasir mana yang cocok untuk usaha dengan booking?", a: "Bookinaja dibuat untuk usaha yang menjual jadwal, seperti studio, lapangan, salon, dan rental PS. Booking, DP, dan kasir tercatat di satu tempat." },
    ],
    ctaHref: "/aplikasi-kasir",
    ctaLabel: "Lihat aplikasi kasir Bookinaja",
  },
  {
    slug: "alternatif-moka-pos",
    title: "Alternatif Moka POS yang Lebih Hemat untuk UMKM",
    description:
      "Mencari alternatif Moka POS? Bandingkan harga dan fitur, terutama jika bisnismu juga butuh booking online dan DP selain kasir.",
    keywords: [
      "alternatif moka pos",
      "moka pos vs bookinaja",
      "harga moka pos",
      "aplikasi kasir murah",
    ],
    datePublished: "2026-12-08",
    readingMinutes: 5,
    excerpt:
      "Moka POS solid untuk kasir, tapi bukan untuk semua bisnis. Ini alternatif yang lebih hemat, terutama untuk bisnis yang menerima booking.",
    body: [
      {
        type: "p",
        text: "Moka POS adalah aplikasi kasir yang mapan dan banyak dipakai cafe dan restoran. Paket Basic-nya sekitar Rp299.000 per outlet per bulan (per Desember 2026). Untuk UMKM yang baru berkembang, biaya ini cukup terasa, apalagi bila fitur yang dibutuhkan justru booking jadwal.",
      },
      { type: "h2", text: "Kapan perlu mencari alternatif?" },
      {
        type: "ul",
        items: [
          "Biaya bulanan terasa berat untuk satu outlet kecil.",
          "Pelanggan sering booking lewat chat dan kamu masih mencatat jadwal manual.",
          "Kamu butuh DP sebelum pelanggan datang untuk mengurangi no-show.",
          "Kamu ingin satu aplikasi untuk jadwal, kasir, dan laporan.",
        ],
      },
      { type: "h2", text: "Bookinaja sebagai alternatif" },
      {
        type: "p",
        text: "Bookinaja menggabungkan booking online dan kasir. Pelanggan memilih jadwal dan membayar DP lewat link booking, slot terkunci otomatis, lalu pelunasan dan penjualan tambahan dicatat di kasir. Paket Pro mencakup stok dan resep, akun staf, loyalti, dan harga jam sibuk, mulai Rp299.999 per bulan atau Rp2.999.999 per tahun.",
      },
      { type: "h2", text: "Kapan tetap pakai Moka?" },
      {
        type: "p",
        text: "Jika bisnismu restoran dengan banyak outlet, tidak menerima booking, dan sudah nyaman dengan ekosistem Moka, tidak ada alasan kuat untuk pindah. Alternatif masuk akal ketika kebutuhanmu berbeda, bukan sekadar karena lebih murah.",
      },
    ],
    faqs: [
      {
        q: "Apakah Bookinaja bisa dipakai cafe tanpa booking?",
        a: "Bisa. Pilih mode Kasir saja saat daftar; fitur booking bisa dinyalakan kapan saja nanti.",
      },
      {
        q: "Apakah ada biaya per outlet?",
        a: "Harga Bookinaja dihitung per akun bisnis. Hubungi tim untuk kebutuhan banyak cabang.",
      },
    ],
    ctaHref: "/aplikasi-kasir-cafe",
    ctaLabel: "Lihat aplikasi kasir cafe",
  },
  {
    slug: "aplikasi-booking-lapangan-futsal-badminton",
    title: "Aplikasi Booking Lapangan Futsal & Badminton: Fitur Wajib & Cara Mulai",
    description:
      "Panduan memilih aplikasi booking lapangan futsal, badminton, dan mini soccer: jadwal per lapangan, DP online, anti dobel booking, dan laporan okupansi.",
    keywords: [
      "aplikasi booking lapangan futsal",
      "aplikasi booking badminton",
      "sistem booking lapangan online",
      "booking lapangan mini soccer",
      "aplikasi sewa lapangan",
    ],
    datePublished: "2026-12-08",
    readingMinutes: 5,
    excerpt:
      "Masih terima booking lapangan lewat chat dan buku tulis? Ini fitur yang wajib ada di aplikasi booking lapangan dan cara memulainya.",
    body: [
      {
        type: "p",
        text: "Sebagian besar pengelola lapangan futsal dan badminton masih menerima booking lewat WhatsApp dan mencatatnya di buku. Hasilnya: jadwal bentrok, tim tidak datang padahal slot sudah ditahan, dan pemilik sulit tahu jam mana yang paling menguntungkan.",
      },
      { type: "h2", text: "Fitur wajib aplikasi booking lapangan" },
      {
        type: "ul",
        items: [
          "Jadwal per lapangan dan per jam yang bisa dilihat pelanggan.",
          "Booking mandiri lewat link, tanpa harus chat admin.",
          "DP online; slot terkunci begitu DP dibayar.",
          "Harga berbeda untuk jam sibuk (malam dan akhir pekan) dan jam sepi.",
          "Laporan okupansi dan pendapatan per lapangan.",
          "Kasir untuk minuman, sewa sepatu, atau raket di lokasi.",
        ],
      },
      { type: "h2", text: "Cara mulai dalam satu hari" },
      {
        type: "ul",
        items: [
          "Daftarkan setiap lapangan sebagai unit dengan jam operasionalnya.",
          "Buat paket durasi (1 jam, 2 jam) dan harga jam sibuk.",
          "Atur besaran DP, misalnya 50%.",
          "Pasang link booking di bio Instagram, Google Maps, dan status WhatsApp.",
          "Arahkan pelanggan lama: mulai sekarang booking lewat link.",
        ],
      },
      { type: "h2", text: "Kenapa DP penting untuk lapangan" },
      {
        type: "p",
        text: "Tim yang batal mendadak di jam ramai adalah kerugian langsung. DP membuat booking lebih serius dan slot yang terisi lebih pasti. Dengan pembayaran online, pemilik tidak perlu lagi menagih satu per satu.",
      },
      {
        type: "p",
        text: "Bookinaja menyediakan semua fitur di atas dalam satu aplikasi: jadwal per lapangan, booking dan DP online, harga jam sibuk, kasir, serta laporan. Bisa dicoba gratis 30 hari.",
      },
    ],
    faqs: [
      {
        q: "Apakah pelanggan perlu install aplikasi?",
        a: "Tidak. Pelanggan cukup membuka link booking di browser HP.",
      },
      {
        q: "Bisa untuk banyak lapangan sekaligus?",
        a: "Bisa. Setiap lapangan punya jadwal sendiri, dan paket Pro mendukung unit tanpa batas.",
      },
    ],
    ctaHref: "/aplikasi-booking-lapangan",
    ctaLabel: "Lihat aplikasi booking lapangan",
  },
  {
    slug: "aplikasi-rental-ps-playstation",
    title: "Aplikasi Billing Rental PS: Waktu Main, Booking & Kasir Jadi Satu",
    description:
      "Cara mengelola rental PlayStation dengan aplikasi: booking per konsol, sesi main per jam, DP online, kasir snack, dan laporan pendapatan per unit.",
    keywords: [
      "aplikasi billing rental ps",
      "aplikasi rental ps",
      "aplikasi kasir rental ps",
      "aplikasi rental playstation",
      "billing rental ps",
      "booking rental ps online",
      "sistem rental ps",
    ],
    datePublished: "2026-12-08",
    dateModified: "2026-12-19",
    readingMinutes: 5,
    excerpt:
      "Rental PS ramai di malam dan akhir pekan, tapi sering kacau soal jadwal dan pembayaran. Ini cara merapikannya dengan satu aplikasi.",
    body: [
      {
        type: "p",
        text: "Rental PlayStation punya pola yang khas: ramai di malam hari dan akhir pekan, pelanggan suka booking konsol tertentu, ada yang main per jam, ada yang paket, dan di saat yang sama ada penjualan snack dan minuman. Tanpa sistem, pemilik sulit tahu berapa pendapatan tiap konsol.",
      },
      { type: "h2", text: "Masalah umum rental PS" },
      {
        type: "ul",
        items: [
          "Konsol favorit dibooking dobel di jam yang sama.",
          "Pelanggan booking lewat chat lalu tidak datang.",
          "Perpanjangan waktu main tidak tercatat rapi.",
          "Penjualan snack terpisah dari pendapatan sewa.",
        ],
      },
      { type: "h2", text: "Fitur yang dibutuhkan" },
      {
        type: "ul",
        items: [
          "Setiap konsol atau ruang (reguler, VIP) sebagai unit dengan jadwal sendiri.",
          "Paket main per jam dan paket malam atau akhir pekan.",
          "Booking online dengan DP untuk jam ramai.",
          "Walk-in tetap bisa dicatat di slot kosong.",
          "Kasir untuk snack dan minuman di nota yang sama.",
          "Laporan pendapatan per konsol dan jam paling ramai.",
        ],
      },
      { type: "h2", text: "Pakai Bookinaja untuk rental PS" },
      {
        type: "p",
        text: "Bookinaja sudah dipakai bisnis rental PS untuk menerima booking online per konsol, DP, kasir snack, dan laporan harian. Pelanggan memesan lewat link di Instagram atau WhatsApp, dan pemilik memantau semuanya dari HP lewat aplikasi Android.",
      },
    ],
    faqs: [
      {
        q: "Bisa membedakan harga konsol PS4, PS5, atau ruang VIP?",
        a: "Bisa. Setiap unit punya paket dan harga sendiri, termasuk harga jam sibuk di paket Pro.",
      },
      {
        q: "Bagaimana dengan pelanggan yang datang langsung?",
        a: "Admin tetap bisa mencatat walk-in di konsol yang sedang kosong, jadi jadwal tetap satu.",
      },
    ],
    ctaHref: "/booking-gaming",
    ctaLabel: "Lihat aplikasi rental PS",
  },
  {
    slug: "aplikasi-kasir-gratis-vs-berbayar",
    title: "Aplikasi Kasir Gratis vs Berbayar: Mana yang Layak untuk UMKM?",
    description:
      "Kelebihan dan batasan aplikasi kasir gratis dibanding berbayar, biaya tersembunyi yang perlu diwaspadai, dan kapan sebaiknya mulai berlangganan.",
    keywords: [
      "aplikasi kasir gratis",
      "aplikasi kasir gratis vs berbayar",
      "aplikasi kasir umkm gratis",
      "aplikasi pos gratis",
    ],
    datePublished: "2026-12-09",
    dateModified: "2026-12-19",
    readingMinutes: 5,
    excerpt:
      "Versi gratis menarik untuk mulai, tapi tidak selalu paling hemat. Ini cara menilai kapan gratis cukup dan kapan perlu berbayar.",
    body: [
      {
        type: "p",
        text: "Banyak aplikasi kasir menawarkan versi gratis. Untuk usaha yang baru mulai mencatat penjualan, ini pilihan yang masuk akal. Tetapi seiring bisnis tumbuh, batasan versi gratis sering justru membuat operasional lebih lambat.",
      },
      { type: "h2", text: "Aplikasi kasir yang punya versi gratis" },
      { type: "table", head: ["Aplikasi", "Batas versi gratis"], rows: [["Pawoon", "7 transaksi per hari, satu outlet, laporan standar"], ["Kasir Pintar", "Hingga 1.000 barang, satu pengguna, struk dengan tanda air"], ["Loyverse", "Riwayat laporan 31 hari, fitur tambahan berbayar"]] },
      { type: "p", text: "Batas di atas diambil dari situs resmi masing-masing pada 19 Desember 2026.", link: {"href": "/blog/aplikasi-kasir-terbaik-umkm", "label": "Lihat perbandingan 10 aplikasi kasir."} },
      { type: "h2", text: "Kapan versi gratis sudah cukup" },
      {
        type: "ul",
        items: [
          "Transaksi harian masih sedikit dan dikelola sendiri.",
          "Tidak perlu akun staf dengan hak akses berbeda.",
          "Belum butuh stok bahan baku, resep, atau laporan mendalam.",
          "Tidak menerima booking atau DP dari pelanggan.",
        ],
      },
      { type: "h2", text: "Batasan yang biasanya muncul" },
      {
        type: "ul",
        items: [
          "Batas jumlah produk, transaksi, atau perangkat.",
          "Laporan terbatas, misalnya hanya ringkasan harian.",
          "Tanpa akun staf, sehingga semua orang memakai akun owner.",
          "Fitur penting dijual terpisah sebagai add-on.",
        ],
      },
      { type: "h2", text: "Hitung biaya sebenarnya" },
      {
        type: "p",
        text: "Biaya aplikasi bukan hanya harga langganan. Hitung juga waktu yang habis untuk mencatat manual, selisih kas karena tidak ada tutup shift, dan pendapatan yang hilang karena no-show tanpa DP. Sering kali, aplikasi berbayar seharga satu atau dua transaksi per hari sudah menutup kerugian itu.",
      },
      { type: "h2", text: "Jalan tengah: coba berbayar secara gratis" },
      {
        type: "p",
        text: "Alternatifnya, pakai masa trial aplikasi berbayar dengan alur harian yang sesungguhnya. Bookinaja memberi 30 hari gratis dengan semua fitur Pro tanpa kartu kredit, lalu mulai Rp99.999 per bulan bila ingin lanjut.",
      },
    ],
    faqs: [
      {
        q: "Apakah data hilang jika trial selesai dan belum berlangganan?",
        a: "Di Bookinaja tidak. Data tetap tersimpan dan booking yang berjalan tetap bisa diselesaikan; fitur otomatis nonaktif sampai memilih paket.",
      },
    ],
    ctaHref: "/pricing",
    ctaLabel: "Lihat harga Bookinaja",
  },
  {
    slug: "aplikasi-booking-online-gratis",
    title: "Aplikasi Booking Online untuk Usaha: Gratis, Murah, atau Bikin Sendiri?",
    description:
      "Perbandingan pilihan sistem booking online untuk usaha: Google Form, bikin website sendiri, atau aplikasi booking khusus dengan DP dan anti dobel booking.",
    keywords: [
      "aplikasi booking online gratis",
      "sistem booking online",
      "membuat booking online",
      "aplikasi reservasi online",
      "booking online untuk usaha",
    ],
    datePublished: "2026-12-09",
    readingMinutes: 6,
    excerpt:
      "Google Form gratis, website custom mahal, aplikasi booking di tengah. Ini untung rugi masing-masing pilihan.",
    body: [
      {
        type: "p",
        text: "Saat chat booking mulai kewalahan, pemilik usaha biasanya punya tiga pilihan: memakai formulir gratis, membuat website booking sendiri, atau berlangganan aplikasi booking. Masing-masing punya untung rugi.",
      },
      { type: "h2", text: "1. Google Form atau formulir gratis" },
      {
        type: "p",
        text: "Gratis dan cepat dibuat, tetapi formulir tidak tahu jadwal mana yang sudah terisi. Dua pelanggan bisa memilih jam yang sama, dan admin tetap harus mengonfirmasi satu per satu. Tidak ada DP otomatis.",
      },
      { type: "h2", text: "2. Bikin website booking sendiri" },
      {
        type: "p",
        text: "Bisa disesuaikan sepenuhnya, tetapi biaya pembuatan dan perawatannya besar: server, keamanan pembayaran, perbaikan bug, dan update. Cocok untuk bisnis besar dengan tim IT.",
      },
      { type: "h2", text: "3. Aplikasi booking khusus" },
      {
        type: "p",
        text: "Pilihan paling praktis untuk UMKM: jadwal real-time, slot terkunci otomatis setelah DP, pengingat WhatsApp, dan laporan. Biayanya berlangganan bulanan tanpa perlu tim IT.",
      },
      { type: "h2", text: "Fitur yang perlu dicek" },
      {
        type: "ul",
        items: [
          "Kalender per unit (ruang, lapangan, kursi, alat).",
          "DP online dan slot terkunci otomatis.",
          "Link booking yang bisa dipasang di Instagram dan WhatsApp.",
          "Admin tetap bisa mencatat walk-in.",
          "Kasir untuk pelunasan dan penjualan tambahan.",
        ],
      },
      {
        type: "p",
        text: "Bookinaja menyediakan semuanya dalam satu aplikasi dan bisa dicoba gratis 30 hari. Halaman booking bisnismu langsung jadi tanpa perlu membuat website.",
      },
    ],
    faqs: [
      {
        q: "Apakah ada aplikasi booking yang benar-benar gratis selamanya?",
        a: "Ada beberapa, umumnya dengan batasan fitur seperti tanpa DP otomatis. Bookinaja menyediakan trial 30 hari gratis dengan semua fitur, lalu berbayar mulai Rp99.999 per bulan.",
      },
      {
        q: "Apakah saya perlu punya website?",
        a: "Tidak. Bookinaja otomatis membuatkan halaman bisnis dan link booking yang bisa dibagikan.",
      },
    ],
    ctaHref: "/aplikasi-booking",
    ctaLabel: "Lihat aplikasi booking",
  },
  {
    slug: "aplikasi-rental-kamera",
    title: "Aplikasi Rental Kamera: Atur Jadwal Sewa, DP & Jaminan Tanpa Ribet",
    description:
      "Cara mengelola bisnis rental kamera dan lensa dengan aplikasi: jadwal sewa per unit, DP online, paket harian, dan laporan unit paling laku.",
    keywords: [
      "aplikasi rental kamera",
      "sistem rental kamera",
      "booking rental kamera online",
      "software rental alat",
    ],
    datePublished: "2026-12-09",
    readingMinutes: 5,
    excerpt:
      "Kamera yang sama disewa dua orang di tanggal yang sama? Ini cara mencegahnya dan merapikan bisnis rental kamera.",
    body: [
      {
        type: "p",
        text: "Bisnis rental kamera dan lensa bergantung pada satu hal: unit yang tepat tersedia di tanggal yang tepat. Tanpa sistem, risiko dobel sewa, unit telat kembali, dan DP yang tidak tercatat sangat tinggi.",
      },
      { type: "h2", text: "Cara merapikan rental kamera" },
      {
        type: "ul",
        items: [
          "Daftarkan setiap kamera dan lensa sebagai unit dengan jadwal sendiri.",
          "Buat paket sewa: 12 jam, 1 hari, 3 hari, mingguan.",
          "Wajibkan DP saat booking supaya unit tidak ditahan tanpa kepastian.",
          "Catat pengambilan dan pengembalian di sistem, bukan di buku.",
          "Gunakan laporan untuk melihat unit paling laku dan yang jarang disewa.",
        ],
      },
      { type: "h2", text: "Booking mandiri lewat link" },
      {
        type: "p",
        text: "Pelanggan cukup membuka link, memilih unit dan tanggal yang masih kosong, lalu membayar DP. Begitu DP masuk, unit otomatis tidak bisa disewa orang lain di rentang tanggal itu.",
      },
      {
        type: "p",
        text: "Bookinaja mendukung alur ini untuk rental kamera, alat outdoor, sound system, hingga kostum, lengkap dengan kasir untuk pelunasan dan biaya tambahan.",
      },
    ],
    faqs: [
      {
        q: "Bisa sewa beberapa unit sekaligus dalam satu pesanan?",
        a: "Pelanggan dapat membuat booking untuk unit yang dibutuhkan, dan admin bisa menambah item di kasir saat pelunasan.",
      },
    ],
    ctaHref: "/aplikasi-booking-rental",
    ctaLabel: "Lihat aplikasi rental",
  },
  {
    slug: "sistem-booking-ruang-meeting",
    title: "Sistem Booking Ruang Meeting & Coworking: Jadwal Rapi, Tanpa Bentrok",
    description:
      "Panduan sistem booking ruang meeting, coworking, dan ruang acara: pemesanan per jam, DP, harga jam sibuk, dan laporan okupansi.",
    keywords: [
      "sistem booking ruang meeting",
      "aplikasi booking ruang meeting",
      "booking coworking space",
      "sewa ruang meeting per jam",
    ],
    datePublished: "2026-12-09",
    readingMinutes: 5,
    excerpt:
      "Ruang meeting yang laku adalah ruang yang mudah dipesan. Ini cara membuat pemesanannya mandiri dan bebas bentrok.",
    body: [
      {
        type: "p",
        text: "Coworking space, cafe dengan ruang meeting, dan penyedia ruang acara sering kehilangan pesanan karena calon penyewa harus menunggu konfirmasi admin. Sistem booking online membuat pemesanan bisa dilakukan kapan saja.",
      },
      { type: "h2", text: "Elemen sistem booking ruang yang baik" },
      {
        type: "ul",
        items: [
          "Setiap ruang punya kapasitas, fasilitas, dan jadwal sendiri.",
          "Pemesanan per jam atau paket setengah hari dan seharian.",
          "DP atau pembayaran penuh di muka untuk acara.",
          "Harga berbeda untuk jam kerja dan akhir pekan.",
          "Tambahan seperti snack atau proyektor dicatat di kasir.",
        ],
      },
      { type: "h2", text: "Pantau okupansi" },
      {
        type: "p",
        text: "Laporan okupansi menunjukkan ruang dan jam yang paling diminati. Dari situ kamu bisa menyesuaikan harga, membuat promo jam sepi, atau menambah ruang.",
      },
      {
        type: "p",
        text: "Bookinaja menangani semua itu dalam satu aplikasi: halaman booking, DP online, harga fleksibel, kasir, dan laporan.",
      },
    ],
    faqs: [
      {
        q: "Bisa menampilkan foto dan fasilitas tiap ruang?",
        a: "Bisa. Setiap unit punya deskripsi dan foto yang tampil di halaman booking.",
      },
    ],
    ctaHref: "/aplikasi-booking-ruang-meeting",
    ctaLabel: "Lihat aplikasi booking ruang meeting",
  },
  {
    slug: "aplikasi-kasir-barbershop",
    title: "Aplikasi Kasir Barbershop: Booking Kapster & Produk dalam Satu Nota",
    description:
      "Fitur aplikasi kasir barbershop yang dibutuhkan: reservasi per kapster, kasir layanan dan produk, data pelanggan, loyalti, dan laporan harian.",
    keywords: [
      "aplikasi kasir barbershop",
      "aplikasi barbershop",
      "booking barbershop online",
      "aplikasi salon dan barbershop",
    ],
    datePublished: "2026-12-09",
    readingMinutes: 5,
    excerpt:
      "Barbershop butuh lebih dari kasir biasa: jadwal per kapster, layanan berdurasi, dan pelanggan langganan. Ini fitur yang wajib ada.",
    body: [
      {
        type: "p",
        text: "Barbershop menjual dua hal sekaligus: waktu kapster dan produk. Aplikasi kasir biasa hanya mencatat produk, sehingga jadwal tetap diatur lewat chat dan antrian sering tidak jelas.",
      },
      { type: "h2", text: "Fitur yang wajib ada" },
      {
        type: "ul",
        items: [
          "Reservasi online per kapster atau per kursi.",
          "Durasi layanan otomatis (potong, cukur, creambath).",
          "Walk-in tetap bisa dicatat di slot kosong.",
          "Kasir untuk layanan dan produk seperti pomade di satu nota.",
          "Data pelanggan dan riwayat kunjungan.",
          "Kartu stempel digital untuk pelanggan langganan.",
        ],
      },
      { type: "h2", text: "Kenapa loyalti penting untuk barbershop" },
      {
        type: "p",
        text: "Pelanggan barbershop cenderung kembali setiap 3 sampai 5 minggu. Kartu stempel, misalnya potong ke-10 gratis, memberi alasan untuk tidak pindah ke tempat lain.",
      },
      {
        type: "p",
        text: "Bookinaja menggabungkan reservasi, kasir, data pelanggan, dan kartu stempel digital. Pelanggan bisa reservasi lewat link di Instagram, dan kasir mencatat layanan serta produk sekaligus.",
      },
    ],
    faqs: [
      {
        q: "Bisa dipakai lebih dari satu kapster?",
        a: "Bisa. Setiap kapster atau kursi punya jadwal sendiri, dan paket Pro mendukung akun staf dengan hak akses.",
      },
    ],
    ctaHref: "/aplikasi-booking-salon",
    ctaLabel: "Lihat aplikasi booking salon & barbershop",
  },
  {
    slug: "cara-promosi-bisnis-rental-di-instagram",
    title: "Cara Promosi Rental PS, Lapangan & Studio di Instagram yang Menghasilkan Booking",
    description:
      "Strategi promosi bisnis berbasis booking di Instagram: konten yang efektif, link booking di bio, promo jam sepi, dan cara mengukur hasilnya.",
    keywords: [
      "cara promosi rental ps",
      "promosi lapangan futsal di instagram",
      "cara promosi studio foto",
      "promosi bisnis rental",
    ],
    datePublished: "2026-12-09",
    readingMinutes: 6,
    excerpt:
      "Followers tidak membayar tagihan, booking yang membayar. Ini cara membuat Instagram bisnis rental benar-benar mendatangkan pesanan.",
    body: [
      {
        type: "p",
        text: "Banyak bisnis rental PS, lapangan, dan studio aktif di Instagram tetapi bingung kenapa followers tidak berubah jadi booking. Biasanya masalahnya ada di dua hal: konten tidak menjawab kebutuhan calon pelanggan, dan proses booking setelah tertarik terlalu ribet.",
      },
      { type: "h2", text: "1. Permudah langkah setelah tertarik" },
      {
        type: "p",
        text: "Pasang link booking langsung di bio, bukan nomor WhatsApp saja. Calon pelanggan yang tertarik jam 11 malam bisa langsung melihat jadwal kosong dan membayar DP tanpa menunggu admin membalas.",
      },
      { type: "h2", text: "2. Konten yang menjawab pertanyaan" },
      {
        type: "ul",
        items: [
          "Tur singkat tempat: konsol, ruang, lapangan, fasilitas.",
          "Harga dan paket yang jelas, termasuk jam sepi yang lebih murah.",
          "Jadwal kosong minggu ini lewat story.",
          "Momen pelanggan (dengan izin): tim futsal, sesi foto, turnamen kecil.",
        ],
      },
      { type: "h2", text: "3. Promo untuk mengisi jam sepi" },
      {
        type: "p",
        text: "Gunakan harga berbeda untuk jam sepi, lalu promosikan secara spesifik: \"Siang hari kerja lebih hemat\". Promo yang menyasar jam sepi menambah pendapatan tanpa mengganggu jam ramai.",
      },
      { type: "h2", text: "4. Ukur hasilnya" },
      {
        type: "p",
        text: "Lihat berapa booking yang masuk lewat link setiap minggu dan jam mana yang terisi setelah promo. Laporan booking membantu menilai konten mana yang benar-benar menghasilkan.",
      },
      {
        type: "p",
        text: "Dengan Bookinaja, link booking bisnismu siap dipasang di bio Instagram, lengkap dengan DP otomatis, harga jam sibuk, dan laporan booking.",
      },
    ],
    faqs: [
      {
        q: "Lebih baik link WhatsApp atau link booking di bio?",
        a: "Link booking, karena pelanggan bisa memesan dan membayar DP sendiri kapan saja. WhatsApp tetap bisa dicantumkan untuk pertanyaan.",
      },
    ],
    ctaHref: "/blog/cara-membuat-link-booking-online",
    ctaLabel: "Cara membuat link booking online",
  },  {
    slug: "aplikasi-booking-billiard",
    title: "Aplikasi Booking Billiard: Kelola Meja per Jam Tanpa Ribet",
    description:
      "Cara mengelola bisnis billiard dengan sistem booking per jam: cek meja kosong, timer otomatis, tambah durasi, pesan minuman, sampai tutup kasir.",
    keywords: [
      "aplikasi booking billiard",
      "aplikasi billing billiard",
      "sistem kasir billiard",
      "sewa meja billiard per jam",
    ],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt:
      "Meja billiard dihitung per jam, sering diperpanjang, dan pelanggan pesan minum di tengah main. Ini cara mengelolanya dalam satu sistem.",
    body: [
      {
        type: "p",
        text: "Bisnis billiard punya pola yang khas: tarif per jam, pelanggan sering menambah durasi, dan pesanan minuman masuk saat permainan berjalan. Kalau semuanya dicatat manual, kasir mudah salah hitung dan meja kosong tidak terlihat jelas.",
      },
      { type: "h2", text: "1. Lihat status semua meja sekaligus" },
      {
        type: "p",
        text: "Kasir perlu tahu meja mana yang sedang dipakai, sisa waktunya berapa, dan meja mana yang siap dipakai. Tampilan status meja dalam satu layar membuat pelanggan walk-in bisa langsung dilayani tanpa harus berkeliling mengecek.",
      },
      { type: "h2", text: "2. Timer dan tagihan berjalan otomatis" },
      {
        type: "p",
        text: "Saat sesi dimulai, waktu dan tagihan dihitung otomatis berdasarkan tarif. Tidak ada lagi menebak jam mulai dari catatan kertas, dan selisih hitung saat pelanggan membayar bisa dihindari.",
      },
      { type: "h2", text: "3. Tambah durasi dan pesanan dalam satu tagihan" },
      {
        type: "ul",
        items: [
          "Perpanjang sesi 30 menit atau 1 jam langsung dari meja yang sedang berjalan.",
          "Tambahkan minuman dan makanan ringan ke tagihan meja yang sama.",
          "Pelanggan membayar sekali di akhir: sewa meja + pesanan.",
        ],
      },
      { type: "h2", text: "4. Terima booking dari luar" },
      {
        type: "p",
        text: "Untuk malam akhir pekan yang ramai, pelanggan bisa memesan meja lebih dulu lewat link booking dan membayar DP. Meja terisi pasti, dan antrean di tempat berkurang.",
      },
      { type: "h2", text: "5. Harga jam ramai dan jam sepi" },
      {
        type: "p",
        text: "Tarif malam akhir pekan bisa dibuat lebih tinggi, sementara siang hari kerja lebih murah untuk menarik pengunjung. Aturan harga seperti ini sebaiknya otomatis, bukan diingat kasir.",
      },
      {
        type: "p",
        text: "Bookinaja menggabungkan booking per jam, timer sesi, tambah durasi, pesanan menu, dan kasir dalam satu aplikasi, cocok untuk billiard, rental PS, maupun karaoke.",
      },
    ],
    faqs: [
      {
        q: "Apakah bisa untuk billiard yang mayoritas pelanggannya walk-in?",
        a: "Bisa. Kasir cukup memulai sesi di meja yang kosong; booking online hanya pelengkap untuk jam ramai.",
      },
      {
        q: "Bagaimana kalau pelanggan pindah meja?",
        a: "Sesi bisa dicatat ulang di meja baru, dan tagihan tetap tercatat atas nama pelanggan yang sama.",
      },
    ],
    ctaHref: "/aplikasi-booking-rental",
    ctaLabel: "Lihat aplikasi booking rental",
  },
  {
    slug: "aplikasi-booking-karaoke",
    title: "Aplikasi Booking Karaoke Keluarga: Room, Durasi, dan Pesanan Menu",
    description:
      "Panduan mengelola karaoke keluarga dengan booking room online, DP, tambah jam, pesanan makanan dari room, dan laporan harian.",
    keywords: [
      "aplikasi booking karaoke",
      "sistem kasir karaoke",
      "booking room karaoke online",
      "aplikasi billing karaoke",
    ],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt:
      "Room karaoke laku keras di akhir pekan tapi sering kosong di hari biasa. Sistem booking yang rapi membantu dua-duanya.",
    body: [
      {
        type: "p",
        text: "Karaoke keluarga menjual waktu: room disewa per jam, sering ditambah, dan diisi pesanan makanan selama bernyanyi. Tantangannya ada di jadwal room yang padat saat akhir pekan dan tagihan yang tercecer.",
      },
      { type: "h2", text: "1. Booking room dengan DP" },
      {
        type: "p",
        text: "Rombongan biasanya merencanakan karaoke beberapa hari sebelumnya. Booking online dengan DP memastikan room tidak diberikan ke orang lain dan mengurangi rombongan yang batal mendadak.",
      },
      { type: "h2", text: "2. Kapasitas dan tipe room yang jelas" },
      {
        type: "p",
        text: "Tampilkan kapasitas, fasilitas, dan harga tiap tipe room: small, medium, VIP. Pelanggan memilih sendiri sesuai jumlah orang, dan admin tidak perlu menjelaskan berulang kali lewat chat.",
      },
      { type: "h2", text: "3. Tambah jam dan pesanan di tagihan yang sama" },
      {
        type: "ul",
        items: [
          "Perpanjangan durasi langsung tercatat di sesi room.",
          "Makanan dan minuman ditambahkan ke tagihan room, bukan nota terpisah.",
          "Pembayaran di akhir sudah termasuk semuanya.",
        ],
      },
      { type: "h2", text: "4. Isi jam sepi dengan promo" },
      {
        type: "p",
        text: "Siang hari kerja bisa diberi harga khusus untuk pelajar atau acara kantor kecil. Harga yang berbeda per jam sebaiknya diatur otomatis supaya kasir tidak salah tagih.",
      },
      { type: "h2", text: "5. Laporan per room dan per shift" },
      {
        type: "p",
        text: "Dengan laporan per room, kamu tahu room mana yang paling laku dan jam berapa paling ramai. Tutup shift juga lebih cepat karena semua transaksi sudah tercatat.",
      },
      {
        type: "p",
        text: "Bookinaja menyediakan booking room online dengan DP, timer sesi, tambah durasi, pesanan menu, dan laporan, dalam satu aplikasi web dan Android.",
      },
    ],
    faqs: [
      {
        q: "Apakah pelanggan wajib bayar DP?",
        a: "Tidak wajib. Kamu bisa mengatur DP hanya untuk hari tertentu, misalnya akhir pekan.",
      },
    ],
    ctaHref: "/booking-gaming",
    ctaLabel: "Lihat solusi booking per jam",
  },
  {
    slug: "cara-buka-coffee-shop-kecil",
    title: "Cara Buka Coffee Shop Kecil: Sistem Kasir yang Perlu Disiapkan",
    description:
      "Checklist sistem operasional coffee shop kecil: kasir, menu dan HPP, metode bayar QRIS, stok bahan, loyalti pelanggan, dan laporan harian.",
    keywords: [
      "cara buka coffee shop kecil",
      "modal buka coffee shop",
      "aplikasi kasir coffee shop",
      "sistem kasir cafe kecil",
    ],
    datePublished: "2026-12-10",
    readingMinutes: 6,
    excerpt:
      "Resep kopi enak belum cukup. Ini sistem kasir dan operasional yang sebaiknya siap sebelum coffee shop kecilmu buka.",
    body: [
      {
        type: "p",
        text: "Banyak coffee shop kecil fokus ke mesin, biji kopi, dan interior, lalu baru memikirkan sistem kasir saat sudah ramai. Padahal kebiasaan mencatat yang rapi sejak hari pertama membuat kamu tahu menu mana yang untung dan mana yang tidak.",
      },
      { type: "h2", text: "1. Tentukan menu dan hitung HPP" },
      {
        type: "p",
        text: "Hitung biaya bahan setiap menu sebelum menentukan harga jual. Menu dengan HPP terlalu tinggi bisa laku tapi tidak menghasilkan untung. Mulai dengan menu sedikit dan fokus pada yang margin-nya sehat.",
      },
      { type: "h2", text: "2. Siapkan kasir yang cepat" },
      {
        type: "ul",
        items: [
          "Menu tersusun per kategori supaya kasir cepat mencari.",
          "Varian seperti ukuran, gula, atau es diatur sebagai pilihan, bukan menu terpisah.",
          "Bisa jalan di HP atau tablet, tanpa perangkat mahal.",
        ],
      },
      { type: "h2", text: "3. Terima QRIS dan tunai" },
      {
        type: "p",
        text: "Pelanggan coffee shop terbiasa membayar dengan QRIS. Catat setiap pembayaran sesuai metodenya supaya uang di laci dan saldo QRIS bisa dicocokkan saat tutup toko.",
      },
      { type: "h2", text: "4. Pantau stok bahan" },
      {
        type: "p",
        text: "Susu, sirup, dan biji kopi adalah bahan yang paling cepat habis. Stok yang dipantau membuat kamu belanja tepat waktu dan tahu kalau ada pemakaian yang tidak wajar.",
      },
      { type: "h2", text: "5. Buat pelanggan kembali" },
      {
        type: "p",
        text: "Kartu stempel digital, misalnya beli 10 gratis 1, sederhana tapi efektif membuat pelanggan kembali. Tidak perlu cetak kartu yang sering hilang.",
      },
      { type: "h2", text: "6. Tutup shift dan baca laporan" },
      {
        type: "p",
        text: "Biasakan tutup shift setiap hari: cocokkan uang laci, lihat menu terlaris, dan jam paling ramai. Data ini jadi dasar keputusan menu dan jadwal karyawan.",
      },
      {
        type: "p",
        text: "Bookinaja menyediakan kasir, menu dengan varian, pencatatan QRIS dan tunai, stok, kartu stempel, dan laporan shift dalam satu aplikasi yang bisa dicoba gratis.",
      },
    ],
    faqs: [
      {
        q: "Apakah coffee shop kecil perlu aplikasi kasir?",
        a: "Sangat membantu. Biayanya kecil dibanding manfaatnya: tahu omzet harian, menu terlaris, dan selisih kas sejak hari pertama.",
      },
    ],
    ctaHref: "/aplikasi-kasir-cafe",
    ctaLabel: "Lihat aplikasi kasir cafe",
  },
  {
    slug: "cara-mengelola-dp-booking",
    title: "Cara Mengelola DP Booking: Berapa Persen, Kapan Hangus, dan Cara Menagihnya",
    description:
      "Panduan menentukan DP booking untuk bisnis rental, studio, lapangan, dan salon: besaran DP, aturan pembatalan, pelunasan, dan pencatatannya.",
    keywords: [
      "cara mengelola dp booking",
      "berapa persen dp booking",
      "aturan dp hangus",
      "uang muka booking",
    ],
    datePublished: "2026-12-10",
    readingMinutes: 6,
    excerpt:
      "DP melindungi jadwalmu dari pelanggan yang batal mendadak. Ini cara menentukan besaran, aturan, dan pencatatannya.",
    body: [
      {
        type: "p",
        text: "DP atau uang muka adalah cara paling sederhana untuk memastikan pelanggan serius. Tanpa DP, slot yang dipesan bisa kosong begitu saja dan pelanggan lain yang sebenarnya mau datang sudah terlanjur ditolak.",
      },
      { type: "h2", text: "1. Tentukan besaran DP" },
      {
        type: "p",
        text: "Umumnya DP berkisar antara 20 sampai 50 persen dari total. Untuk sewa singkat dengan harga kecil, DP bisa dibuat nominal tetap. Untuk sesi panjang atau acara besar, persentase yang lebih tinggi lebih aman.",
      },
      { type: "h2", text: "2. Tulis aturan pembatalan dengan jelas" },
      {
        type: "ul",
        items: [
          "Batas waktu pembatalan, misalnya paling lambat 24 jam sebelum jadwal.",
          "DP dikembalikan, dipindah jadwal, atau hangus jika melewati batas.",
          "Aturan ditampilkan sebelum pelanggan membayar, bukan sesudahnya.",
        ],
      },
      { type: "h2", text: "3. Permudah cara bayar" },
      {
        type: "p",
        text: "Semakin mudah membayar, semakin cepat booking terkonfirmasi. Sediakan transfer bank dan QRIS, lalu minta pelanggan mengunggah bukti bayar langsung di halaman booking agar admin cukup memverifikasi.",
      },
      { type: "h2", text: "4. Tagih pelunasan dengan rapi" },
      {
        type: "p",
        text: "Sisa tagihan sebaiknya terlihat jelas di setiap booking. Saat pelanggan datang, kasir tinggal menagih sisanya tanpa menghitung ulang, dan status booking otomatis jadi lunas.",
      },
      { type: "h2", text: "5. Catat DP terpisah dari pelunasan" },
      {
        type: "p",
        text: "Pencatatan DP yang terpisah membuat laporan keuangan lebih akurat: kamu tahu berapa uang yang sudah diterima di muka dan berapa yang masih harus ditagih.",
      },
      {
        type: "p",
        text: "Di Bookinaja, DP bisa diatur per bisnis, aturan batal tampil ke pelanggan, bukti bayar diunggah langsung, dan sisa tagihan tercatat otomatis di setiap booking.",
      },
    ],
    faqs: [
      {
        q: "Apakah DP boleh hangus?",
        a: "Boleh, asalkan aturannya disampaikan sebelum pelanggan membayar dan disetujui. Banyak bisnis memilih memindahkan jadwal daripada menghanguskan DP.",
      },
      {
        q: "Bagaimana kalau pelanggan bayar penuh di awal?",
        a: "Bisa juga. Sistem cukup mencatat booking sebagai lunas sehingga tidak ada tagihan saat pelanggan datang.",
      },
    ],
    ctaHref: "/blog/cara-mengurangi-no-show-pelanggan",
    ctaLabel: "Cara mengurangi no-show pelanggan",
  },
  {
    slug: "aplikasi-booking-gym-personal-trainer",
    title: "Aplikasi Booking Gym dan Personal Trainer: Jadwal Kelas Tanpa Bentrok",
    description:
      "Cara mengelola jadwal personal trainer, kelas kecil, dan sewa ruang latihan dengan booking online, DP, dan pengingat untuk member.",
    keywords: [
      "aplikasi booking gym",
      "aplikasi personal trainer",
      "jadwal personal trainer",
      "booking kelas fitness online",
    ],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt:
      "Personal trainer menjual waktu, dan waktu yang bentrok berarti pelanggan kecewa. Ini cara merapikan jadwal latihan.",
    body: [
      {
        type: "p",
        text: "Gym kecil dan personal trainer sering mengatur jadwal lewat chat. Saat klien bertambah, jadwal mulai bentrok, sesi terlupa, dan klien yang batal mendadak membuat jam kosong tidak terisi.",
      },
      { type: "h2", text: "1. Satu jadwal untuk semua trainer" },
      {
        type: "p",
        text: "Atur setiap trainer atau ruang latihan sebagai jadwal terpisah. Klien memilih trainer dan jam yang tersedia, sehingga satu trainer tidak mungkin dipesan dua orang di jam yang sama.",
      },
      { type: "h2", text: "2. Paket sesi dan durasi" },
      {
        type: "ul",
        items: [
          "Sesi 60 atau 90 menit dengan harga berbeda.",
          "Kelas kecil dengan kuota terbatas.",
          "Sewa ruang latihan atau studio per jam.",
        ],
      },
      { type: "h2", text: "3. DP dan aturan batal" },
      {
        type: "p",
        text: "Klien yang membayar di muka lebih jarang batal. Tetapkan batas pembatalan, misalnya 12 jam sebelum sesi, supaya jam trainer bisa diberikan ke klien lain bila batal.",
      },
      { type: "h2", text: "4. Bangun loyalitas" },
      {
        type: "p",
        text: "Kartu stempel digital, misalnya 10 sesi dapat 1 sesi gratis, mendorong klien rutin datang. Klien bisa melihat progres stempelnya sendiri dari HP.",
      },
      {
        type: "p",
        text: "Bookinaja bisa dipakai gym kecil, studio yoga, dan personal trainer untuk booking sesi online, DP, kartu stempel, dan laporan per trainer.",
      },
    ],
    faqs: [
      {
        q: "Apakah cocok untuk trainer freelance?",
        a: "Cocok. Trainer bisa membagikan satu link booking ke klien dan menerima pembayaran DP tanpa harus punya gym sendiri.",
      },
    ],
    ctaHref: "/aplikasi-booking",
    ctaLabel: "Lihat aplikasi booking online",
  },
  {
    slug: "cara-meningkatkan-omzet-cafe-dengan-qr-order",
    title: "Cara Meningkatkan Omzet Cafe dengan QR Order di Meja",
    description:
      "Bagaimana QR order di meja mempercepat pelayanan, mengurangi antrean kasir, dan mendorong pelanggan menambah pesanan di cafe dan resto.",
    keywords: [
      "qr order meja",
      "self order cafe",
      "pesan lewat qr di meja",
      "meningkatkan omzet cafe",
    ],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt:
      "Pelanggan yang bisa memesan sendiri dari meja cenderung menambah pesanan. Ini cara memanfaatkan QR order dengan benar.",
    body: [
      {
        type: "p",
        text: "Saat cafe ramai, antrean di kasir membuat sebagian pelanggan urung memesan, terutama untuk pesanan tambahan. QR order di meja memindahkan proses memesan ke HP pelanggan, sehingga kasir dan pelayan bisa fokus menyiapkan pesanan.",
      },
      { type: "h2", text: "1. Pelanggan memesan tanpa menunggu" },
      {
        type: "p",
        text: "Cukup scan QR di meja, lihat menu lengkap dengan foto, lalu pesan. Pesanan langsung masuk ke kasir dan dapur dengan nomor meja yang benar, tanpa salah catat.",
      },
      { type: "h2", text: "2. Pesanan tambahan jadi lebih mudah" },
      {
        type: "p",
        text: "Pelanggan yang ingin menambah minuman atau camilan tidak perlu memanggil pelayan atau antre lagi. Kemudahan ini yang membuat nilai pesanan per meja cenderung naik.",
      },
      { type: "h2", text: "3. Menu dengan foto dan varian" },
      {
        type: "ul",
        items: [
          "Foto menu yang menarik membantu pelanggan memutuskan.",
          "Varian seperti level pedas atau ukuran dipilih langsung, tanpa salah paham.",
          "Menu habis bisa disembunyikan seketika.",
        ],
      },
      { type: "h2", text: "4. Atur kapan pelanggan membayar" },
      {
        type: "p",
        text: "Sebagian cafe memilih pelanggan bayar dulu sebelum pesanan dibuat, sebagian lagi bayar di akhir. Pilih yang sesuai alur tempatmu dan pastikan semuanya tercatat ke satu kasir.",
      },
      {
        type: "p",
        text: "Bookinaja menyediakan QR order meja tanpa pelanggan harus daftar akun, langsung terhubung ke kasir, menu, dan laporan penjualan.",
      },
    ],
    faqs: [
      {
        q: "Apakah pelanggan harus install aplikasi?",
        a: "Tidak. Pelanggan cukup scan QR dan memesan lewat browser HP.",
      },
      {
        q: "Apakah kasir masih dibutuhkan?",
        a: "Masih, untuk menerima pembayaran dan pesanan langsung. QR order mengurangi antrean, bukan menggantikan kasir.",
      },
    ],
    ctaHref: "/aplikasi-qr-order-meja",
    ctaLabel: "Lihat aplikasi QR order meja",
  },
  {
    slug: "aplikasi-kasir-hp-android",
    title: "Aplikasi Kasir HP Android untuk UMKM: Cukup Pakai HP, Tanpa Mesin Kasir",
    description: "Panduan memilih aplikasi kasir di HP Android untuk UMKM: fitur wajib, cara mulai tanpa perangkat mahal, cetak struk, QRIS, dan laporan harian.",
    keywords: ["aplikasi kasir hp", "aplikasi kasir android", "aplikasi kasir android gratis", "aplikasi kasir di hp"],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt: "Tidak perlu mesin kasir jutaan rupiah. HP Android yang sudah kamu punya bisa jadi kasir lengkap.",
    body: [
      { type: "p", text: "Banyak pemilik usaha kecil menunda pakai sistem kasir karena mengira harus membeli mesin kasir mahal. Padahal HP Android yang dipakai sehari-hari sudah cukup untuk mencatat transaksi, menerima pembayaran, dan melihat laporan." },
      { type: "h2", text: "1. Fitur yang wajib ada" },
      { type: "ul", items: ["Daftar produk atau menu dengan harga dan varian.", "Pencatatan metode bayar: tunai, QRIS, transfer.", "Struk digital yang bisa dikirim ke WhatsApp pelanggan.", "Laporan penjualan harian dan produk terlaris."] },
      { type: "h2", text: "2. Mulai dari perangkat yang ada" },
      { type: "p", text: "Pasang aplikasi di HP, masukkan produk, dan langsung jualan. Kalau nanti butuh, kasir bisa ditambah di tablet atau laptop dengan akun yang sama, sehingga data penjualan tetap menyatu." },
      { type: "h2", text: "3. Banyak HP, satu data" },
      { type: "p", text: "Saat usaha bertambah ramai, karyawan bisa memakai HP masing-masing sebagai kasir. Pemilik tetap melihat semua transaksi dari HP sendiri, di mana pun berada." },
      { type: "h2", text: "4. Perhatikan keamanan transaksi" },
      { type: "p", text: "Pilih aplikasi yang membatasi hapus atau batal transaksi, misalnya dengan PIN manajer. Ini mencegah transaksi hilang tanpa jejak." },
      { type: "p", text: "Bookinaja bisa dipakai sebagai kasir di HP Android, tablet, maupun browser laptop, lengkap dengan pencatatan QRIS, struk digital, PIN manajer, dan laporan shift." },
    ],
    faqs: [
      { q: "Apakah aplikasi kasir di HP bisa cetak struk?", a: "Bisa memakai printer thermal, atau kirim struk digital ke WhatsApp pelanggan tanpa printer." },
      { q: "Apakah bisa dipakai beberapa kasir?", a: "Bisa. Setiap karyawan login di perangkatnya, dan semua transaksi masuk ke satu laporan." },
    ],
    ctaHref: "/aplikasi-kasir",
    ctaLabel: "Lihat aplikasi kasir",
  },
  {
    slug: "aplikasi-kasir-toko-sembako",
    title: "Aplikasi Kasir Toko Sembako: Catat Penjualan dan Stok Tanpa Ribet",
    description: "Cara mengelola toko sembako dengan aplikasi kasir: input barang cepat, pantau stok, harga beli vs jual, dan laporan untung harian.",
    keywords: ["aplikasi kasir toko sembako", "aplikasi kasir toko", "aplikasi kasir warung sembako", "aplikasi kasir toko sembako gratis"],
    datePublished: "2026-12-10",
    readingMinutes: 6,
    excerpt: "Toko sembako punya ratusan barang dan margin tipis. Ini cara aplikasi kasir membantu tahu untung yang sebenarnya.",
    body: [
      { type: "p", text: "Toko sembako menjual banyak jenis barang dengan keuntungan per item yang kecil. Tanpa catatan rapi, sulit tahu barang mana yang paling laku, kapan harus belanja lagi, dan berapa untung bersih tiap hari." },
      { type: "h2", text: "1. Susun daftar barang per kategori" },
      { type: "p", text: "Kelompokkan barang seperti beras, minyak, gula, mi instan, dan minuman. Kasir jadi lebih cepat mencari barang, dan laporan per kategori lebih mudah dibaca." },
      { type: "h2", text: "2. Catat harga beli dan harga jual" },
      { type: "p", text: "Dengan harga modal yang tercatat, kamu bisa melihat margin setiap barang. Barang yang laku tapi margin-nya terlalu tipis bisa dinaikkan harganya sedikit." },
      { type: "h2", text: "3. Pantau stok barang" },
      { type: "ul", items: ["Stok berkurang otomatis setiap ada penjualan.", "Tahu barang yang hampir habis sebelum pelanggan kecewa.", "Catat barang masuk saat belanja ke grosir."] },
      { type: "h2", text: "4. Baca laporan setiap tutup toko" },
      { type: "p", text: "Cocokkan uang laci dengan penjualan tunai, lalu lihat barang terlaris hari itu. Kebiasaan ini membuat selisih kas cepat ketahuan." },
      { type: "p", text: "Bookinaja menyediakan kasir, daftar produk per kategori, stok barang, dan laporan penjualan harian yang bisa dipakai dari HP." },
    ],
    faqs: [
      { q: "Apakah harus input semua barang di awal?", a: "Tidak harus. Mulai dari barang yang paling sering terjual, lalu tambahkan sedikit demi sedikit." },
      { q: "Bisakah stok dicek dari rumah?", a: "Bisa, selama memakai aplikasi berbasis online yang bisa dibuka dari HP pemilik." },
    ],
    ctaHref: "/aplikasi-kasir-toko",
    ctaLabel: "Lihat aplikasi kasir toko",
  },
  {
    slug: "aplikasi-kasir-warung-makan",
    title: "Aplikasi Kasir Warung Makan: Pesanan Cepat, Untung Jelas",
    description: "Cara memakai aplikasi kasir di warung makan: menu dan varian, pesanan dine-in dan bungkus, QRIS, hitung HPP, dan laporan menu terlaris.",
    keywords: ["aplikasi kasir warung makan", "aplikasi kasir rumah makan", "aplikasi kasir warung", "aplikasi kasir warung makan gratis"],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt: "Warung makan ramai di jam makan siang. Aplikasi kasir membantu pesanan tetap cepat dan uang tetap tercatat.",
    body: [
      { type: "p", text: "Di jam makan siang, warung makan harus melayani banyak pesanan dalam waktu singkat. Pesanan yang dicatat di kertas mudah salah, dan di akhir hari sulit tahu menu apa yang paling untung." },
      { type: "h2", text: "1. Menu dengan pilihan tambahan" },
      { type: "p", text: "Atur menu beserta pilihannya, misalnya level pedas, nasi tambah, atau telur. Harga tambahan terhitung otomatis sehingga kasir tidak perlu menghitung manual." },
      { type: "h2", text: "2. Makan di tempat dan bungkus" },
      { type: "p", text: "Bedakan pesanan makan di tempat dan dibungkus. Untuk makan di tempat, pelanggan bahkan bisa memesan sendiri lewat QR di meja saat warung sedang ramai." },
      { type: "h2", text: "3. Hitung HPP setiap menu" },
      { type: "p", text: "Catat biaya bahan setiap porsi. Dari situ terlihat menu mana yang laris sekaligus untung, dan mana yang laris tapi margin-nya kecil." },
      { type: "h2", text: "4. Tutup kasir dengan cepat" },
      { type: "ul", items: ["Uang tunai di laci dicocokkan dengan catatan.", "Pembayaran QRIS terpisah dan mudah dicek.", "Menu terlaris hari ini terlihat langsung."] },
      { type: "p", text: "Bookinaja menyediakan kasir dengan menu dan varian, QR order di meja, pencatatan QRIS dan tunai, serta laporan shift untuk warung dan rumah makan." },
    ],
    faqs: [
      { q: "Apakah cocok untuk warung kecil dengan satu kasir?", a: "Cocok. Satu HP sudah cukup untuk mulai, dan fitur lain bisa dipakai saat warung bertambah ramai." },
    ],
    ctaHref: "/aplikasi-kasir-restoran",
    ctaLabel: "Lihat aplikasi kasir restoran",
  },
  {
    slug: "aplikasi-stok-barang-toko",
    title: "Aplikasi Stok Barang untuk Toko dan Cafe: Cara Pantau Stok Tanpa Excel",
    description: "Panduan mengelola stok barang dengan aplikasi: stok berkurang otomatis dari penjualan, barang masuk, stok opname, dan resep bahan untuk cafe.",
    keywords: ["aplikasi stok barang", "aplikasi stok barang gratis", "aplikasi stok barang dan penjualan", "aplikasi stok barang toko"],
    datePublished: "2026-12-10",
    readingMinutes: 6,
    excerpt: "Stok yang dicatat terpisah dari kasir selalu tertinggal. Ini cara membuat stok dan penjualan menyatu.",
    body: [
      { type: "p", text: "Banyak usaha mencatat stok di buku atau spreadsheet yang terpisah dari kasir. Akibatnya angka stok selalu tertinggal, dan barang baru ketahuan habis saat pelanggan memintanya." },
      { type: "h2", text: "1. Stok berkurang otomatis dari penjualan" },
      { type: "p", text: "Saat stok terhubung dengan kasir, setiap penjualan langsung mengurangi stok. Tidak ada lagi pekerjaan mencocokkan buku stok dengan nota di akhir hari." },
      { type: "h2", text: "2. Catat barang masuk" },
      { type: "p", text: "Setiap belanja ke supplier dicatat sebagai barang masuk. Riwayatnya membantu melihat pola belanja dan harga beli dari waktu ke waktu." },
      { type: "h2", text: "3. Resep bahan untuk cafe dan resto" },
      { type: "p", text: "Untuk usaha makanan dan minuman, satu menu memakai beberapa bahan. Dengan resep bahan, menjual satu es kopi susu otomatis mengurangi stok kopi, susu, dan gula sesuai takarannya." },
      { type: "h2", text: "4. Lakukan stok opname rutin" },
      { type: "ul", items: ["Hitung stok fisik secara berkala, misalnya mingguan.", "Bandingkan dengan stok di sistem.", "Selidiki selisih yang besar: salah catat, rusak, atau hilang."] },
      { type: "p", text: "Modul stok Bookinaja terhubung langsung ke kasir, mendukung barang masuk, stok opname, dan resep bahan untuk menu cafe." },
    ],
    faqs: [
      { q: "Apakah stok bisa dipakai tanpa kasir?", a: "Bisa, tetapi manfaat terbesarnya didapat saat stok terhubung dengan kasir sehingga berkurang otomatis." },
    ],
    ctaHref: "/aplikasi-kasir-toko",
    ctaLabel: "Lihat aplikasi kasir toko",
  },
  {
    slug: "aplikasi-pembukuan-usaha-kecil",
    title: "Aplikasi Pembukuan Usaha Kecil: Mulai dari Catatan Penjualan Harian",
    description: "Cara sederhana membuat pembukuan usaha kecil: pisahkan uang usaha dan pribadi, catat penjualan otomatis dari kasir, dan baca laporan untung rugi.",
    keywords: ["aplikasi pembukuan usaha", "aplikasi pembukuan usaha kecil", "aplikasi pembukuan keuangan usaha", "aplikasi pembukuan gratis"],
    datePublished: "2026-12-10",
    readingMinutes: 6,
    excerpt: "Pembukuan usaha kecil tidak harus rumit. Mulailah dari penjualan yang tercatat rapi setiap hari.",
    body: [
      { type: "p", text: "Banyak pemilik usaha kecil merasa pembukuan itu rumit dan hanya untuk akuntan. Padahal dasar pembukuan hanyalah tahu berapa uang masuk, berapa uang keluar, dan berapa yang tersisa." },
      { type: "h2", text: "1. Pisahkan uang usaha dan pribadi" },
      { type: "p", text: "Ini langkah paling penting. Selama uang usaha dan uang pribadi tercampur, angka untung tidak akan pernah jelas." },
      { type: "h2", text: "2. Biarkan penjualan tercatat otomatis" },
      { type: "p", text: "Pencatatan penjualan adalah bagian terbesar pembukuan. Dengan aplikasi kasir, setiap transaksi tercatat lengkap dengan metode bayarnya, tanpa perlu menyalin ulang ke buku." },
      { type: "h2", text: "3. Catat pengeluaran operasional" },
      { type: "ul", items: ["Belanja bahan dan barang dagangan.", "Gaji karyawan, listrik, sewa tempat.", "Pengeluaran kecil dari laci kasir, seperti beli es batu atau galon."] },
      { type: "h2", text: "4. Baca laporan secara rutin" },
      { type: "p", text: "Lihat laporan penjualan harian dan bulanan, bandingkan dengan pengeluaran, lalu perhatikan tren. Penurunan penjualan lebih cepat ditangani bila terlihat sejak awal." },
      { type: "p", text: "Bookinaja mencatat penjualan per metode bayar, kas keluar dari laci, laporan shift, dan laporan per periode sebagai dasar pembukuan usaha kecil." },
    ],
    faqs: [
      { q: "Apakah aplikasi kasir bisa menggantikan pembukuan?", a: "Aplikasi kasir mencakup pencatatan penjualan dan laporan dasar. Untuk laporan pajak atau neraca lengkap, data dari kasir bisa menjadi bahan bagi akuntan." },
    ],
    ctaHref: "/aplikasi-kasir",
    ctaLabel: "Lihat aplikasi kasir",
  },
  {
    slug: "aplikasi-booking-lapangan-padel",
    title: "Aplikasi Booking Lapangan Padel: Jadwal Penuh, DP Otomatis",
    description: "Cara mengelola lapangan padel dengan booking online: slot per jam, harga jam ramai, DP, sewa raket, dan pengingat untuk pemain.",
    keywords: ["aplikasi booking lapangan padel", "aplikasi reservasi padel", "booking padel online", "aplikasi booking lapangan"],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt: "Padel sedang naik daun dan lapangan cepat penuh. Ini cara mengelola jadwalnya tanpa chat bolak-balik.",
    body: [
      { type: "p", text: "Padel berkembang cepat di banyak kota, dan lapangan di jam favorit cepat penuh. Kalau booking masih lewat chat, admin kewalahan dan jadwal mudah bentrok." },
      { type: "h2", text: "1. Slot per jam yang bisa dilihat pemain" },
      { type: "p", text: "Pemain melihat sendiri jam yang masih kosong di setiap lapangan, lalu memesan langsung. Tidak ada lagi menunggu balasan admin untuk tahu jadwal." },
      { type: "h2", text: "2. Harga jam ramai dan jam sepi" },
      { type: "p", text: "Jam pagi dan malam biasanya paling diminati. Pasang harga lebih tinggi di jam ramai dan harga lebih ringan di siang hari kerja supaya lapangan tetap terisi." },
      { type: "h2", text: "3. DP untuk mencegah batal mendadak" },
      { type: "p", text: "Pemain membayar DP saat memesan sehingga slot yang terisi benar-benar dipakai. Aturan batal ditampilkan sebelum membayar." },
      { type: "h2", text: "4. Sewa raket dan minuman" },
      { type: "ul", items: ["Sewa raket dan bola ditambahkan ke booking.", "Minuman dan camilan masuk ke tagihan yang sama.", "Pelunasan sekali di akhir sesi."] },
      { type: "p", text: "Bookinaja menyediakan booking lapangan per jam, harga jam ramai, DP online, tambahan sewa alat, dan kasir untuk lapangan padel, futsal, maupun badminton." },
    ],
    faqs: [
      { q: "Apakah bisa untuk beberapa lapangan sekaligus?", a: "Bisa. Setiap lapangan punya jadwal sendiri, dan pemain memilih lapangan yang tersedia." },
    ],
    ctaHref: "/aplikasi-booking-lapangan",
    ctaLabel: "Lihat aplikasi booking lapangan",
  },
  {
    slug: "aplikasi-kasir-vs-excel",
    title: "Cara Membuat Aplikasi Kasir di Excel: Bisa, Tapi Ini Batasannya",
    description: "Bisakah membuat aplikasi kasir sendiri di Excel atau spreadsheet? Kelebihan, batasan, dan kapan sebaiknya beralih ke aplikasi kasir siap pakai.",
    keywords: ["cara membuat aplikasi kasir di excel", "cara membuat aplikasi kasir sendiri", "aplikasi kasir excel", "aplikasi kasir sederhana"],
    datePublished: "2026-12-10",
    readingMinutes: 6,
    excerpt: "Kasir dari Excel cocok untuk mulai, tapi cepat kewalahan saat usaha ramai. Ini cara menilainya.",
    body: [
      { type: "p", text: "Banyak pemilik usaha memulai dengan membuat kasir sendiri di Excel atau Google Sheets. Untuk usaha yang baru mulai, ini cara murah untuk belajar mencatat. Tetapi ada batasan yang perlu diketahui." },
      { type: "h2", text: "Yang bisa dilakukan Excel" },
      { type: "ul", items: ["Daftar barang dan harga dengan rumus VLOOKUP atau XLOOKUP.", "Menjumlahkan total transaksi dan kembalian.", "Rekap penjualan harian dengan pivot table."] },
      { type: "h2", text: "Batasan kasir dari Excel" },
      { type: "ul", items: ["Lambat saat antrean panjang, karena input masih manual.", "Sulit dipakai beberapa kasir bersamaan.", "Data mudah terhapus atau berubah tanpa jejak.", "Stok tidak berkurang otomatis.", "Tidak ada struk digital atau pencatatan QRIS yang rapi."] },
      { type: "h2", text: "Kapan sebaiknya beralih" },
      { type: "p", text: "Saat transaksi sudah puluhan per hari, ada lebih dari satu kasir, atau kamu mulai sering menemukan selisih kas, itu tanda kasir Excel sudah tidak cukup. Waktu yang habis untuk merapikan spreadsheet lebih mahal dari biaya aplikasi kasir." },
      { type: "h2", text: "Pindahkan data dengan mudah" },
      { type: "p", text: "Daftar barang dan harga di Excel tetap berguna. Data itu bisa menjadi dasar saat memasukkan produk ke aplikasi kasir." },
      { type: "p", text: "Bookinaja adalah aplikasi kasir siap pakai yang bisa dicoba gratis, dengan banyak kasir, stok otomatis, struk digital, dan laporan harian, tanpa perlu membuat rumus sendiri." },
    ],
    faqs: [
      { q: "Apakah kasir dari Google Sheets lebih baik dari Excel?", a: "Google Sheets lebih mudah dibagikan, tetapi batasannya mirip: input manual, rawan terhapus, dan tidak dirancang untuk antrean ramai." },
    ],
    ctaHref: "/aplikasi-kasir",
    ctaLabel: "Lihat aplikasi kasir",
  },
  {
    slug: "aplikasi-kasir-restoran",
    title: "Aplikasi Kasir Restoran: Fitur yang Benar-Benar Dibutuhkan",
    description: "Checklist fitur aplikasi kasir restoran: pesanan per meja, QR order, varian menu, split bill, HPP, stok bahan, shift kasir, dan laporan.",
    keywords: ["aplikasi kasir restoran", "aplikasi kasir restoran terbaik", "aplikasi pos restoran", "rekomendasi aplikasi kasir restoran"],
    datePublished: "2026-12-10",
    readingMinutes: 6,
    excerpt: "Restoran butuh lebih dari sekadar mencatat harga. Ini fitur kasir yang benar-benar dipakai setiap hari.",
    body: [
      { type: "p", text: "Kasir restoran harus menangani pesanan per meja, pesanan tambahan di tengah makan, dan pembayaran yang dipisah. Aplikasi kasir yang tepat membuat semua itu cepat dan tercatat." },
      { type: "h2", text: "1. Pesanan per meja" },
      { type: "p", text: "Setiap meja punya tagihan berjalan. Pesanan tambahan langsung masuk ke tagihan meja yang sama, dan pelanggan membayar di akhir." },
      { type: "h2", text: "2. QR order di meja" },
      { type: "p", text: "Saat ramai, pelanggan bisa memesan sendiri lewat QR di meja. Pesanan masuk ke kasir dengan nomor meja yang benar, dan pelayan bisa fokus mengantar makanan." },
      { type: "h2", text: "3. Menu, varian, dan menu habis" },
      { type: "ul", items: ["Varian seperti tingkat kematangan, level pedas, atau ukuran.", "Menu yang habis bisa disembunyikan seketika.", "Harga khusus untuk jam tertentu, misalnya happy hour."] },
      { type: "h2", text: "4. HPP dan stok bahan" },
      { type: "p", text: "Hubungkan menu dengan resep bahan supaya stok berkurang otomatis dan HPP per menu terlihat. Dari situ kamu tahu menu yang paling menguntungkan." },
      { type: "h2", text: "5. Shift kasir dan laporan" },
      { type: "p", text: "Setiap kasir membuka dan menutup shift. Uang laci dicocokkan dengan catatan per metode bayar, sehingga selisih cepat ketahuan." },
      { type: "p", text: "Bookinaja menggabungkan kasir per meja, QR order, varian menu, harga happy hour, stok bahan, dan laporan shift untuk restoran dan cafe." },
    ],
    faqs: [
      { q: "Apakah restoran kecil perlu QR order?", a: "Tidak wajib, tetapi sangat membantu di jam ramai karena mengurangi antrean dan salah catat pesanan." },
    ],
    ctaHref: "/aplikasi-kasir-restoran",
    ctaLabel: "Lihat aplikasi kasir restoran",
  },
  {
    slug: "aplikasi-booking-cuci-mobil",
    title: "Aplikasi Booking Cuci Mobil: Atur Antrean tanpa Pelanggan Menunggu Lama",
    description: "Cara mengatur antrean cuci mobil dan motor dengan booking online: slot per jam, paket cuci, DP, pengingat WhatsApp, dan kasir dalam satu aplikasi.",
    keywords: ["aplikasi booking cuci mobil", "aplikasi car wash", "aplikasi kasir cuci mobil", "sistem antrean cuci mobil"],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt: "Antrean panjang di akhir pekan bikin pelanggan pindah ke tempat lain. Booking per slot membuat jadwal cuci lebih rata.",
    body: [
      { type: "p", text: "Usaha cuci mobil biasanya sepi di hari kerja lalu penuh sesak di Sabtu pagi. Pelanggan yang datang dan melihat antrean panjang sering memilih pergi. Booking online membantu meratakan kedatangan dan memberi kepastian jam selesai." },
      { type: "h2", text: "1. Bagi jadwal menjadi slot per bay" },
      { type: "p", text: "Setiap bay atau tempat cuci diperlakukan sebagai satu resource. Durasi slot mengikuti paket, misalnya cuci biasa 45 menit dan cuci plus poles 2 jam, sehingga satu bay tidak pernah dipesan dobel." },
      { type: "h2", text: "2. Tampilkan paket dan tambahan" },
      { type: "ul", items: ["Paket utama: cuci eksterior, cuci lengkap, salon interior.", "Tambahan: semir ban, pembersih jamur kaca, fogging.", "Harga berbeda per ukuran kendaraan: city car, SUV, motor."] },
      { type: "h2", text: "3. Kirim pengingat sebelum jadwal" },
      { type: "p", text: "Pengingat WhatsApp beberapa jam sebelum jadwal mengurangi pelanggan yang lupa. Slot yang dibatalkan bisa langsung diisi pelanggan lain." },
      { type: "h2", text: "4. Gabungkan dengan kasir" },
      { type: "p", text: "Saat mobil selesai, tagihan sudah siap dari data booking. Tambahan yang diminta di tempat cukup ditambahkan ke tagihan, lalu dibayar tunai atau QRIS." },
      { type: "p", text: "Bookinaja menyediakan link booking per bay, paket dan tambahan, pengingat WhatsApp, serta kasir yang terhubung ke booking untuk usaha cuci kendaraan." },
    ],
    faqs: [
      { q: "Apakah pelanggan tanpa booking tetap bisa dilayani?", a: "Bisa. Kasir dapat membuat booking walk-in di slot yang masih kosong, sehingga jadwal tetap rapi." },
      { q: "Perlukah DP untuk cuci mobil?", a: "Untuk paket singkat biasanya tidak. DP lebih cocok untuk paket panjang seperti salon mobil atau coating." },
    ],
    ctaHref: "/aplikasi-booking",
    ctaLabel: "Lihat aplikasi booking",
  },
  {
    slug: "aplikasi-booking-spa-pijat",
    title: "Aplikasi Booking Spa & Pijat: Jadwal Terapis Rapi, Ruangan Tidak Bentrok",
    description: "Panduan mengelola booking spa, pijat, dan refleksi: jadwal per terapis dan ruangan, durasi treatment, DP, pengingat, dan kasir.",
    keywords: ["aplikasi booking spa", "aplikasi booking pijat", "aplikasi reservasi spa", "aplikasi kasir spa refleksi"],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt: "Spa harus mencocokkan terapis, ruangan, dan durasi treatment sekaligus. Ini cara mengaturnya tanpa salah jadwal.",
    body: [
      { type: "p", text: "Di spa dan tempat pijat, satu booking melibatkan tiga hal: terapis, ruangan, dan durasi treatment. Jika dicatat manual, mudah terjadi terapis dobel jadwal atau ruangan sudah terisi saat tamu datang." },
      { type: "h2", text: "1. Tentukan resource yang dipesan" },
      { type: "p", text: "Pilih apa yang paling terbatas, biasanya ruangan atau terapis. Jadikan itu resource booking, sehingga setiap slot hanya bisa dipesan satu kali." },
      { type: "h2", text: "2. Atur durasi sesuai treatment" },
      { type: "ul", items: ["Pijat tradisional 60 atau 90 menit.", "Refleksi kaki 45 menit.", "Paket body scrub dan pijat 2 jam.", "Sisakan jeda bersih-bersih di antara sesi."] },
      { type: "h2", text: "3. Minta DP untuk paket panjang" },
      { type: "p", text: "Paket couple atau paket 2 jam sebaiknya memakai DP. Tamu lebih berkomitmen dan slot yang mahal tidak hilang karena no-show." },
      { type: "h2", text: "4. Catat preferensi tamu" },
      { type: "p", text: "Pertanyaan saat booking seperti tekanan pijat yang disukai atau keluhan tertentu membantu terapis bersiap sebelum tamu datang. Riwayat kunjungan juga memudahkan menawarkan paket langganan." },
      { type: "p", text: "Bookinaja mendukung booking per ruangan atau terapis, durasi per paket, DP, pertanyaan saat booking, pengingat WhatsApp, dan kasir untuk produk tambahan." },
    ],
    faqs: [
      { q: "Bisakah tamu memilih terapis sendiri?", a: "Bisa, jika setiap terapis dibuat sebagai resource. Tamu memilih terapis lalu melihat jam yang masih kosong." },
    ],
    ctaHref: "/aplikasi-booking-salon",
    ctaLabel: "Lihat aplikasi booking salon & spa",
  },
  {
    slug: "aplikasi-booking-les-kursus",
    title: "Aplikasi Booking Les & Kursus: Jadwal Kelas dan Pembayaran Lebih Tertib",
    description: "Cara mengelola jadwal les privat, kursus musik, dan kelas kecil dengan booking online: slot per pengajar, paket pertemuan, pembayaran, dan pengingat.",
    keywords: ["aplikasi booking les", "aplikasi jadwal kursus", "aplikasi les privat", "aplikasi booking kelas musik"],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt: "Jadwal les yang berubah-ubah lewat chat mudah membuat pengajar bentrok. Booking online membuat semuanya tercatat.",
    body: [
      { type: "p", text: "Lembaga les dan kursus kecil sering mengatur jadwal lewat grup WhatsApp. Saat murid bertambah, jadwal ganti hari, pembayaran yang belum lunas, dan pengajar yang dobel jadwal mulai sulit dilacak." },
      { type: "h2", text: "1. Jadikan pengajar atau ruang kelas sebagai resource" },
      { type: "p", text: "Setiap pengajar atau ruang punya kalender sendiri. Murid hanya bisa memilih jam yang masih kosong, sehingga tidak ada dua murid di slot yang sama." },
      { type: "h2", text: "2. Jual paket pertemuan" },
      { type: "ul", items: ["Paket 4 atau 8 pertemuan per bulan.", "Harga berbeda untuk les privat dan kelas kecil.", "Kelas percobaan dengan harga khusus."] },
      { type: "h2", text: "3. Pengingat dan reschedule" },
      { type: "p", text: "Pengingat otomatis sebelum kelas mengurangi murid yang lupa datang. Jika perlu ganti jadwal, cukup pindahkan booking ke slot lain yang masih kosong." },
      { type: "h2", text: "4. Pantau pembayaran" },
      { type: "p", text: "Setiap booking punya status bayar yang jelas. Admin tidak perlu lagi mencocokkan bukti transfer satu per satu di chat." },
      { type: "p", text: "Bookinaja dapat dipakai lembaga kursus untuk link booking per pengajar, harga per sesi, status pembayaran, dan pengingat WhatsApp." },
    ],
    faqs: [
      { q: "Apakah cocok untuk les privat yang datang ke rumah?", a: "Cocok. Resource-nya adalah pengajar, dan lokasi bisa dicatat lewat pertanyaan saat booking." },
    ],
    ctaHref: "/aplikasi-booking",
    ctaLabel: "Lihat aplikasi booking",
  },
  {
    slug: "aplikasi-kasir-toko-kue-bakery",
    title: "Aplikasi Kasir Toko Kue & Bakery: Stok Harian, Pesanan, dan Laporan",
    description: "Fitur aplikasi kasir untuk toko kue dan bakery: produk dengan varian, stok harian, pesanan kue ulang tahun dengan DP, QRIS, dan laporan produk terlaris.",
    keywords: ["aplikasi kasir toko kue", "aplikasi kasir bakery", "aplikasi pesanan kue", "aplikasi kasir toko roti"],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt: "Bakery punya dua arus penjualan: roti harian di etalase dan pesanan kue dengan DP. Kasir yang tepat menangani keduanya.",
    body: [
      { type: "p", text: "Toko kue dan bakery menjual produk yang umurnya pendek. Tanpa catatan yang rapi, sulit tahu berapa roti yang sebaiknya dibuat besok dan berapa yang terbuang hari ini." },
      { type: "h2", text: "1. Produk dan varian yang jelas" },
      { type: "p", text: "Kelompokkan produk per kategori, misalnya roti manis, kue kering, dan kue potong. Varian seperti ukuran atau rasa cukup dipilih di kasir tanpa membuat produk baru." },
      { type: "h2", text: "2. Stok harian dan sisa produksi" },
      { type: "p", text: "Catat jumlah produksi pagi dan lihat sisanya saat tutup. Dalam beberapa minggu, pola penjualan per hari akan terlihat sehingga produksi bisa disesuaikan." },
      { type: "h2", text: "3. Pesanan kue dengan DP" },
      { type: "ul", items: ["Catat tanggal ambil dan detail kue.", "Terima DP lalu tagih pelunasan saat diambil.", "Lihat daftar pesanan per tanggal untuk tim produksi."] },
      { type: "h2", text: "4. Laporan produk terlaris" },
      { type: "p", text: "Laporan penjualan per produk menunjukkan mana yang laris dan mana yang perlu diganti. Gabungkan dengan HPP untuk melihat margin setiap produk." },
      { type: "p", text: "Bookinaja menyediakan kasir dengan varian produk, stok, pembayaran QRIS dan tunai, serta laporan penjualan yang bisa dibuka dari HP." },
    ],
    faqs: [
      { q: "Apakah bisa dipakai di HP saja?", a: "Bisa. Kasir dapat dijalankan dari HP atau tablet Android, dan struk dikirim lewat WhatsApp atau dicetak." },
    ],
    ctaHref: "/aplikasi-kasir-toko",
    ctaLabel: "Lihat aplikasi kasir toko",
  },
  {
    slug: "cara-membuat-laporan-keuangan-cafe",
    title: "Cara Membuat Laporan Keuangan Cafe Sederhana (dan Angka yang Wajib Dipantau)",
    description: "Panduan laporan keuangan cafe untuk pemilik usaha kecil: omzet, HPP, biaya operasional, laba bersih, dan angka harian yang perlu dicek.",
    keywords: ["laporan keuangan cafe", "cara membuat laporan keuangan cafe", "contoh laporan keuangan cafe", "laporan laba rugi cafe"],
    datePublished: "2026-12-10",
    readingMinutes: 6,
    excerpt: "Omzet ramai belum tentu untung. Laporan keuangan sederhana menunjukkan ke mana uang cafe sebenarnya pergi.",
    body: [
      { type: "p", text: "Banyak cafe kecil merasa ramai tetapi saldo tidak bertambah. Penyebabnya biasanya bukan kurang pelanggan, melainkan tidak ada laporan yang memisahkan omzet, modal bahan, dan biaya lain." },
      { type: "h2", text: "1. Omzet" },
      { type: "p", text: "Omzet adalah total penjualan sebelum dikurangi apa pun. Pisahkan per metode bayar, yaitu tunai, QRIS, dan transfer, supaya mudah dicocokkan dengan uang yang benar-benar masuk." },
      { type: "h2", text: "2. HPP (harga pokok penjualan)" },
      { type: "p", text: "HPP adalah biaya bahan untuk setiap menu yang terjual. Untuk cafe, HPP yang sehat umumnya berada di kisaran 25 sampai 35 persen dari harga jual." },
      { type: "h2", text: "3. Biaya operasional" },
      { type: "ul", items: ["Gaji karyawan.", "Sewa tempat.", "Listrik, air, internet, dan gas.", "Biaya platform dan potongan pembayaran."] },
      { type: "h2", text: "4. Laba bersih" },
      { type: "p", text: "Laba bersih adalah omzet dikurangi HPP dan biaya operasional. Hitung setiap bulan agar terlihat apakah cafe benar-benar menghasilkan." },
      { type: "h2", text: "5. Angka harian yang perlu dicek" },
      { type: "p", text: "Setiap tutup toko, cek jumlah transaksi, rata-rata belanja per transaksi, menu terlaris, dan selisih uang laci. Angka kecil ini sering lebih cepat menunjukkan masalah daripada laporan bulanan." },
      { type: "p", text: "Bookinaja mencatat omzet per metode bayar, HPP per menu, pengeluaran, dan laporan shift secara otomatis dari kasir, sehingga laporan bulanan tidak perlu disusun manual." },
    ],
    faqs: [
      { q: "Apakah cafe kecil perlu akuntan?", a: "Di awal tidak harus. Laporan sederhana dari aplikasi kasir sudah cukup untuk mengambil keputusan harian. Akuntan berguna saat usaha membesar atau untuk urusan pajak." },
      { q: "Berapa persen laba bersih cafe yang wajar?", a: "Cafe kecil umumnya menghasilkan laba bersih sekitar 10 sampai 20 persen dari omzet, tergantung sewa dan biaya karyawan." },
    ],
    ctaHref: "/kalkulator-hpp",
    ctaLabel: "Coba kalkulator HPP",
  },
  {
    slug: "aplikasi-booking-mini-soccer",
    title: "Aplikasi Booking Mini Soccer: Kelola Jadwal Lapangan dan DP Online",
    description: "Cara mengelola booking lapangan mini soccer: slot per jam, harga prime time, DP online, jadwal rutin tim, dan pengingat WhatsApp.",
    keywords: ["aplikasi booking mini soccer", "booking lapangan mini soccer", "sewa lapangan mini soccer", "sistem booking lapangan"],
    datePublished: "2026-12-10",
    readingMinutes: 5,
    excerpt: "Lapangan mini soccer ramai di jam malam dan akhir pekan. Booking online dengan DP membuat jam emas tidak terbuang.",
    body: [
      { type: "p", text: "Mini soccer sedang naik daun. Lapangan penuh di malam hari dan akhir pekan, tetapi pengelola masih sering menerima booking lewat chat dan kehilangan slot karena tim batal mendadak." },
      { type: "h2", text: "1. Slot per jam dengan harga berbeda" },
      { type: "p", text: "Pasang harga lebih tinggi untuk prime time seperti pukul 18.00 sampai 23.00 dan akhir pekan, dan harga lebih rendah untuk siang hari. Pelanggan melihat harga langsung saat memilih jam." },
      { type: "h2", text: "2. DP online untuk mengunci jadwal" },
      { type: "p", text: "Slot baru terkunci setelah DP dibayar lewat QRIS atau transfer. Tim yang batal tanpa kabar tidak lagi menghabiskan jam paling mahal." },
      { type: "h2", text: "3. Jadwal rutin tim" },
      { type: "ul", items: ["Tim yang main setiap minggu bisa dicatat sebagai pelanggan tetap.", "Riwayat main memudahkan memberi promo atau poin loyalti.", "Tagihan sewa tambahan seperti rompi atau bola masuk ke booking yang sama."] },
      { type: "h2", text: "4. Pengingat sebelum main" },
      { type: "p", text: "Pengingat WhatsApp sebelum jadwal membuat tim datang tepat waktu dan mengurangi jeda kosong di lapangan." },
      { type: "p", text: "Bookinaja menyediakan link booking lapangan, harga per jam, DP online, pengingat WhatsApp, program loyalti, dan kasir untuk minuman dan sewa perlengkapan." },
    ],
    faqs: [
      { q: "Apa beda mini soccer dengan futsal dalam pengelolaan booking?", a: "Cara kerjanya sama, yaitu slot per jam per lapangan. Bedanya biasanya di durasi dan harga sewa yang lebih tinggi." },
    ],
    ctaHref: "/aplikasi-booking-lapangan",
    ctaLabel: "Lihat aplikasi booking lapangan",
  },
  {
    slug: "harga-aplikasi-kasir",
    title: "Harga Aplikasi Kasir 2026: Daftar Biaya per Bulan & per Tahun",
    description: "Daftar harga aplikasi kasir 2026 dari situs resmi: Moka, Majoo, Olsera, Kasir Pintar, Qasir, ESB, dan lainnya, plus cara menghitung biaya sebenarnya.",
    keywords: ["harga aplikasi kasir", "harga aplikasi kasir moka", "harga aplikasi kasir majoo", "harga aplikasi kasir olsera", "biaya aplikasi kasir per bulan"],
    datePublished: "2026-12-19",
    readingMinutes: 5,
    excerpt: "Harga resmi aplikasi kasir per Desember 2026, dan cara menghitung biaya setahun supaya tidak salah membandingkan.",
    body: [
      { type: "p", text: "Harga aplikasi kasir sulit dibandingkan karena ada yang dihitung per outlet, per perangkat, atau per tahun. Tabel ini merangkum harga di situs resmi masing-masing pada 19 Desember 2026. Harga bisa berubah, jadi cek lagi sebelum membeli." },
      { type: "h2", text: "Daftar harga aplikasi kasir" },
      { type: "table", head: ["Aplikasi", "Paket awal", "Paket di atasnya", "Dihitung per"], rows: [["Moka POS", "Rp299.000/bulan", "Rp499.000 dan Rp799.000/bulan", "Outlet"], ["Majoo", "Rp249.000/bulan", "Rp499.000 dan Rp999.000/bulan", "Outlet"], ["Pawoon", "Gratis, 7 transaksi per hari", "Pro Rp299.000/bulan", "Outlet"], ["Olsera", "Rp1.288.000/tahun (promo)", "Rp1.988.000 dan Rp2.688.000/tahun (promo)", "Paket"], ["Qasir", "Rp699.000/tahun", "Rp1.199.000/tahun", "Paket"], ["Kasir Pintar", "Gratis, 1 pengguna", "Pro Rp666.000/tahun", "Paket"], ["iREAP POS Pro", "Rp99.000/bulan", "Rp500.000/tahun", "Perangkat"], ["ESB POS", "Rp0 dengan syarat", "Advanced Rp499.000/bulan", "Paket"], ["Bookinaja", "Starter Rp99.999/bulan", "Pro Rp299.999/bulan", "Akun bisnis"]] },
      { type: "h2", text: "Contoh biaya satu outlet selama setahun" },
      { type: "p", text: "Dengan harga bulanan di atas, satu outlet Moka Basic menghabiskan Rp3.588.000 setahun dan Majoo paket awal Rp2.988.000. Qasir Pro Rp699.000 dan Kasir Pintar Pro Rp666.000. Bookinaja Starter Rp999.999 bila dibayar tahunan. Angka ini belum termasuk pajak, perangkat, dan promo." },
      { type: "h2", text: "Biaya yang sering terlupa" },
      { type: "ul", items: ["Pajak, karena sebagian harga ditulis sebelum PPN.", "Printer struk, laci uang, dan tablet.", "Tambahan akun staf atau perangkat kedua.", "Biaya transaksi untuk pembayaran QRIS atau kartu.", "Harga perpanjangan setelah promo tahun pertama."] },
      { type: "h2", text: "Kapan harga murah justru lebih mahal" },
      { type: "p", text: "Paket termurah menjadi mahal kalau kamu tetap harus mencatat hal lain secara manual. Misalnya studio atau lapangan yang memakai kasir murah tetapi masih mengatur jadwal dan DP lewat chat. Bandingkan harga dengan pekerjaan yang benar-benar hilang dari harimu.", link: {"href": "/blog/aplikasi-kasir-terbaik-umkm", "label": "Baca perbandingan 10 aplikasi kasir."} },
    ],
    faqs: [
      { q: "Berapa harga aplikasi kasir Moka?", a: "Per Desember 2026, Moka mencantumkan Basic Rp299.000, Pro Rp499.000, dan Enterprise Rp799.000 per outlet per bulan." },
      { q: "Berapa harga aplikasi kasir Majoo?", a: "Per Desember 2026, Majoo mencantumkan paket Rp249.000, Rp499.000, dan Rp999.000 per outlet per bulan." },
      { q: "Berapa harga Bookinaja?", a: "Starter Rp99.999 per bulan atau Rp999.999 per tahun, dan Pro Rp299.999 per bulan atau Rp2.999.999 per tahun. Semua fitur Pro bisa dicoba 30 hari." },
    ],
    ctaHref: "/pricing",
    ctaLabel: "Lihat harga Bookinaja",
  },
  {
    slug: "modal-usaha-self-photo-studio",
    title: "Modal Usaha Self Photo Studio: Rincian Biaya & Cara Hitung Balik Modal",
    description: "Berapa modal usaha self photo studio? Rincian pos biaya, contoh hitungan sesi per hari sampai balik modal, paket, dan sistem booking yang perlu disiapkan.",
    keywords: ["modal usaha self photo studio", "usaha self photo studio", "modal usaha studio foto", "buka usaha self photo studio", "proposal usaha self photo studio"],
    datePublished: "2026-12-19",
    readingMinutes: 7,
    excerpt: "Pos biaya yang perlu disiapkan, contoh hitungan balik modal, dan cara mengatur sesi supaya jadwal tidak kacau.",
    body: [
      { type: "p", text: "Metro TV (Mei 2026) mengutip pelaku industri yang memperkirakan modal awal self photo studio sekitar Rp50 juta sampai Rp100 juta. Angka itu berasal dari penyedia perangkat, jadi pakai sebagai gambaran awal, lalu hitung sendiri sesuai lokasi dan konsepmu." },
      { type: "h2", text: "Pos biaya yang perlu dihitung" },
      { type: "table", head: ["Pos biaya", "Isinya", "Sifat"], rows: [["Tempat", "Sewa, deposit, renovasi, pengatur suhu ruangan", "Awal dan bulanan"], ["Alat foto", "Kamera, lensa, lampu, pemicu jarak jauh, monitor", "Awal"], ["Latar dan properti", "Backdrop, kursi, kostum, hiasan musiman", "Awal, diperbarui berkala"], ["Cetak", "Printer foto, kertas, tinta, bingkai", "Awal dan per sesi"], ["Operasional", "Gaji, listrik, internet, kebersihan", "Bulanan"], ["Pemasaran dan sistem", "Iklan, konten, aplikasi booking dan kasir", "Bulanan"]] },
      { type: "h2", text: "Contoh hitungan balik modal" },
      { type: "p", text: "Ini contoh dengan angka asumsi, ganti dengan angkamu sendiri. Misalnya modal awal Rp75 juta, biaya bulanan Rp12 juta, dan harga rata-rata Rp100.000 per sesi." },
      { type: "ul", items: ["Menutup biaya bulanan: Rp12 juta dibagi Rp100.000 sama dengan 120 sesi sebulan, atau 4 sesi per hari.", "Balik modal dalam 12 bulan: tambah Rp6,25 juta per bulan, jadi sekitar 183 sesi sebulan atau 6 sampai 7 sesi per hari.", "Dengan sesi 30 menit dan jeda 10 menit, satu ruang yang buka 10 jam bisa menampung sampai 15 sesi sehari."] },
      { type: "p", text: "Kalau hitunganmu butuh lebih dari separuh kapasitas setiap hari, termasuk hari kerja, turunkan biaya atau naikkan harga sebelum menandatangani sewa.", link: {"href": "/blog/cara-menentukan-harga-sewa-per-jam", "label": "Baca cara menentukan harga sewa studio."} },
      { type: "h2", text: "Susun paket yang mudah dipilih" },
      { type: "ul", items: ["Paket singkat 15 sampai 30 menit untuk 1 sampai 2 orang.", "Paket grup atau keluarga dengan durasi lebih panjang.", "Tambahan seperti orang ekstra, cetak foto, dan ganti latar.", "Harga khusus hari kerja untuk mengisi jam sepi."] },
      { type: "h2", text: "Atur jadwal sejak hari pertama" },
      { type: "p", text: "Sesi yang pendek membuat jadwal cepat rumit. Satu pelanggan terlambat bisa menggeser semua sesi berikutnya. Sisakan jeda antar sesi, minta DP saat memesan, dan tulis aturan keterlambatan di halaman booking." },
      { type: "p", text: "Bookinaja menyediakan halaman booking untuk studio: pelanggan memilih paket dan jam kosong, membayar DP, lalu kamu melihat semuanya di satu jadwal.", link: {"href": "/aplikasi-booking-studio", "label": "Lihat aplikasi booking studio foto."} },
      { type: "h2", text: "Daftar cek sebelum buka" },
      { type: "ul", items: ["Uji alur lengkap dari pelanggan datang sampai menerima foto.", "Siapkan kamera atau pemicu cadangan.", "Foto contoh hasil untuk setiap latar.", "Pasang link booking di Instagram, TikTok, dan Google Maps.", "Catat dari mana setiap pelanggan mengetahui studiomu."] },
    ],
    faqs: [
      { q: "Berapa modal awal usaha self photo studio?", a: "Perkiraan yang dikutip Metro TV pada Mei 2026 adalah sekitar Rp50 juta sampai Rp100 juta. Sewa tempat dan renovasi biasanya paling memengaruhi totalnya." },
      { q: "Apakah self photo studio butuh fotografer?", a: "Umumnya tidak, karena pelanggan mengambil fotonya sendiri. Kamu tetap butuh orang untuk menyambut pelanggan, menyiapkan ruang, dan membantu kendala alat." },
      { q: "Bagaimana cara mengatur booking self photo studio?", a: "Gunakan halaman booking yang menampilkan jam kosong dan menerima DP, supaya jadwal tidak bentrok dan pelanggan tidak perlu menunggu balasan chat." },
    ],
    ctaHref: "/aplikasi-booking-studio",
    ctaLabel: "Lihat aplikasi booking studio",
  },
];

export const blogSlugs = blogPosts.map((p) => p.slug);

export function getBlogPost(slug: string): BlogPost | undefined {
  return blogPosts.find((p) => p.slug === slug);
}
