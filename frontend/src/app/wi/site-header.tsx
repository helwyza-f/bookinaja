"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";

type Item = { label: string; href: string };

export function SiteHeader({ items }: { items: Item[] }) {
  const [open, setOpen] = useState(false);
  const links = (cls: string) =>
    items.map(({ label, href }) =>
      href.startsWith("/") ? (
        <Link key={label} href={href} onClick={() => setOpen(false)} className={cls}>{label}</Link>
      ) : (
        <a key={label} href={href} target="_blank" rel="noopener noreferrer" className={cls}>{label}</a>
      ),
    );
  return (
    <header className="sticky top-0 z-20 border-b border-[#e6efec] bg-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:h-[72px]">
        <Link href="/wi" className="font-[family-name:var(--font-wi)] leading-none text-[#3a3a3a]">
          <span className="block text-base font-bold sm:text-lg">WARNA INDONESIA</span>
          <span className="mt-1 block text-[9px] tracking-[0.42em] text-[#7a8a86]">PHOTOGRAPHY</span>
        </Link>
        <nav className="hidden gap-7 text-sm lg:gap-9 uppercase tracking-[0.08em] text-[#3f7f73] md:flex">{links("py-2 hover:text-[#2f6f64]")}</nav>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="wi-menu" className="flex h-11 items-center gap-3 text-[#3f7f73] md:hidden">
          MENU {open ? <X size={26} aria-hidden /> : <Menu size={26} aria-hidden />}
        </button>
      </div>
      {open ? (
        <nav id="wi-menu" className="absolute inset-x-0 top-full flex flex-col border-t border-[#e6efec] bg-white px-5 pb-3 uppercase tracking-[0.08em] text-[#3f7f73] shadow-lg md:hidden">
          {links("border-b border-[#eef4f2] py-3.5 last:border-0")}
        </nav>
      ) : null}
    </header>
  );
}
