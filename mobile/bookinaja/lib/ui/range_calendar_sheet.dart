import 'package:flutter/material.dart';
import 'responsive.dart';

import '../theme.dart';
import 'adaptive_sheet.dart';
import '../utils/biz_time.dart';

/// Pemilih rentang tanggal custom (pengganti showDateRangePicker Material) -
/// gaya sama dengan kalender rentang web (report-period-bar): grid bulan,
/// minggu mulai Senin, pita rentang biru, tanggal masa depan nonaktif.
Future<DateTimeRange?> showRangeCalendarSheet(
  BuildContext context, {
  required DateTimeRange initial,
  required DateTime firstDate,
  required DateTime lastDate,
}) {
  return showAdaptiveSheet<DateTimeRange>(
    context: context,
    maxWidth: kCompactDialogWidth,
    isScrollControlled: true,
    backgroundColor: BK.card,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22))),
    builder: (_) => _RangeCalendar(initial: initial, firstDate: firstDate, lastDate: lastDate),
  );
}

const _kMonthsLong = [
  '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const _kMonths = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const _kWeekdays = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

DateTime _d(DateTime x) => DateTime(x.year, x.month, x.day);

class _RangeCalendar extends StatefulWidget {
  final DateTimeRange initial;
  final DateTime firstDate;
  final DateTime lastDate;
  const _RangeCalendar({required this.initial, required this.firstDate, required this.lastDate});

  @override
  State<_RangeCalendar> createState() => _RangeCalendarState();
}

class _RangeCalendarState extends State<_RangeCalendar> {
  late DateTime _month; // hari pertama bulan yang ditampilkan
  DateTime? _start;
  DateTime? _end;

  @override
  void initState() {
    super.initState();
    _start = _d(widget.initial.start);
    _end = _d(widget.initial.end);
    _month = DateTime(_start!.year, _start!.month);
  }

  DateTime get _first => _d(widget.firstDate);
  DateTime get _last => _d(widget.lastDate);
  bool get _canPrev => DateTime(_month.year, _month.month - 1 + 1, 0).isAfter(_first.subtract(const Duration(days: 1)));
  bool get _canNext => DateTime(_month.year, _month.month + 1).isBefore(_last.add(const Duration(days: 1)));

  // Tap pertama = awal; tap kedua = akhir (tukar bila lebih awal); tap
  // berikutnya memulai rentang baru.
  void _tap(DateTime day) {
    setState(() {
      if (_start == null || _end != null) {
        _start = day;
        _end = null;
      } else if (day.isBefore(_start!)) {
        _end = _start;
        _start = day;
      } else {
        _end = day;
      }
    });
  }

  String _fmt(DateTime x) => '${x.day} ${_kMonths[x.month]} ${x.year}';

  String get _summary {
    if (_start == null) return 'Pilih tanggal awal & akhir';
    final e = _end ?? _start!;
    if (e == _start) return _fmt(_start!);
    return '${_fmt(_start!)} – ${_fmt(e)}';
  }

  @override
  Widget build(BuildContext context) {
    final daysInMonth = DateTime(_month.year, _month.month + 1, 0).day;
    final lead = _month.weekday - 1; // Senin = 0
    final cells = lead + daysInMonth;
    final rows = (cells / 7).ceil();
    final today = _d(bizNow());

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(BK.s4, BK.s3, BK.s4, BK.s4),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Center(
            child: Container(
              width: 40, height: 4,
              margin: const EdgeInsets.only(bottom: BK.s3),
              decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)),
            ),
          ),
          Text('RENTANG KHUSUS', style: BKText.label),
          const SizedBox(height: BK.s2),
          Row(children: [
            Expanded(child: Text('${_kMonthsLong[_month.month]} ${_month.year}', style: BKText.titleSm)),
            _nav(Icons.chevron_left_rounded, _canPrev ? () => setState(() => _month = DateTime(_month.year, _month.month - 1)) : null),
            const SizedBox(width: BK.s1),
            _nav(Icons.chevron_right_rounded, _canNext ? () => setState(() => _month = DateTime(_month.year, _month.month + 1)) : null),
          ]),
          const SizedBox(height: BK.s3),
          Row(children: [
            for (final w in _kWeekdays)
              Expanded(child: Center(child: Text(w, style: BKText.hint))),
          ]),
          const SizedBox(height: BK.s1),
          for (int r = 0; r < rows; r++)
            Row(children: [
              for (int c = 0; c < 7; c++) Expanded(child: _cell(r * 7 + c - lead + 1, daysInMonth, today)),
            ]),
          const SizedBox(height: BK.s3),
          Row(children: [
            Expanded(
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: BK.s3, vertical: 10),
                decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
                child: Text(_summary, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd),
              ),
            ),
            const SizedBox(width: BK.s2),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: BK.accent,
                padding: const EdgeInsets.symmetric(horizontal: BK.s4, vertical: 12),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r10)),
              ),
              onPressed: _start == null
                  ? null
                  : () => Navigator.of(context).pop(DateTimeRange(start: _start!, end: _end ?? _start!)),
              child: const Text('Terapkan', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
          ]),
        ]),
      ),
    );
  }

  Widget _nav(IconData icon, VoidCallback? onTap) => Container(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(BK.r10),
          border: Border.all(color: BK.line),
        ),
        child: IconButton(
          onPressed: onTap,
          visualDensity: VisualDensity.compact,
          icon: Icon(icon, size: 20, color: onTap == null ? BK.ink3 : BK.ink),
        ),
      );

  Widget _cell(int day, int daysInMonth, DateTime today) {
    if (day < 1 || day > daysInMonth) return const SizedBox(height: 42);
    final date = DateTime(_month.year, _month.month, day);
    final disabled = date.isAfter(_last) || date.isBefore(_first);
    final isStart = _start != null && date == _start;
    final isEnd = _end != null && date == _end;
    final inRange = _start != null && _end != null && date.isAfter(_start!) && date.isBefore(_end!);
    final hasBand = _start != null && _end != null && _end != _start && (inRange || isStart || isEnd);
    final selected = isStart || isEnd;

    return GestureDetector(
      onTap: disabled ? null : () => _tap(date),
      behavior: HitTestBehavior.opaque,
      child: SizedBox(
        height: 42,
        child: Stack(alignment: Alignment.center, children: [
          // Pita rentang: setengah kiri/kanan untuk ujung, penuh untuk tengah.
          if (hasBand)
            Positioned.fill(
              top: 4,
              bottom: 4,
              child: Row(children: [
                Expanded(child: Container(color: isStart ? Colors.transparent : BK.accentSoft)),
                Expanded(child: Container(color: isEnd ? Colors.transparent : BK.accentSoft)),
              ]),
            ),
          Container(
            width: 34,
            height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: selected ? BK.accent : null,
              shape: BoxShape.circle,
              border: !selected && date == today ? Border.all(color: BK.accent) : null,
            ),
            child: Text(
              '$day',
              style: BKText.bodyMd.copyWith(
                color: selected ? Colors.white : disabled ? BK.line : (inRange ? BK.accentDeep : BK.ink),
                fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
              ),
            ),
          ),
        ]),
      ),
    );
  }
}
