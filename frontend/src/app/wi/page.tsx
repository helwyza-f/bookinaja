import type { ReactNode } from "react";
import {
  Aperture, ArrowRight, Award, BadgeCheck, Clock, MapPin, MessageSquareQuote, Play, ShieldCheck, ThumbsUp, UserRound, Zap,
  type LucideIcon,
} from "lucide-react";
import { BookingFab } from "./booking-fab";
import { CategoryLink, Go } from "./category-link";
import { BRANCHES, CATEGORIES, COVERS, OFFICIAL, photo, type Category } from "./data";
import { HeroCarousel, type Slide } from "./hero-carousel";

const GROUPS: Category["group"][] = ["Photo Studio Package", "Self Photo Package", "Wedding Package", "Others"];
const GROUP_NOTE: Partial<Record<Category["group"], string>> = {
  "Self Photo Package": "Foto sendiri tanpa fotografer, di studio atau photobox.",
};

const slide = (kind: string, slug: string, title: string, text: string, cta: string, alt: string): Slide => ({
  kind, title, text, cta, alt, href: `/wi/${slug}`, image: photo(COVERS[slug], 480, 600),
});
const SLIDES: Slide[] = [
  slide("Personal", "personal", "Tampil paling kamu", "Foto profil baru, siap diunggah hari ini.", "Mau dong", "Potret perempuan berjaket denim"),
  slide("Graduation", "graduation", "Rayakan hari wisuda", "Sendiri, berdua, atau bareng satu angkatan.", "Pilih paket", "Wisudawan melempar toga"),
  slide("Family", "family", "Satu frame sekeluarga", "Sampai 10 orang, bisa tambah.", "Pilih paket", "Ayah bersama dua anak"),
  slide("Prewedding", "prewedding", "Cerita sebelum akad", "Di studio atau di lokasi favorit kalian.", "Pilih paket", "Pasangan di perbukitan"),
  slide("Birthday", "ulang-tahun", "Tambah usia, tambah foto", "Ajak teman dan keluarga satu frame.", "Pilih paket", "Balon warna-warni"),
];

const CATALOG = [
  { name: "Katalog Gaun & Jas", by: "By. Jogja Gown", cta: "Lihat Design", href: `${OFFICIAL}/katalog-jogja-gown`, image: COVERS.gaun },
  { name: "Katalog Background", by: "100+ Pilihan", cta: "Lihat Background", href: `${OFFICIAL}/katalog-background`, image: "1586023492125-27b2c045efd7" },
  { name: "MUA Wisuda", by: "By. POP", cta: "Lihat Harga", href: "/wi/mua", image: COVERS.mua },
  { name: "Alamat Cabang", by: `${BRANCHES.length} Cabang`, cta: "Lihat Map", href: "/wi/alamat" },
];

const REASONS: { label: string; icon: LucideIcon; tone: string }[] = [
  { label: "Expert Team", icon: UserRound, tone: "text-[#c9814f]" },
  { label: "Fast Action", icon: Clock, tone: "text-[#3f8f8b]" },
  { label: "Great Quality", icon: Award, tone: "text-[#d9782f]" },
  { label: "Great Service", icon: ThumbsUp, tone: "text-[#c98f4f]" },
  { label: "Professional Studio", icon: Aperture, tone: "text-[#3f8f8b]" },
  { label: "Very Easy", icon: Zap, tone: "text-[#d99a2b]" },
  { label: "Guaranteed", icon: ShieldCheck, tone: "text-[#3f8f8b]" },
];
const PRESS = ["Tribunnews", "VIVA", "Grid", "BeritaSatu", "ANTARA News", "FIMELA"];

function Heading({ children }: { children: ReactNode }) {
  return <h2 className="text-center font-[family-name:var(--font-wi)] text-[30px] font-light leading-tight text-[#0f0f0f] sm:text-4xl">{children}</h2>;
}

