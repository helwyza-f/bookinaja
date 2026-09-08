// Logika granularitas slot booking bersama untuk semua halaman web (booking
// flow, admin bookings/new, landing resource peek). Satu sumber kebenaran agar
// tidak melenceng antar-halaman. Harus konsisten dengan effectiveSlotStep() di
// backend (service.go) & effectiveStartStep() di mobile (slot_engine.dart).

/// Granularitas jam-mulai EFEKTIF:
///   - interval <= 0 → "Auto": step = durasi sesi (back-to-back, tanpa jeda).
///   - interval  > 0 → override manual, di-clamp min(interval, durasi) agar tak
///     pernah lebih kasar dari sesinya sendiri.
/// Minimal 1.
export function effectiveStartStep(intervalMin: number, unitMinutes: number): number {
  const window = unitMinutes > 0 ? unitMinutes : 60;
  if (intervalMin <= 0) return window; // Auto = back-to-back
  const step = intervalMin > window ? window : intervalMin;
  return step < 1 ? 1 : step;
}
