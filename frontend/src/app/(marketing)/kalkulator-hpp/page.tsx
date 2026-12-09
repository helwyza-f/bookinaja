import type { Metadata } from "next";
import Link from "next/link";
import { HppCalculator } from "./calculator";

export const metadata: Metadata = {
  title: { absolute: "Kalkulator HPP Menu Cafe & Resto Gratis | Bookinaja" },
  description:
    "Hitung HPP (harga pokok) per porsi dari resep, lihat food cost & margin, dan dapatkan saran harga jual. Gratis, tanpa daftar, untuk cafe, resto, dan kedai.",
  keywords: [
    "kalkulator hpp",
    "cara menghitung hpp menu",
    "kalkulator hpp cafe",
    "hitung harga pokok makanan",
    "food cost calculator",
    "menentukan harga jual menu",
  ],
  alternates: { canonical: "/kalkulator-hpp" },
  openGraph: {
    type: "website",
    locale: "id_ID",
    url: "https://bookinaja.com/kalkulator-hpp",
    siteName: "Bookinaja",
    title: "Kalkulator HPP Menu Cafe & Resto Gratis",
    description:
      "Hitung HPP per porsi dari resep, food cost, margin, dan saran harga jual, gratis.",
  },
};

const FAQ = [
  {
    q: "Apa itu HPP menu?",
    a: "HPP (harga pokok penjualan) menu adalah total biaya bahan untuk membuat satu porsi. Misalnya kopi susu: biji kopi 18 g, susu 150 ml, gula aren 20 g, dan cup, semuanya dihitung dari harga beli bahan.",
  },
  {
    q: "Berapa food cost yang ideal?",
    a: "Banyak cafe dan resto menargetkan food cost 25–35% dari harga jual. Di atas itu, margin biasanya terlalu tipis untuk menutup sewa, gaji, dan biaya operasional lain.",
  },
  {
    q: "Apakah HPP sudah termasuk gaji dan sewa?",
    a: "Tidak. HPP di kalkulator ini hanya biaya bahan per porsi. Biaya tetap seperti sewa dan gaji ditutup dari selisih harga jual dan HPP (margin kotor).",
  },
  {
    q: "Bagaimana kalau harga bahan sering berubah?",
    a: "Di Bookinaja, harga beli bahan tercatat setiap kali kamu input Terima barang, dan modal per porsi ikut terhitung otomatis dari resep. Stok bahan juga terpotong setiap menu terjual.",
  },
];

export default function KalkulatorHppPage() {
  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  return (
    <main className="blog-scope min-h-screen bg-background pb-20 pt-32 md:pt-28">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }}
      />
      <div className="mx-auto max-w-5xl px-5 md:px-6">
        <p className="text-sm font-bold uppercase tracking-wider text-blue-600">
          Tools gratis
        </p>
        <h1 className="mt-2 [--fs:2.1rem] md:[--fs:2.75rem] text-foreground">
          Kalkulator HPP menu
        </h1>
        <p className="mt-3 max-w-2xl text-lg leading-8 text-slate-600 dark:text-slate-300">
          Masukkan bahan dan takaran per porsi, langsung keluar modal per
          porsi, food cost, margin, dan saran harga jual. Tanpa daftar.
        </p>

        <HppCalculator />

        <section className="mx-auto mt-20 max-w-3xl">
          <h2 className="[--fs:1.6rem] text-foreground">
            Pertanyaan seputar HPP
          </h2>
          <div className="mt-4 divide-y divide-border rounded-2xl border border-border bg-card">
            {FAQ.map((f) => (
              <details key={f.q} className="px-6 py-5">
                <summary className="cursor-pointer list-none text-base font-semibold text-foreground">
                  {f.q}
                </summary>
                <p className="mt-3 text-base leading-7 text-slate-600 dark:text-slate-300">
                  {f.a}
                </p>
              </details>
            ))}
          </div>
          <p className="mt-6 text-sm text-slate-600 dark:text-slate-400">
            Mau penjelasan lengkap dengan contoh?{" "}
            <Link
              href="/blog/cara-menghitung-hpp-menu-cafe"
              className="font-semibold text-blue-600 hover:underline"
            >
              Baca panduan menghitung HPP menu cafe
            </Link>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
