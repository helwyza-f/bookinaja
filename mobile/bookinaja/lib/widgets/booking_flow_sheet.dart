import 'package:flutter/material.dart';

import '../theme.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/bk_sheet_frame.dart';
import '../ui/responsive.dart';

/// Pilihan "Alur booking". Mengembalikan true bila tersimpan ([onSave] sukses).
Future<bool?> showBookingFlowSheet(
  BuildContext context, {
  required bool packageFirst,
  required bool hasPackageGroups,
  required Future<bool> Function(bool packageFirst) onSave,
}) =>
    showAdaptiveSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      maxWidth: kCompactDialogWidth,
      builder: (_) => _BookingFlowSheet(
        packageFirst: packageFirst,
        hasPackageGroups: hasPackageGroups,
        onSave: onSave,
      ),
    );

class _BookingFlowSheet extends StatefulWidget {
  final bool packageFirst;
  final bool hasPackageGroups;
  final Future<bool> Function(bool) onSave;
  const _BookingFlowSheet({required this.packageFirst, required this.hasPackageGroups, required this.onSave});

  @override
  State<_BookingFlowSheet> createState() => _BookingFlowSheetState();
}

class _BookingFlowSheetState extends State<_BookingFlowSheet> {
  bool? _saving;

  Future<void> _choose(bool next) async {
    if (_saving != null) return;
    if (next == widget.packageFirst) return Navigator.pop(context);
    setState(() => _saving = next);
    final ok = await widget.onSave(next);
    if (!mounted) return;
    if (ok) return Navigator.pop(context, true);
    setState(() => _saving = null);
  }

  @override
  Widget build(BuildContext context) => BkSheetFrame(
        title: 'Alur booking',
        subtitle: 'Booking mulai dari mana? Berlaku di halaman pelanggan dan Buat Booking admin.',
        child: Column(
          children: [
            _option(
              true,
              'Paket dulu',
              widget.hasPackageGroups
                  ? 'Pilih jenis dan paketnya, ruang terisi otomatis'
                  : 'Paketmu perlu punya kategori dulu. Buka resource, ubah paketnya, lalu isi Kategori.',
              enabled: widget.hasPackageGroups || widget.packageFirst,
            ),
            const SizedBox(height: 10),
            _option(false, 'Ruang dulu', 'Pilih ruangnya, lalu paket di ruang itu'),
          ],
        ),
      );

  Widget _option(bool value, String title, String hint, {bool enabled = true}) {
    final on = value == (_saving ?? widget.packageFirst);
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: on,
      enabled: enabled,
      button: true,
      child: Material(
        color: on ? BK.accentSoft : BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.r14),
          onTap: _saving != null || !enabled ? null : () => _choose(value),
          child: Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(BK.r14),
              border: Border.all(color: on ? BK.accent : BK.line, width: 1.5),
            ),
            child: Row(
              children: [
                SizedBox.square(
                  dimension: 22,
                  child: _saving == value
                      ? const CircularProgressIndicator(strokeWidth: 2, color: BK.accent)
                      : Icon(on ? Icons.radio_button_checked : Icons.radio_button_off,
                          size: 22, color: on ? BK.accent : enabled ? BK.ink3 : BK.line),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, color: enabled ? null : BK.ink3)),
                      const SizedBox(height: 2),
                      Text(hint, style: BKText.hintN.copyWith(color: BK.ink2)),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
