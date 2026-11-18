"use client";

// Pengganti push native di web: selama tab admin terbuka, notifikasi staff
// baru (event WebSocket "notification.created" di channel dashboard tenant)
// ditampilkan sebagai toast. Dipasang sekali di layout admin. Aksi pelaku
// sendiri tidak di-toast.
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { tenantDashboardChannel } from "@/lib/realtime/channels";

export function NotificationToaster() {
  const router = useRouter();
  const { user } = useAdminSession();
  const tenantId = String(user?.tenant_id || "");
  const myId = String(user?.id || "");
  const myEmail = String(user?.email || "").trim().toLowerCase();

  useRealtime({
    enabled: Boolean(tenantId),
    channels: tenantId ? [tenantDashboardChannel(tenantId)] : [],
    onEvent: (event) => {
      if (event.type !== "notification.created") return;
      const refs = event.refs || {};
      // Aturan pengecualian pelaku = push (server mengirim exclude_id + email).
      const exId = String(refs.exclude_id || "");
      const exEmail = String(refs.exclude_email || "").toLowerCase();
      if ((myId && exId === myId) || (myEmail && exEmail === myEmail)) return;

      const title = String(event.summary?.title || "Notifikasi baru");
      const body = String(event.summary?.body || "");
      const bookingId = refs.booking_id ? String(refs.booking_id) : "";
      const orderId = refs.order_id ? String(refs.order_id) : "";
      const href = bookingId
        ? `/admin/bookings/${bookingId}`
        : orderId
          ? `/admin/kasir/pesanan/${orderId}`
          : "";
      toast(title, {
        id: event.entity_id || undefined, // cegah dobel bila event terkirim ulang
        description: body,
        duration: 8000,
        action: href ? { label: "Lihat", onClick: () => router.push(href) } : undefined,
      });
    },
  });

  return null;
}
