import Link from "next/link";
import { connection } from "next/server";
import { BookingFab } from "./booking-fab";
import { BRANCHES, CATEGORIES, COVERS, loadStartingPrices, photo, rupiah } from "./data";
import { PhotoTile } from "./photo-tile";
import { getTenantUrl } from "@/lib/tenant";

const MAIN = ["personal", "couple", "family", "graduation", "self-photo", "prewedding"];

const HERO = [
  { id: "1494790108377-be9c29b29330", alt: "Potret perempuan tersenyum", className: "h-[210px] sm:h-[370px]" },
  { id: COVERS.honeymoon, alt: "Pasangan pengantin di pantai", className: "h-[250px] sm:h-[440px]" },
  { id: COVERS.kids, alt: "Anak perempuan tertawa", className: "h-[210px] sm:h-[370px]" },
];

const STATS = [
  { value: "5.091", label: "klien kami bantu" },
  { value: String(BRANCHES.length), label: "cabang di Jogja dan Solo" },
  { value: "100%", label: "garansi kepuasan" },
];

/** Harga jutaan disingkat supaya muat di kartu kecil: Rp2,5 jt. */
const short = (n: number) => (n < 1_000_000 ? rupiah(n) : `Rp${(n / 1_000_000).toLocaleString("id-ID")} jt`);

const HEADING = "font-[family-name:var(--font-wi-head)] text-[26px] font-bold leading-tight text-[#16332d] sm:text-4xl";

export default async function WarnaIndonesiaDemoPage() {
  await connection();
  const from = await loadStartingPrices();
  const main = MAIN.flatMap((slug) => CATEGORIES.filter((c) => c.slug === slug));
  const rest = CATEGORIES.filter((c) => !MAIN.includes(c.slug));

  return (
    <>
      <section className="overflow-hidden bg-gradient-to-b from-[#a9cbc6] to-[#e4f0ed]">
        <div className="mx-auto grid max-w-6xl items-center gap-9 px-5 pt-10 sm:pt-14 lg:grid-cols-[1fr_1.15fr] lg:gap-14 lg:pt-16">
          <div className="lg:pb-16">
            <h1 className="font-[family-name:var(--font-wi-head)] text-[40px] font-bold leading-[1.08] text-[#12302b] sm:text-6xl">Studio Foto Jogja</h1>
            <p className="mt-4 max-w-md text-lg leading-relaxed text-[#29483f]">Pilih jenis foto, pilih cabang, langsung ambil jam yang kosong.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="#paket" className="flex h-12 items-center rounded-full bg-[#1f5a4f] px-7 font-medium text-white hover:bg-[#174840]">Pilih paket</Link>
              <Link href="/wi/alamat" className="flex h-12 items-center rounded-full border border-[#1f5a4f] px-7 font-medium text-[#1f5a4f] hover:bg-white/50">Lihat cabang</Link>
            </div>
          </div>
          <div className="grid grid-cols-3 items-end gap-2.5 sm:gap-5">
            {HERO.map((h) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={h.id} src={photo(h.id, 480, 860)} alt={h.alt} className={`w-full rounded-t-full bg-[#cfe0dc] object-cover ${h.className}`} />
            ))}
          </div>
        </div>
      </section>

      <section id="paket" className="mx-auto max-w-6xl scroll-mt-16 px-5 py-12 sm:py-16">
        <h2 className={HEADING}>Mau foto apa?</h2>
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:mt-8 sm:gap-5 lg:grid-cols-3">
          {main.map((c) => <li key={c.slug}><PhotoTile category={c} from={from[c.slug]} className="aspect-[4/5] sm:aspect-[4/3]" /></li>)}
        </ul>
        <ul className="mt-3 grid auto-rows-fr grid-cols-2 gap-3 sm:mt-5 sm:gap-5 md:grid-cols-3">
          {rest.map((c) => (
            <li key={c.slug} className="max-md:last:odd:col-span-2">
              <Link href={`/wi/${c.slug}`} className="flex h-full items-center gap-2.5 rounded-2xl bg-[#eef6f4] p-2 transition-colors hover:bg-[#d9ebe6] sm:gap-4 sm:p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo(COVERS[c.slug], 160, 160)} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-xl bg-[#cfe0dc] object-cover sm:h-[72px] sm:w-[72px]" />
                <span className="min-w-0">
                  <span className="block font-[family-name:var(--font-wi)] text-base font-bold leading-tight text-[#16332d] sm:text-xl">{c.name}</span>
                  {from[c.slug] ? <span className="mt-0.5 block whitespace-nowrap text-xs text-[#4c5f5a] sm:text-sm">mulai {short(from[c.slug])}</span> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <BookingFab />

      <section className="bg-[#1f4a42] text-white">
        <div className="mx-auto max-w-6xl px-5 py-12 sm:py-14">
          <dl className="grid grid-cols-3 gap-3 text-center">
            {STATS.map((s) => (
              <div key={s.label} className="flex flex-col-reverse justify-end">
                <dt className="mt-2 text-sm leading-snug text-white/85 sm:text-lg">{s.label}</dt>
                <dd className="font-[family-name:var(--font-wi-head)] text-[32px] font-bold leading-none sm:text-6xl">{s.value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-9 text-center text-sm leading-relaxed text-white/80 sm:text-base">Diulas di Tribunnews, VIVA, Grid, BeritaSatu, ANTARA News, dan FIMELA.</p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-12 sm:py-16">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 className={HEADING}>Pilih cabang terdekat</h2>
          <Link href="/wi/alamat" className="py-2 font-medium text-[#1f5a4f] underline underline-offset-4">Alamat lengkap</Link>
        </div>
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-5">
          {BRANCHES.map((b) => (
            <li key={b.slug} className="max-md:last:odd:col-span-2">
              <a href={getTenantUrl(b.slug, "/")} className="group relative block h-44 overflow-hidden rounded-2xl bg-[#cfe0dc] md:h-64">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo(b.photo, 700, 520)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none" />
                <span className="absolute inset-0 bg-gradient-to-t from-[#12302b]/90 via-[#12302b]/25 to-transparent" aria-hidden />
                <span className="absolute inset-x-0 bottom-0 p-4 text-white">
                  <span className="block font-[family-name:var(--font-wi)] text-xl font-bold leading-tight">{b.name}</span>
                  <span className="mt-0.5 block text-sm text-white/90">Lihat jadwal</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
