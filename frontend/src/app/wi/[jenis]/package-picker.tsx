"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import type { PackOffer, SectionOffer } from "../data";

const rupiah = (n: number) => `Rp${n.toLocaleString("id-ID")}`;

type Branch = { slug: string; name: string; address: string };

export function PackagePicker({ sections, branches }: { sections: SectionOffer[]; branches: Branch[] }) {
  const [picked, setPicked] = useState<{ pack: PackOffer; studio?: string; onsite?: boolean } | null>(null);
  const branchRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (picked) branchRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [picked]);

  return (
    <>
      {sections.map((section, i) => (
        <section key={section.title ?? i} className="mt-9">
          {section.title ? (
            <h2 className="font-[family-name:var(--font-wi)] text-2xl font-bold">{section.title}</h2>
          ) : null}
          {section.note ? <p className="text-sm text-[#5f6b68]">{section.note}</p> : null}
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {section.packs.map((pack) => {
              const active = picked?.pack.key === pack.key;
              return (
                <button
                  key={pack.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPicked({ pack, studio: section.title, onsite: section.onsite })}
                  className={`flex flex-col rounded-lg border-2 p-5 text-left transition-colors ${
                    active ? "border-[#4f9d8d] bg-[#eaf5f1]" : "border-[#e1ebe8] bg-white hover:border-[#9fcabf]"
                  }`}
                >
                  <span className="font-[family-name:var(--font-wi)] text-xl font-bold">{pack.label}</span>
                  <span className="mt-1 flex items-baseline gap-2">
                    <span className="text-xl font-bold text-[#3f7f73]">{rupiah(pack.price)}</span>
                    {pack.normal ? <s className="text-sm text-[#6f7a77]">{rupiah(pack.normal)}</s> : null}
                  </span>
                  <ul className="mt-4 space-y-1.5 text-sm text-[#4a4a4a]">
                    {pack.points.map((p) => (
                      <li key={p} className="flex gap-2">
                        <Check size={16} className="mt-0.5 shrink-0 text-[#4f9d8d]" aria-hidden /> {p}
                      </li>
                    ))}
                  </ul>
                  <span className="mt-auto pt-5 text-sm font-bold text-[#3f7f73]">{active ? "Dipilih" : "Pilih paket ini"}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      {picked ? (
        <section ref={branchRef} className="mt-10 scroll-mt-20 rounded-lg bg-[#f4f9f7] p-5 sm:p-7">
          <h2 className="font-[family-name:var(--font-wi)] text-2xl font-bold">{picked.onsite ? "Pilih jadwal" : "Pilih cabang"}</h2>
          <p className="text-sm text-[#5f6b68]">
            {[picked.studio, picked.pack.label, rupiah(picked.pack.price)].filter(Boolean).join(", ")}
          </p>
          <ul className="mt-4 grid gap-3 md:grid-cols-3">
            {branches
              .filter((b) => !picked.onsite || picked.pack.links[b.slug])
              .sort((a, b) => Number(!!picked.pack.links[b.slug]) - Number(!!picked.pack.links[a.slug]))
              .map((b) => {
              const href = picked.pack.links[b.slug];
              const body = (
                <>
                  <span>
                    <span className="block font-bold">{picked.onsite ? `Tim ${b.name}` : b.name}</span>
                    <span className="block text-sm text-[#5f6b68]">{picked.onsite ? "Datang ke lokasi kamu" : b.address}</span>
                    <span className={`mt-2 block text-sm ${href ? "font-bold text-[#3f7f73]" : "text-[#6f7a77]"}`}>
                      {href ? "Pilih jadwal" : "Paket ini tidak ada di cabang ini"}
                    </span>
                  </span>
                  {href ? <ChevronRight size={20} className="shrink-0 text-[#4f9d8d]" aria-hidden /> : null}
                </>
              );
              const box = "flex h-full items-center justify-between gap-3 rounded-lg border-2 p-4";
              return (
                <li key={b.slug}>
                  {href ? (
                    <a href={href} className={`${box} border-[#9fcabf] bg-white hover:border-[#4f9d8d]`}>{body}</a>
                  ) : (
                    <div className={`${box} border-dashed border-[#d5dfdc]`}>{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}
