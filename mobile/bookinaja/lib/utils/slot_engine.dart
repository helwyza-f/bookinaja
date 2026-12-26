import '../models/catalog.dart';
import 'biz_time.dart';

/// Satu sumber kebenaran untuk perhitungan slot booking berbasis jam/sesi -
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
  bool is24h = false,
  int openFallback = 8 * 60,
  int closeFallback = 22 * 60,
}) {
  // Buka 24 jam → jendela penuh 00:00–24:00.
  if (is24h) return (open: 0, close: 24 * 60);
  final open = parseHm(openTime, openFallback);
  var close = parseHm(closeTime, closeFallback);
  // Lewat tengah malam (close <= open, mis. 18:00–02:00): naikkan close +24j
  // menjadi 18:00–26:00 - BUKAN di-clamp ke 24:00. Harus konsisten dgn
  // effectiveWindow() di backend (service.go) & web.
  if (close <= open) close += 24 * 60;
  return (open: open, close: close);
}

/// Granularitas jam mulai (menit antar-slot) - TIDAK sama dengan durasi paket.
/// Paket berdurasi >1 jam tetap boleh mulai per jam (mis. 3 jam bisa mulai
/// 09:00/10:00/11:00…), bukan hanya kelipatan durasinya. Paket <1 jam memakai
/// durasinya sendiri sebagai granularitas.
int slotStartStep(int unitMinutes) {
  final u = unitMinutes > 0 ? unitMinutes : 60;
  return u <= 60 ? u : 60;
}

/// Granularitas jam-mulai default ("Auto"): halus 15 menit → jam-mulai fleksibel.
const kAutoFineStepMin = 15;

/// Granularitas jam-mulai EFEKTIF:
///   - interval <= 0 → "Auto": granularitas halus (15m) → jam-mulai fleksibel
///     (mis. paket 75m bisa mulai 09:15), lepas dari durasi.
///   - interval  > 0 → override manual (30/60) untuk slot lebih sedikit.
/// Selalu di-clamp min(step, durasi). Minimal 1. Harus konsisten dengan
/// effectiveSlotStep() di backend (service.go) & slot-engine.ts (web).
int effectiveStartStep(int intervalMin, int unitMinutes) {
  final window = unitMinutes > 0 ? unitMinutes : 60;
  var step = intervalMin > 0 ? intervalMin : kAutoFineStepMin;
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
  // Step efektif: bila [startStepMin] diberikan (termasuk 0 = Auto) pakai
  // effectiveStartStep; bila null (pemanggil lama) pakai default slotStartStep.
  final startStep = startStepMin != null
      ? effectiveStartStep(startStepMin, window)
      : slotStartStep(window);
  final n = now ?? bizNow();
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

String _fmt(int min) {
  // Bungkus ke 0..24j agar slot lewat tengah malam tampil 00:00–02:00,
  // bukan 24:00–26:00.
  final m = min % (24 * 60);
  return '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';
}
