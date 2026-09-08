import '../models/catalog.dart';

/// Satu sumber kebenaran untuk perhitungan slot booking berbasis jam/sesi —
/// dipakai bersama oleh booking flow (`CustomerBookingController`) dan peek
/// ketersediaan di halaman detail resource. Sebelumnya logika ini diduplikasi
/// di dua tempat dan rawan melenceng saat salah satu diubah.

/// Satu slot mulai (per 1 unit) beserta statusnya.
class DaySlot {
  final String label; // "HH:mm"
  final int startMin; // menit dari 00:00
  final bool available;
  final bool past;
  const DaySlot(
    this.label, {
    required this.startMin,
    required this.available,
    required this.past,
  });
}

/// Rentang jam operasional (menit dari 00:00). Menangani `close <= open`
/// (lewat tengah malam / 24 jam) dengan menaikkan close ke 24:00.
({int open, int close}) operatingWindow(
  String openTime,
  String closeTime, {
  int openFallback = 8 * 60,
  int closeFallback = 22 * 60,
}) {
  final open = parseHm(openTime, openFallback);
  var close = parseHm(closeTime, closeFallback);
  if (close <= open) close = 24 * 60;
  return (open: open, close: close);
}

/// Granularitas jam mulai (menit antar-slot) — TIDAK sama dengan durasi paket.
/// Paket berdurasi >1 jam tetap boleh mulai per jam (mis. 3 jam bisa mulai
/// 09:00/10:00/11:00…), bukan hanya kelipatan durasinya. Paket <1 jam memakai
/// durasinya sendiri sebagai granularitas.
int slotStartStep(int unitMinutes) {
  final u = unitMinutes > 0 ? unitMinutes : 60;
  return u <= 60 ? u : 60;
}

/// Granularitas jam-mulai EFEKTIF: step tak pernah lebih kasar dari durasi sesi.
/// Menjamin sesi pendek (mis. 15 menit) tetap rapat walau interval resource
/// diset 30/60. min(interval, durasi) bila durasi>0. Minimal 1. Harus konsisten
/// dengan effectiveSlotStep() di backend (service.go) & slotEngine.ts (web).
int effectiveStartStep(int intervalMin, int unitMinutes) {
  final window = unitMinutes > 0 ? unitMinutes : 60;
  var step = intervalMin > 0 ? intervalMin : slotStartStep(window);
  if (step > window) step = window;
  return step < 1 ? 1 : step;
}

/// Bangun daftar slot mulai untuk satu hari.
/// [stepMin] = durasi 1 unit paket (window yang dicek overlap-nya, dan minimal
/// yang harus muat sebelum jam tutup). [startStepMin] = jarak antar jam-mulai
/// (default: [slotStartStep]). Slot tersedia bila window [s, s+stepMin) muat &
/// tidak menabrak busy.
List<DaySlot> buildDaySlots({
  required int openMin,
  required int closeMin,
  required int stepMin,
  required DateTime date,
  required List<BusySlot> busy,
  int? startStepMin,
  DateTime? now,
}) {
  final window = stepMin > 0 ? stepMin : 60;
  // Step efektif: interval per-resource, tapi tak pernah lebih kasar dari durasi
  // sesi (window) — lihat effectiveStartStep.
  final startStep = (startStepMin != null && startStepMin > 0)
      ? effectiveStartStep(startStepMin, window)
      : slotStartStep(window);
  final n = now ?? DateTime.now();
  final isToday = date.year == n.year && date.month == n.month && date.day == n.day;
  final nowMin = n.hour * 60 + n.minute;
  final out = <DaySlot>[];
  for (var s = openMin; s + window <= closeMin; s += startStep) {
    final end = s + window;
    final overlaps = busy.any((b) => s < b.endMin && end > b.startMin);
    final past = isToday && s < nowMin;
    out.add(DaySlot(
      _fmt(s),
      startMin: s,
      available: !overlaps && !past,
      past: past,
    ));
  }
  return out;
}

/// Durasi maksimum (dalam unit) mulai dari [startMin], dibatasi jam tutup &
/// slot busy terdekat setelahnya. Minimal 1.
int maxUnitsFrom({
  required int startMin,
  required int closeMin,
  required int stepMin,
  required List<BusySlot> busy,
}) {
  final step = stepMin > 0 ? stepMin : 60;
  var availableMin = closeMin - startMin;
  int? nextBusy;
  for (final b in busy) {
    if (b.startMin > startMin && (nextBusy == null || b.startMin < nextBusy)) {
      nextBusy = b.startMin;
    }
  }
  if (nextBusy != null) {
    final gap = nextBusy - startMin;
    if (gap < availableMin) availableMin = gap;
  }
  final max = availableMin ~/ step;
  return max > 0 ? max : 1;
}

int parseHm(String hm, int fallback) {
  if (hm.isEmpty) return fallback;
  final parts = hm.split(':');
  if (parts.length < 2) return fallback;
  final h = int.tryParse(parts[0]);
  final m = int.tryParse(parts[1]);
  if (h == null || m == null) return fallback;
  return h * 60 + m;
}

int hmToMin(String hm) {
  final parts = hm.split(':');
  return int.parse(parts[0]) * 60 + int.parse(parts[1]);
}

String _fmt(int min) =>
    '${(min ~/ 60).toString().padLeft(2, '0')}:${(min % 60).toString().padLeft(2, '0')}';
