import 'dart:async';
import 'package:flutter/material.dart';

import '../theme.dart';
import 'slot_picker.dart';
import '../models/booking_detail.dart';
import '../models/catalog.dart';
import '../models/price_units.dart';
import '../utils/slot_engine.dart';
import 'mascot.dart';
import '../utils/biz_time.dart';

/// Widget sesi berjalan yang dipakai bersama oleh Booking Detail sisi admin &
/// customer. Sengaja dilepas dari repo/controller manapun - sumber data
/// (slot sibuk) diinjeksi lewat callback agar tiap sisi pakai endpoint sendiri:
/// admin → CatalogRepository, customer → CustomerBookingRepository.

/// Timer sisa waktu sesi (ticking tiap detik). Warna teks putih → dipakai di
/// atas latar berwarna (hero sesi aktif).
class SessionTimer extends StatefulWidget {
  final String endIso;
  final Color color;
  const SessionTimer({super.key, required this.endIso, this.color = Colors.white});
  @override
  State<SessionTimer> createState() => _SessionTimerState();
}

class _SessionTimerState extends State<SessionTimer> {
  Timer? _t;
  @override
  void initState() {
    super.initState();
    _t = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final end = DateTime.tryParse(widget.endIso);
    final diff = end == null ? Duration.zero : end.difference(DateTime.now());
    final over = diff.isNegative;
    final d = diff.abs();
    final label =
        '${d.inHours > 0 ? '${d.inHours}:' : ''}${(d.inMinutes % 60).toString().padLeft(2, '0')}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';
    return Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(over ? Icons.warning_amber_rounded : Icons.timer_outlined, size: 16, color: widget.color),
      const SizedBox(width: 7),
      Text(over ? 'Lewat $label' : 'Sisa $label',
          style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, color: widget.color, fontFeatures: const [FontFeature.tabularFigures()])),
    ]);
  }
}

/// Hasil sheet perpanjang: jumlah satuan + paket (null = paket saat ini).
typedef ExtendPick = ({int count, String? itemId, String label});

String _fmtMin(int m) {
  if (m % 60 == 0) return '${m ~/ 60} jam';
  if (m > 60) return '${m ~/ 60} jam ${m % 60} mnt';
  return '$m mnt';
}

/// Bottom sheet perpanjang sesi, slot-aware: opsi durasi yang bentrok dengan
/// jadwal berikutnya terkunci. [loadBusy] mengambil slot sibuk untuk tanggal
/// sesi. Return via Navigator.pop(int) = jumlah satuan tambahan; null = urung.
class ExtendSheet extends StatefulWidget {
  final BookingDetail detail;
  final Future<List<BusySlot>> Function(DateTime date) loadBusy;
  // true (admin) → boleh pilih paket utama lain. Customer: paket saat ini saja.
  final bool allowPackages;
  const ExtendSheet({super.key, required this.detail, required this.loadBusy, this.allowPackages = false});
  @override
  State<ExtendSheet> createState() => _ExtendSheetState();
}

class _ExtendSheetState extends State<ExtendSheet> {
  List<BusySlot> _busy = const [];
  bool _loading = true;
  int? _selected;
  ExtendPackage? _pkg; // null = paket yang sedang dipakai

