import 'package:flutter_test/flutter_test.dart';
import 'package:bookinaja/models/report.dart';
import 'package:bookinaja/state/report_period.dart';

void main() {
  // Acuan waktu tetap agar test deterministik (bukan DateTime.now()).
  final now = DateTime(2026, 9, 7, 14, 30); // Sen, 7 Sep 2026

  group('ReportRange presets', () {
    test('today = satu hari', () {
      final r = ReportRange.of(ReportPeriod.today, now: now);
      expect(r.from, DateTime(2026, 9, 7));
      expect(r.to, DateTime(2026, 9, 7));
      expect(r.spanDays, 1);
      expect(r.isSingleDay, true);
    });

    test('yesterday', () {
      final r = ReportRange.of(ReportPeriod.yesterday, now: now);
      expect(r.from, DateTime(2026, 9, 6));
      expect(r.to, DateTime(2026, 9, 6));
    });

    test('week = 7 hari inklusif', () {
      final r = ReportRange.of(ReportPeriod.week, now: now);
      expect(r.from, DateTime(2026, 9, 1));
      expect(r.to, DateTime(2026, 9, 7));
      expect(r.spanDays, 7);
    });

    test('30 hari = 30 hari inklusif', () {
      final r = ReportRange.of(ReportPeriod.days30, now: now);
      expect(r.spanDays, 30);
      expect(r.to, DateTime(2026, 9, 7));
    });

    test('bulan ini dari tanggal 1 sampai hari ini', () {
      final r = ReportRange.of(ReportPeriod.thisMonth, now: now);
      expect(r.from, DateTime(2026, 9, 1));
      expect(r.to, DateTime(2026, 9, 7));
    });
  });

  group('ReportRange.custom', () {
    test('menormalkan urutan terbalik', () {
      final r = ReportRange.custom(DateTime(2026, 9, 10), DateTime(2026, 9, 1));
      expect(r.from, DateTime(2026, 9, 1));
      expect(r.to, DateTime(2026, 9, 10));
    });

    test('membuang komponen jam', () {
      final r = ReportRange.custom(DateTime(2026, 9, 1, 9, 15), DateTime(2026, 9, 1, 23, 59));
      expect(r.from, DateTime(2026, 9, 1));
      expect(r.to, DateTime(2026, 9, 1));
    });
  });

  group('key & previousPeriod', () {
    test('key stabil & unik per rentang', () {
      final r = ReportRange.of(ReportPeriod.week, now: now);
      expect(r.key, '2026-09-01..2026-09-07');
    });

    test('previousPeriod = span sama tepat sebelum from', () {
      final r = ReportRange.of(ReportPeriod.week, now: now); // 1..7 (7 hari)
      final p = r.previousPeriod;
      expect(p.to, DateTime(2026, 8, 31)); // sehari sebelum from
      expect(p.from, DateTime(2026, 8, 25)); // 7 hari
      expect(p.spanDays, 7);
    });
  });

  group('navigasi prev/next', () {
    test('prev menggeser mundur satu span', () {
      final r = ReportRange.of(ReportPeriod.week, now: now); // 1..7
      final prev = r.prev;
      expect(prev.from, DateTime(2026, 8, 25));
      expect(prev.to, DateTime(2026, 8, 31));
    });

    test('next dari hari ini = besok (omzet event mendatang)', () {
      final r = ReportRange.of(ReportPeriod.today, now: now);
      expect(r.next(now: now)!.to, DateTime(2026, 9, 8));
    });

    test('next mentok 1 tahun ke depan', () {
      final r = ReportRange.custom(DateTime(2027, 9, 7), DateTime(2027, 9, 7));
      expect(r.next(now: now), isNull);
    });

    test('next dari kemarin = hari ini', () {
      final r = ReportRange.of(ReportPeriod.yesterday, now: now);
      final n = r.next(now: now);
      expect(n, isNotNull);
      expect(n!.to, DateTime(2026, 9, 7));
    });

    test('next maju penuh satu rentang (boleh ke masa depan)', () {
      final r = ReportRange.custom(DateTime(2026, 9, 4), DateTime(2026, 9, 6));
      final n = r.next(now: now);
      expect(n, isNotNull);
      expect(n!.to, DateTime(2026, 9, 9));
    });
  });

  group('label rentang', () {
    test('today/yesterday pakai label kata', () {
      expect(ReportRange.of(ReportPeriod.today, now: now).label, 'Hari ini');
      expect(ReportRange.of(ReportPeriod.yesterday, now: now).label, 'Kemarin');
    });

    test('rentang satu bulan', () {
      expect(ReportRange.of(ReportPeriod.week, now: now).label, '1–7 Sep 2026');
    });

    test('rentang lintas bulan', () {
      final r = ReportRange.custom(DateTime(2026, 8, 28), DateTime(2026, 9, 3));
      expect(r.label, '28 Agu – 3 Sep 2026');
    });
  });

  group('ReportBundle: AOV & delta (edge nol)', () {
    test('AOV = omzet / transaksi', () {
      const b = ReportBundle(omzet: 1000, transaksi: 4);
      expect(b.aov, 250);
    });

    test('AOV null bila transaksi 0 (guard bagi-nol)', () {
      const b = ReportBundle(omzet: 1000, transaksi: 0);
      expect(b.aov, isNull);
    });

    test('laba = diterima - biaya', () {
      const b = ReportBundle(diterima: 900, biaya: 300);
      expect(b.laba, 600);
    });

    test('deltaPct normal', () {
      expect(ReportBundle.deltaPct(150, 100), 50.0);
      expect(ReportBundle.deltaPct(50, 100), -50.0);
      // Dari rugi ke untung = naik, bukan turun.
      expect(ReportBundle.deltaPct(50, -100), 150.0);
    });

    test('deltaPct null bila basis 0 (hindari NaN/-100%)', () {
      expect(ReportBundle.deltaPct(100, 0), isNull);
    });
  });

  group('parsing baris', () {
    test('TxnRow: id/type/channel/status/nilai', () {
      final t = TxnRow.fromJson({
        'id': 'abc',
        'tipe': 'pos',
        'customer': 'Budi',
        'status_bayar': 'settled',
        'total': '15000.00',
        'paid': 15000,
        'sisa': '0',
      });
      expect(t.id, 'abc');
      expect(t.isPos, true);
      expect(t.channel, 'Kasir');
      expect(t.total, 15000);
      expect(t.paid, 15000);
      expect(t.outstanding, 0);
    });

    test('TxnRow booking → channel Booking', () {
      final t = TxnRow.fromJson({'tipe': 'booking'});
      expect(t.isPos, false);
      expect(t.channel, 'Booking');
    });

    test('CustomerRow parsing', () {
      final c = CustomerRow.fromJson({
        'ref': 'c1',
        'nama': 'Siti',
        'kunjungan': 3,
        'belanja': '450000.00',
      });
      expect(c.id, 'c1');
      expect(c.name, 'Siti');
      expect(c.visits, 3);
      expect(c.spent, 450000);
    });
  });

  group('TxnPage pagination', () {
    test('hasMore true bila rows < total', () {
      const p = TxnPage(rows: [], total: 10, page: 1);
      expect(p.hasMore, true);
    });

    test('merge menambah rows & mempertahankan total/page', () {
      const a = TxnPage(rows: [TxnRow(type: 'pos')], total: 3, page: 1);
      final m = a.merge([const TxnRow(type: 'booking')], 3, 2);
      expect(m.rows.length, 2);
      expect(m.page, 2);
      expect(m.total, 3);
      expect(m.hasMore, true);
    });
  });
}
