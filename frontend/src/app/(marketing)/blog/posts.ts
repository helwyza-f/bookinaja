// Artikel blog untuk trafik long-tail SEO. Konten data-driven (tanpa MDX)
// supaya ringan dan type-safe. Dirender oleh blog/[slug]/page.tsx dan
// didaftarkan ke sitemap lewat `blogSlugs`.

export type Block =
  | { type: "p"; text: string }
  | { type: "h2"; text: string }
  | { type: "ul"; items: string[] };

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
        text: "Masalah dobel booking hampir selalu berasal dari jadwal yang tersebar — ada yang di chat, ada di buku, ada di kepala. Langkah pertama adalah memindahkan semua sesi ke satu kalender yang bisa dilihat seluruh tim secara real-time.",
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
        text: "Menu cafe sering berubah — ada menu musiman, promo, dan add-on. Pastikan kamu bisa menambah atau mengubah menu dan harga sendiri tanpa ribet.",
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
      "Bingung pilih aplikasi booking atau kasir? Panduan menentukan mode yang tepat untuk bisnismu — reservasi saja, kasir saja, atau booking + kasir.",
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
        text: "Kamu tidak harus memutuskan selamanya. Di Bookinaja, mode bisa diubah seiring bisnis berkembang — mulai dari satu mode, lalu aktifkan yang lain saat dibutuhkan.",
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
];

export const blogSlugs = blogPosts.map((p) => p.slug);

export function getBlogPost(slug: string): BlogPost | undefined {
  return blogPosts.find((p) => p.slug === slug);
}
