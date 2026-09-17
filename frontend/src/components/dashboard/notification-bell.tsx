"use client";

// Inbox notifikasi tenant (admin/staff) — mirror `admin_notifications_screen.dart`
// mobile. Backend /notifications sudah lama dipakai mobile (feed bersama:
// booking baru, perlu verifikasi, pesanan masuk, ulasan, dll); web sebelumnya
// tak punya bell/inbox sama sekali.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  Bell,
  CalendarCheck,
  ClipboardCheck,
  ShoppingBag,
  Star,
  Timer,
  Wallet,
} from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export type AppNotification = {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read_at?: string | null;
  created_at: string;
};

const ago = (iso: string) => {
  const d = Date.now() - new Date(iso).getTime();
  const min = Math.floor(d / 60000);
  if (min < 1) return "Baru saja";
  if (min < 60) return `${min} menit lalu`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} jam lalu`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days} hari lalu`;
  const d2 = new Date(iso);
  return `${d2.getDate()}/${d2.getMonth() + 1}/${d2.getFullYear()}`;
};

function visual(type: string) {
  if (type === "payment.awaiting_verification" || type === "order.awaiting_verification")
    return { icon: ClipboardCheck, cls: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300" };
  if (type === "booking.created")
    return { icon: CalendarCheck, cls: "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300" };
  if (type === "booking.cancelled" || type === "booking.expired")
    return { icon: AlertCircle, cls: "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300" };
  if (type === "review.created")
    return { icon: Star, cls: "bg-yellow-50 text-yellow-600 dark:bg-yellow-500/10 dark:text-yellow-300" };
  if (type === "session.overtime")
    return { icon: Timer, cls: "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300" };
  if (type === "daily_close_reminder")
    return { icon: Wallet, cls: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300" };
  if (type.endsWith(".created"))
    return { icon: ShoppingBag, cls: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300" };
  return { icon: Bell, cls: "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400" };
}

/** Tautan tujuan notif, mirror `NotificationRouter` mobile (subset relevan utk web). */
function targetHref(n: AppNotification): string | null {
  const bookingId = n.data?.booking_id ? String(n.data.booking_id) : "";
  if (bookingId) return `/admin/bookings/${bookingId}`;
  const orderId = n.data?.order_id ? String(n.data.order_id) : "";
  if (orderId) return `/admin/kasir/pesanan/${orderId}`;
  return null;
}

export function useAdminNotifications() {
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(false);

  const loadUnread = useCallback(async () => {
    try {
      const res = await api.get("/notifications/unread-count");
      setUnread(Number(res.data?.unread) || 0);
    } catch {
      // Diam-diam gagal — bell tetap tampil tanpa badge, bukan error blocking.
    }
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/notifications?limit=50");
      setItems(Array.isArray(res.data?.items) ? res.data.items : []);
      setUnread(Number(res.data?.unread) || 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUnread();
    const t = setInterval(() => void loadUnread(), 45_000);
    return () => clearInterval(t);
  }, [loadUnread]);

  const markRead = useCallback(async (id: string) => {
    setItems((cur) => cur.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)));
    setUnread((u) => Math.max(0, u - 1));
    try {
      await api.post("/notifications/read", { id });
    } catch {
      // Optimistic — biarkan, list akan koreksi diri saat reload berikutnya.
    }
  }, []);

  const markAllRead = useCallback(async () => {
    setItems((cur) => cur.map((n) => ({ ...n, read_at: n.read_at || new Date().toISOString() })));
    setUnread(0);
    try {
      await api.post("/notifications/read-all");
    } catch {
      // sama seperti markRead
    }
  }, []);

  return { unread, items, loading, loadList, markRead, markAllRead };
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { unread, items, loading, loadList, markRead, markAllRead } = useAdminNotifications();

  const onOpenChange = (v: boolean) => {
    setOpen(v);
    if (v) void loadList();
  };

  const onClickItem = (n: AppNotification) => {
    if (!n.read_at) void markRead(n.id);
    const href = targetHref(n);
    setOpen(false);
    if (href) router.push(href);
  };

  const hasUnread = items.some((n) => !n.read_at);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--admin-line)] bg-white text-slate-500 transition hover:border-[var(--bookinaja-300)] hover:text-[var(--bookinaja-600)] dark:bg-slate-950 dark:text-slate-300 dark:hover:border-[rgba(74,141,255,0.35)] dark:hover:text-[var(--bookinaja-200)]"
          aria-label="Notifikasi"
        >
          <Bell className="h-4 w-4" />
          {unread > 0 ? (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-white/10">
          <span className="text-sm font-bold text-slate-900 dark:text-white">Notifikasi</span>
          {hasUnread ? (
            <button
              type="button"
              onClick={() => void markAllRead()}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-300"
            >
              Tandai semua
            </button>
          ) : null}
        </div>
        <div className="max-h-[400px] overflow-y-auto">
          {loading ? (
            <div className="p-6 text-center text-xs text-slate-400">Memuat…</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">Belum ada notifikasi.</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {items.map((n) => {
                const { icon: Icon, cls } = visual(n.type);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onClickItem(n)}
                    className={cn(
                      "flex w-full items-start gap-2.5 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-white/[0.03]",
                      !n.read_at && "bg-blue-50/40 dark:bg-blue-500/[0.04]",
                    )}
                  >
                    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", cls)}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span
                          className={cn(
                            "text-[13px] text-slate-900 dark:text-white",
                            !n.read_at ? "font-bold" : "font-semibold",
                          )}
                        >
                          {n.title}
                        </span>
                        {!n.read_at ? <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" /> : null}
                      </span>
                      {n.body ? (
                        <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500 dark:text-slate-400">
                          {n.body}
                        </span>
                      ) : null}
                      <span className="mt-1 block text-[11px] text-slate-400">{ago(n.created_at)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <Link
          href="/admin/notifications"
          onClick={() => setOpen(false)}
          className="block border-t border-slate-100 px-4 py-2.5 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 dark:border-white/10 dark:text-slate-400 dark:hover:text-white"
        >
          Lihat semua
        </Link>
      </PopoverContent>
    </Popover>
  );
}
