"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export type Slide = { kind: string; title: string; text: string; cta: string; href: string; image: string; alt: string };

export function HeroCarousel({ slides }: { slides: Slide[] }) {
  const track = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const go = (i: number) => {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => go((index + 1) % slides.length), 5000);
    return () => clearTimeout(t);
  }, [index, paused, slides.length]);

  return (
    <section
      aria-label="Paket pilihan"
      className="relative px-2.5 pt-16 sm:pt-[72px]"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="absolute inset-x-0 top-0 h-[190px] bg-[#9ebcc5] sm:h-[300px]" aria-hidden />
      <div className="relative mx-auto max-w-[804px]">
        <ul
          ref={track}
          onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
          className="flex snap-x snap-mandatory overflow-x-auto rounded-lg [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {slides.map((s, i) => (
            <li key={s.title} className="flex w-full shrink-0 snap-start items-center justify-between gap-3 bg-[#ececec] px-5 py-5 sm:px-11 sm:py-11" inert={i !== index}>
              <div className="min-w-0">
                <p className="flex items-baseline gap-1.5 font-bold text-[#555]">
                  <span className="font-[family-name:var(--font-wi)] text-sm sm:text-[26px]">{s.kind}</span>
                  <span className="font-[family-name:var(--font-wi-script)] text-2xl font-normal sm:text-5xl">Package</span>
                </p>
                <h2 className="mt-1 max-w-[340px] font-[family-name:var(--font-wi-head)] text-xl font-bold uppercase leading-[1.05] text-[#7d918b] sm:text-[42px]">{s.title}</h2>
                <p className="mt-2 max-w-[330px] font-[family-name:var(--font-wi)] text-xs text-[#4a4a4a] sm:text-lg">{s.text}</p>
                <Link href={s.href} className="mt-4 inline-flex h-10 items-center rounded-md bg-[#5d716b] px-4 font-[family-name:var(--font-wi)] text-sm font-bold uppercase text-white hover:bg-[#4b5d58] sm:mt-8 sm:h-11 sm:px-6">
                  {s.cta}
                </Link>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.image} alt={s.alt} className="aspect-[4/5] w-[37%] max-w-[288px] shrink-0 rounded-[50%] border-[3px] border-[#7d918b] object-cover sm:border-[6px]" />
            </li>
          ))}
        </ul>
        <div className="mt-2 flex justify-center">
          {slides.map((s, i) => (
            <button key={s.title} type="button" aria-label={`Paket ${s.kind}`} aria-current={i === index} onClick={() => go(i)} className="flex h-8 w-7 items-center justify-center">
              <span className={`h-2 rounded-full transition-all ${i === index ? "w-5 bg-[#5d716b]" : "w-2 bg-[#c3d2cd]"}`} />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