  int get _step => _pkg?.unitDurationMin ?? widget.detail.unitDurationMin;
  int get _price => _pkg?.price ?? widget.detail.unitPrice;
  String _unitText(int n) => _pkg == null ? '$n ${widget.detail.unitLabel}' : '${_fmtMin(n * _step)} ($n× ${_pkg!.name})';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final date = widget.detail.startLocal ?? bizNow();
    try {
      _busy = await widget.loadBusy(date);
    } catch (_) {
      _busy = const [];
    }
    if (mounted) setState(() => _loading = false);
  }

  // Batas menit sebelum bentrok booking berikutnya (atau tengah malam).
  int get _limitMin {
    final endMin = widget.detail.endMinutes ?? 0;
    int limit = 24 * 60;
    for (final b in _busy) {
      if (b.startMin >= endMin && b.startMin < limit) limit = b.startMin;
    }
    return limit;
  }

  String _hm(int min) => '${((min ~/ 60) % 24).toString().padLeft(2, '0')}:${(min % 60).toString().padLeft(2, '0')}';

  @override
  Widget build(BuildContext context) {
    final d = widget.detail;
    final endMin = d.endMinutes ?? 0;
    final step = _step;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            const Expanded(child: Text('Perpanjang sesi', style: BKText.title)),
            if (d.endLocal != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
                child: Text('Selesai kini ${_hm(endMin)}', style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
              ),
          ]),
          const SizedBox(height: 4),
          Text(
              widget.allowPackages && d.extendPackages.isNotEmpty
                  ? 'Pilih paket. Paket di luar jam/hari berlakunya atau yang bentrok jadwal berikutnya terkunci.'
                  : 'Pilih tambahan durasi. Opsi yang bentrok jadwal berikutnya terkunci.',
              style: BKText.captionN),
          const SizedBox(height: 14),
          if (_loading)
            const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
          else if (widget.allowPackages && d.extendPackages.isNotEmpty)
            _PackageExtendBody(detail: d, endMin: endMin, limitMin: _limitMin)
          else
            GridView.count(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              crossAxisCount: 2,
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 1.55,
              children: [for (int i = 1; i <= 4; i++) _optionCard(i, endMin, step)],
            ),
          if (!(widget.allowPackages && d.extendPackages.isNotEmpty)) ...[
          const SizedBox(height: 14),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14), disabledBackgroundColor: BK.line),
            onPressed: _selected == null
                ? null
                : () => Navigator.pop<ExtendPick>(context, (count: _selected!, itemId: _pkg?.id, label: _unitText(_selected!))),
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(_selected == null ? 'Pilih durasi dulu' : 'Perpanjang +${_unitText(_selected!)}',
                  maxLines: 1, softWrap: false, style: const TextStyle(fontWeight: FontWeight.w800)),
            ),
          ),
          ],
        ]),
      ),
    );
  }

  Widget _optionCard(int i, int endMin, int step) {
    final newEnd = endMin + step * i;
    final blocked = newEnd > _limitMin;
    final on = _selected == i;
    final cost = _price * i;
    final unit = _pkg == null ? widget.detail.unitLabel : _fmtMin(step * i);
    return GestureDetector(
      onTap: blocked ? null : () => setState(() => _selected = i),
      child: Opacity(
        opacity: blocked ? 0.45 : 1,
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: on ? BK.accentSoft : BK.card,
            borderRadius: BorderRadius.circular(BK.r14),
            border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.5 : 1),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
            Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('+$i', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, height: 1, color: on ? BK.accent : BK.ink)),
              if (blocked)
                const Icon(Icons.lock_outline, size: 16, color: BK.crit)
              else
                Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  const Text('SELESAI', style: TextStyle(fontSize: 8.5, fontWeight: FontWeight.w800, letterSpacing: 0.5, color: BK.ink3)),
                  Text(_hm(newEnd), style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
                ]),
            ]),
            Text(blocked ? 'Bentrok jadwal' : (cost > 0 ? '+Rp${rupiah(cost)} · $unit' : unit),
                style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: blocked ? BK.crit : BK.ink2)),
          ]),
        ),
      ),
    );
  }
}

/// Isi sheet perpanjang dgn pilihan paket (admin): tiap paket dicek aturan jam
/// & hari utk potongan tambahan, plus batas booking berikutnya ([limitMin]).
class _PackageExtendBody extends StatefulWidget {
  final BookingDetail detail;
  final int endMin;
  final int limitMin;
  const _PackageExtendBody({required this.detail, required this.endMin, required this.limitMin});
  @override
  State<_PackageExtendBody> createState() => _PackageExtendBodyState();
}

