import type { Metadata } from "next";
import Link from "next/link";
import { Roboto_Condensed } from "next/font/google";
import { notFound } from "next/navigation";
import { DEMO_ENABLED } from "./data";

const condensed = Roboto_Condensed({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-wi" });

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
    <div className={`${condensed.variable} flex min-h-dvh flex-col bg-white text-[#2b2b2b]`} style={{ colorScheme: "light" }}>
      <p className="bg-[#2f4f4f] px-4 py-2 text-center text-xs text-white">
        Halaman contoh dari Bookinaja, bukan situs resmi Warna Indonesia. Booking di sini tidak diproses.
      </p>
      <header className="sticky top-0 z-20 border-b border-[#e6efec] bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4">
          <Link href="/wi" className="font-[family-name:var(--font-wi)] text-lg font-bold tracking-wide">
            WARNA INDONESIA
          </Link>
          <nav className="flex gap-5 text-sm text-[#3f7f73]">
            <Link href="/wi#paket" className="py-2 hover:underline">Paket</Link>
            <Link href="/wi#cabang" className="py-2 hover:underline">Cabang</Link>
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-[#e6efec] px-4 py-6 text-center text-xs text-[#5f6b68]">
        Contoh alur booking, dibuat dengan Bookinaja. Paket dan harga mengikuti warnaindonesiaphoto.com.
      </footer>
    </div>
  );
}
