"use client";

// Integrasi Google Calendar - sinkron booking ke satu kalender "Bookinaja – <bisnis>"
// di akun Google owner (scope calendar.app.created: Bookinaja hanya mengelola
// kalender buatannya sendiri). Mirror mobile `google_calendar_screen.dart`.

import { useCallback, useEffect, useState } from "react";
import { CalendarCheck2, CalendarX2, ExternalLink, Loader2, RefreshCw, Unplug, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import type { AxiosError } from "axios";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

type Status = {
  connected: boolean;
  available: boolean;
  google_email?: string;
  status?: string;
  last_error?: string;
  last_synced_at?: string | null;
  calendar_url?: string;
};

function fmtTime(s?: string | null) {
  if (!s) return "belum pernah";
  return new Date(s).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export default function GoogleCalendarSettingsPage() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"connect" | "sync" | "disconnect" | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get("/admin/integrations/google-calendar");
      setSt(res.data);
    } catch {
      toast.error("Gagal memuat status Google Calendar");
    }
  }, []);

  useEffect(() => {
    // Hasil kembali dari Google (?gcal=ok|error|cancelled).
    const q = new URLSearchParams(window.location.search);
    const r = q.get("gcal");
    if (r) {
      if (r === "ok") toast.success("Google Calendar terhubung", { description: "Booking akan muncul dalam beberapa detik." });
      else if (r === "cancelled") toast("Koneksi dibatalkan");
      else toast.error("Gagal menghubungkan", { description: q.get("gcal_msg") || undefined });
      window.history.replaceState(null, "", window.location.pathname);
    }
    void load();
  }, [load]);

  const connect = async () => {
    setBusy("connect");
    try {
      const res = await api.post("/admin/integrations/google-calendar/connect", {
        return_to: window.location.origin + window.location.pathname,
      });
      window.location.href = String(res.data?.auth_url || "");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal memulai koneksi");
      setBusy(null);
    }
  };

  const sync = async () => {
    setBusy("sync");
    try {
      const res = await api.post("/admin/integrations/google-calendar/sync");
      setSt(res.data);
      toast.success("Sinkron selesai");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Sinkron gagal");
      await load();
    } finally {
      setBusy(null);
    }
  };

  const disconnect = () =>
    toast("Putuskan Google Calendar?", {
      description: "Booking baru tak lagi dikirim. Kalender & event yang sudah ada di Google tidak dihapus.",
      action: {
        label: "Putuskan",
        onClick: async () => {
          setBusy("disconnect");
          try {
            await api.post("/admin/integrations/google-calendar/disconnect");
            await load();
            toast.success("Google Calendar diputuskan");
          } catch {
            toast.error("Gagal memutuskan");
          } finally {
            setBusy(null);
          }
        },
      },
      cancel: { label: "Batal", onClick: () => {} },
    });

  if (!st) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  const hasError = st.connected && st.status === "error";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card
        className={cn(
          "rounded-[1.75rem] p-6",
          st.connected && !hasError
            ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/20 dark:bg-emerald-500/[0.06]"
            : "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]",
        )}
      >
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "rounded-xl p-2.5",
              st.connected && !hasError
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "bg-slate-100 text-slate-500 dark:bg-white/5",
            )}
          >
            {st.connected ? <CalendarCheck2 className="h-6 w-6" /> : <CalendarX2 className="h-6 w-6" />}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-slate-950 dark:text-white">
              {st.connected ? "Google Calendar terhubung" : "Hubungkan Google Calendar"}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {st.connected
                ? `Booking disinkronkan otomatis ke kalender "Bookinaja" di akun Google di bawah. Bagikan kalender itu ke staf dari Google Calendar supaya semua bisa melihat jadwal.`
                : "Setiap booking baru, jadwal ulang, atau batal langsung muncul di Google Calendar dalam hitungan detik. Bookinaja membuat kalender khusus - kalender pribadimu tidak disentuh."}
            </p>

            {st.connected && st.google_email && (
              <div className="mt-4 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-orange-500 text-sm font-semibold uppercase text-white">
                  {st.google_email.charAt(0)}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Akun Google terhubung</p>
                  <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">{st.google_email}</p>
                </div>
              </div>
            )}

            {hasError && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{st.last_error || "Sinkron bermasalah."}</span>
              </div>
            )}

            {st.connected && (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Sinkron terakhir: {fmtTime(st.last_synced_at)}</p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {!st.connected || hasError ? (
                <Button size="sm" onClick={() => void connect()} disabled={!st.available || busy !== null} className="gap-2">
                  {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarCheck2 className="h-4 w-4" />}
                  {st.connected ? "Hubungkan ulang" : "Hubungkan Google Calendar"}
                </Button>
              ) : null}
              {st.connected && (
                <>
                  <Button size="sm" variant="outline" onClick={() => void sync()} disabled={busy !== null} className="gap-2">
                    {busy === "sync" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    Sinkron sekarang
                  </Button>
                  {st.calendar_url && (
                    <Button size="sm" variant="outline" asChild className="gap-2">
                      <a href={st.calendar_url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-4 w-4" />
                        Buka kalender
                      </a>
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={disconnect} disabled={busy !== null} className="gap-2 text-rose-600">
                    <Unplug className="h-4 w-4" />
                    Putuskan
                  </Button>
                </>
              )}
            </div>
            {(!st.connected || hasError) && st.available && (
              <p className="mt-3 rounded-xl bg-blue-50 px-3 py-2 text-xs leading-relaxed text-blue-800 dark:bg-blue-500/10 dark:text-blue-200">
                Di layar Google nanti, <b>centang izin &ldquo;Make secondary Google Calendars…&rdquo;</b> lalu tekan
                Continue. Tanpa centang itu, kalender tidak bisa dibuat.
              </p>
            )}
            {!st.available && (
              <p className="mt-3 text-xs text-slate-500">Integrasi belum tersedia di server ini.</p>
            )}
          </div>
        </div>
      </Card>

      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-white/10 dark:bg-[#0f0f17] dark:text-slate-300">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Cara kerja</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Booking yang akan datang (hingga 4 bulan ke depan) muncul sebagai event: [nama resource] nama pelanggan.</li>
          <li>Jadwal ulang ikut berpindah; booking batal atau dihapus otomatis hilang dari kalender.</li>
          <li>Ubah booking dari Bookinaja, bukan dari Google - perubahan di Google akan tertimpa saat sinkron.</li>
          <li>Pelanggan juga bisa menyimpan jadwalnya sendiri lewat tombol &quot;Simpan ke Google Calendar&quot; di detail booking.</li>
        </ul>
      </Card>
    </div>
  );
}