class _PackageExtendBodyState extends State<_PackageExtendBody> {
  static const _dayShort = ['', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  String? _selId;
  int _count = 1;

  int? _clock(String v) {
    if (v.isEmpty) return null;
    if (v == '24:00') return 1440;
    final p = v.split(':');
    if (p.length != 2) return null;
    final h = int.tryParse(p[0]), m = int.tryParse(p[1]);
    return (h == null || m == null) ? null : h * 60 + m;
  }

  String _hm(int min) => '${((min ~/ 60) % 24).toString().padLeft(2, '0')}:${(min % 60).toString().padLeft(2, '0')}';

  String _pkgDur(ExtendPackage p, int qty) =>
      isInterdayUnit(p.priceUnit) ? '$qty ${unitWord(p.priceUnit)}' : _fmtMin(qty * p.unitDurationMin);

  static const _mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  String _dmy(DateTime d) => '${d.day} ${_mon[d.month - 1]} ${d.year}';

  // (maks unit yg lolos aturan & slot, alasan bila 0)
  (int, String) _eval(ExtendPackage p) {
    // Sewa harian s/d tahunan melintasi hari: tanpa batas tengah malam/jam
    // paket; bentrok dgn booking berikutnya dicek backend.
    if (isInterdayUnit(p.priceUnit)) {
      final m = maxInterdayUnits(p.priceUnit);
      return (m < 8 ? m : 8, '');
    }
    final end = widget.endMin;
    final wd = widget.detail.endLocal?.weekday;
    if (p.days.isNotEmpty && wd != null && !p.days.contains(wd)) {
      return (0, 'Hanya ${p.days.map((d) => _dayShort[d]).join(', ')}');
    }
    var limit = widget.limitMin;
    final from = _clock(p.timeFrom), to = _clock(p.timeTo);
    if (from != null && to != null) {
      if (end < from || end >= to) return (0, 'Hanya ${p.timeFrom}–${p.timeTo}');
      if (to < limit) limit = to;
    }
    final max = ((limit - end) ~/ p.unitDurationMin).clamp(0, 8);
    if (max == 0) {
      if (widget.limitMin < 1440 && (to == null || widget.limitMin <= to)) return (0, 'Bentrok jadwal berikutnya');
      return (0, to != null ? 'Tak muat sebelum ${p.timeTo}' : 'Lewat tengah malam');
    }
    return (max, '');
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.detail;
    final rows = [
      for (final p in d.extendPackages) (p: p, ev: _eval(p), cur: p.id == d.currentExtendItemId),
    ]..sort((a, b) {
        final c = (b.cur ? 1 : 0) - (a.cur ? 1 : 0);
        return c != 0 ? c : (b.ev.$1 > 0 ? 1 : 0) - (a.ev.$1 > 0 ? 1 : 0);
      });
    _selId ??= rows.where((r) => r.ev.$1 > 0).map((r) => r.p.id).firstOrNull;
    final sel = rows.where((r) => r.p.id == _selId && r.ev.$1 > 0).firstOrNull;
    final qty = sel == null ? 0 : _count.clamp(1, sel.ev.$1);
    final addMin = sel == null ? 0 : qty * sel.p.unitDurationMin;
    final cost = sel == null ? 0 : qty * sel.p.price;
    final addLabel = sel == null ? '' : _pkgDur(sel.p, qty);
    final endLocal = widget.detail.endLocal;
    final interdaySel = sel != null && isInterdayUnit(sel.p.priceUnit);
    final newEndLabel = interdaySel && endLocal != null
        ? _dmy(bookingEndAt(endLocal, sel.p.priceUnit, sel.p.unitDurationMin, qty))
        : _hm(widget.endMin + addMin);

    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.42),
        child: ListView.separated(
          shrinkWrap: true,
          itemCount: rows.length,
          separatorBuilder: (_, _) => const SizedBox(height: 8),
          itemBuilder: (_, i) {
            final r = rows[i];
            final locked = r.ev.$1 == 0;
            final on = sel?.p.id == r.p.id;
            final rule = r.p.timeFrom.isNotEmpty ? '${r.p.timeFrom}–${r.p.timeTo}' : (r.p.days.isEmpty ? 'Semua jam' : '');
            final days = r.p.days.isEmpty ? '' : ' · ${r.p.days.map((x) => _dayShort[x]).join(', ')}';
            return GestureDetector(
              onTap: locked ? null : () => setState(() { _selId = r.p.id; _count = 1; }),
              child: Opacity(
                opacity: locked ? 0.5 : 1,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                  decoration: BoxDecoration(
                    color: on ? BK.accentSoft : BK.card,
                    borderRadius: BorderRadius.circular(BK.r14),
                    border: Border.all(color: on ? BK.accent : BK.line, width: on ? 1.5 : 1),
                  ),
                  child: Row(children: [
                    Icon(on ? Icons.check_circle : (locked ? Icons.lock_outline : Icons.radio_button_unchecked),
                        size: 20, color: on ? BK.accent : BK.ink3),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Flexible(child: Text(r.p.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd)),
                          if (r.cur) ...[
                            const SizedBox(width: 6),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(color: BK.ink, borderRadius: BorderRadius.circular(BK.rPill)),
                              child: Text('Paket booking', style: BKText.hint.copyWith(color: BK.card, fontWeight: FontWeight.w700)),
                            ),
                          ],
                        ]),
                        const SizedBox(height: 2),
                        Text('${_pkgDur(r.p, 1)}${rule.isEmpty ? '' : ' · $rule'}$days', style: BKText.captionN),
                        if (locked)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Text(r.ev.$2, style: BKText.captionN.copyWith(color: BK.crit, fontWeight: FontWeight.w700)),
                          ),
                      ]),
                    ),
                    Text('Rp${rupiah(r.p.price)}', style: BKText.bodyMd),
                  ]),
                ),
              ),
            );
          },
        ),
      ),
      const SizedBox(height: 12),
      if (sel != null)
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.r14), border: Border.all(color: BK.line)),
          child: Column(children: [
            Row(children: [
              const Expanded(child: Text('Jumlah', style: BKText.bodyMd)),
              IconButton.outlined(
                onPressed: qty <= 1 ? null : () => setState(() => _count = qty - 1),
                icon: const Icon(Icons.remove, size: 18),
              ),
              SizedBox(width: 36, child: Text('$qty', textAlign: TextAlign.center, style: BKText.title)),
              IconButton.outlined(
                onPressed: qty >= sel.ev.$1 ? null : () => setState(() => _count = qty + 1),
                icon: const Icon(Icons.add, size: 18),
              ),
            ]),
            const SizedBox(height: 8),
            Row(children: [
              _stat('Tambah', '+$addLabel'),
              const SizedBox(width: 8),
              _stat('Selesai jadi', newEndLabel),
              const SizedBox(width: 8),
              _stat('Biaya', '+Rp${rupiah(cost)}', accent: true),
            ]),
          ]),
        )
      else
        const Padding(
          padding: EdgeInsets.all(8),
          child: Text('Tidak ada paket yang bisa ditambahkan saat ini.', textAlign: TextAlign.center, style: BKText.captionN),
        ),
      const SizedBox(height: 12),
      FilledButton(
        style: FilledButton.styleFrom(
            backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14), disabledBackgroundColor: BK.line),
        onPressed: sel == null
            ? null
            : () => Navigator.pop<ExtendPick>(
                context, (count: qty, itemId: sel.p.id, label: '$addLabel ($qty× ${sel.p.name})')),
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(sel == null ? 'Pilih paket' : 'Tambah $addLabel · Rp${rupiah(cost)}',
              maxLines: 1, softWrap: false, style: const TextStyle(fontWeight: FontWeight.w800)),
        ),
      ),
    ]);
  }

  Widget _stat(String label, String value, {bool accent = false}) => Expanded(
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
          child: Column(children: [
            Text(label.toUpperCase(), style: const TextStyle(fontSize: 8.5, fontWeight: FontWeight.w800, letterSpacing: 0.5, color: BK.ink3)),
            const SizedBox(height: 2),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(value, style: BKText.bodyMd.copyWith(color: accent ? BK.accent : BK.ink)),
            ),
          ]),
        ),
      );
}

