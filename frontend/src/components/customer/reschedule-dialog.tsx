"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type BusySlot = { start: number; end: number };

const toMin = (hhmm?: string) => {
  const [h, m] = String(hhmm || "0:0").split(":");
  return (parseInt(h, 10) || 0) * 60 + (parseInt(m, 10) || 0);
};
const fmtMin = (min: number) => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

// Ubah jadwal booking oleh customer (paritas RescheduleSheet mobile): pilih
// tanggal → slot tersedia (dari /availability) → konfirmasi.
export function RescheduleDialog({
  open,
  onOpenChange,
  bookingId,
  durationMinutes,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  durationMinutes: number;
  onDone?: () => void;
}) {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const dates = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(today, i)), [today]);

  const [date, setDate] = useState<Date>(today);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<BusySlot[]>([]);
  const [openMin, setOpenMin] = useState(8 * 60);
  const [closeMin, setCloseMin] = useState(22 * 60);
  const [interval, setIntervalMin] = useState(30);
  const [selected, setSelected] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadAvailability = useCallback(
    async (d: Date) => {
      setLoading(true);
      setSelected(null);
      try {
        const ds = format(d, "yyyy-MM-dd");
        const res = await api.get(`/user/me/bookings/${bookingId}/availability?date=${ds}`);
        const data = res.data || {};
        const rawBusy: any[] = Array.isArray(data.busy_slots) ? data.busy_slots : [];
        setBusy(rawBusy.map((b) => ({ start: toMin(b.start_time), end: toMin(b.end_time) })));
        setOpenMin(toMin(data.open_time || "08:00"));
        let close = toMin(data.close_time || "22:00");
        if (close <= toMin(data.open_time || "08:00")) close += 24 * 60; // overnight
        setCloseMin(close);
        setIntervalMin(Number(data.slot_interval_minutes) || 30);
      } catch {
        toast.error("Gagal memuat jadwal tersedia");
      } finally {
        setLoading(false);
      }
    },
    [bookingId],
  );

  useEffect(() => {
    if (open) {
      setDate(today);
      void loadAvailability(today);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const slots = useMemo(() => {
    const out: { startMin: number; available: boolean }[] = [];
    const now = new Date();
    const isToday = date.toDateString() === today.toDateString();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const step = Math.max(interval, 15);
    for (let s = openMin; s + durationMinutes <= closeMin; s += step) {
      const overlaps = busy.some((b) => s < b.end && s + durationMinutes > b.start);
      const past = isToday && s < nowMin;
      out.push({ startMin: s, available: !overlaps && !past });
    }
    return out;
  }, [openMin, closeMin, interval, durationMinutes, busy, date, today]);

  const submit = async () => {
    if (selected == null) return;
    setSubmitting(true);
    try {
      const start = new Date(date);
      start.setMinutes(selected); // selected bisa >=1440 → otomatis geser ke besok
      const end = new Date(start.getTime() + durationMinutes * 60000);
      await api.post(`/user/me/bookings/${bookingId}/reschedule`, {
        start_time: start.toISOString(),
        end_time: end.toISOString(),
      });
      toast.success("Jadwal diubah");
      onOpenChange(false);
      onDone?.();
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal mengubah jadwal";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const availableCount = slots.filter((s) => s.available).length;

  return (
    <Dialog open={open} onOpenChange={(o) => !submitting && onOpenChange(o)}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ubah jadwal</DialogTitle>
          <DialogDescription>Pilih tanggal &amp; jam mulai baru yang tersedia.</DialogDescription>
        </DialogHeader>

        {/* Tanggal */}
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {dates.map((d) => {
            const active = d.toDateString() === date.toDateString();
            return (
              <button
                key={d.toISOString()}
                type="button"
                onClick={() => {
                  setDate(d);
                  void loadAvailability(d);
                }}
                className={cn(
                  "flex min-w-[52px] shrink-0 flex-col items-center rounded-2xl border px-2.5 py-2 text-center",
                  active
                    ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[var(--bookinaja-500)]/10 dark:text-[var(--bookinaja-200)]"
                    : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
                )}
              >
                <span className="text-[10px] font-semibold uppercase">
                  {format(d, "EEE", { locale: idLocale })}
                </span>
                <span className="text-base font-semibold">{format(d, "d")}</span>
              </button>
            );
          })}
        </div>

        {/* Slot */}
        <div className="min-h-[88px]">
          {loading ? (
            <p className="py-6 text-center text-sm text-slate-400">Memuat slot…</p>
          ) : availableCount === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">
              Tak ada slot tersedia di tanggal ini.
            </p>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {slots
                .filter((s) => s.available)
                .map((s) => {
                  const active = selected === s.startMin;
                  return (
                    <button
                      key={s.startMin}
                      type="button"
                      onClick={() => setSelected(s.startMin)}
                      className={cn(
                        "rounded-xl border py-2 text-sm font-semibold tabular-nums",
                        active
                          ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
                          : "border-[var(--bookinaja-200)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200",
                      )}
                    >
                      {fmtMin(s.startMin)}
                    </button>
                  );
                })}
            </div>
          )}
        </div>

        <DialogFooter className="mt-1 gap-2 border-0 bg-transparent p-0 sm:gap-2 sm:px-0">
          <Button
            variant="outline"
            className="h-11 rounded-xl"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Batal
          </Button>
          <Button
            className="h-11 rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-500)]"
            onClick={submit}
            disabled={submitting || selected == null}
          >
            {submitting ? "Menyimpan..." : "Ubah jadwal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
