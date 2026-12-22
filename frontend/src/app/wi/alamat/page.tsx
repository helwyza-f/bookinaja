import { MapPin } from "lucide-react";
import { getTenantUrl } from "@/lib/tenant";
import { BRANCHES, photo } from "../data";

export default function WarnaIndonesiaBranchesPage() {
  return (
    <>
      <section className="bg-gradient-to-b from-[#b1cbc8] to-[#cddfdc] px-5 pb-16 pt-24 sm:px-[136px] sm:pb-24 sm:pt-40">
        <h1 className="max-w-3xl font-[family-name:var(--font-wi-head)] text-4xl font-bold leading-snug text-[#1a1a1a] sm:text-6xl sm:leading-[1.4]">Cabang Studio Foto Warna Indonesia</h1>
      </section>
      <ul className="mx-auto max-w-[762px] space-y-12 px-4 py-20 sm:py-24">
        {BRANCHES.map((b) => (
          <li key={b.slug} className="mx-auto max-w-[762px]">
            <div className="relative overflow-hidden rounded-2xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo(b.photo, 1524, 600)} alt="" loading="lazy" className="h-[210px] w-full object-cover sm:h-[300px]" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/45 to-black/0" aria-hidden />
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`Warna Indonesia ${b.name} ${b.address}`)}`}
                target="_blank" rel="noopener noreferrer" aria-label={`Peta cabang ${b.name}`}
                className="absolute right-4 top-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#d3eae3] text-[#3f8f8b] hover:bg-white"
              >
                <MapPin size={26} fill="currentColor" stroke="#d3eae3" aria-hidden />
              </a>
              <div className="absolute inset-x-5 bottom-5 flex flex-wrap items-end justify-between gap-3 text-white">
                <div>
                  <h2 className="text-xl font-medium uppercase">{b.name}</h2>
                  <p className="text-sm text-white/90">{b.address}</p>
                </div>
                <a href={getTenantUrl(b.slug, "/")} className="flex h-11 items-center rounded-md bg-white px-5 text-sm font-bold text-[#2f6f64] hover:bg-[#eaf5f1]">Booking di sini</a>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
