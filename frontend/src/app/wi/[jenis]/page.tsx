import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Users } from "lucide-react";
import { BRANCHES, CATEGORIES, COVERS, loadOffers, photo, rupiah } from "../data";
import { PhotoTile } from "../photo-tile";
import { PackagePicker } from "./package-picker";

export default async function WarnaIndonesiaPackagePage({ params }: { params: Promise<{ jenis: string }> }) {
  const { jenis } = await params;
  const category = CATEGORIES.find((c) => c.slug === jenis);
  if (!category) notFound();
  const sections = category.sections ? await loadOffers(category) : [];

  const prices = sections.flatMap((s) => s.packs.map((p) => p.price));

  const others = CATEGORIES.filter((c) => c.slug !== category.slug);
  const related = [...others.filter((c) => c.group === category.group), ...others.filter((c) => c.group !== category.group)].slice(0, 6);

  return (
    <>
      <section className="relative flex flex-col bg-gradient-to-b from-[#a9cbc6] to-[#e4f0ed]">
        <div className="mx-auto w-full max-w-6xl px-5">
          <div className="flex flex-col justify-center py-7 sm:h-80 sm:w-1/2 sm:py-0 sm:pr-8">
            <Link href="/wi#paket" className="inline-flex items-center gap-1.5 self-start py-2 text-sm text-[#1f5a4f] hover:underline">
              <ArrowLeft size={16} aria-hidden /> Semua jenis foto
            </Link>
            <h1 className="mt-2 font-[family-name:var(--font-wi-head)] text-[34px] font-bold leading-[1.1] text-[#12302b] sm:text-5xl">{category.name}</h1>
            {prices.length ? <p className="mt-3 text-lg text-[#29483f]">Mulai <strong>{rupiah(Math.min(...prices))}</strong></p> : null}
            {category.people ? (
              <p className="mt-1 flex items-center gap-2 text-[#29483f]"><Users size={18} aria-hidden /> {category.people}</p>
            ) : null}
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo(COVERS[category.slug], 1400, 700)} alt="" className="order-first h-52 w-full bg-[#d5e4e0] object-cover object-[50%_30%] sm:absolute sm:inset-y-0 sm:right-0 sm:h-full sm:w-1/2 sm:rounded-l-full" />
      </section>

      <div className="mx-auto max-w-6xl px-5 pb-16 pt-8 sm:pt-12">
        {category.priceList ? (
          <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px] lg:gap-10">
            <ul className="divide-y divide-[#dbe9e4] rounded-2xl border border-[#dbe9e4]">
              {category.priceList.map((p) => (
                <li key={p.name + p.detail} className="flex items-center justify-between gap-4 px-5 py-4 sm:px-7 sm:py-5">
                  <div>
                    <p className="font-[family-name:var(--font-wi)] text-lg font-bold">{p.name}</p>
                    <p className="text-sm text-[#5f6b68]">{p.detail}</p>
                  </div>
                  <p className="shrink-0 text-lg font-bold text-[#1f5a4f]">{p.price}</p>
                </li>
              ))}
            </ul>
            <aside className="rounded-2xl bg-[#eaf3f1] p-6 sm:p-7">
              <p className="leading-relaxed text-[#33504a]">
                {category.priceNote ?? "Lokasi dan susunan acara dibahas dulu dengan tim, jadi paket ini belum bisa dibooking online."}
              </p>
              {category.priceCta ? (
                <Link href={category.priceCta.href} className="mt-5 flex h-12 items-center justify-center rounded-full bg-[#1f5a4f] px-5 font-medium text-white hover:bg-[#174840]">
                  {category.priceCta.label}
                </Link>
              ) : null}
            </aside>
          </div>
        ) : sections.length ? (
          <PackagePicker sections={sections} branches={BRANCHES.map(({ slug, name, address }) => ({ slug, name, address }))} />
        ) : (
          <p className="text-[#5f6b68]">Paket belum bisa dimuat. Coba muat ulang halaman ini.</p>
        )}
      </div>

      <section className="border-t border-[#e1ebe8] px-5 py-12">
        <div className="mx-auto max-w-[1112px]">
          <h2 className="font-[family-name:var(--font-wi-head)] text-2xl font-bold text-[#16332d]">Jenis foto lain</h2>
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
            {related.map((c) => <li key={c.slug}><PhotoTile category={c} className="aspect-[4/3] lg:aspect-square" /></li>)}
          </ul>
        </div>
      </section>
    </>
  );
}
