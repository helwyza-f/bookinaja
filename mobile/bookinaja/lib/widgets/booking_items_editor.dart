import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/booking_detail.dart';
import '../repositories/booking_repository.dart';
import '../repositories/pos_repository.dart';
import '../theme.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/toast.dart';

/// Edit rincian booking selama BELUM LUNAS (sesi berjalan / selesai).
/// - [BookingItemsAdder]: "+ Durasi / Add-on / Menu / Biaya lain".
///   Sesi berjalan → durasi memundurkan jam selesai; selesai → hanya tagihan.
/// - [reduceBookingLine]: kurangi 1 unit (PIN manajer via ApiClient). Server
///   menolak bila total jadi di bawah yang sudah dibayar.

const _dayShort = ['', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

int? _clockMin(String v) {
  if (v.isEmpty) return null;
  if (v == '24:00') return 1440;
  final p = v.split(':');
  if (p.length != 2) return null;
  final h = int.tryParse(p[0]), m = int.tryParse(p[1]);
  return (h == null || m == null) ? null : h * 60 + m;
}

/// Cek aturan jam & hari paket utk jendela [at, at + units × durasi] (waktu
/// lokal). Selaras validatePackageTimeWindow/DayWindow backend. '' = boleh.
String packageRuleReason(ExtendPackage p, DateTime? at, int units) {
  if (at == null) return '';
  if (p.days.isNotEmpty && !p.days.contains(at.weekday)) {
    return 'Hanya ${p.days.map((d) => d >= 1 && d <= 7 ? _dayShort[d] : '$d').join(', ')}';
  }
  final from = _clockMin(p.timeFrom), to = _clockMin(p.timeTo);
  if (from == null || to == null || from >= to) return '';
  final start = at.hour * 60 + at.minute;
  final end = start + (units < 1 ? 1 : units) * (p.unitDurationMin < 1 ? 60 : p.unitDurationMin);
  if (start < from || end > to) return 'Hanya ${p.timeFrom}–${p.timeTo}';
  return '';
}

String _err(Object e) {
  final s = '$e';
  return s.startsWith('Exception: ') ? s.substring(11) : s;
}

Future<void> reduceBookingLine(
  BuildContext context, {
  required String bookingId,
  required OrderLine line,
  required int unitPrice,
  required Future<void> Function() onChanged,
}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      backgroundColor: BK.card,
      title: const Text('Kurangi item?', style: BKText.title),
      content: Text('1 ${line.name} (Rp${rupiah(unitPrice)}) dikurangi dari tagihan.', style: BKText.bodySmN),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Batal')),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.crit),
          onPressed: () => Navigator.pop(c, true),
          child: const Text('Kurangi'),
        ),
      ],
    ),
  );
  if (ok != true || !context.mounted) return;
  try {
    await context.read<BookingRepository>().reduceBookingItem(bookingId, line.kind, line.id);
    if (!context.mounted) return;
    BkToast.success(context, 'Item dikurangi');
    await onChanged();
  } catch (e) {
    if (context.mounted) BkToast.error(context, _err(e));
  }
}

class BookingItemsAdder extends StatelessWidget {
  final BookingDetail d;
  final bool fnbEnabled;
  final bool addonEnabled;
  final Future<void> Function() onChanged;
  /// true → satu tombol "+ Tambah" (untuk header seksi) yang membuka sheet
  /// pilihan; false → baris 4 tombol (lama).
  final bool compact;
  const BookingItemsAdder({
    super.key,
    required this.d,
    required this.onChanged,
    this.fnbEnabled = true,
    this.addonEnabled = true,
    this.compact = false,
  });

