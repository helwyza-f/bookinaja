import { addMinutes, addMonths, addYears } from "date-fns";

// Satuan harga paket (resource_items.price_unit) - satu sumber untuk web.
// Paritas dengan mobile: lib/models/price_units.dart. Ubah keduanya bersamaan.

/** Satuan inter-hari: booking melintasi hari, mulai di jam buka tenant. */
export const INTERDAY_UNITS = ["day", "week", "month", "year"] as const;

export function isInterdayUnit(unit?: string | null): boolean {
  return (INTERDAY_UNITS as readonly string[]).includes(
    String(unit || "").trim().toLowerCase(),
  );
}

/** Kata satuan untuk hitungan: "3 bulan", "1 jam". */
export function unitWord(unit?: string | null): string {
  switch (String(unit || "").trim().toLowerCase()) {
    case "hour":
      return "jam";
    case "day":
      return "hari";
    case "week":
      return "minggu";
    case "month":
      return "bulan";
    case "year":
      return "tahun";
    case "pcs":
      return "pcs";
    default:
      return "sesi";
  }
}

/** Durasi 1 unit dalam menit (backend membaca unit_duration sebagai menit). */
export function defaultUnitMinutes(unit?: string | null): number {
  switch (String(unit || "").trim().toLowerCase()) {
    case "day":
      return 1440;
    case "week":
      return 10080;
    case "month":
      return 43200; // 30 hari
    case "year":
      return 525600; // 365 hari
    default:
      return 60; // hour + session
  }
}

/** Label satuan dari durasi 1 unit (menit), mis. booking.unit_duration. */
export function unitWordFromMinutes(minutes?: number | null): string {
  switch (Number(minutes || 0)) {
    case 60:
      return "jam";
    case 1440:
      return "hari";
    case 10080:
      return "minggu";
    case 43200:
      return "bulan";
    case 525600:
      return "tahun";
    default:
      return "sesi";
  }
}

/**
 * Waktu selesai booking = mulai + n unit. Bulanan/tahunan memakai bulan
 * KALENDER (13 Des + 1 bulan = 13 Jan; 31 Jan + 1 bulan = akhir Feb), sama
 * dengan backend addBookingUnits. Satuan lain: n × unitMinutes.
 */
export function bookingEndDate(
  start: Date,
  unit: string | null | undefined,
  unitMinutes: number | null | undefined,
  n: number,
): Date {
  switch (String(unit || "").trim().toLowerCase()) {
    case "month":
      return addMonths(start, n);
    case "year":
      return addYears(start, n);
    default:
      return addMinutes(start, (unitMinutes || 60) * n);
  }
}

/** Format the end date using the tenant's calendar, independently of the browser's timezone. */
export function bookingEndDateLabel(
  start: Date,
  unit: string | null | undefined,
  unitMinutes: number | null | undefined,
  n: number,
  timeZone: string,
): string {
  const options = { day: "numeric", month: "short", year: "numeric" } as const;
  const normalizedUnit = String(unit || "").trim().toLowerCase();
  if (normalizedUnit !== "month" && normalizedUnit !== "year") {
    return bookingEndDate(start, unit, unitMinutes, n).toLocaleDateString("id-ID", {
      ...options,
      timeZone,
    });
  }

  // UTC serves as a calendar for the tenant's date without browser DST shifts.
  const parts = new Intl.DateTimeFormat("en-GB", { ...options, month: "numeric", timeZone })
    .formatToParts(start);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value) - 1;
  const day = Number(parts.find((part) => part.type === "day")?.value);
  const targetMonth = month + (normalizedUnit === "year" ? 12 * n : n);
  const lastDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
  const endDate = new Date(Date.UTC(year, targetMonth, Math.min(day, lastDay)));
  return endDate.toLocaleDateString("id-ID", { ...options, timeZone: "UTC" });
}

/** Batas jumlah unit yang bisa dipilih sekali booking untuk satuan inter-hari. */
export function maxInterdayUnits(unit?: string | null): number {
  switch (String(unit || "").trim().toLowerCase()) {
    case "day":
      return 30;
    case "week":
      return 12;
    case "month":
      return 12;
    case "year":
      return 5;
    default:
      return 12;
  }
}

// Teks jadwal inter-hari - sama persis di web (publik + admin) & mobile
// (customer_booking_flow + create_booking). Ubah bersamaan.
export function interdayStartCopy(unit: string | null | undefined, openTime: string): string {
  return `Sewa per ${unitWord(unit)} mulai jam ${openTime} di tanggal terpilih. Tidak perlu pilih jam.`;
}
export const INTERDAY_PAST_COPY = "Jam mulai hari ini sudah lewat. Pilih tanggal lain.";
export const RANGE_CONFLICT_COPY =
  "Jadwal ini bentrok dengan booking lain. Ganti tanggal atau kurangi durasi.";

/**
 * Label jam selesai booking. Sewa lintas hari (harian/bulanan/tahunan)
 * menyertakan tanggal supaya tidak tampil "14:00 - 14:00".
 * Contoh: sehari → "16:00"; lintas hari → "14:00, 14 Jan".
 */
export function bookingEndLabel(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined,
): string {
  if (!end) return "-";
  const e = new Date(end);
  if (Number.isNaN(e.getTime())) return "-";
  const hhmm = `${String(e.getHours()).padStart(2, "0")}:${String(e.getMinutes()).padStart(2, "0")}`;
  const s = start ? new Date(start) : null;
  if (s && !Number.isNaN(s.getTime()) && s.toDateString() === e.toDateString()) return hhmm;
  const dayMonth = e.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  return `${hhmm}, ${dayMonth}`;
}