/// Bottom sheet ubah jadwal (reschedule) berbasis grid - konsisten dengan flow
/// booking. Durasi tetap (booking digeser utuh); customer pilih tanggal lalu
/// jam-mulai yang sejajar interval, muat sebelum tutup, & tak bentrok booking
/// lain. [loadAvailability] mengambil slot sibuk + interval + jam operasional
/// untuk tanggal terpilih. Balik via Navigator.pop((start, end)) waktu LOKAL;
/// null = urung.
class RescheduleSheet extends StatefulWidget {
  final BookingDetail detail;
  final Future<({List<BusySlot> busy, int intervalMin, String openTime, String closeTime, bool is24h})>
      Function(DateTime date) loadAvailability;
  const RescheduleSheet({super.key, required this.detail, required this.loadAvailability});
  @override
  State<RescheduleSheet> createState() => _RescheduleSheetState();
}

class _RescheduleSheetState extends State<RescheduleSheet> {
  late DateTime _date;
  List<BusySlot> _busy = const [];
  int _intervalMin = 0; // 0 = Auto (step ikut durasi booking)
  int _openMin = 9 * 60;
  int _closeMin = 22 * 60;
  bool _loading = true;
  int? _selectedStart; // menit dari 00:00

  int get _durationMin {
    final s = widget.detail.startLocal;
    final e = widget.detail.endLocal;
    if (s == null || e == null) return widget.detail.unitDurationMin;
    final diff = e.difference(s).inMinutes;
    return diff > 0 ? diff : widget.detail.unitDurationMin;
  }

