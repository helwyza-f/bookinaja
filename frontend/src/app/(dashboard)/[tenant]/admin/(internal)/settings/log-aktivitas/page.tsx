"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Banknote,
  CalendarClock,
  History,
  Rocket,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  UserRound,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import api from "@/lib/api";

// Log Aktivitas (owner) - mirror mobile `activity_log_screen.dart`. Membaca
// GET /admin/settings/activity (tenant_audit_logs): siapa mengubah apa & kapan.

type ActivityEntry = {
  action: string;
  actor_name: string;
  actor_email: string;
  resource_type: string;
  created_at: string | null;
};

const ACTION_LABELS: Record<string, string> = {
  create_staff: "Menambah staff",
  update_staff: "Mengubah staff",
  delete_staff: "Menghapus staff",
  create_role: "Membuat peran",
  update_role: "Mengubah peran",
  delete_role: "Menghapus peran",
  update_profile: "Mengubah profil bisnis",
  publish_tenant: "Menerbitkan bisnis",
  unpublish_tenant: "Menyembunyikan bisnis",
  update_payment_methods: "Mengubah metode pembayaran",
  update_settings: "Mengubah pengaturan",
  booking_confirmed: "Mengonfirmasi booking",
  booking_active: "Memulai sesi",
  booking_completed: "Menyelesaikan sesi",
  booking_cancelled: "Membatalkan booking",
  booking_no_show: "Menandai tidak hadir",
  booking_rescheduled: "Menjadwalkan ulang booking",
  booking_deposit_recorded: "Mencatat DP booking",
  booking_deposit_override: "Override DP booking",
  pos_order_created: "Membuat order kasir",
  pos_order_deleted: "Menghapus order kasir",
  expense_created: "Mencatat biaya",
  expense_updated: "Mengubah biaya",
  expense_deleted: "Menghapus biaya",
};

const actionLabel = (action: string) =>
  ACTION_LABELS[action] || action.replace(/_/g, " ").trim();

const actionIcon = (action: string): LucideIcon => {
  if (action.includes("staff")) return UserRound;
  if (action.includes("role")) return ShieldCheck;
  if (action.includes("publish")) return Rocket;
  if (action.includes("payment")) return Banknote;
  if (action.includes("profile") || action.includes("settings")) return SlidersHorizontal;
  if (action.startsWith("booking")) return CalendarClock;
  if (action.startsWith("pos")) return Store;
  if (action.startsWith("expense")) return Banknote;
  return History;
};

const actorOf = (e: ActivityEntry) =>
  e.actor_name?.trim() || e.actor_email?.trim() || "Sistem";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const whenLabel = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diffMs = Date.now() - d.getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} mnt lalu`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} hari lalu`;
  const hm = `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} · ${hm}`;
};

export default function ActivityLogPage() {
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/admin/settings/activity");
      const rows = Array.isArray(res.data?.items) ? res.data.items : [];
      setItems(
        rows.map((r: Record<string, unknown>) => ({
          action: String(r.action ?? ""),
          actor_name: String(r.actor_name ?? ""),
          actor_email: String(r.actor_email ?? ""),
          resource_type: String(r.resource_type ?? ""),
          created_at: r.created_at ? String(r.created_at) : null,
        })),
      );
    } catch {
      setError("Gagal memuat log aktivitas");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-950 dark:text-white">Log aktivitas</h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Siapa mengubah apa &amp; kapan - perubahan staff, peran, pengaturan, dan publikasi.
        </p>
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[64px] animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 py-12 text-center dark:border-white/10">
          <WifiOff className="h-9 w-9 text-red-500" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            Coba lagi
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 py-14 text-center dark:border-white/15">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 dark:bg-white/[0.06]">
            <History className="h-7 w-7 text-slate-400" />
          </div>
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">Belum ada aktivitas</div>
            <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
              Perubahan staff, peran, dan pengaturan akan tercatat di sini.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((e, i) => {
            const Icon = actionIcon(e.action);
            const when = whenLabel(e.created_at);
            return (
              <div
                key={i}
                className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0f0f17]"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    {actionLabel(e.action)}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                    {actorOf(e)}
                    {when ? ` · ${when}` : ""}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
