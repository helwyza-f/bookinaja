"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarOff, Plus, Trash2 } from "lucide-react";
import api from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

// 0=Minggu .. 6=Sabtu (ikut Go time.Weekday & backend).
const DAY_LABELS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

type WeeklyHour = {
  weekday: number;
  is_closed: boolean;
  is_24h: boolean;
  open_time: string;
  close_time: string;
};

type DateOverride = {
  on_date: string;
  is_closed: boolean;
  is_24h: boolean;
  open_time: string;
  close_time: string;
  note: string;
};

type Payload = { per_day_enabled?: boolean; weekly: WeeklyHour[]; overrides: DateOverride[] };

function defaultWeekly(): WeeklyHour[] {
  return Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    is_closed: false,
    is_24h: false,
    open_time: "09:00",
    close_time: "22:00",
  }));
}

export function WeeklyHoursEditor() {
  const [perDay, setPerDay] = useState(false);
  const [weekly, setWeekly] = useState<WeeklyHour[]>(defaultWeekly());
  const [overrides, setOverrides] = useState<DateOverride[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingWeekly, setSavingWeekly] = useState(false);

  // Form "tanggal libur / khusus" baru.
  const [newDate, setNewDate] = useState("");
  const [newClosed, setNewClosed] = useState(true);
  const [newOpen, setNewOpen] = useState("09:00");
  const [newClose, setNewClose] = useState("22:00");
  const [newNote, setNewNote] = useState("");
  const [savingOverride, setSavingOverride] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<Payload>("/admin/operating-hours");
      const w = res.data?.weekly;
      setPerDay(res.data?.per_day_enabled === true);
      setWeekly(Array.isArray(w) && w.length === 7 ? w : defaultWeekly());
      setOverrides(Array.isArray(res.data?.overrides) ? res.data.overrides : []);
    } catch {
      toast.error("Gagal memuat jam operasional");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patchDay = (weekday: number, patch: Partial<WeeklyHour>) => {
    setWeekly((prev) => prev.map((d) => (d.weekday === weekday ? { ...d, ...patch } : d)));
  };

  const saveWeekly = async () => {
    setSavingWeekly(true);
    try {
      await api.put("/admin/operating-hours", { per_day_enabled: perDay, weekly });
      toast.success(perDay ? "Jadwal per hari disimpan" : "Kembali ke jam tetap");
      await load();
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal menyimpan jam operasional";
      toast.error(msg);
    } finally {
      setSavingWeekly(false);
    }
  };

  const addOverride = async () => {
    if (!newDate) {
      toast.error("Pilih tanggal dulu");
      return;
    }
    setSavingOverride(true);
    try {
      await api.post("/admin/operating-hours/overrides", {
        on_date: newDate,
        is_closed: newClosed,
        is_24h: false,
        open_time: newClosed ? "" : newOpen,
        close_time: newClosed ? "" : newClose,
        note: newNote,
      });
      toast.success("Tanggal khusus disimpan");
      setNewDate("");
      setNewNote("");
      setNewClosed(true);
      await load();
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal menyimpan tanggal khusus";
      toast.error(msg);
    } finally {
      setSavingOverride(false);
    }
  };

  const removeOverride = async (date: string) => {
    try {
      await api.delete(`/admin/operating-hours/overrides/${date}`);
      toast.success("Tanggal khusus dihapus");
      setOverrides((prev) => prev.filter((o) => o.on_date !== date));
    } catch {
      toast.error("Gagal menghapus tanggal khusus");
    }
  };

  if (loading) {
    return <div className="text-sm text-slate-500 dark:text-slate-400">Memuat jadwal…</div>;
  }

  return (
    <div className="space-y-6">
      {/* Mode: jam tetap (default) vs jadwal per hari */}
      <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]">
        <div>
          <p className="text-sm font-semibold text-slate-950 dark:text-white">Atur jam berbeda tiap hari</p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {perDay
              ? "Jadwal per hari aktif — menggantikan jam tetap di atas untuk perhitungan slot."
              : "Nonaktif — tenant memakai jam tetap di atas untuk semua hari."}
          </p>
        </div>
        <Switch checked={perDay} onCheckedChange={setPerDay} />
      </div>

      {/* Jadwal mingguan per hari (hanya saat mode per-hari aktif) */}
      {perDay && (
      <div>
        <p className="text-sm font-semibold text-slate-950 dark:text-white">Jadwal per hari</p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Atur jam buka/tutup tiap hari, atau tandai hari libur.
        </p>
        <div className="mt-4 space-y-2">
          {weekly.map((day) => (
            <div
              key={day.weekday}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]"
            >
              <span className="w-20 shrink-0 text-sm font-semibold text-slate-950 dark:text-white">
                {DAY_LABELS[day.weekday]}
              </span>
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Switch
                  checked={!day.is_closed}
                  onCheckedChange={(v) => patchDay(day.weekday, { is_closed: !v })}
                />
                {day.is_closed ? "Tutup" : "Buka"}
              </label>
              {!day.is_closed && (
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <Switch
                    checked={day.is_24h}
                    onCheckedChange={(v) => patchDay(day.weekday, { is_24h: v })}
                  />
                  24 jam
                </label>
              )}
              {!day.is_closed && !day.is_24h && (
                <div className="flex items-center gap-2">
                  <Input
                    type="time"
                    value={day.open_time || "09:00"}
                    onChange={(e) => patchDay(day.weekday, { open_time: e.target.value })}
                    className="w-28"
                  />
                  <span className="text-slate-400">–</span>
                  <Input
                    type="time"
                    value={day.close_time || "22:00"}
                    onChange={(e) => patchDay(day.weekday, { close_time: e.target.value })}
                    className="w-28"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      )}

      <div>
        <Button onClick={() => void saveWeekly()} disabled={savingWeekly}>
          {savingWeekly ? "Menyimpan…" : perDay ? "Simpan jadwal per hari" : "Simpan (pakai jam tetap)"}
        </Button>
      </div>

      {/* Tanggal libur / khusus */}
      <div className="border-t border-slate-200 pt-6 dark:border-white/10">
        <p className="text-sm font-semibold text-slate-950 dark:text-white">Tanggal libur / khusus</p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Pengecualian untuk tanggal tertentu (libur nasional, event). Menimpa jadwal mingguan.
        </p>

        {overrides.length > 0 && (
          <div className="mt-4 space-y-2">
            {overrides.map((o) => (
              <div
                key={o.on_date}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]"
              >
                <div className="flex items-center gap-3">
                  <CalendarOff className="h-4 w-4 text-rose-500" />
                  <div>
                    <p className="text-sm font-semibold text-slate-950 dark:text-white">{o.on_date}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {o.is_closed ? "Tutup" : o.is_24h ? "24 jam" : `${o.open_time} – ${o.close_time}`}
                      {o.note ? ` · ${o.note}` : ""}
                    </p>
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => void removeOverride(o.on_date)}>
                  <Trash2 className="h-4 w-4 text-rose-500" />
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 grid gap-3 rounded-xl border border-dashed border-slate-300 p-4 dark:border-white/15 sm:grid-cols-2">
          <div className="space-y-2">
            <Label className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-500 dark:text-slate-300">
              Tanggal
            </Label>
            <Input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-500 dark:text-slate-300">
              Status
            </Label>
            <label className="flex h-10 items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <Switch checked={newClosed} onCheckedChange={setNewClosed} />
              {newClosed ? "Tutup seharian" : "Buka dengan jam khusus"}
            </label>
          </div>
          {!newClosed && (
            <div className="flex items-end gap-2 sm:col-span-2">
              <div className="space-y-2">
                <Label className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-500 dark:text-slate-300">
                  Buka
                </Label>
                <Input type="time" value={newOpen} onChange={(e) => setNewOpen(e.target.value)} className="w-28" />
              </div>
              <span className="pb-2.5 text-slate-400">–</span>
              <div className="space-y-2">
                <Label className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-500 dark:text-slate-300">
                  Tutup
                </Label>
                <Input type="time" value={newClose} onChange={(e) => setNewClose(e.target.value)} className="w-28" />
              </div>
            </div>
          )}
          <div className="space-y-2 sm:col-span-2">
            <Label className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-500 dark:text-slate-300">
              Catatan (opsional)
            </Label>
            <Input value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder="Libur Idul Fitri" />
          </div>
          <div className="sm:col-span-2">
            <Button variant="outline" onClick={() => void addOverride()} disabled={savingOverride}>
              <Plus className="mr-1 h-4 w-4" />
              {savingOverride ? "Menyimpan…" : "Tambah tanggal"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
