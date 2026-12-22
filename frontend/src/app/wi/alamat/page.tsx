import { MapPin } from "lucide-react";
import { getTenantUrl } from "@/lib/tenant";
import { BRANCHES, photo } from "../data";

export default function WarnaIndonesiaBranchesPage() {
  return (
    <>
      <section className="bg-gradient-to-b from-[#a9cbc6] to-[#e4f0ed]">
        <div className="mx-auto max-w-6xl px-5 py-12 sm:py-20">
          <h1 className="max-w-2xl font-[family-name:var(--font-wi-head)] text-[32px] font-bold leading-tight text-[#12302b] sm:text-5xl sm:leading-[1.2]">Cabang Studio Foto Warna Indonesia</h1>
          <p className="mt-3 text-[#2f4a45] sm:text-lg">{BRANCHES.length} cabang di Jogja dan Solo.</p>
        </div>
      </section>
      <ul className="mx-auto grid max-w-6xl gap-5 px-5 py-10 sm:gap-6 sm:py-14 md:grid-cols-2 lg:grid-cols-6">
        {BRANCHES.map((b, i) => (
          <li key={b.slug} className={`flex flex-col overflow-hidden rounded-2xl border border-[#dbe9e4] bg-white ${i < 2 ? "lg:col-span-3" : "lg:col-span-2"} ${BRANCHES.length % 2 ? "md:max-lg:last:col-span-2" : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo(b.photo, 1100, 520)} alt="" className="h-44 w-full bg-[#d5e4e0] object-cover sm:h-56" />
            <div className="flex flex-1 flex-col p-5 sm:p-6">
              <h2 className="font-[family-name:var(--font-wi)] text-2xl font-bold">{b.name}</h2>
              <p className="mt-1 text-[#5f6b68]">{b.address}</p>
              <p className="mb-6 mt-3 text-[15px] text-[#1f5a4f]">{b.types.join(", ")}</p>
              <div className="mt-auto flex gap-2.5">
                <a href={getTenantUrl(b.slug, "/")} className="flex h-12 flex-1 items-center justify-center rounded-full bg-[#1f5a4f] px-4 font-medium text-white hover:bg-[#174840]">Booking di sini</a>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`Warna Indonesia ${b.name} ${b.address}`)}`}
                  target="_blank" rel="noopener noreferrer" aria-label={`Peta cabang ${b.name}`}
                  className="flex h-12 items-center gap-2 rounded-full border border-[#3f8f83] px-4 text-[#1f5a4f] hover:bg-[#eaf5f1]"
                >
                  <MapPin size={18} aria-hidden /> Peta
                </a>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
