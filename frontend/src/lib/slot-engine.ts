// Logika granularitas slot booking bersama untuk semua halaman web (booking
// flow, admin bookings/new, landing resource peek). Satu sumber kebenaran agar
// tidak melenceng antar-halaman. Harus konsisten dengan effectiveSlotStep() di
// backend (service.go) & effectiveStartStep() di mobile (slot_engine.dart).

/// Granularitas jam-mulai default ("Auto"): halus 15 menit → jam-mulai fleksibel.
export const AUTO_FINE_STEP_MIN = 15;

/// Parse "HH:mm" → menit sejak 00:00, fallback bila kosong/invalid.
/// Konsisten dengan parseHm() di mobile (slot_engine.dart).
export function parseHm(hm: string, fallback: number): number {
  if (!hm) return fallback;
  const parts = hm.split(":");
  if (parts.length < 2) return fallback;
  const h = Number.parseInt(parts[0], 10);
  const m = Number.parseInt(parts[1], 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
  return h * 60 + m;
}

/// Jendela operasional tenant dalam menit (open/close). Lewat tengah malam
/// (close <= open, mis. 18:00–02:00) → close +24j menjadi 18:00–26:00, BUKAN
/// di-clamp ke 24:00. Harus konsisten dengan operatingWindow() di mobile
/// (slot_engine.dart) & effectiveWindow() di backend (service.go).
export function operatingWindow(
  openTime: string,
  closeTime: string,
  {
    is24h = false,
    openFallback = 8 * 60,
    closeFallback = 22 * 60,
  }: { is24h?: boolean; openFallback?: number; closeFallback?: number } = {},
): { open: number; close: number } {
  if (is24h) return { open: 0, close: 24 * 60 };
  const open = parseHm(openTime, openFallback);
  let close = parseHm(closeTime, closeFallback);
  if (close <= open) close += 24 * 60;
  return { open, close };
}

/// Granularitas jam-mulai EFEKTIF:
///   - interval <= 0 → "Auto": granularitas halus (15m) → jam-mulai fleksibel
///     (mis. paket 75m bisa mulai 09:15), lepas dari durasi.
///   - interval  > 0 → override manual (30/60) untuk slot lebih sedikit.
/// Selalu di-clamp min(step, durasi). Minimal 1.
export function effectiveStartStep(intervalMin: number, unitMinutes: number): number {
  const window = unitMinutes > 0 ? unitMinutes : 60;
  let step = intervalMin > 0 ? intervalMin : AUTO_FINE_STEP_MIN;
  if (step > window) step = window;
  return step < 1 ? 1 : step;
}
