import 'package:bookinaja/models/price_units.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('bulan & tahun kalender', () {
    expect(bookingEndAt(DateTime(2026, 12, 13, 14), 'month', 43200, 1), DateTime(2027, 1, 13, 14));
    expect(bookingEndAt(DateTime(2026, 12, 20, 14), 'month', 43200, 2), DateTime(2027, 2, 20, 14));
    expect(bookingEndAt(DateTime(2027, 1, 31, 14), 'month', 43200, 1), DateTime(2027, 2, 28, 14));
    expect(bookingEndAt(DateTime(2028, 2, 29, 14), 'year', 525600, 1), DateTime(2029, 2, 28, 14));
    expect(bookingEndAt(DateTime(2026, 12, 13, 14), 'day', 1440, 3), DateTime(2026, 12, 16, 14));
  });
}
