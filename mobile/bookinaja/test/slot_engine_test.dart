import 'package:flutter_test/flutter_test.dart';
import 'package:bookinaja/models/catalog.dart';
import 'package:bookinaja/utils/slot_engine.dart';

void main() {
  group('operatingWindow', () {
    test('parses normal open/close', () {
      final w = operatingWindow('08:00', '22:00');
      expect(w.open, 8 * 60);
      expect(w.close, 22 * 60);
    });

    test('overnight (close <= open) raises close by +24h', () {
      final w = operatingWindow('18:00', '02:00');
      expect(w.open, 18 * 60);
      expect(w.close, 26 * 60); // 02:00 keesokan hari
    });

    test('is24h forces full 00:00-24:00 window', () {
      final w = operatingWindow('10:00', '02:00', is24h: true);
      expect(w.open, 0);
      expect(w.close, 24 * 60);
    });

    test('falls back on empty/garbage input', () {
      final w = operatingWindow('', 'x');
      expect(w.open, 8 * 60);
      expect(w.close, 22 * 60);
    });
  });

  group('buildDaySlots', () {
    // Hari besok (bukan hari ini) supaya cek "past" tidak ikut campur.
    final tomorrow = DateTime.now().add(const Duration(days: 1));

    test('generates hourly slots within window', () {
      final slots = buildDaySlots(
        openMin: 8 * 60,
        closeMin: 11 * 60,
        stepMin: 60,
        date: tomorrow,
        busy: const [],
      );
      expect(slots.map((s) => s.label), ['08:00', '09:00', '10:00']);
      expect(slots.every((s) => s.available), isTrue);
    });

    test('marks slots overlapping a busy range as unavailable', () {
      final busy = [BusySlot(9 * 60, 10 * 60)];
      final slots = buildDaySlots(
        openMin: 8 * 60,
        closeMin: 11 * 60,
        stepMin: 60,
        date: tomorrow,
        busy: busy,
      );
      expect(slots.firstWhere((s) => s.label == '09:00').available, isFalse);
      expect(slots.firstWhere((s) => s.label == '08:00').available, isTrue);
    });

    test('marks earlier slots as past when date is today', () {
      final now = DateTime.now();
      final today = DateTime(now.year, now.month, now.day, 12, 0);
      final slots = buildDaySlots(
        openMin: 8 * 60,
        closeMin: 14 * 60,
        stepMin: 60,
        date: today,
        busy: const [],
        now: today,
      );
      expect(slots.firstWhere((s) => s.label == '08:00').past, isTrue);
      expect(slots.firstWhere((s) => s.label == '13:00').past, isFalse);
    });
  });

  group('effectiveStartStep', () {
    test('Auto (interval<=0) = halus 15m (fleksibel), di-clamp ke durasi', () {
      expect(effectiveStartStep(0, 75), 15); // paket 75m → mulai tiap 15m
      expect(effectiveStartStep(0, 60), 15);
      expect(effectiveStartStep(-5, 45), 15);
      expect(effectiveStartStep(0, 10), 10); // durasi < 15 → clamp ke durasi
      expect(effectiveStartStep(0, 0), 15); // durasi invalid → window 60 → 15
    });

    test('override manual dipakai saat interval <= durasi', () {
      expect(effectiveStartStep(15, 75), 15); // paket 75m, override 15
      expect(effectiveStartStep(30, 60), 30);
      expect(effectiveStartStep(60, 60), 60);
    });

    test('override di-clamp ke durasi saat interval > durasi (anti-regresi)', () {
      expect(effectiveStartStep(30, 15), 15); // sesi 15m tetap rapat
      expect(effectiveStartStep(60, 25), 25);
      expect(effectiveStartStep(30, 25), 25);
    });

    test('tak pernah di bawah 1', () {
      expect(effectiveStartStep(1, 1), 1);
    });
  });

  group('buildDaySlots dengan startStepMin', () {
    final tomorrow = DateTime.now().add(const Duration(days: 1));

    test('interval 15 pada sesi 75m → mulai tiap 15 menit', () {
      final slots = buildDaySlots(
        openMin: 9 * 60,
        closeMin: 11 * 60,
        stepMin: 75,
        startStepMin: 15,
        date: tomorrow,
        busy: const [],
      );
      expect(slots.map((s) => s.label), ['09:00', '09:15', '09:30', '09:45']);
    });

    test('Auto (startStepMin 0) pada sesi 75m → mulai tiap 15m', () {
      final slots = buildDaySlots(
        openMin: 9 * 60,
        closeMin: 11 * 60,
        stepMin: 75,
        startStepMin: 0, // Auto = 15m
        date: tomorrow,
        busy: const [],
      );
      // Window 75m dalam 09:00–11:00: mulai tiap 15m selama muat (last 09:45).
      expect(slots.map((s) => s.label), ['09:00', '09:15', '09:30', '09:45']);
    });

    test('sesi 15m + interval 30 → di-clamp jadi tiap 15 menit (rapat)', () {
      final slots = buildDaySlots(
        openMin: 9 * 60,
        closeMin: 10 * 60,
        stepMin: 15,
        startStepMin: 30,
        date: tomorrow,
        busy: const [],
      );
      expect(slots.map((s) => s.label),
          ['09:00', '09:15', '09:30', '09:45']);
    });
  });

  group('maxUnitsFrom', () {
    test('capped by closing time', () {
      final max = maxUnitsFrom(
        startMin: 20 * 60,
        closeMin: 22 * 60,
        stepMin: 60,
        busy: const [],
      );
      expect(max, 2);
    });

    test('capped by the next busy slot', () {
      final busy = [BusySlot(12 * 60, 13 * 60)];
      final max = maxUnitsFrom(
        startMin: 10 * 60,
        closeMin: 22 * 60,
        stepMin: 60,
        busy: busy,
      );
      expect(max, 2); // 10:00 & 11:00, lalu 12:00 terisi
    });

    test('never below 1', () {
      final max = maxUnitsFrom(
        startMin: 22 * 60,
        closeMin: 22 * 60,
        stepMin: 60,
        busy: const [],
      );
      expect(max, 1);
    });
  });
}
