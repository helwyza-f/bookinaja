"use client";

import { CalendarPlus, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadIcs, googleCalendarUrl, type CalendarEventInput } from "@/lib/calendar-links";

/** Tombol simpan jadwal booking ke kalender pelanggan (Google / Apple-Outlook .ics). */
export function AddToCalendar({ event, filename }: { event: CalendarEventInput; filename?: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto] gap-2">
      <Button
        asChild
        variant="outline"
        className="h-12 rounded-2xl border-slate-200 text-slate-700 dark:border-white/10 dark:text-slate-200"
      >
        <a href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer">
          <CalendarPlus className="mr-2 h-4 w-4" />
          Simpan ke Google Calendar
        </a>
      </Button>
      <Button
        variant="outline"
        onClick={() => downloadIcs(event, filename)}
        className="h-12 rounded-2xl border-slate-200 px-4 text-slate-700 dark:border-white/10 dark:text-slate-200"
        title="Apple Calendar / Outlook (.ics)"
      >
        <Download className="mr-1.5 h-4 w-4" />
        .ics
      </Button>
    </div>
  );
}
