"use client";

// Pengganti push native di web: selama tab admin terbuka, notifikasi inbox
// tenant yang BARU masuk ditampilkan sebagai toast. Dipasang sekali di layout
// admin (bukan di bell, yang dirender >1x). Polling ringan; tanpa izin browser.
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import api from "@/lib/api";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import type { AppNotification } from "@/components/dashboard/notification-bell";

const POLL_MS = 20_000;
const MAX_TOASTS = 3;

export function NotificationToaster() {
  const router = useRouter();
  const { user } = useAdminSession();
  const myId = String(user?.id || "");
  const myEmail = String(user?.email || "").trim().toLowerCase();
  // Tick pertama = baseline: semua notif yang sudah ada ditandai "terlihat"
  // tanpa toast (tak bergantung jam browser vs server).
  const primedRef = useRef(false);
  const seenRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;

    const isMine = (n: AppNotification) => {
      const actorId = String(n.data?.actor_user_id || "");
      const actorEmail = String(n.data?.actor_email || "").toLowerCase();
      return (myId !== "" && actorId === myId) || (myEmail !== "" && actorEmail === myEmail);
    };

    const tick = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await api.get("/notifications?limit=10");
        if (!alive) return;
        const items: AppNotification[] = Array.isArray(res.data?.items) ? res.data.items : [];
        const fresh = items
          .filter((n) => !n.read_at && !seenRef.current.has(n.id))
          .reverse(); // lama → baru
        items.forEach((n) => seenRef.current.add(n.id));
        if (!primedRef.current) {
          primedRef.current = true;
          return;
        }
        fresh
          .filter((n) => !isMine(n))
          .slice(-MAX_TOASTS)
          .forEach((n) => {
            const bookingId = n.data?.booking_id ? String(n.data.booking_id) : "";
            const orderId = n.data?.order_id ? String(n.data.order_id) : "";
            const href = bookingId
              ? `/admin/bookings/${bookingId}`
              : orderId
                ? `/admin/kasir/pesanan/${orderId}`
                : "";
            toast(n.title, {
              description: n.body,
              duration: 8000,
              action: href ? { label: "Lihat", onClick: () => router.push(href) } : undefined,
            });
          });
      } catch {
        // Diam: toast hanyalah pelengkap inbox.
      }
    };

    void tick();
    const t = setInterval(() => void tick(), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [myId, myEmail, router]);

  return null;
}
