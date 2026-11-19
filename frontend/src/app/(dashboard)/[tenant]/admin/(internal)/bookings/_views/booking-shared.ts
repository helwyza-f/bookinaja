import type { RealtimeEvent } from "@/lib/realtime/event-types";

// Tipe & helper bersama untuk ketiga view Booking (List / Okupansi / Kalender)
// dalam satu halaman — paritas bookings.dart mobile (satu layar, tiga panel).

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
  total_resource: number;
  total_fnb: number;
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
