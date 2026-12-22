"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";

/** Tombol kembali ke daftar paket. Muncul setelah daftar paket terlewati, hilang di footer. */
export function BookingFab() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const paket = document.getElementById("paket");
    const footer = document.querySelector("footer");
    if (!paket || !footer) return;
    let passed = false;
    let atFooter = false;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.target === footer) atFooter = e.isIntersecting;
        else passed = !e.isIntersecting && e.boundingClientRect.top < 0;
      }
      setShow(passed && !atFooter);
    });
    io.observe(paket);
    io.observe(footer);
    return () => io.disconnect();
  }, []);
  if (!show) return null;
  return (
    <Link href="/wi#paket" className="fixed bottom-5 right-4 z-10 flex h-12 items-center gap-2 rounded-full bg-[#1f5a4f] px-5 text-[15px] font-medium text-white shadow-lg hover:bg-[#174840]">
      <CalendarDays size={18} aria-hidden /> Pilih paket
    </Link>
  );
}
