import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/booking_detail.dart';
import '../repositories/booking_repository.dart';
import '../theme.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/toast.dart';

/// Tambahan tagihan SETELAH sesi selesai (sebelum lunas): durasi (paket),
/// add-on, atau biaya lain bebas. Hanya menambah tagihan — jadwal tidak
/// berubah. Hapus tambahan memakai PIN manajer bila aktif (ApiClient).
/// Booking lunas = terkunci (kartu tampil read-only bila ada isinya).
class PostSessionCharges extends StatefulWidget {
  final BookingDetail d;
  final Future<void> Function() onChanged;
  const PostSessionCharges({super.key, required this.d, required this.onChanged});

  @override
  State<PostSessionCharges> createState() => _PostSessionChargesState();
}

class _PostSessionChargesState extends State<PostSessionCharges> {
  String? _removing;

  String _err(Object e) {
    final s = '$e';
    return s.startsWith('Exception: ') ? s.substring(11) : s;
  }

  Future<void> _open(String kind) async {
    final d = widget.d;
    final added = await showAdaptiveSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _AddSheet(
        bookingId: d.id,
        kind: kind,
        picks: kind == 'package'
            ? [for (final p in d.extendPackages) (id: p.id, name: p.name, price: p.price)]
            : kind == 'addon'
                ? [for (final a in d.resourceAddons) (id: a.id, name: a.name, price: a.price)]
                : const [],
      ),
    );
    if (added == true) await widget.onChanged();
  }

  Future<void> _remove(OrderLine o) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Hapus tambahan?', style: BKText.title),
        content: Text('${o.name} Rp${rupiah(o.subtotal)} dihapus dari tagihan.', style: BKText.bodySmN),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Batal')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.crit),
            onPressed: () => Navigator.pop(c, true),
            child: const Text('Hapus'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _removing = o.id);
    try {
      await context.read<BookingRepository>().removePostSessionCharge(widget.d.id, o.id);
      if (!mounted) return;
      BkToast.success(context, 'Tambahan dihapus');
      await widget.onChanged();
    } catch (e) {
      if (mounted) BkToast.error(context, _err(e));
    } finally {
      if (mounted) setState(() => _removing = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.d;
    final canEdit = d.canPostSessionCharge;
    final lines = d.postSessionLines;
    if (!canEdit && lines.isEmpty) return const SizedBox.shrink();

    final actions = <({String kind, String label, IconData icon})>[
      if (d.extendPackages.isNotEmpty) (kind: 'package', label: 'Durasi', icon: Icons.timer_outlined),
      if (d.resourceAddons.isNotEmpty) (kind: 'addon', label: 'Add-on', icon: Icons.add_circle_outline),
      (kind: 'custom', label: 'Biaya lain', icon: Icons.edit_note_rounded),
    ];

    return BKCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('TAMBAHAN SETELAH SESI',
            style: BKText.smallN.copyWith(fontWeight: FontWeight.w800, letterSpacing: .6, color: BK.ink3)),
        const SizedBox(height: 4),
        Text(
          canEdit
              ? 'Lupa diinput saat sesi? Tambahkan sebelum dilunasi. Jadwal tidak berubah.'
              : 'Terkunci — booking sudah lunas.',
          style: BKText.captionN,
        ),
        if (canEdit) ...[
          const SizedBox(height: 12),
          Row(children: [
            for (int i = 0; i < actions.length; i++) ...[
              if (i > 0) const SizedBox(width: 8),
              Expanded(
                child: InkWell(
                  borderRadius: BorderRadius.circular(BK.rSm),
                  onTap: () => _open(actions[i].kind),
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    decoration: BoxDecoration(
                      color: BK.bg,
                      borderRadius: BorderRadius.circular(BK.rSm),
                      border: Border.all(color: BK.line),
                    ),
                    child: Column(children: [
                      Icon(actions[i].icon, size: 20, color: BK.accent),
                      const SizedBox(height: 4),
                      Text(actions[i].label,
                          style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
                    ]),
                  ),
                ),
              ),
            ],
          ]),
        ],
        if (lines.isNotEmpty) ...[
          const SizedBox(height: 12),
          for (final o in lines)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(children: [
                const Icon(Icons.add_rounded, size: 16, color: BK.ink3),
                const SizedBox(width: 6),
                Expanded(child: Text(o.name, style: BKText.bodyMdN, maxLines: 1, overflow: TextOverflow.ellipsis)),
                Text('Rp${rupiah(o.subtotal)}', style: BKText.bodyMd),
                if (canEdit) ...[
                  const SizedBox(width: 4),
                  _removing == o.id
                      ? const Padding(
                          padding: EdgeInsets.all(10),
                          child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
                        )
                      : IconButton(
                          tooltip: 'Hapus',
                          visualDensity: VisualDensity.compact,
                          icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
                          onPressed: () => _remove(o),
                        ),
                ],
              ]),
            ),
        ],
      ]),
    );
  }
}

typedef _Pick = ({String id, String name, int price});

class _AddSheet extends StatefulWidget {
  final String bookingId;
  final String kind;
  final List<_Pick> picks;
  const _AddSheet({required this.bookingId, required this.kind, required this.picks});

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
      await context.read<BookingRepository>().addPostSessionCharge(
            widget.bookingId,
            kind: widget.kind,
            itemId: widget.kind == 'custom' ? null : _picked,
            label: widget.kind == 'custom' ? _label.text.trim() : null,
            amount: widget.kind == 'custom' ? _amountNum : null,
          );
      if (!mounted) return;
      BkToast.success(context, 'Tambahan dicatat ke tagihan');
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      final s = '$e';
      BkToast.error(context, s.startsWith('Exception: ') ? s.substring(11) : s);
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
      _ => 'Biaya lain',
    };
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
              Text(
                widget.kind == 'custom'
                    ? 'Biaya on the spot di luar katalog, mis. grup atau properti tambahan.'
                    : 'Hanya menambah tagihan — jadwal booking tidak berubah.',
                style: BKText.captionN,
              ),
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
              ] else
                ConstrainedBox(
                  constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * .45),
                  child: ListView(shrinkWrap: true, children: [
                    for (final p in widget.picks)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(BK.rSm),
                          onTap: () => setState(() => _picked = p.id),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                            decoration: BoxDecoration(
                              color: _picked == p.id ? BK.accentSoft : BK.card,
                              borderRadius: BorderRadius.circular(BK.rSm),
                              border: Border.all(color: _picked == p.id ? BK.accent : BK.line),
                            ),
                            child: Row(children: [
                              Expanded(child: Text(p.name, style: BKText.bodyMd)),
                              Text('Rp${rupiah(p.price)}', style: BKText.bodySmN),
                            ]),
                          ),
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
