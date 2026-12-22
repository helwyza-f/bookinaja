import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BRANCHES, CATEGORIES, loadOffers } from "../data";
import { PackagePicker } from "./package-picker";

export default async function WarnaIndonesiaPackagePage({ params }: { params: Promise<{ jenis: string }> }) {
  const { jenis } = await params;
  const category = CATEGORIES.find((c) => c.slug === jenis);
  if (!category || category.href) notFound();
  const sections = category.sections ? await loadOffers(category) : [];

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-6">
      <Link href="/wi#paket" className="inline-flex items-center gap-1.5 py-2 text-sm text-[#3f7f73] hover:underline">
        <ArrowLeft size={16} aria-hidden /> Semua jenis foto
      </Link>
      <h1 className="mt-3 font-[family-name:var(--font-wi)] text-4xl font-bold text-[#0f0f0f]">{category.name}</h1>
      {category.people ? <p className="mt-1 text-[#5f6b68]">{category.people}</p> : null}

      {category.priceList ? (
        <>
          <ul className="mt-8 max-w-2xl divide-y divide-[#dbe9e4] border-y border-[#dbe9e4]">
            {category.priceList.map((p) => (
              <li key={p.name + p.detail} className="flex items-baseline justify-between gap-4 py-4">
                <div>
                  <p className="font-bold">{p.name}</p>
                  <p className="text-sm text-[#5f6b68]">{p.detail}</p>
                </div>
                <p className="shrink-0 font-bold text-[#3f7f73]">{p.price}</p>
              </li>
            ))}
          </ul>
          <p className="mt-5 max-w-2xl text-sm text-[#5f6b68]">
            {category.priceNote ?? "Lokasi dan susunan acara dibahas dulu dengan tim, jadi paket ini belum bisa dibooking online."}
          </p>
        </>
      ) : sections.length ? (
        <PackagePicker sections={sections} branches={BRANCHES.map((b) => ({ ...b }))} />
      ) : (
        <p className="mt-8 text-[#5f6b68]">Paket belum bisa dimuat. Coba muat ulang halaman ini.</p>
      )}
    </div>
  );
}
