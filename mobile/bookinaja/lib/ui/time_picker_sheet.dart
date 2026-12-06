import 'package:flutter/material.dart';
import 'responsive.dart';

import '../theme.dart';
import 'adaptive_sheet.dart';

/// Pemilih jam custom (pengganti showTimePicker Material) - gaya sama dengan
/// TimePickerField web: tampilan jam besar, grid jam 00–23 & grid menit
/// (kelipatan 5). Selalu 24 jam. Parameter meniru showTimePicker agar drop-in;
/// [builder] diabaikan (dulu dipakai utk memaksa format 24 jam).
Future<TimeOfDay?> showBkTimePicker({
  required BuildContext context,
  required TimeOfDay initialTime,
  String? helpText,
  TransitionBuilder? builder,
}) {
  return showAdaptiveSheet<TimeOfDay>(
    context: context,
    maxWidth: kCompactDialogWidth,
    isScrollControlled: true,
    backgroundColor: BK.card,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22))),
    builder: (_) => _TimeSheet(initial: initialTime, title: helpText ?? 'Pilih jam'),
  );
}

String _two(int v) => v.toString().padLeft(2, '0');

class _TimeSheet extends StatefulWidget {
  final TimeOfDay initial;
  final String title;
  const _TimeSheet({required this.initial, required this.title});

  @override
  State<_TimeSheet> createState() => _TimeSheetState();
}

class _TimeSheetState extends State<_TimeSheet> {
  late int _h = widget.initial.hour;
  late int _m = widget.initial.minute;
  bool _editingMinute = false;

  // Menit kelipatan 5, plus menit awal bila bukan kelipatan 5 (mis. 09:07).
  List<int> get _minutes {
    final l = [for (int i = 0; i < 60; i += 5) i];
    if (!l.contains(widget.initial.minute)) l.add(widget.initial.minute);
    return l..sort();
  }

  Widget _cell(String label, bool on, VoidCallback onTap) => Material(
        color: on ? BK.accent : BK.card2,
        borderRadius: BorderRadius.circular(BK.r10),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.r10),
          onTap: onTap,
          child: Center(
            child: Text(label, style: BKText.bodyMd.copyWith(color: on ? Colors.white : BK.ink)),
          ),
        ),
      );

  Widget _segment(String text, bool on, VoidCallback onTap) => GestureDetector(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: BK.s3, vertical: BK.s1),
          decoration: BoxDecoration(
            color: on ? BK.accentSoft : Colors.transparent,
            borderRadius: BorderRadius.circular(BK.rSm),
          ),
          child: Text(text,
              style: TextStyle(fontSize: 44, fontWeight: FontWeight.w900, color: on ? BK.accent : BK.ink, height: 1.1)),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final items = _editingMinute
        ? [for (final m in _minutes) _cell(_two(m), m == _m, () => setState(() => _m = m))]
        : [
            for (int h = 0; h < 24; h++)
              _cell(_two(h), h == _h, () => setState(() {
                    _h = h;
                    _editingMinute = true; // lanjut pilih menit
                  })),
          ];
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
          Text(widget.title.toUpperCase(), style: BKText.label),
          const SizedBox(height: BK.s3),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            _segment(_two(_h), !_editingMinute, () => setState(() => _editingMinute = false)),
            const Text(':', style: TextStyle(fontSize: 44, fontWeight: FontWeight.w900, color: BK.ink3)),
            _segment(_two(_m), _editingMinute, () => setState(() => _editingMinute = true)),
          ]),
          const SizedBox(height: BK.s1),
          Center(child: Text(_editingMinute ? 'Pilih menit' : 'Pilih jam', style: BKText.hintN)),
          const SizedBox(height: BK.s3),
          GridView.count(
            crossAxisCount: 6,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: BK.s2,
            crossAxisSpacing: BK.s2,
            childAspectRatio: 1.5,
            children: items,
          ),
          const SizedBox(height: BK.s4),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: BK.accent,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
            ),
            onPressed: () => Navigator.of(context).pop(TimeOfDay(hour: _h, minute: _m)),
            child: Text('Pilih ${_two(_h)}:${_two(_m)}', style: const TextStyle(fontWeight: FontWeight.w700)),
          ),
        ]),
      ),
    );
  }
}