  Future<void> _open(BuildContext context, String kind) async {
    List<_Pick> picks = const [];
    if (kind == 'package') {
      picks = [
        for (final p in d.extendPackages)
          // Sambungan [jam selesai, +durasi] wajib lolos aturan jam/hari paket.
          (id: p.id, name: p.name, price: p.price, reason: packageRuleReason(p, d.endLocal, 1)),
      ];
    } else if (kind == 'addon') {
      picks = [for (final a in d.resourceAddons) (id: a.id, name: a.name, price: a.price, reason: '')];
    } else if (kind == 'fnb') {
      try {
        final menu = await context.read<PosRepository>().listMenu();
        picks = [for (final m in menu.where((m) => m.available)) (id: m.id, name: m.name, price: m.price, reason: '')];
      } catch (e) {
        if (context.mounted) BkToast.error(context, _err(e));
        return;
      }
      if (!context.mounted) return;
    }
    final added = await showAdaptiveSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _AddSheet(bookingId: d.id, kind: kind, picks: picks, sessionActive: d.isActive),
    );
    if (added == true) await onChanged();
  }

  @override
  Widget build(BuildContext context) {
    final actions = <({String kind, String label, IconData icon})>[
      if (d.extendPackages.isNotEmpty) (kind: 'package', label: 'Durasi', icon: Icons.timer_outlined),
      if (addonEnabled && d.resourceAddons.isNotEmpty) (kind: 'addon', label: 'Add-on', icon: Icons.add_circle_outline),
      if (fnbEnabled) (kind: 'fnb', label: 'Menu', icon: Icons.restaurant_outlined),
      (kind: 'custom', label: 'Biaya lain', icon: Icons.edit_note_rounded),
    ];
    if (compact) {
      return TextButton.icon(
        style: TextButton.styleFrom(
          foregroundColor: BK.accent,
          visualDensity: VisualDensity.compact,
          padding: const EdgeInsets.symmetric(horizontal: 10),
        ),
        icon: const Icon(Icons.add_rounded, size: 18),
        label: const Text('Tambah'),
        onPressed: () async {
          final kind = await showAdaptiveSheet<String>(
            context: context,
            backgroundColor: Colors.transparent,
            builder: (ctx) => Container(
              decoration: const BoxDecoration(
                color: BK.card,
                borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg)),
              ),
              padding: const EdgeInsets.fromLTRB(16, 18, 16, 16),
              child: SafeArea(
                top: false,
                child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Tambah ke pesanan', style: BKText.title),
                  const SizedBox(height: 2),
                  Text(
                    d.isActive
                        ? 'Bisa diubah sampai lunas. Tambah durasi memundurkan jam selesai.'
                        : 'Sesi selesai — tambahan hanya menambah tagihan, jadwal tidak berubah.',
                    style: BKText.captionN,
                  ),
                  const SizedBox(height: 10),
                  for (final a in actions)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: Container(
                        width: 38, height: 38,
                        decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
                        child: Icon(a.icon, size: 20, color: BK.accent),
                      ),
                      title: Text(a.label, style: BKText.bodyStrong),
                      trailing: const Icon(Icons.chevron_right_rounded, color: BK.ink3),
                      onTap: () => Navigator.pop(ctx, a.kind),
                    ),
                ]),
              ),
            ),
          );
          if (kind != null && context.mounted) await _open(context, kind);
        },
      );
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        for (int i = 0; i < actions.length; i++) ...[
          if (i > 0) const SizedBox(width: 6),
          Expanded(
            child: InkWell(
              borderRadius: BorderRadius.circular(BK.rSm),
              onTap: () => _open(context, actions[i].kind),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 10),
                decoration: BoxDecoration(
                  color: BK.bg,
                  borderRadius: BorderRadius.circular(BK.rSm),
                  border: Border.all(color: BK.line),
                ),
                child: Column(children: [
                  Icon(actions[i].icon, size: 18, color: BK.accent),
                  const SizedBox(height: 3),
                  Text('+ ${actions[i].label}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.smallN.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
                ]),
              ),
            ),
          ),
        ],
      ]),
      const SizedBox(height: 6),
      Text(
        d.isActive
            ? 'Bisa diubah sampai lunas. Tambah durasi memundurkan jam selesai.'
            : 'Sesi selesai — tambahan hanya menambah tagihan, jadwal tidak berubah.',
        style: BKText.captionN,
      ),
    ]);
  }
}

typedef _Pick = ({String id, String name, int price, String reason});

class _AddSheet extends StatefulWidget {
  final String bookingId;
  final String kind;
  final List<_Pick> picks;
  final bool sessionActive;
  const _AddSheet({required this.bookingId, required this.kind, required this.picks, required this.sessionActive});

  @override
  State<_AddSheet> createState() => _AddSheetState();
}

class _AddSheetState extends State<_AddSheet> {
  String? _picked;
  final _label = TextEditingController();
  final _amount = TextEditingController();
  bool _saving = false;

  @override
  void dispose() {
    _label.dispose();
    _amount.dispose();
    super.dispose();
  }

  int get _amountNum => int.tryParse(_amount.text.replaceAll(RegExp(r'\D'), '')) ?? 0;
  bool get _valid => widget.kind == 'custom' ? _label.text.trim().isNotEmpty && _amountNum > 0 : _picked != null;

