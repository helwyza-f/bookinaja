import 'package:bookinaja/models/booking.dart';
import 'package:bookinaja/models/price_units.dart';
import 'package:bookinaja/utils/biz_time.dart';
import 'package:bookinaja/utils/slot_engine.dart';
import 'package:flutter_test/flutter_test.dart';

/// Jam harus mengikuti bisnis di zona HP mana pun. Jalankan juga dengan
/// TZ=Asia/Makassar dan TZ=America/Los_Angeles.
void main() {
  setUp(() => setBizTimezone('Asia/Jakarta'));

  test('jam pilihan terkirim sebagai jam bisnis', () {
    expect(bizDate(2026, 12, 28, 14).toUtc().toIso8601String(), startsWith('2026-12-28T07:00:00'));
    setBizTimezone('Asia/Makassar');
    expect(bizDate(2026, 12, 28, 14).toUtc().toIso8601String(), startsWith('2026-12-28T06:00:00'));
  });

  test('slot dini hari jatuh ke tanggal berikutnya', () {
    final d = bizDay(DateTime(2026, 12, 28)).add(const Duration(minutes: 1470));
    expect((d.day, d.hour, d.minute), (29, 0, 30));
  });

  test('waktu server tampil dalam jam bisnis', () {
    final b = Booking.fromJson({
      'id': 'x',
      'start_time': '2026-12-28T07:00:00Z',
      'end_time': '2026-12-28T09:00:00Z',
    });
    expect((b.startAt!.day, b.startAt!.hour, b.endAt!.hour), (28, 14, 16));
    expect(b.time, '14:00 · 2 jam');
  });

  test('biz: aman dipanggil dua kali, tanggal polos tidak bergeser', () {
    final d = DateTime.parse('2026-12-28T20:00:00Z').biz;
    expect((d.day, d.hour), (29, 3));
    expect((d.biz.day, d.biz.hour), (29, 3));
    final label = DateTime.parse('2026-12-28').biz;
    expect((label.day, label.hour), (28, 0));
  });

  test('zona kosong atau tak dikenal jatuh ke Jakarta', () {
    setBizTimezone('');
    expect(bizTimezone, 'Asia/Jakarta');
    setBizTimezone('WIB');
    expect(bizTimezone, 'Asia/Jakarta');
  });

  test('slot lewat dihitung dari jam bisnis', () {
    // 02:00 UTC = 09:00 WIB = 10:00 WITA.
    List<DaySlot> slots() {
      final now = DateTime.parse('2026-12-28T02:00:00Z').biz;
      return buildDaySlots(openMin: 540, closeMin: 720, stepMin: 60, startStepMin: 60, date: now, busy: const [], now: now);
    }

    expect(slots().first.past, isFalse);
    setBizTimezone('Asia/Makassar');
    expect(slots().first.past, isTrue);
  });

  test('sewa bulanan tetap di jam bisnis', () {
    final end = bookingEndAt(bizDate(2027, 1, 31, 14), 'month', 0, 1);
    expect(end.toUtc().toIso8601String(), startsWith('2027-02-28T07:00:00'));
  });
}
