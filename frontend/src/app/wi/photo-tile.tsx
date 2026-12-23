import Link from "next/link";
import { COVERS, photo, rupiah, type Category } from "./data";

/** Kartu foto jenis paket: nama dan harga mulai di atas foto. */
export function PhotoTile({ category: c, from, className = "" }: { category: Category; from?: number; className?: string }) {
  return (
    <Link href={`/wi/${c.slug}`} className={`group relative block overflow-hidden rounded-2xl bg-[#cfe0dc] ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo(COVERS[c.slug], 760, 760)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none" />
      <span className="absolute inset-0 bg-gradient-to-t from-[#12302b]/90 via-[#12302b]/25 to-transparent" aria-hidden />
      <span className="absolute inset-x-0 bottom-0 p-3.5 text-white sm:p-5">
        <span className="block font-[family-name:var(--font-wi)] text-xl font-bold leading-tight sm:text-2xl">{c.name}</span>
        {from ? <span className="mt-0.5 block text-sm text-white/90 sm:text-base">mulai {rupiah(from)}</span> : null}
      </span>
    </Link>
  );
}