  Future<void> _submit() async {
    if (!_valid) return;
    setState(() => _saving = true);
    try {
      final custom = widget.kind == 'custom';
      await context.read<BookingRepository>().addBookingItem(
            widget.bookingId,
            kind: widget.kind,
            itemId: custom ? null : _picked,
            label: custom ? _label.text.trim() : null,
            amount: custom ? _amountNum : null,
          );
      if (!mounted) return;
      BkToast.success(context, 'Ditambahkan ke tagihan');
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, _err(e));
      setState(() => _saving = false);
    }
  }

  InputDecoration _dec(String hint) => InputDecoration(
        hintText: hint,
        filled: true,
        fillColor: BK.card,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
        enabledBorder:
            OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
        focusedBorder:
            OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
      );

  @override
  Widget build(BuildContext context) {
    final title = switch (widget.kind) {
      'package' => 'Tambah durasi',
      'addon' => 'Tambah add-on',
      'fnb' => 'Tambah menu',
      _ => 'Biaya lain',
    };
    final hint = widget.kind == 'custom'
        ? 'Biaya on the spot di luar katalog, mis. grup atau properti tambahan.'
        : widget.kind == 'package' && widget.sessionActive
            ? 'Jam selesai sesi ikut mundur sesuai durasi paket.'
            : 'Ditambahkan ke tagihan booking ini.';
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        decoration: const BoxDecoration(color: BK.bg, borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22))),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(18, 12, 18, 18),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)),
                ),
              ),
              const SizedBox(height: 14),
              Text(title, style: BKText.h2),
              const SizedBox(height: 4),
              Text(hint, style: BKText.captionN),
              const SizedBox(height: 14),
              if (widget.kind == 'custom') ...[
                TextField(
                  controller: _label,
                  maxLength: 60,
                  textCapitalization: TextCapitalization.sentences,
                  decoration: _dec('Nama biaya, mis. Grup 5 orang'),
                  onChanged: (_) => setState(() {}),
                ),
                TextField(
                  controller: _amount,
                  keyboardType: TextInputType.number,
                  decoration: _dec('Nominal (Rp)'),
                  onChanged: (_) => setState(() {}),
                ),
              ] else if (widget.picks.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 16),
                  child: Text('Belum ada pilihan.', style: BKText.bodySmN),
                )
              else
                ConstrainedBox(
                  constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * .45),
                  child: ListView(shrinkWrap: true, children: [
                    for (final p in widget.picks)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _PickTile(
                          name: p.name,
                          price: p.price,
                          reason: p.reason,
                          selected: _picked == p.id,
                          onTap: () => setState(() => _picked = p.id),
                        ),
                      ),
                  ]),
                ),
              const SizedBox(height: 14),
              BKButton(
                'Tambahkan ke tagihan',
                expand: true,
                size: BKSize.lg,
                loading: _saving,
                onPressed: _valid ? _submit : null,
              ),
            ]),
          ),
        ),
      ),
    );
  }
}


class _PickTile extends StatelessWidget {
  final String name;
  final int price;
  final String reason;
  final bool selected;
  final VoidCallback onTap;
  const _PickTile({required this.name, required this.price, required this.reason, required this.selected, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final disabled = reason.isNotEmpty;
    return Opacity(
      opacity: disabled ? .5 : 1,
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.rSm),
        onTap: disabled ? null : onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: selected ? BK.accentSoft : BK.card,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: selected ? BK.accent : BK.line),
          ),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(name, style: BKText.bodyMd),
                if (disabled) Text(reason, style: BKText.captionN.copyWith(color: BK.pend)),
              ]),
            ),
            Text('Rp${rupiah(price)}', style: BKText.bodySmN),
          ]),
        ),
      ),
    );
  }
}

/// Lembar "Ganti paket" utk paket awal booking. Aturan jam/hari paket baru
/// dicek pada jendela [jam mulai, + unit × durasi].
Future<void> showSwapPackageSheet(
  BuildContext context, {
  required BookingDetail d,
  required OrderLine line,
  required Future<void> Function() onChanged,
}) async {
  final options = d.extendPackages.where((p) => p.id != line.resourceItemId).toList();
  if (options.isEmpty) {
    BkToast.warning(context, 'Tidak ada paket lain untuk resource ini');
    return;
  }
  final done = await showAdaptiveSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _SwapSheet(d: d, line: line, options: options),
  );
  if (done == true) await onChanged();
}

class _SwapSheet extends StatefulWidget {
  final BookingDetail d;
  final OrderLine line;
  final List<ExtendPackage> options;
  const _SwapSheet({required this.d, required this.line, required this.options});

  @override
  State<_SwapSheet> createState() => _SwapSheetState();
}

class _SwapSheetState extends State<_SwapSheet> {
  String? _picked;
  bool _saving = false;

  Future<void> _submit() async {
    if (_picked == null) return;
    setState(() => _saving = true);
    try {
      await context.read<BookingRepository>().swapBookingPackage(widget.d.id, widget.line.id, _picked!);
      if (!mounted) return;
      BkToast.success(context, 'Paket diganti');
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, _err(e));
      setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final units = widget.line.quantity < 1 ? 1 : widget.line.quantity;
    return Container(
      decoration: const BoxDecoration(color: BK.bg, borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22))),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 12, 18, 18),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)),
              ),
            ),
            const SizedBox(height: 14),
            const Text('Ganti paket', style: BKText.h2),
            const SizedBox(height: 4),
            Text(
              '${widget.line.name} ($units unit) diganti paket lain. '
              '${widget.d.isActive ? 'Jam selesai dihitung ulang dari jam mulai.' : 'Sesi sudah selesai — hanya harga yang berubah.'}',
              style: BKText.captionN,
            ),
            const SizedBox(height: 14),
            ConstrainedBox(
              constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * .45),
              child: ListView(shrinkWrap: true, children: [
                for (final p in widget.options)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: _PickTile(
                      name: p.name,
                      price: p.price * units,
                      reason: packageRuleReason(p, widget.d.startLocal, units),
                      selected: _picked == p.id,
                      onTap: () => setState(() => _picked = p.id),
                    ),
                  ),
              ]),
            ),
            const SizedBox(height: 14),
            BKButton(
              'Ganti paket',
              expand: true,
              size: BKSize.lg,
              loading: _saving,
              onPressed: _picked == null ? null : _submit,
            ),
          ]),
        ),
      ),
    );
  }
}
