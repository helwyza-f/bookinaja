import type { Metadata } from "next";
import Link from "next/link";
import { Allura, Poppins, Roboto, Roboto_Condensed } from "next/font/google";
import { CalendarDays } from "lucide-react";
import { notFound } from "next/navigation";
import { DEMO_ENABLED, OFFICIAL } from "./data";
import { SiteHeader } from "./site-header";

const condensed = Roboto_Condensed({ subsets: ["latin"], weight: ["300", "400", "700"], variable: "--font-wi" });
const heading = Poppins({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-wi-head" });
const script = Allura({ subsets: ["latin"], weight: "400", variable: "--font-wi-script" });
const body = Roboto({ subsets: ["latin"], weight: ["300", "400", "500", "700"] });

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

export default function WarnaIndonesiaDemoLayout({ children }: { children: React.ReactNode }) {
  if (!DEMO_ENABLED) notFound();
  return (
    <div className={`${condensed.variable} ${heading.variable} ${script.variable} ${body.className} flex min-h-dvh flex-col bg-white text-[#2b2b2b]`} style={{ colorScheme: "light" }}>
      <p className="bg-[#2f4f4f] px-4 py-2 text-center text-xs text-white">
        Halaman contoh dari Bookinaja, bukan situs resmi Warna Indonesia. Booking di sini tidak diproses.
      </p>
      <SiteHeader items={NAV} />
      <main className="flex-1">{children}</main>
      <footer className="bg-[#2e4652] px-5 pb-32 pt-20 text-white sm:px-24">
        <div className="font-[family-name:var(--font-wi-head)] text-sm font-semibold leading-7">
          <p className="max-w-xl">Warna Indonesia adalah merek milik Warna Indonesia Photo Team.</p>
          <p className="mt-8 max-w-xl font-normal text-white/85">
            Contoh halaman dan alur booking, dibuat dengan Bookinaja. Paket dan harga mengikuti warnaindonesiaphoto.com. Foto di halaman ini foto stok.
          </p>
        </div>
      </footer>
      <Link href="/wi#paket" className="fixed bottom-5 right-4 z-10 flex h-12 items-center gap-2 rounded-md bg-[#2f7d4f] px-5 text-[15px] font-medium text-white shadow-lg hover:bg-[#276a43]">
        <CalendarDays size={18} aria-hidden /> Booking
      </Link>
    </div>
  );
}
