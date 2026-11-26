// Aturan tile dashboard (Sesi aktif / Berikutnya) — SUMBER KEBENARAN yang
// sama dengan dashboard_tile.dart mobile. Ubah di satu sisi = ubah di sisi lain.
//
// Tile harus bisa "di-scan dari luar": status waktu + status bayar terlihat
// tanpa membuka detail.

export type PayTone = "green" | "amber" | "red" | "slate";
export type PayPill = { label: string; tone: PayTone };

export type PayFields = {
  status?: string;
  payment_status?: string;
  grand_total?: number;
  paid_amount?: number;
  balance_due?: number;
  needs_refund?: boolean;
};

/** Sesi lewat selesai > ambang ini dianggap "belum ditutup" (lupa checkout),
 *  bukan sesi yang berjalan — dikeluarkan dari Sesi aktif & hitungan Berlangsung. */
export const STALE_SESSION_MIN = 24 * 60;

/** Jumlah baris per section dashboard (web & mobile sama). */
export const DASH_ROWS = 5;

const rpShort = (v: number) => {
  if (v >= 1_000_000) {
    const j = v / 1_000_000;
    return `Rp${(j >= 10 ? Math.round(j) : Math.round(j * 10) / 10).toString().replace(".", ",")}jt`;
  }
  if (v >= 1_000) return `Rp${Math.round(v / 1_000)}rb`;
  return `Rp${Math.round(v)}`;
};

/** Status bayar ringkas — urutan prioritas: refund → cek bukti → lunas → DP → belum bayar. */
export function payPill(b: PayFields): PayPill | null {
  const st = String(b.status || "").toLowerCase();
  const pay = String(b.payment_status || "").toLowerCase();
  if (b.needs_refund) return { label: "Perlu refund", tone: "red" };
  if (st === "cancelled" || st === "canceled" || st === "no_show") return null;
  if (["review", "pending_verification", "awaiting_verification"].includes(pay)) {
    return { label: "Cek bukti", tone: "amber" };
  }
  const total = Number(b.grand_total || 0);
  const paid = Number(b.paid_amount || 0);
  const sisa = Math.max(0, total - paid);
  if (pay === "settled" || (total > 0 && sisa <= 0)) return { label: "Lunas", tone: "green" };
  if (paid > 0) return { label: `DP · sisa ${rpShort(sisa)}`, tone: "amber" };
  if (total > 0) return { label: "Belum bayar", tone: "red" };
  return null;
}

/** "45 mnt" / "2j 15m" / "3 hari". */
export function humanDuration(min: number): string {
  const m = Math.abs(Math.round(min));
  if (m < 60) return `${m} mnt`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}j${m % 60 ? ` ${m % 60}m` : ""}`;
  return `${Math.floor(m / (24 * 60))} hari`;
}

export type LiveTone = "ok" | "soon" | "over";

/** Status waktu sesi berjalan dari sisa menit (null = tanpa batas). */
export function liveTime(remainingMin: number | null): { label: string; tone: LiveTone } {
  if (remainingMin == null) return { label: "Tanpa batas", tone: "ok" };
  if (remainingMin < 0) return { label: `Lewat ${humanDuration(remainingMin)}`, tone: "over" };
  if (remainingMin <= 15) return { label: `Sisa ${humanDuration(remainingMin)}`, tone: "soon" };
  return { label: `Sisa ${humanDuration(remainingMin)}`, tone: "ok" };
}

const HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** "Hari ini 13:00" / "Besok 08:00" / "Kam, 27 Nov 08:00". */
export function whenLabel(d: Date, now = new Date()): string {
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  if (diff === 0) return `Hari ini ${hhmm(d)}`;
  if (diff === 1) return `Besok ${hhmm(d)}`;
  if (diff === -1) return `Kemarin ${hhmm(d)}`;
  return `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]} ${hhmm(d)}`;
}

/** "dalam 25 mnt" / "dalam 2j 10m" / "3 hari lalu" (masa lalu utk daftar
 *  lewat jadwal/refund). Sama dgn relLabel dashboard_tile.dart. */
export function relLabel(d: Date, now = Date.now()): string {
  const min = Math.round((d.getTime() - now) / 60000);
  if (min === 0) return "sekarang";
  return min > 0 ? `dalam ${humanDuration(min)}` : `${humanDuration(min)} lalu`;
}
