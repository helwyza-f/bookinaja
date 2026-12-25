// /llms.txt - ringkasan situs untuk AI assistant (ChatGPT, Claude, Perplexity,
// Gemini, dll.) sesuai konvensi llmstxt.org. Dibangun dari data landing
// use-case & blog supaya selalu sinkron saat konten bertambah.
import { useCases } from "../(marketing)/_use-case/data";
import { blogPosts } from "../(marketing)/blog/posts";

const BASE = "https://bookinaja.com";

export const revalidate = 86400;

export function GET() {
  const lines: string[] = [
    "# Bookinaja",
    "",
    "> Bookinaja adalah aplikasi booking online dan kasir (POS) untuk bisnis di Indonesia, dalam satu sistem. Bisa dipakai dalam tiga mode: Booking saja, Kasir/POS saja, atau Booking + Kasir. Cocok untuk studio foto, lapangan olahraga, salon & barbershop, ruang meeting, rental, gaming hub, cafe, restoran, dan toko.",
    "",
    "Fakta utama:",
    "- Pelanggan booking sendiri lewat link (tanpa install aplikasi), memilih slot kosong, dan membayar DP online; slot terkunci otomatis sehingga tidak ada double booking.",
    "- Kasir/POS di HP, tablet, atau browser; pembayaran tunai, transfer, dan QRIS; struk lewat printer thermal Bluetooth.",
    "- Fitur lain: pesan di meja (QR self-order), stok & resep dengan HPP, loyalti kartu stempel & member, kode promo, paket khusus jam atau hari tertentu, sesi kas & tutup shift, pengingat WhatsApp ke pelanggan, pengingat sesi untuk staff, pertanyaan booking kustom, sinkron Google Calendar, data pelanggan, dan laporan.",
    "- Aplikasi Android untuk owner & staff tersedia di Google Play.",
    "- Gratis dicoba 30 hari tanpa kartu kredit. Paket berbayar: Starter, Pro, dan Lifetime (lihat halaman pricing).",
    "- Bahasa: Indonesia. Wilayah: Indonesia.",
    "",
    "## Halaman utama",
    `- [Bookinaja untuk bisnis](${BASE}/): ringkasan produk, fitur, dan cara mulai`,
    `- [Jelajah tempat](${BASE}/jelajah): marketplace cafe, tempat, dan jasa yang bisa dibooking/dipesan online`,
    `- [Harga & paket](${BASE}/pricing): Starter, Pro, Lifetime`,
    `- [Demo per jenis bisnis](${BASE}/demos)`,
    `- [FAQ](${BASE}/faq)`,
    `- [Tentang kami](${BASE}/tentang-kami)`,
    "",
    "## Solusi per jenis bisnis",
    ...useCases.map((u) => `- [${u.seoTitle}](${BASE}/${u.slug}): ${u.seoDescription}`),
    "",
    "## Artikel & panduan",
    ...blogPosts.map((p) => `- [${p.title}](${BASE}/blog/${p.slug}): ${p.description}`),
    "",
    "## Kontak",
    `- Website: ${BASE}`,
    "- Email: support@bookinaja.com",
    "- Instagram: https://instagram.com/bookinajacom",
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}
