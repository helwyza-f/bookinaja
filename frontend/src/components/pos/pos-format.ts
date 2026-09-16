import { format } from "date-fns";

// Helper format & waktu murni untuk POS control hub. Diekstrak dari
// pos-control-hub.tsx (pecah file raksasa) — tanpa perubahan logika.

export function formatIDR(value: number) {
  return new Intl.NumberFormat("id-ID").format(Number(value || 0));
}

export function getBookingStatusLabel(status: string) {
  switch (status) {
    case "pending":
      return "Menunggu";
    case "confirmed":
      return "Terkonfirmasi";
    case "active":
    case "ongoing":
      return "Berjalan";
    case "completed":
      return "Selesai";
    case "cancelled":
      return "Batal";
    default:
      return status || "Booking";
  }
}

export function getPaymentStatusLabel(status: string, balanceDue: number) {
  switch (status) {
    case "partial_paid":
      return "DP masuk";
    case "awaiting_verification":
      return "Menunggu cek";
    case "pending":
    case "unpaid":
      return "Belum bayar";
    case "failed":
      return "Gagal bayar";
    case "expired":
      return "Kedaluwarsa";
    case "paid":
    case "settled":
      return balanceDue > 0 ? "Belum lunas" : "Lunas";
    default:
      return status || "Pembayaran";
  }
}

function getTimeZoneParts(date: Date, timezone = "Asia/Jakarta") {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value || "0");

  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
    second: pick("second"),
  };
}

function toTenantWallClock(dateValue: string, timezone = "Asia/Jakarta") {
  const parts = getTimeZoneParts(new Date(dateValue), timezone);
  return new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    0,
  );
}

export function formatTenantTime(
  dateValue: string,
  timezone = "Asia/Jakarta",
  pattern = "HH:mm",
) {
  return format(toTenantWallClock(dateValue, timezone), pattern);
}
