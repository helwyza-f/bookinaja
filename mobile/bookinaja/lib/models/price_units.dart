// Satuan harga paket (resource_items.price_unit) - satu sumber untuk mobile.
// Paritas dengan web: frontend/src/lib/price-units.ts. Ubah keduanya bersamaan.

import '../utils/biz_time.dart';

/// Satuan inter-hari: booking melintasi hari, mulai di jam buka tenant.
const kInterdayUnits = ['day', 'week', 'month', 'year'];

bool isInterdayUnit(String unit) =>
    kInterdayUnits.contains(unit.trim().toLowerCase());

/// Waktu selesai = mulai + n unit. Bulanan/tahunan memakai bulan KALENDER
/// (13 Des + 1 bulan = 13 Jan; 31 Jan + 1 bulan = akhir Feb), sama dengan
/// backend addBookingUnits & web bookingEndDate. Satuan lain: n × unitMinutes.
DateTime bookingEndAt(DateTime start, String unit, int unitMinutes, int n) {
  switch (unit.trim().toLowerCase()) {
    case 'month':
      return _addCalendarMonths(start, n);
    case 'year':
      return _addCalendarMonths(start, n * 12);
    default:
      return start.add(Duration(minutes: unitMinutes * n));
  }
}

DateTime _addCalendarMonths(DateTime from, int months) {
  final start = from.biz;
  final first = DateTime(start.year, start.month + months, 1);
  final lastDay = DateTime(first.year, first.month + 1, 0).day;
  final day = start.day > lastDay ? lastDay : start.day;
  return bizDate(first.year, first.month, day, start.hour, start.minute, start.second);
}

/// Kata satuan untuk hitungan: "3 bulan", "1 jam". Paritas web unitWord.
String unitWord(String unit) {
  switch (unit.trim().toLowerCase()) {
    case 'hour':
      return 'jam';
    case 'day':
      return 'hari';
    case 'week':
      return 'minggu';
    case 'month':
      return 'bulan';
    case 'year':
      return 'tahun';
    default:
      return 'sesi';
  }
}

/// Batas jumlah unit sekali booking untuk satuan inter-hari.
int maxInterdayUnits(String unit) {
  switch (unit.trim().toLowerCase()) {
    case 'day':
      return 30;
    case 'week':
      return 12;
    case 'month':
      return 12;
    case 'year':
      return 5;
    default:
      return 12;
  }
}

// Teks jadwal inter-hari - sama persis dengan web (lib/price-units.ts):
// customer_booking_flow + create_booking. Ubah bersamaan.
String interdayStartCopy(String unitLabel, String openTime) =>
    'Sewa per $unitLabel mulai jam $openTime di tanggal terpilih. Tidak perlu pilih jam.';
const kInterdayPastCopy = 'Jam mulai hari ini sudah lewat. Pilih tanggal lain.';
const kRangeConflictCopy =
    'Jadwal ini bentrok dengan booking lain. Ganti tanggal atau kurangi durasi.';
