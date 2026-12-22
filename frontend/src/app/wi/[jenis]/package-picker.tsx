"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import type { PackOffer, SectionOffer } from "../data";

const rupiah = (n: number) => `Rp${n.toLocaleString("id-ID")}`;

type Branch = { slug: string; name: string; address: string };

const COLS: Record<number, string> = { 1: "sm:max-w-sm", 2: "sm:grid-cols-2", 4: "sm:grid-cols-2 lg:grid-cols-4" };

export function PackagePicker({ sections, branches }: { sections: SectionOffer[]; branches: Branch[] }) {
  const [tab, setTab] = useState(0);
  const [picked, setPicked] = useState<PackOffer | null>(null);
  const branchRef = useRef<HTMLElement>(null);
  const section = sections[tab] ?? sections[0];

  useEffect(() => {
    if (picked) branchRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [picked]);

  const open = picked ? branches.filter((b) => picked.links[b.slug]) : [];
  const closed = picked && !section.onsite ? branches.filter((b) => !picked.links[b.slug]) : [];

  return (
    <>
      {sections.length > 1 ? (
        <div role="group" aria-label="Tipe studio" className="mb-7 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] sm:gap-3 [&::-webkit-scrollbar]:hidden">
          {sections.map((s, i) => (
            <button
              key={s.title ?? i}
              type="button"
              aria-pressed={i === tab}
              onClick={() => { setTab(i); setPicked(null); }}
              className={`shrink-0 rounded-xl border-2 px-4 py-2.5 text-left transition-colors sm:px-6 sm:py-3 ${
                i === tab ? "border-[#2f6f64] bg-[#2f6f64] text-white" : "border-[#dbe9e4] bg-white text-[#2b2b2b] hover:border-[#9fcabf]"
              }`}
            >
              <span className="block font-[family-name:var(--font-wi)] text-lg font-bold leading-tight">{s.title}</span>
              <span className={`block text-xs sm:text-sm ${i === tab ? "text-white/90" : "text-[#5f6b68]"}`}>
                {s.packs.length > 1 ? "mulai " : ""}{rupiah(Math.min(...s.packs.map((p) => p.price)))}
              </span>
            </button>
          ))}
        </div>
      ) : section.title ? (
        <h2 className="mb-1 font-[family-name:var(--font-wi)] text-2xl font-bold">{section.title}</h2>
      ) : null}
      {section.note ? <p className="mb-5 text-[#4c5f5a]">{section.note}</p> : null}

      <div className={`grid gap-4 sm:gap-5 ${COLS[section.packs.length] ?? "sm:grid-cols-2 lg:grid-cols-3"}`}>
        {section.packs.map((pack) => {
          const active = picked?.key === pack.key;
          // Durasi yang sudah jadi nama paket tidak diulang di daftar isi.
          const points = pack.points.filter((p) => p.toLowerCase() !== pack.label.toLowerCase());
          return (
            <button
              key={pack.key}
              type="button"
              aria-pressed={active}
              onClick={() => setPicked(pack)}
              className={`group flex flex-col rounded-2xl border-2 p-5 text-left transition-colors sm:p-6 ${
                active ? "border-[#2f6f64] bg-[#eff8f5]" : "border-[#e1ebe8] bg-white hover:border-[#9fcabf]"
              }`}
            >
              <span className="font-[family-name:var(--font-wi)] text-xl font-bold">{pack.label}</span>
              <span className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
                <span className="text-2xl font-bold text-[#2f6f64]">{rupiah(pack.price)}</span>
                {pack.normal ? <s className="text-sm text-[#6f7a77]">{rupiah(pack.normal)}</s> : null}
              </span>
              <ul className="mb-6 space-y-2 [&:not(:empty)]:mt-4 text-[15px] text-[#4a4a4a]">
                {points.map((p) => (
                  <li key={p} className="flex gap-2">
                    <Check size={17} className="mt-[3px] shrink-0 text-[#3f8f83]" aria-hidden /> {p}
                  </li>
                ))}
              </ul>
              <span className={`mt-auto flex h-11 items-center justify-center gap-1.5 rounded-md border font-medium transition-colors ${
                active ? "border-[#2f6f64] bg-[#2f6f64] text-white" : "border-[#3f8f83] text-[#2f6f64] group-hover:bg-[#eaf5f1]"
              }`}>
                {active ? <><Check size={17} aria-hidden /> Dipilih</> : "Pilih paket ini"}
              </span>
            </button>
          );
        })}
      </div>

      {picked ? (
        <section ref={branchRef} className="mt-10 scroll-mt-24 rounded-2xl bg-[#eaf3f1] p-5 sm:p-8">
          <h2 className="font-[family-name:var(--font-wi)] text-2xl font-bold">{section.onsite ? "Pilih jadwal" : "Pilih cabang"}</h2>
          <p className="text-[#4c5f5a]">{[section.title, picked.label, rupiah(picked.price)].filter(Boolean).join(", ")}</p>
          <ul className={`mt-5 grid gap-3 ${open.length > 1 ? "md:grid-cols-2 lg:grid-cols-3" : "max-w-md"}`}>
            {open.map((b) => (
              <li key={b.slug}>
                <a href={picked.links[b.slug]} className="flex h-full items-center justify-between gap-3 rounded-xl border-2 border-transparent bg-white p-4 hover:border-[#3f8f83] sm:p-5">
                  <span>
                    <span className="block font-bold">{section.onsite ? `Tim ${b.name}` : b.name}</span>
                    <span className="block text-sm text-[#5f6b68]">{section.onsite ? "Datang ke lokasi kamu" : b.address}</span>
                    <span className="mt-2 block text-sm font-bold text-[#2f6f64]">Pilih jadwal</span>
                  </span>
                  <ChevronRight size={20} className="shrink-0 text-[#3f8f83]" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
          {closed.length ? <p className="mt-4 text-sm text-[#4c5f5a]">Paket ini tidak ada di {closed.map((b) => b.name).join(", ")}.</p> : null}
        </section>
      ) : null}
    </>
  );
}
