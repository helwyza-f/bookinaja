import 'package:timezone/data/latest_10y.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;

/// Waktu bisnis: jam & tanggal selalu mengikuti zona waktu tenant, bukan zona
/// HP. Pemilik yang sedang di Bali tetap melihat dan memesan jam studio Batam.
///
/// Aturan:
///   - waktu dari server → `.biz`, jangan `.toLocal()`
///   - "sekarang" / "hari ini" → [bizNow], jangan `DateTime.now()`
///   - tanggal + jam pilihan pengguna → [bizDate], lalu `.toUtc()` saat dikirim
const kDefaultBizTimezone = 'Asia/Jakarta';

tz.Location? _location;

tz.Location _find(String name) {
  if (tz.timeZoneDatabase.locations.isEmpty) tzdata.initializeTimeZones();
  final id = name.trim();
  // Sama dengan backend (locationForTimezone): kosong/tak dikenal → Jakarta.
  return tz.timeZoneDatabase.locations[id] ?? tz.getLocation(kDefaultBizTimezone);
}

tz.Location get _loc => _location ??= _find(kDefaultBizTimezone);

String get bizTimezone => _loc.name;

void setBizTimezone(String name) => _location = _find(name);

DateTime bizNow() => tz.TZDateTime.now(_loc);

DateTime bizDate(int year, [int month = 1, int day = 1, int hour = 0, int minute = 0, int second = 0]) =>
    tz.TZDateTime(_loc, year, month, day, hour, minute, second);

/// Awal hari (00:00) dari [d] di zona waktu bisnis.
DateTime bizDay(DateTime d) => bizDate(d.year, d.month, d.day);

extension BizTime on DateTime {
  /// Waktu ini dalam jam bisnis. DateTime lokal biasa (hasil pemilih tanggal
  /// atau teks tanpa offset) dianggap sudah berupa jam bisnis.
  DateTime get biz {
    final d = this;
    if (d is tz.TZDateTime || d.isUtc) return tz.TZDateTime.from(d, _loc);
    return tz.TZDateTime(_loc, year, month, day, hour, minute, second, millisecond, microsecond);
  }
}
