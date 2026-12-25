import 'package:bookinaja/models/report.dart';
import 'package:bookinaja/repositories/reports_repository.dart';
import 'package:bookinaja/state/reports_controller.dart';
import 'package:bookinaja/api/api_client.dart';
import 'package:flutter_test/flutter_test.dart';

class _FakeApi implements ApiClient {
  final paths = <String>[];
  @override
  dynamic noSuchMethod(Invocation i) {
    if (i.memberName != #get) return super.noSuchMethod(i);
    final path = i.positionalArguments.first as String;
    paths.add(path);
    final prev = path.contains('from=2026-08');
    return Future<dynamic>.value(path.startsWith('/reports/expenses')
        ? {'summary': {'total': prev ? 40 : 30, 'stock_total': 0}}
        : {'summary': {'total': 100, 'paid': 100, 'prev_summary': {'total': 80, 'paid': 80}}});
  }
}

ReportsController _c({bool full = true, bool booking = true, bool pos = true}) =>
    ReportsController(ReportsRepository(_FakeApi()),
        autoLoad: false, fullReports: full, canBooking: booking, canPos: pos);

void main() {
  test('laba tampil untuk bisnis satu kanal, tersembunyi saat difilter / izin terbatas', () {
    expect(_c(pos: false).showProfit, isTrue); // booking saja
    expect(_c(booking: false).showProfit, isTrue); // kasir saja
    expect(_c(full: false, pos: false).showProfit, isFalse);
    final both = _c();
    expect(both.showProfit, isTrue);
    both.setChannel('booking');
    expect(both.showProfit, isFalse);
  });

  test('laba periode lalu ikut dikurangi biayanya', () async {
    final (cur, prev) = await ReportsRepository(_FakeApi()).overview(
      from: DateTime(2026, 9, 1), to: DateTime(2026, 9, 7),
      prevFrom: DateTime(2026, 8, 25), prevTo: DateTime(2026, 8, 31),
    );
    expect(cur.laba, 70);
    expect(prev!.laba, 40);
    expect(ReportBundle.deltaPct(cur.laba, prev.laba), 75);
  });
}
