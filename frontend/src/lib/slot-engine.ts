// Logika granularitas slot booking bersama untuk semua halaman web (booking
// flow, admin bookings/new, landing resource peek). Satu sumber kebenaran agar
// tidak melenceng antar-halaman. Harus konsisten dengan effectiveSlotStep() di
// backend (service.go) & effectiveStartStep() di mobile (slot_engine.dart).

/// Granularitas jam-mulai default ("Auto"): halus 15 menit → jam-mulai fleksibel.
export const AUTO_FINE_STEP_MIN = 15;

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
