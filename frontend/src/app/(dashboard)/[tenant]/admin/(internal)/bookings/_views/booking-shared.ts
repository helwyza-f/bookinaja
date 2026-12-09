import type { RealtimeEvent } from "@/lib/realtime/event-types";

// Tipe & helper bersama untuk ketiga view Booking (List / Okupansi / Kalender)
// dalam satu halaman - paritas bookings.dart mobile (satu layar, tiga panel).

export type BookingRow = {
  id: string;
  customer_name: string;
  customer_phone: string;
  resource_name: string;
  start_time: string;
  created_at?: string;
  created_by_name?: string;
  end_time: string;
  status: string;
  payment_status?: string;
  deposit_override_active?: boolean;
  deposit_amount?: number;
  balance_due?: number;
  grand_total?: number;
  paid_amount?: number;
  total_resource: number;
  total_fnb: number;
  customer_note?: string | null;
};

export function formatIDR(value: number) {
  return new Intl.NumberFormat("id-ID").format(value);
}

export function getBookingTotal(booking: BookingRow) {
  return Number(booking.total_resource || 0) + Number(booking.total_fnb || 0);
}

export function isOperationallyActive(booking: BookingRow) {
  const status = String(booking.status || "").toLowerCase();
  const paymentStatus = String(booking.payment_status || "").toLowerCase();
  const balanceDue = Number(booking.balance_due || 0);
  return (
    status === "active" ||
    status === "ongoing" ||
    (status === "completed" &&
      // Sudah lunas (settled) = tak perlu pelunasan, walau balance_due list basi.
      paymentStatus !== "settled" &&
      (balanceDue > 0 ||
        ["pending", "partial_paid", "unpaid", "failed", "expired"].includes(
          paymentStatus,
        )))
  );
}

// Merge event realtime ke baris booking yang cocok (paritas kedua page lama).
export function patchBookingFromEvent(
  prev: BookingRow[],
  event: RealtimeEvent,
) {
  const bookingID = String(event.refs?.booking_id || event.entity_id || "");
  if (!bookingID) return prev;
  let found = false;
  const next = prev.map((booking) => {
    if (booking.id !== bookingID) return booking;
    found = true;
    return {
      ...booking,
      status: String(event.summary?.status ?? booking.status),
      payment_status: String(
        event.summary?.payment_status ?? booking.payment_status ?? "",
      ),
      deposit_override_active:
        typeof event.summary?.deposit_override_active === "boolean"
          ? Boolean(event.summary.deposit_override_active)
          : booking.deposit_override_active,
      resource_name: String(
        event.summary?.resource_name ?? booking.resource_name ?? "",
      ),
      customer_name: String(
        event.summary?.customer_name ?? booking.customer_name ?? "",
      ),
      start_time: String(event.summary?.start_time ?? booking.start_time),
      end_time: String(event.summary?.end_time ?? booking.end_time),
      balance_due:
        typeof event.summary?.balance_due === "number"
          ? Number(event.summary.balance_due)
          : booking.balance_due,
    };
  });
  return found ? next : prev;
}

// Nada warna booking di kalender & okupansi (permintaan tenant, paritas
// bookingTone mobile): batal = abu · berlangsung = biru · lunas = hijau ·
// sesi lewat belum lunas = merah · akan datang = kuning.
export type BookingTone = "berjalan" | "lunas" | "nunggak" | "datang" | "batal";

export function bookingTone(b: BookingRow, now = Date.now()): BookingTone {
  const s = String(b.status || "").toLowerCase();
  const pay = String(b.payment_status || "").toLowerCase();
  if (s === "cancelled" || s === "no_show") return "batal";
  const lunas = pay === "settled" || (pay === "paid" && Number(b.balance_due || 0) === 0);
  const start = new Date(b.start_time).getTime();
  const end = new Date(b.end_time).getTime();
  const ended = s === "completed" || (!Number.isNaN(end) && end < now);
  const started = s === "active" || s === "ongoing" || (!Number.isNaN(start) && start <= now);
  if (started && !ended) return "berjalan";
  if (lunas) return "lunas";
  if (ended) return "nunggak";
  return "datang";
}

export const BOOKING_TONE: Record<BookingTone, { bar: string; bg: string; border: string; text: string; label: string }> = {
  berjalan: {
    bar: "bg-blue-500",
    bg: "bg-blue-50 dark:bg-blue-500/15",
    border: "border-l-blue-500",
    text: "text-blue-700 dark:text-blue-300",
    label: "Berlangsung",
  },
  datang: {
    bar: "bg-amber-400",
    bg: "bg-amber-50 dark:bg-amber-500/15",
    border: "border-l-amber-500",
    text: "text-amber-700 dark:text-amber-300",
    label: "Akan datang",
  },
  lunas: {
    bar: "bg-emerald-500",
    bg: "bg-emerald-50 dark:bg-emerald-500/15",
    border: "border-l-emerald-500",
    text: "text-emerald-700 dark:text-emerald-300",
    label: "Lunas",
  },
  nunggak: {
    bar: "bg-red-500",
    bg: "bg-red-50 dark:bg-red-500/15",
    border: "border-l-red-500",
    text: "text-red-700 dark:text-red-300",
    label: "Belum lunas",
  },
  batal: {
    bar: "bg-slate-300 dark:bg-slate-600",
    bg: "bg-slate-100 dark:bg-white/5",
    border: "border-l-slate-400",
    text: "text-slate-500 dark:text-slate-400",
    label: "Batal",
  },
};

export const BOOKING_TONE_LEGEND: BookingTone[] = ["berjalan", "datang", "lunas", "nunggak"];
