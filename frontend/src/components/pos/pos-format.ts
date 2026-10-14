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

// Label status sales order (kasir) — paritas mobile kasir_order_detail.
export function getSalesOrderStatusLabel(status: string) {
  switch (status) {
    case "open":
      return "Terbuka";
    case "completed":
    case "closed":
      return "Selesai";
    case "cancelled":
      return "Batal";
    case "pending":
      return "Pending";
    default:
      return status || "Transaksi";
  }
}

// Warna dot status order (mengikuti semantik BK di mobile).
export function getSalesOrderStatusColor(status: string) {
  switch (status) {
    case "completed":
    case "closed":
      return "#10b981"; // emerald — selesai
    case "cancelled":
      return "#ef4444"; // merah — batal
    case "pending":
      return "#f59e0b"; // amber — pending
    default:
      return "#3b82f6"; // biru — terbuka/aktif
  }
}

// Warna dot status pembayaran (lunas hijau, sebagian amber, belum merah).
export function getPaymentStatusColor(status: string, balanceDue: number) {
  switch (status) {
    case "paid":
    case "settled":
      return balanceDue > 0 ? "#f59e0b" : "#10b981";
    case "partial_paid":
      return "#f59e0b";
    case "awaiting_verification":
      return "#6366f1";
    case "failed":
    case "expired":
      return "#ef4444";
    case "pending":
    case "unpaid":
      return "#ef4444";
    default:
      return "#94a3b8";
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