  @override
  void initState() {
    super.initState();
    final now = bizNow();
    final cur = widget.detail.startLocal;
    _date = (cur != null && cur.isAfter(now)) ? cur : now;
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final a = await widget.loadAvailability(_date);
      final w = operatingWindow(a.openTime, a.closeTime, is24h: a.is24h);
      _busy = a.busy;
      _intervalMin = a.intervalMin;
      _openMin = w.open;
      _closeMin = w.close;
    } catch (_) {
      _busy = const [];
    }
    if (mounted) setState(() => _loading = false);
  }

  List<DaySlot> get _slots => buildDaySlots(
        openMin: _openMin,
        closeMin: _closeMin,
        stepMin: _durationMin, // window = durasi penuh booking
        startStepMin: _intervalMin,
        date: _date,
        busy: _busy,
      );

  String _shortDow(int weekday) {
    const names = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    return names[(weekday - 1) % 7];
  }

  @override
  Widget build(BuildContext context) {
    final slots = _slots;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(children: [
              const Expanded(
                  child: Text('Ubah jadwal',
                      style: BKText.title)),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
                child: Text('Durasi $_durationMin mnt',
                    style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
              ),
            ]),
            const SizedBox(height: 4),
            const Text('Pilih tanggal & jam-mulai baru. Durasi tetap; slot yang bentrok/lewat terkunci.',
                style: BKText.captionN),
            const SizedBox(height: 14),
            SizedBox(
              height: 58,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: 30,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (_, i) {
                  final day = bizNow().add(Duration(days: i));
                  final selected = _date.year == day.year && _date.month == day.month && _date.day == day.day;
                  return InkWell(
                    onTap: () {
                      setState(() {
                        _date = bizDate(day.year, day.month, day.day);
                        _selectedStart = null;
                      });
                      _load();
                    },
                    borderRadius: BorderRadius.circular(BK.r14),
                    child: Container(
                      width: 62,
                      decoration: BoxDecoration(
                        color: selected ? BK.accent : BK.card,
                        borderRadius: BorderRadius.circular(BK.r14),
                        border: Border.all(color: selected ? BK.accent : BK.line),
                      ),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            i == 0 ? 'Hari ini' : i == 1 ? 'Besok' : _shortDow(day.weekday),
                            style: BKText.micro.copyWith(fontWeight: FontWeight.w700, color: selected ? Colors.white70 : BK.ink3),
                          ),
                          const SizedBox(height: 2),
                          Text('${day.day}',
                              style: BKText.title.copyWith(fontWeight: FontWeight.w900, color: selected ? Colors.white : BK.ink)),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 14),
            if (_loading)
              const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
            else ...[
              BkSlotPicker(
                slots: [for (final s in slots) (label: s.label, startMin: s.startMin, available: s.available, past: s.past)],
                selected: () {
                  for (final s in slots) { if (s.startMin == _selectedStart) return s.label; }
                  return null;
                }(),
                spanMinutes: _durationMin,
                onNextDay: () {
                  setState(() {
                    _date = bizDate(_date.year, _date.month, _date.day + 1);
                    _selectedStart = null;
                  });
                  _load();
                },
                onSelect: (label) {
                  final s = slots.firstWhere((x) => x.label == label);
                  setState(() => _selectedStart = s.startMin);
                },
              )
            ],
            const SizedBox(height: 14),
            FilledButton(
              style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  disabledBackgroundColor: BK.line),
              onPressed: _selectedStart == null
                  ? null
                  : () {
                      final start = bizDate(
                          _date.year, _date.month, _date.day, _selectedStart! ~/ 60, _selectedStart! % 60);
                      final end = start.add(Duration(minutes: _durationMin));
                      Navigator.pop(context, (start: start, end: end));
                    },
              child: Text(_selectedStart == null ? 'Pilih jam dulu' : 'Simpan jadwal baru',
                  style: const TextStyle(fontWeight: FontWeight.w800)),
            ),
          ],
        ),
      ),
    );
  }
}

