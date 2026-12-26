import '../utils/biz_time.dart';

/// Preset periode laporan. `custom` = rentang tanggal bebas pilihan pengguna.
enum ReportPeriod { today, yesterday, week, days30, thisMonth, custom }

extension ReportPeriodLabel on ReportPeriod {
  String get label => switch (this) {
    ReportPeriod.today => 'Hari ini',
    ReportPeriod.yesterday => 'Kemarin',
    ReportPeriod.week => '7 hari',
    ReportPeriod.days30 => '30 hari',
    ReportPeriod.thisMonth => 'Bulan ini',
    ReportPeriod.custom => 'Custom',
  };
}

const _kMonths = [
  '', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

DateTime _dateOnly(DateTime d) => DateTime(d.year, d.month, d.day);

/// Rentang laporan konkret (dari–sampai, inklusif per hari) beserta preset asalnya.
/// Immutable; navigasi prev/next menghasilkan rentang baru dengan span yang sama.
class ReportRange {
  final DateTime from; // midnight lokal
  final DateTime to; // midnight lokal, inklusif
  final ReportPeriod preset;

  const ReportRange({required this.from, required this.to, required this.preset});

  /// Rentang untuk sebuah preset relatif terhadap [now] (default: sekarang).
  factory ReportRange.of(ReportPeriod p, {DateTime? now}) {
    final today = _dateOnly(now ?? bizNow());
    switch (p) {
      case ReportPeriod.today:
        return ReportRange(from: today, to: today, preset: p);
      case ReportPeriod.yesterday:
        final y = today.subtract(const Duration(days: 1));
        return ReportRange(from: y, to: y, preset: p);
      case ReportPeriod.week:
        return ReportRange(from: today.subtract(const Duration(days: 6)), to: today, preset: p);
      case ReportPeriod.days30:
        return ReportRange(from: today.subtract(const Duration(days: 29)), to: today, preset: p);
      case ReportPeriod.thisMonth:
        return ReportRange(from: DateTime(today.year, today.month, 1), to: today, preset: p);
      case ReportPeriod.custom:
        return ReportRange(from: today, to: today, preset: p);
    }
  }

  factory ReportRange.custom(DateTime from, DateTime to) {
    var a = _dateOnly(from);
    var b = _dateOnly(to);
    if (b.isBefore(a)) {
      final t = a;
      a = b;
      b = t;
    }
    return ReportRange(from: a, to: b, preset: ReportPeriod.custom);
  }

  /// Jumlah hari (inklusif) dalam rentang.
  int get spanDays => to.difference(from).inDays + 1;

  bool get isSingleDay => spanDays == 1;

  /// Kunci cache stabil & unik (per rentang, bukan per preset).
  String get key => '${_fmt(from)}..${_fmt(to)}';

  /// Rentang periode sebelumnya dengan span sama (untuk Δ%). Untuk "Bulan ini"
  /// (berjalan) tetap menggeser mundur sepanjang span agar setara.
  ReportRange get previousPeriod {
    final span = spanDays;
    return ReportRange(
      from: from.subtract(Duration(days: span)),
      to: from.subtract(const Duration(days: 1)),
      preset: ReportPeriod.custom,
    );
  }

  /// Geser mundur satu unit (span yang sama). Preset jadi custom.
  ReportRange get prev {
    final span = spanDays;
    return ReportRange(
      from: from.subtract(Duration(days: span)),
      to: to.subtract(Duration(days: span)),
      preset: ReportPeriod.custom,
    );
  }

  /// Geser maju satu unit; null bila seluruh rentang berikutnya melewati hari ini.
  ReportRange? next({DateTime? now}) {
    // Boleh ke masa depan (omzet booking dicatat di tanggal main/event), batas 1 tahun.
    final today = _dateOnly(now ?? bizNow());
    final limit = DateTime(today.year + 1, today.month, today.day);
    if (!to.isBefore(limit)) return null;
    final span = spanDays;
    var nf = from.add(Duration(days: span));
    var nt = to.add(Duration(days: span));
    if (nt.isAfter(limit)) nt = limit;
    if (nf.isAfter(nt)) nf = nt;
    return ReportRange(from: nf, to: nt, preset: ReportPeriod.custom);
  }

  /// Label rentang untuk ditampilkan ("Hari ini", "Kemarin", atau "1–7 Sep 2026").
  String get label {
    if (preset == ReportPeriod.today) return 'Hari ini';
    if (preset == ReportPeriod.yesterday) return 'Kemarin';
    return exportLabel;
  }

  /// Label tanggal ABSOLUT untuk file export (tanpa "Hari ini"/"Kemarin") -
  /// sama dgn reportPeriodLabel web: "2 Nov 2026", "1–7 Nov 2026", dst.
  String get exportLabel {
    if (isSingleDay) return '${from.day} ${_kMonths[from.month]} ${from.year}';
    final sameMonth = from.month == to.month && from.year == to.year;
    final sameYear = from.year == to.year;
    if (sameMonth) {
      return '${from.day}–${to.day} ${_kMonths[to.month]} ${to.year}';
    }
    if (sameYear) {
      return '${from.day} ${_kMonths[from.month]} – ${to.day} ${_kMonths[to.month]} ${to.year}';
    }
    return '${from.day} ${_kMonths[from.month]} ${from.year} – ${to.day} ${_kMonths[to.month]} ${to.year}';
  }

  static String _fmt(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  @override
  bool operator ==(Object other) =>
      other is ReportRange && other.from == from && other.to == to;

  @override
  int get hashCode => Object.hash(from, to);
}
