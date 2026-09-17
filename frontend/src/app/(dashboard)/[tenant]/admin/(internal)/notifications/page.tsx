"use client";

// Halaman penuh inbox notifikasi — mirror `admin_notifications_screen.dart`
// mobile. Popover bell (notification-bell.tsx) cukup untuk peek cepat; ini
// tempat lihat semua riwayat sekaligus.
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Bell, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAdminNotifications, type AppNotification } from "@/components/dashboard/notification-bell";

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

function targetHref(n: AppNotification): string | null {
  const bookingId = n.data?.booking_id ? String(n.data.booking_id) : "";
  if (bookingId) return `/admin/bookings/${bookingId}`;
  const orderId = n.data?.order_id ? String(n.data.order_id) : "";
  if (orderId) return `/admin/kasir/pesanan/${orderId}`;
  return null;
}

export default function NotificationsPage() {
  const router = useRouter();
  const { unread, items, loading, loadList, markRead, markAllRead } = useAdminNotifications();

  useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onClickItem = (n: AppNotification) => {
    if (!n.read_at) void markRead(n.id);
    const href = targetHref(n);
    if (href) router.push(href);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Notifikasi
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Booking baru, pesanan masuk, perlu verifikasi, dan aktivitas lain.
          </p>
        </div>
        {unread > 0 ? (
          <button
            type="button"
            onClick={() => void markAllRead()}
            className="shrink-0 text-sm font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-300"
          >
            Tandai semua
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-400 dark:border-white/10">
          <Bell className="mx-auto mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
          Belum ada notifikasi.
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => onClickItem(n)}
              className={cn(
                "flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition hover:bg-slate-50 dark:hover:bg-white/[0.03]",
                n.read_at
                  ? "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]"
                  : "border-blue-200 bg-blue-50/50 dark:border-blue-500/30 dark:bg-blue-500/[0.06]",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span
                    className={cn(
                      "text-sm text-slate-900 dark:text-white",
                      !n.read_at ? "font-bold" : "font-semibold",
                    )}
                  >
                    {n.title}
                  </span>
                  {!n.read_at ? <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" /> : null}
                </span>
                {n.body ? (
                  <span className="mt-1 block text-sm text-slate-500 dark:text-slate-400">{n.body}</span>
                ) : null}
                <span className="mt-1.5 block text-xs text-slate-400">{ago(n.created_at)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
