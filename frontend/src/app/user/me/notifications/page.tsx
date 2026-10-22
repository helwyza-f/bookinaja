"use client";

// Pusat notifikasi customer (MIRROR customer_notifications_screen.dart).
// Sumber: GET /user/me/notifications. Ketuk → tandai dibaca (POST .../read) +
// deeplink ke booking/order bila ada di data. "Tandai semua" → .../read-all.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { EmptyState } from "@/components/customer/customer-kit";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Notif = {
  id: string;
  type?: string;
  title?: string;
  body?: string;
  data?: Record<string, unknown> | null;
  read_at?: string | null;
  created_at?: string;
};

const MON = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
function fmtDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()} · ${hh}:${mm}`;
}

function deeplink(data?: Record<string, unknown> | null): string | null {
  if (!data) return null;
  const bookingId = data.booking_id || data.bookingId;
  const orderId = data.order_id || data.orderId || data.sale_id || data.saleId;
  if (bookingId) return `/user/me/bookings/${String(bookingId)}`;
  if (orderId) return `/user/me/orders/${String(orderId)}`;
  return null;
}

export default function NotificationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<Notif[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.get("/user/me/notifications");
      setItems(res.data?.items || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasUnread = items.some((n) => !n.read_at);

  const markAll = async () => {
    setItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at || new Date().toISOString() })));
    try {
      await api.post("/user/me/notifications/read-all");
    } catch {
      toast.error("Gagal menandai dibaca");
      void load();
    }
  };

  const open = async (n: Notif) => {
    if (!n.read_at) {
      setItems((prev) => prev.map((e) => (e.id === n.id ? { ...e, read_at: new Date().toISOString() } : e)));
      try {
        await api.post("/user/me/notifications/read", { id: n.id });
      } catch {
        /* abaikan: UI sudah optimistik */
      }
    }
    const href = deeplink(n.data);
    if (href) router.push(href);
  };

  if (loading) {
    return (
      <div className="space-y-2.5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return <EmptyState title="Belum ada notifikasi. Status booking & pesananmu akan muncul di sini." />;
  }

  return (
    <div className="space-y-3">
      {hasUnread && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void markAll()}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Tandai semua dibaca
          </button>
        </div>
      )}
      <div className="space-y-2.5">
        {items.map((n) => {
          const unread = !n.read_at;
          const href = deeplink(n.data);
          return (
            <button
              key={n.id}
              type="button"
              onClick={() => void open(n)}
              className={cn(
                "flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition",
                unread
                  ? "border-blue-200 bg-blue-50/60 dark:border-blue-500/25 dark:bg-blue-500/10"
                  : "border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.02]",
                href && "hover:border-slate-300 dark:hover:border-white/20",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                  unread
                    ? "bg-blue-100 text-blue-600 dark:bg-blue-500/20 dark:text-blue-300"
                    : "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400",
                )}
              >
                <Bell className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {n.title || "Notifikasi"}
                  </span>
                  {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-blue-500" />}
                </span>
                {n.body && (
                  <span className="mt-0.5 block text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {n.body}
                  </span>
                )}
                {n.created_at && (
                  <span className="mt-1 block text-[11px] text-slate-400 dark:text-slate-500">
                    {fmtDate(n.created_at)}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
