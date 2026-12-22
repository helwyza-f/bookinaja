import Link from "next/link";
import type { ReactNode } from "react";
import {
  Aperture, ArrowRight, Award, Baby, Brush, Cake, Camera, Clock, Gem, GraduationCap, Handshake,
  Heart, HeartHandshake, IdCard, Image as ImageIcon, MapPin, PartyPopper, PawPrint, Plane, Play, Shirt, ShieldCheck, Smile,
  ThumbsUp, User, UserRound, Users, UsersRound, Zap, type LucideIcon,
} from "lucide-react";
import { BRANCHES, CATEGORIES, OFFICIAL, photo, type Category } from "./data";
import { HeroCarousel, type Slide } from "./hero-carousel";

const ICONS: Record<string, LucideIcon> = {
  user: User, couple: HeartHandshake, group: UsersRound, graduation: GraduationCap, family: Users,
  maternity: Baby, kids: Smile, id: IdCard, birthday: Cake, pet: PawPrint, camera: Camera,
  heart: Heart, rings: Gem, party: PartyPopper, holiday: Plane, gown: Shirt, mua: Brush, frame: ImageIcon, deal: Handshake,
};
const GROUPS: Category["group"][] = ["Photo Studio Package", "Self Photo Package", "Wedding Package", "Others"];

const slide = (kind: string, slug: string, title: string, text: string, cta: string, img: string, alt: string): Slide => ({
  kind, title, text, cta, alt, href: `/wi/${slug}`, image: photo(img, 480, 600),
});
const SLIDES: Slide[] = [
  slide("Personal", "personal", "Tampil paling kamu", "Foto profil baru, siap diunggah hari ini.", "Mau dong", "1524504388940-b1c1722653e1", "Potret perempuan di studio"),
  slide("Graduation", "graduation", "Rayakan hari wisuda", "Sendiri, berdua, atau bareng satu angkatan.", "Pilih paket", "1541339907198-e08756dedf3f", "Wisudawan melempar toga"),
  slide("Family", "family", "Satu frame sekeluarga", "Sampai 10 orang, bisa tambah.", "Pilih paket", "1609220136736-443140cffec6", "Ayah bersama dua anak"),
  slide("Prewedding", "prewedding", "Cerita sebelum akad", "Di studio atau di lokasi favorit kalian.", "Pilih paket", "1583939003579-730e3918a45a", "Pasangan pengantin di tengah tamu"),
  slide("Birthday", "ulang-tahun", "Tambah usia, tambah foto", "Bawa kue dan teman sebanyak yang muat.", "Pilih paket", "1530103862676-de8c9debad1d", "Balon warna-warni"),
];

const CATALOG = [
  { name: "Katalog Gaun & Jas", by: "By. Jogja Gown", cta: "Lihat Design", href: `${OFFICIAL}/katalog-jogja-gown`, image: "1519741497674-611481863552" },
  { name: "Katalog Background", by: "100+ Pilihan", cta: "Lihat Background", href: `${OFFICIAL}/katalog-background`, image: "1586023492125-27b2c045efd7" },
  { name: "MUA Wisuda", by: "By. POP", cta: "Lihat Harga", href: "/wi/mua", image: "1531746020798-e6953c6e8e04" },
  { name: "Alamat Cabang", by: `${BRANCHES.length} Cabang`, cta: "Lihat Map", href: "/wi/alamat" },
];

const REASONS: { label: string; icon: LucideIcon; tone: string }[] = [
  { label: "Expert Team", icon: UserRound, tone: "text-[#c9814f]" },
  { label: "Fast Action", icon: Clock, tone: "text-[#3f8f8b]" },
  { label: "Great Quality", icon: Award, tone: "text-[#e0843f]" },
  { label: "Great Service", icon: ThumbsUp, tone: "text-[#d9a066]" },
  { label: "Professional Studio", icon: Aperture, tone: "text-[#3f8f8b]" },
  { label: "Very Easy", icon: Zap, tone: "text-[#e0a13f]" },
  { label: "Guaranteed", icon: ShieldCheck, tone: "text-[#3f8f8b]" },
];
const PRESS = ["Tribunnews", "VIVA", "Grid", "BeritaSatu", "ANTARA News", "FIMELA"];

