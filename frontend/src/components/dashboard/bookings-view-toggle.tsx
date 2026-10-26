"use client";

import Link from "next/link";
import { Calendar as CalendarIcon, LayoutGrid, List } from "lucide-react";
import { cn } from "@/lib/utils";

// Toggle view Booking: List | Okupansi | Kalender (paritas mobile bookings.dart,
// _viewToggle). Mobile memakai slider antar-panel; web memakai rute terpisah
// (/admin/bookings, /occupancy, /calendar) jadi tiap segmen jadi Link kecuali
// yang sedang aktif. Satu sumber supaya ketiga halaman tak drift.
const SEGMENTS = [
  { value: "list", label: "List", href: "/admin/bookings", icon: List },
  {
    value: "occupancy",
    label: "Okupansi",
    href: "/admin/bookings/occupancy",
    icon: LayoutGrid,
  },
  {
    value: "calendar",
    label: "Kalender",
    href: "/admin/bookings/calendar",
    icon: CalendarIcon,
  },
] as const;

export type BookingsView = (typeof SEGMENTS)[number]["value"];

export function BookingsViewToggle({ active }: { active: BookingsView }) {
  return (
    <div className="flex flex-1 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
      {SEGMENTS.map((seg) => {
        const Icon = seg.icon;
        const on = seg.value === active;
        const base =
          "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition";
        if (on) {
          return (
            <span
              key={seg.value}
              className={cn(
                base,
                "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white",
              )}
            >
              <Icon className="h-4 w-4 text-[var(--bookinaja-600)]" />
              {seg.label}
            </span>
          );
        }
        return (
          <Link
            key={seg.value}
            href={seg.href}
            className={cn(
              base,
              "text-slate-400 hover:text-slate-600 dark:hover:text-slate-200",
            )}
          >
            <Icon className="h-4 w-4" />
            {seg.label}
          </Link>
        );
      })}
    </div>
  );
}