/// Bottom sheet pemilih item generik dengan qty stepper (F&B / add-on) -
/// pilih beberapa item + jumlah, lalu tambah sekaligus. Balik: [(id, qty)].
class CartPickerSheet<T> extends StatefulWidget {
  final String title;
  final Future<List<T>> Function() load;
  final String Function(T) idOf;
  final String Function(T) labelOf;
  final int Function(T) priceOf;
  final String Function(T)? categoryOf; // kalau ada → tampilkan chip kategori
  const CartPickerSheet({super.key, required this.title, required this.load, required this.idOf, required this.labelOf, required this.priceOf, this.categoryOf});
  @override
  State<CartPickerSheet<T>> createState() => CartPickerSheetState<T>();
}

class CartPickerSheetState<T> extends State<CartPickerSheet<T>> {
  List<T>? _items;
  final Map<String, int> _qty = {}; // id → qty
  String _query = '';
  String _cat = 'Semua';

  List<String> get _categories {
    if (widget.categoryOf == null || _items == null) return const [];
    final set = <String>{'Semua'};
    for (final it in _items!) {
      final c = widget.categoryOf!(it).trim();
      if (c.isNotEmpty) set.add(c);
    }
    return set.length > 1 ? set.toList() : const [];
  }

  @override
  void initState() {
    super.initState();
    widget.load().then((v) { if (mounted) setState(() => _items = v); });
  }

  int _total() {
    if (_items == null) return 0;
    var t = 0;
    for (final it in _items!) {
      t += widget.priceOf(it) * (_qty[widget.idOf(it)] ?? 0);
    }
    return t;
  }

  int _count() => _qty.values.fold(0, (s, v) => s + v);