function Heading({ children }: { children: ReactNode }) {
  return <h2 className="py-14 text-center font-[family-name:var(--font-wi)] text-[32px] font-light text-[#0f0f0f] sm:py-20">{children}</h2>;
}

/** Link internal pakai next/link, situs resmi buka tab baru. */
function Go({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return href.startsWith("/") ? (
    <Link href={href} className={className}>{children}</Link>
  ) : (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>
  );
}

export default function WarnaIndonesiaDemoPage() {
  return (
    <>
      <HeroCarousel slides={SLIDES} />
      <h1 className="py-14 text-center font-[family-name:var(--font-wi)] text-[32px] font-light text-[#0f0f0f] sm:py-20">Studio Foto Jogja</h1>

      <div id="paket" className="mx-auto max-w-[498px] scroll-mt-24 px-4 pb-16 sm:px-0">
        {GROUPS.map((group) => (
          <section key={group} className="mb-9">
            <h2 className="font-[family-name:var(--font-wi)] text-[22px] font-bold text-[#0f0f0f]">{group}</h2>
            <ul className="mt-7 grid grid-cols-4 gap-x-1 gap-y-6">
              {CATEGORIES.filter((c) => c.group === group).map((c) => {
                const Icon = ICONS[c.icon] ?? Camera;
                return (
                  <li key={c.slug}>
                    <Go href={c.href ?? `/wi/${c.slug}`} className="group flex flex-col items-center gap-2.5 text-center">
                      <span className="flex h-[68px] w-[68px] items-center justify-center rounded-full bg-[#eaf5f1] text-[#5fa99c] transition-colors group-hover:bg-[#d3eae3] sm:h-[72px] sm:w-[72px]">
                        <Icon size={36} strokeWidth={1.3} aria-hidden />
                      </span>
                      <span className="font-[family-name:var(--font-wi)] text-[15px] font-light leading-tight text-[#555]">{c.name}</span>
                    </Go>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        <ul className="mt-20 grid grid-cols-2 gap-5 sm:grid-cols-3 sm:gap-6">
          {CATALOG.map((c) => (
            <li key={c.name}>
              <Go href={c.href} className="group block overflow-hidden rounded-xl border border-[#e6eeec] bg-white">
                {c.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo(c.image, 320, 300)} alt="" loading="lazy" className="aspect-[16/15] w-full rounded-xl object-cover" />
                ) : (
                  <span className="flex aspect-[16/15] items-center justify-center rounded-xl bg-[#eef1f3] bg-[linear-gradient(35deg,transparent_47%,#fff_47%,#fff_53%,transparent_53%),linear-gradient(120deg,transparent_48%,#fff_48%,#fff_52%,transparent_52%)] bg-[length:64px_64px,90px_90px] text-[#5fa99c]">
                    <MapPin size={34} aria-hidden />
                  </span>
                )}
                <span className="block p-2.5 text-[13px]">
                  <span className="block text-[#444]">{c.name}</span>
                  <span className="mt-1.5 block font-bold text-[#0f0f0f]">{c.by}</span>
                  <span className="mt-3 flex h-9 items-center justify-center rounded border border-[#5fa99c] text-xs text-[#3f7f73] group-hover:bg-[#eaf5f1]">{c.cta}</span>
                </span>
              </Go>
            </li>
          ))}
        </ul>
      </div>

      <div className="bg-[#f7fafc] pb-24">
        <Heading>Kenapa Warna Indonesia?</Heading>
        <ul className="mx-auto grid max-w-[498px] grid-cols-4 gap-x-3 gap-y-7 px-4 sm:gap-x-6 sm:px-0">
          {REASONS.map(({ label, icon: Icon, tone }) => (
            <li key={label} className="text-center">
              <span className={`flex aspect-square items-center justify-center rounded-xl bg-[#eef2f5] ${tone}`}><Icon size={44} strokeWidth={1.4} aria-hidden /></span>
              <span className="mt-3 block font-[family-name:var(--font-wi)] font-light leading-tight text-[#444]">{label}</span>
            </li>
          ))}
          <li className="text-center">
            <a href={`${OFFICIAL}/mengapa-menggunakan-warna-indonesia/`} target="_blank" rel="noopener noreferrer" className="group block">
              <span className="flex aspect-square items-center justify-center rounded-xl bg-[#eef2f5] text-[#3f8f8b] group-hover:bg-[#e0ebea]">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-current"><ArrowRight size={22} aria-hidden /></span>
              </span>
              <span className="mt-3 block font-[family-name:var(--font-wi)] font-light leading-tight text-[#444]">Baca Deskripsi</span>
            </a>
          </li>
        </ul>

        <Heading>Testimoni</Heading>
        <div className="mx-auto max-w-[544px] px-4 sm:px-0">
          <a href={`${OFFICIAL}/testimoni-video/`} target="_blank" rel="noopener noreferrer" className="group block">
            <span className="relative block overflow-hidden rounded-xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo("1513694203232-719a280e022f", 1088, 612)} alt="" loading="lazy" className="aspect-video w-full object-cover" />
              <span className="absolute left-1/2 top-1/2 flex h-24 w-24 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#4c978b] shadow-lg transition-transform group-hover:scale-105">
                <Play size={32} fill="currentColor" aria-hidden />
              </span>
            </span>
            <span className="mt-7 block text-[22px] text-[#2b2b2b]">Video testimoni</span>
            <span className="mt-1 block text-lg font-light text-[#6f7a77]">Tonton di situs Warna Indonesia</span>
          </a>
          <ul className="mt-12 space-y-6">
            {["Graduation", "Family", "Self Photo"].map((paket) => (
              <li key={paket} className="rounded-2xl bg-white p-9">
                <p className="font-light leading-relaxed text-[#6b6b6b]">Contoh tempat testimoni. Ulasan asli dari pelanggan tampil di sini.</p>
                <div className="mt-5 flex items-center gap-5">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#5fa99c] bg-[#eaf5f1] text-[#5fa99c]"><User size={26} aria-hidden /></span>
                  <p><span className="block text-lg text-[#0f0f0f]">Nama pelanggan</span><span className="block text-[15px] text-[#6f7a77]">Paket {paket}</span></p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <Heading>Di Ulas Di</Heading>
        <ul className="mx-auto grid max-w-[470px] grid-cols-2 gap-5 px-4 sm:grid-cols-3 sm:gap-x-6 sm:gap-y-12 sm:px-0">
          {PRESS.map((p) => (
            <li key={p} className="flex h-[84px] items-center justify-center rounded-xl bg-white font-[family-name:var(--font-wi-head)] font-bold text-[#333] shadow-[0_18px_40px_rgba(35,70,82,0.08)]">{p}</li>
          ))}
        </ul>
        <p className="mt-24 text-center font-[family-name:var(--font-wi-head)] text-[#666]">
          <span className="block text-[69px] font-semibold leading-tight text-[#7faabb]">5.091</span>
          <span className="block text-xl">Klien kami bantu</span>
        </p>

        <div className="mt-28 flex items-center justify-center gap-16">
          <p className="max-w-[210px] text-center font-[family-name:var(--font-wi)] text-[28px] font-light leading-tight text-[#0f0f0f]">Garansi Kepuasan 100%</p>
          <Award size={118} strokeWidth={1.2} className="shrink-0 text-[#7faabb]" aria-hidden />
        </div>
      </div>
    </>
  );
}
