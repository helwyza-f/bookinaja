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

// Warna semantik BK (disalin dari mobile theme.dart) agar chip identik.
// Catatan: state "menunggu" tak lagi oranye — disatukan ke biru brand Bookinaja
// (lihat theme.dart: oranye sudah dipensiunkan). Hijau=lunas, merah=gagal/batal.
const BK_ACCENT = "#2F6BFF";
const BK_LIVE = "#12B76A";
const BK_CRIT = "#F04438";
const BK_INK3 = "#8A93A8";

// Label status sales order (kasir) — identik mobile kasir_order_detail._statusLabel.
export function getSalesOrderStatusLabel(status: string) {
  switch (status) {
    case "open":
      return "Terbuka";
    case "pending_payment":
      return "Menunggu pembayaran";
    case "paid":
      return "Lunas";
    case "completed":
      return "Selesai";
    case "cancelled":
      return "Dibatalkan";
    default:
      return status || "-";
  }
}

// Warna dot status order — identik mobile _statusColor.
export function getSalesOrderStatusColor(status: string) {
  switch (status) {
    case "open":
    case "pending_payment":
      return BK_ACCENT;
    case "paid":
    case "completed":
      return BK_LIVE;
    case "cancelled":
      return BK_CRIT;
    default:
      return BK_INK3;
  }
}

// Label status pembayaran kasir — identik mobile _payLabel.
export function getKasirPayLabel(status: string) {
  switch (status) {
    case "settled":
    case "paid":
      return "Lunas";
    case "unpaid":
    case "pending":
      return "Belum dibayar";
    case "partial_paid":
      return "Dibayar sebagian";
    case "awaiting_verification":
    case "submitted":
      return "Menunggu verifikasi";
    case "cancelled":
      return "Dibatalkan";
    case "failed":
      return "Gagal";
    case "expired":
      return "Kedaluwarsa";
    default:
      return status || "-";
  }
}

// Warna dot status pembayaran kasir — identik mobile _paymentColor.
export function getKasirPayColor(status: string) {
  switch (status) {
    case "settled":
    case "paid":
      return BK_LIVE;
    case "partial_paid":
      return BK_ACCENT;
    case "failed":
    case "cancelled":
      return BK_CRIT;
    default:
      return BK_INK3;
  }
}

// Label metode bayar ramah — identik mobile _methodLabel.
export function getKasirMethodLabel(method: string, label = "") {
  const k = (method || "").toLowerCase().trim();
  if (!k) return "-";
  if (k === "cash") return "Tunai";
  if (k.includes("qris") || k.includes("qr")) return "QRIS";
  if (k.includes("transfer") || k.includes("bank") || k.includes("va")) return "Transfer bank";
  const l = label.trim();
  if (l && l.toLowerCase() !== k) return l;
  return method;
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
