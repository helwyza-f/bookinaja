export type AppMode = "booking_pos" | "booking_only" | "pos_only" | string;

export function appModeLabel(mode?: string): string {
  switch (mode) {
    case "booking_pos":
      return "Booking + POS";
    case "booking_only":
      return "Booking saja";
    case "pos_only":
      return "Kasir saja";
    default:
      return mode || "-";
  }
}

export const APP_MODES: { value: string; label: string }[] = [
  { value: "all", label: "Semua tipe" },
  { value: "booking_pos", label: "Booking + POS" },
  { value: "booking_only", label: "Booking saja" },
  { value: "pos_only", label: "Kasir saja" },
];
