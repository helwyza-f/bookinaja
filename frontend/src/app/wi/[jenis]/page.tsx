import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Users } from "lucide-react";
import { CategoryLink } from "../category-link";
import { BRANCHES, CATEGORIES, COVERS, loadOffers, photo } from "../data";
import { PackagePicker } from "./package-picker";

export default async function WarnaIndonesiaPackagePage({ params }: { params: Promise<{ jenis: string }> }) {
  const { jenis } = await params;
  const category = CATEGORIES.find((c) => c.slug === jenis);
  if (!category || category.href) notFound();
  const sections = category.sections ? await loadOffers(category) : [];

  const others = CATEGORIES.filter((c) => c.slug !== category.slug);
  const related = [...others.filter((c) => c.group === category.group), ...others.filter((c) => c.group !== category.group)].slice(0, 6);

  return (
    <>
      <section className="relative flex flex-col bg-[#eaf3f1]">
        <div className="mx-auto w-full max-w-6xl px-5">
          <div className="flex flex-col justify-center py-7 sm:h-72 sm:w-1/2 sm:py-0 sm:pr-8">
            <Link href="/wi#paket" className="inline-flex items-center gap-1.5 self-start py-2 text-sm text-[#2f6f64] hover:underline">
              <ArrowLeft size={16} aria-hidden /> Semua jenis foto
            </Link>
            <h1 className="mt-2 font-[family-name:var(--font-wi)] text-4xl font-bold leading-tight text-[#0f0f0f] sm:text-5xl">{category.name}</h1>
            {category.people ? (
              <p className="mt-2 flex items-center gap-2 text-[#4c5f5a]"><Users size={18} aria-hidden /> {category.people}</p>
            ) : null}
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo(COVERS[category.slug], 1400, 560)} alt="" className="order-first h-44 w-full bg-[#d5e4e0] object-cover sm:absolute sm:inset-y-0 sm:right-0 sm:h-full sm:w-1/2" />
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
                  <p className="shrink-0 text-lg font-bold text-[#2f6f64]">{p.price}</p>
                </li>
              ))}
            </ul>
            <aside className="rounded-2xl bg-[#eaf3f1] p-6 sm:p-7">
              <p className="leading-relaxed text-[#33504a]">
                {category.priceNote ?? "Lokasi dan susunan acara dibahas dulu dengan tim, jadi paket ini belum bisa dibooking online."}
              </p>
              {category.priceCta ? (
                <Link href={category.priceCta.href} className="mt-5 flex h-12 items-center justify-center rounded-md bg-[#2f6f64] px-5 font-medium text-white hover:bg-[#25594f]">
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
          <h2 className="font-[family-name:var(--font-wi)] text-[22px] font-bold">Jenis foto lain</h2>
          <ul className="mt-7 grid grid-cols-3 gap-x-1 gap-y-6 sm:grid-cols-6">
            {related.map((c) => <li key={c.slug}><CategoryLink category={c} /></li>)}
          </ul>
        </div>
      </section>
    </>
  );
}