export default function WarnaIndonesiaDemoPage() {
  return (
    <>
      <HeroCarousel slides={SLIDES} />

      <div className="px-5 pb-10 pt-8 text-center sm:pb-14 sm:pt-12">
        <h1 className="font-[family-name:var(--font-wi)] text-[32px] font-light leading-tight text-[#0f0f0f] sm:text-[42px]">Studio Foto Jogja</h1>
        <p className="mt-2 text-[#5f6b68]">Pilih jenis foto, pilih cabang, langsung ambil jam yang kosong.</p>
      </div>

      <div id="paket" className="mx-auto max-w-6xl scroll-mt-20 px-5">
        {GROUPS.map((group) => (
          <section key={group} className="grid gap-6 border-t border-[#e1ebe8] py-9 lg:grid-cols-[230px_1fr] lg:py-10">
            <h2 className="font-[family-name:var(--font-wi)] text-[22px] font-bold leading-tight text-[#0f0f0f] lg:pt-6">{group}</h2>
            <ul className="grid grid-cols-3 gap-x-1 gap-y-7 sm:grid-cols-6 sm:gap-y-8">
              {CATEGORIES.filter((c) => c.group === group).map((c) => <li key={c.slug}><CategoryLink category={c} /></li>)}
              {GROUP_NOTE[group] ? (
                <li className="col-span-2 self-center pl-3 leading-relaxed text-[#5f6b68] sm:col-span-5 sm:pl-6">{GROUP_NOTE[group]}</li>
              ) : null}
            </ul>
          </section>
        ))}
      </div>
      <BookingFab />

      <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-4 px-5 pb-16 pt-6 sm:gap-6 lg:grid-cols-4 lg:pb-24">
        {CATALOG.map((c) => (
          <li key={c.name}>
            <Go href={c.href} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#e1ebe8] bg-white transition-shadow hover:shadow-[0_14px_34px_rgba(35,70,82,0.12)]">
              {c.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo(c.image, 540, 420)} alt="" loading="lazy" className="aspect-[9/7] w-full bg-[#e6efec] object-cover" />
              ) : (
                <span className="flex aspect-[9/7] items-center justify-center bg-[#e6ecee] bg-[linear-gradient(35deg,transparent_47%,#fff_47%,#fff_53%,transparent_53%),linear-gradient(120deg,transparent_48%,#fff_48%,#fff_52%,transparent_52%)] bg-[length:84px_84px,120px_120px]">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#3f8f83] text-white shadow-md"><MapPin size={26} aria-hidden /></span>
                </span>
              )}
              <span className="flex flex-1 flex-col p-3.5 sm:p-5">
                <span className="text-sm text-[#5f6b68]">{c.name}</span>
                <span className="mt-0.5 font-bold text-[#0f0f0f] sm:text-lg">{c.by}</span>
                <span className="mt-4 flex h-10 items-center justify-center rounded-md border border-[#3f8f83] text-sm text-[#2f6f64] transition-colors group-hover:bg-[#3f8f83] group-hover:text-white">{c.cta}</span>
              </span>
            </Go>
          </li>
        ))}
      </ul>

      <section className="bg-[#f4f8f9] px-5 py-16 lg:py-20">
        <Heading>Kenapa Warna Indonesia?</Heading>
        <ul className="mx-auto mt-10 grid max-w-[1112px] grid-cols-4 gap-x-3 gap-y-7 lg:grid-cols-8 lg:gap-x-5">
          {REASONS.map(({ label, icon: Icon, tone }) => (
            <li key={label} className="text-center">
              <span className={`flex aspect-square items-center justify-center rounded-2xl bg-white ${tone}`}>
                <Icon strokeWidth={1.5} fill="currentColor" fillOpacity={0.16} className="h-9 w-9 sm:h-12 sm:w-12" aria-hidden />
              </span>
              <span className="mt-3 block font-[family-name:var(--font-wi)] leading-tight text-[#444]">{label}</span>
            </li>
          ))}
          <li className="text-center">
            <Go href={`${OFFICIAL}/mengapa-menggunakan-warna-indonesia/`} className="group block">
              <span className="flex aspect-square items-center justify-center rounded-2xl bg-[#3f8f83] text-white group-hover:bg-[#2f6f64]"><ArrowRight className="h-8 w-8" aria-hidden /></span>
              <span className="mt-3 block font-[family-name:var(--font-wi)] leading-tight text-[#444]">Baca Deskripsi</span>
            </Go>
          </li>
        </ul>
      </section>

      <section className="px-5 py-16 lg:py-20">
        <Heading>Testimoni</Heading>
        <div className="mx-auto mt-10 grid max-w-[1112px] gap-5 lg:grid-cols-[1.7fr_1fr] lg:gap-6">
          <Go href={`${OFFICIAL}/testimoni-video/`} className="group relative block overflow-hidden rounded-2xl bg-[#2e4652]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo(COVERS["self-photo"], 1200, 675)} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover sm:aspect-video" />
            <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/10" aria-hidden />
            <span className="absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white pl-1 text-[#3f8f83] shadow-lg transition-transform group-hover:scale-105">
              <Play size={28} fill="currentColor" aria-hidden />
            </span>
            <span className="absolute inset-x-6 bottom-5 text-white">
              <span className="block text-xl font-medium">Video testimoni</span>
              <span className="block text-sm text-white/85">Tonton di situs Warna Indonesia</span>
            </span>
          </Go>
          <div className="flex flex-col justify-center rounded-2xl bg-[#eaf5f1] p-7 lg:p-9">
            <MessageSquareQuote size={40} strokeWidth={1.4} className="text-[#3f8f83]" aria-hidden />
            <p className="mt-5 font-[family-name:var(--font-wi)] text-2xl leading-snug text-[#24443e]">Ulasan pelanggan tampil di sini.</p>
            <p className="mt-3 leading-relaxed text-[#4c5f5a]">Bagian ini contoh. Isinya diambil dari ulasan asli pelanggan setelah sesi foto selesai.</p>
          </div>
        </div>
      </section>

      <section className="border-t border-[#e1ebe8] px-5 py-14">
        <Heading>Di Ulas Di</Heading>
        <ul className="mx-auto mt-8 grid max-w-[1112px] grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 lg:gap-4">
          {PRESS.map((p) => (
            <li key={p} className="flex h-20 items-center justify-center rounded-xl bg-[#f4f8f9] font-[family-name:var(--font-wi-head)] font-bold text-[#4a5a5f]">{p}</li>
          ))}
        </ul>
      </section>

      <section className="px-5 pb-16 lg:pb-24">
        <div className="mx-auto grid max-w-[1112px] divide-y divide-white/50 rounded-2xl bg-[#9ebcc5] text-[#1f3640] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <p className="px-6 py-9 text-center font-[family-name:var(--font-wi-head)] lg:py-12">
            <span className="block text-6xl font-semibold leading-none">5.091</span>
            <span className="mt-3 block text-lg">Klien kami bantu</span>
          </p>
          <div className="flex items-center justify-center gap-6 px-6 py-9 lg:py-12">
            <BadgeCheck strokeWidth={1.2} className="h-20 w-20 shrink-0" fill="#ffffff" fillOpacity={0.55} aria-hidden />
            <p className="max-w-[190px] font-[family-name:var(--font-wi)] text-[28px] leading-tight">Garansi Kepuasan 100%</p>
          </div>
        </div>
      </section>
    </>
  );
}