  @override
  Widget build(BuildContext context) {
    final total = _total();
    final count = _count();
    final all = _items ?? const [];
    final q = _query.trim().toLowerCase();
    final cats = _categories;
    final filtered = all.where((it) {
      if (q.isNotEmpty && !widget.labelOf(it).toLowerCase().contains(q)) return false;
      if (_cat != 'Semua' && widget.categoryOf != null && widget.categoryOf!(it) != _cat) return false;
      return true;
    }).toList();
    // Layout terpinned (bukan DraggableScrollableSheet) supaya CTA tetap di atas
    // keyboard saat mengetik pencarian.
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        top: false,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.82),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const SizedBox(height: 10),
            Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r4))),
            Padding(padding: const EdgeInsets.fromLTRB(20, 12, 12, 6), child: Row(children: [
              Text(widget.title, style: BKText.t17),
              const Spacer(),
              IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close, color: BK.ink3)),
            ])),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: TextField(
                onChanged: (v) => setState(() => _query = v),
                textInputAction: TextInputAction.search,
                style: BKText.bodyLgN.copyWith(color: BK.ink),
                decoration: InputDecoration(
                  hintText: 'Cari item…',
                  prefixIcon: const Icon(Icons.search, size: 19, color: BK.ink3),
                  isDense: true,
                  filled: true, fillColor: BK.card,
                  contentPadding: const EdgeInsets.symmetric(vertical: 10),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                  focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
                ),
              ),
            ),
            if (cats.isNotEmpty)
              SizedBox(
                height: 34,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                  itemCount: cats.length,
                  separatorBuilder: (_, i) => const SizedBox(width: 7),
                  itemBuilder: (_, i) {
                    final on = _cat == cats[i];
                    return GestureDetector(
                      onTap: () => setState(() => _cat = cats[i]),
                      child: Container(
                        alignment: Alignment.center,
                        padding: const EdgeInsets.symmetric(horizontal: 13),
                        decoration: BoxDecoration(
                          color: on ? BK.ink : BK.card,
                          borderRadius: BorderRadius.circular(BK.r20),
                          border: Border.all(color: on ? BK.ink : BK.line),
                        ),
                        child: Text(cats[i], style: BKText.caption.copyWith(fontWeight: FontWeight.w600, color: on ? Colors.white : BK.ink2)),
                      ),
                    );
                  },
                ),
              ),
            Flexible(child: _items == null
                ? const Center(child: Padding(padding: EdgeInsets.all(28), child: CircularProgressIndicator()))
                : filtered.isEmpty
                    ? StateView(mascot: q.isEmpty ? MascotPose.empty : MascotPose.noResult, icon: q.isEmpty ? Icons.inbox : Icons.search_off, color: BK.ink3, title: q.isEmpty ? 'Kosong' : 'Tidak ketemu', hint: q.isEmpty ? 'Belum ada item.' : 'Coba kata kunci lain.')
                    : ListView.separated(
                        shrinkWrap: true,
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                        itemCount: filtered.length,
                        separatorBuilder: (_, i) => const Divider(height: 1, color: BK.line),
                        itemBuilder: (_, i) {
                          final it = filtered[i];
                          final id = widget.idOf(it);
                          final qn = _qty[id] ?? 0;
                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            child: Row(children: [
                              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                Text(widget.labelOf(it), style: BKText.bodyStrong),
                                const SizedBox(height: 1),
                                Text('Rp${rupiah(widget.priceOf(it))}', style: BKText.captionN),
                              ])),
                              _qtyStepper(qn,
                                  onMinus: qn > 0 ? () => setState(() { if (qn - 1 <= 0) { _qty.remove(id); } else { _qty[id] = qn - 1; } }) : null,
                                  onPlus: () => setState(() => _qty[id] = qn + 1)),
                            ]),
                          );
                        },
                      ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 15), disabledBackgroundColor: BK.line, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14))),
                  onPressed: count == 0 ? null : () => Navigator.pop(context, [
                    for (final e in _qty.entries) (id: e.key, qty: e.value),
                  ]),
                  child: Text(count == 0 ? 'Pilih item dulu' : 'Tambah $count item · Rp${rupiah(total)}', style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _qtyStepper(int q, {VoidCallback? onMinus, required VoidCallback onPlus}) {
    if (q == 0) {
      return OutlinedButton(
        style: OutlinedButton.styleFrom(foregroundColor: BK.accent, backgroundColor: BK.accentSoft, side: BorderSide.none, padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8), minimumSize: const Size(0, 0)),
        onPressed: onPlus,
        child: const Text('Tambah', style: BKText.bodyMd),
      );
    }
    Widget btn(IconData ic, VoidCallback? on) => InkWell(
          onTap: on, borderRadius: BorderRadius.circular(BK.r8),
          child: Container(width: 30, height: 30, alignment: Alignment.center, child: Icon(ic, size: 18, color: on == null ? BK.ink3 : BK.accent)),
        );
    return Container(
      decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        btn(Icons.remove, onMinus),
        SizedBox(width: 22, child: Text('$q', textAlign: TextAlign.center, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800))),
        btn(Icons.add, onPlus),
      ]),
    );
  }
}
