// Logika granularitas slot booking bersama untuk semua halaman web (booking
// flow, admin bookings/new, landing resource peek). Satu sumber kebenaran agar
// tidak melenceng antar-halaman. Harus konsisten dengan effectiveSlotStep() di
// backend (service.go) & effectiveStartStep() di mobile (slot_engine.dart).

/// Granularitas jam-mulai EFEKTIF: step tak pernah lebih kasar dari durasi sesi.
/// Menjamin sesi pendek (mis. 15 menit) tetap rapat walau interval resource
/// diset 30/60. min(interval, durasi) bila durasi>0. Minimal 1.
export function effectiveStartStep(intervalMin: number, unitMinutes: number): number {
  const window = unitMinutes > 0 ? unitMinutes : 60;
  let step = intervalMin > 0 ? intervalMin : window <= 60 ? window : 60;
  if (step > window) step = window;
  return step < 1 ? 1 : step;
}
