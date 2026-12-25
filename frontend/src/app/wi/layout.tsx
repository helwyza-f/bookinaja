import type { Metadata } from "next";
import localFont from "next/font/local";
import { notFound } from "next/navigation";
import { branchUrl, BRANCHES, CATEGORIES, DEMO_ENABLED, OFFICIAL } from "./data";
import { SiteHeader } from "./site-header";

// Font disimpan di repo, bukan next/font/google: unduhan dari Google saat build
// kadang gagal ("queries have exactly one entry") dan menggagalkan deploy.
const condensed = localFont({ src: "./fonts/roboto-condensed-latin.woff2", weight: "300 700", variable: "--font-wi" });
const heading = localFont({
  src: [
    { path: "./fonts/poppins-400-latin.woff2", weight: "400" },
    { path: "./fonts/poppins-600-latin.woff2", weight: "600" },
    { path: "./fonts/poppins-700-latin.woff2", weight: "700" },
  ],
  variable: "--font-wi-head",
});
const body = localFont({ src: "./fonts/roboto-latin.woff2", weight: "300 700" });

const NAV = [
  { label: "Paket", href: "/wi#paket" },
  { label: "Blog", href: `${OFFICIAL}/blog/` },
  { label: "Alamat", href: "/wi/alamat" },
  { label: "Kontak", href: `${OFFICIAL}/hubungi-kami/` },
  { label: "Karir", href: `${OFFICIAL}/career/` },
  { label: "Talent Center", href: `${OFFICIAL}/sharekebaikan/` },
];

export const metadata: Metadata = {
  title: "Demo Booking Warna Indonesia",
  description: "Contoh alur booking online untuk Warna Indonesia, dibuat oleh Bookinaja.",
  robots: { index: false, follow: false },
  openGraph: {
    title: "Demo Booking Warna Indonesia",
    description: "Contoh alur booking online, dibuat oleh Bookinaja.",
  },
};

function FooterList({ title, items, wide }: { title: string; items: { label: string; href: string }[]; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2 sm:col-span-1" : ""}>
      <p className="font-bold">{title}</p>
      <ul className={`mt-2 ${wide ? "grid grid-cols-2 gap-x-6 sm:block" : ""}`}>
        {items.map((i) => (
          <li key={i.label}>
            <a href={i.href} className="inline-block py-1.5 text-white/80 hover:text-white hover:underline">{i.label}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function WarnaIndonesiaDemoLayout({ children }: { children: React.ReactNode }) {
  if (!DEMO_ENABLED) notFound();
  return (
    <div className={`${condensed.variable} ${heading.variable} ${body.className} flex min-h-dvh flex-col bg-white text-[#2b2b2b]`} style={{ colorScheme: "light" }}>
      <p className="bg-[#16332d] px-4 py-2 text-center text-xs text-white">
        Halaman contoh dari Bookinaja, bukan situs resmi Warna Indonesia. Booking di sini masuk ke sistem booking cabang.
      </p>
      <SiteHeader items={NAV} />
      <main className="flex-1">{children}</main>
      <footer className="bg-[#16332d] text-white">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-9 px-5 py-12 text-sm sm:grid-cols-3 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:py-14">
          <div className="col-span-2 sm:col-span-3 lg:col-span-1">
            <p className="font-[family-name:var(--font-wi)] text-xl font-bold tracking-wide">WARNA INDONESIA</p>
            <p className="mt-3 max-w-xs leading-relaxed text-white/80">Studio foto dan self photo. Pilih paket, pilih cabang, langsung ambil jam yang kosong.</p>
          </div>
          <FooterList title="Paket" items={["couple", "family", "graduation", "self-photo", "prewedding"].map((slug) => ({ label: CATEGORIES.find((c) => c.slug === slug)?.name ?? slug, href: `/wi/${slug}` }))} />
          <FooterList title="Cabang" items={BRANCHES.map((b) => ({ label: b.name, href: branchUrl(b.slug, "/#catalog") }))} />
          <FooterList title="Situs resmi" wide items={[...NAV.filter((n) => !n.href.startsWith("/")), { label: "Katalog background", href: `${OFFICIAL}/katalog-background` }, { label: "Kerja sama", href: `${OFFICIAL}/hubungi-kami/` }].filter((n) => n.label !== "Kontak")} />
        </div>
        <p className="border-t border-white/15 px-5 py-6 text-center text-xs leading-relaxed text-white/75">
          Contoh halaman dan alur booking, dibuat dengan Bookinaja. Warna Indonesia adalah merek milik Warna Indonesia Photo Team. Paket dan harga mengikuti warnaindonesiaphoto.com, foto memakai foto stok.
        </p>
      </footer>
    </div>
  );
}
