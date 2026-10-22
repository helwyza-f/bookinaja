"use client";

// Lonceng notifikasi di header portal customer (MIRROR lonceng header Jelajah
// mobile). Badge unread dari /user/me/notifications/unread-count — poll ringan +
// refresh saat tab kembali fokus. Ketuk → pusat notifikasi.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import api from "@/lib/api";

const POLL_MS = 60_000;

export function NotificationBell() {
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const res = await api.get("/user/me/notifications/unread-count");
      const n = Number(res.data?.count ?? res.data?.unread ?? 0);
      setUnread(Number.isFinite(n) ? n : 0);
    } catch {
      /* diam: tak login / belum tersedia */
    }
  }, []);

  useEffect(() => {
    // Tunda panggilan awal agar tak setState sinkron di body effect.
    const kick = window.setTimeout(() => void refresh(), 0);
    const id = window.setInterval(() => void refresh(), POLL_MS);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
    // refresh saat pindah halaman (mis. balik dari pusat notifikasi)
  }, [refresh, pathname]);

  const active = pathname.startsWith("/user/me/notifications");

  return (
    <Link
      href="/user/me/notifications"
      aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}
      className={cnBell(active)}
    >
      <Bell className="h-4 w-4" />
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-black leading-[18px] text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}

function cnBell(active: boolean): string {
  return [
    "relative flex h-10 w-10 items-center justify-center rounded-full border transition",
    active
      ? "border-[#2F6BFF] bg-[#2F6BFF]/10 text-[#2F6BFF]"
      : "border-[#E2E6EE] bg-white text-[#475069] hover:text-[#0D1526] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300",
  ].join(" ");
}
