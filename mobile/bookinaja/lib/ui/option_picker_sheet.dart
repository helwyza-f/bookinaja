import 'package:flutter/material.dart';

import '../models/menu_item.dart';
import '../models/menu_option.dart';
import '../theme.dart';
import 'adaptive_sheet.dart';
import 'bk_sheet_frame.dart';
import 'responsive.dart';

/// Hasil pemilih opsi: pilihan (id) + jumlah.
typedef OptionPick = ({List<String> choiceIds, int qty});

/// Pemilih opsi menu di kasir (Wadah, gula, extra…) — PARITAS
/// OptionPickerDialog web. Default grup wajib sudah terpilih.
Future<OptionPick?> showOptionPicker(BuildContext context, MenuItem item) {
  return showAdaptiveSheet<OptionPick>(
    context: context,
    maxWidth: kCompactDialogWidth,
    isScrollControlled: true,
    builder: (_) => _OptionPickerSheet(item: item),
  );
}

class _OptionPickerSheet extends StatefulWidget {
  const _OptionPickerSheet({required this.item});
  final MenuItem item;

  @override
  State<_OptionPickerSheet> createState() => _OptionPickerSheetState();
}

class _OptionPickerSheetState extends State<_OptionPickerSheet> {
  late List<String> _picked = defaultChoiceIds(widget.item.optionGroups);
  int _qty = 1;

  void _toggle(MenuOptionGroup g, String id) {
    final inGroup = g.choices.map((c) => c.id).toSet();
    final has = _picked.contains(id);
    setState(() {
      if (g.single) {
        final rest = _picked.where((x) => !inGroup.contains(x)).toList();
        _picked = has && !g.required ? rest : [...rest, id];
        return;
      }
      if (has) {
        _picked = _picked.where((x) => x != id).toList();
        return;
      }
      final count = _picked.where(inGroup.contains).length;
      if (g.maxSelect > 0 && count >= g.maxSelect) return;
      _picked = [..._picked, id];
    });
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final d = describeChoices(item.optionGroups, _picked);
    final error = validateChoices(item.optionGroups, _picked);
    return BkSheetFrame(
      title: item.name,
      subtitle: 'Rp${rupiah(item.price)}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final g in item.optionGroups) ...[
            Row(
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                Text(g.name, style: BKText.bodyStrong),
                const SizedBox(width: 8),
                Text(
                  '${g.required ? 'Wajib' : 'Opsional'}'
                  '${g.single ? ' · pilih 1' : g.maxSelect > 1 ? ' · maks ${g.maxSelect}' : ''}',
                  style: BKText.captionN,
                ),
              ],
            ),
            const SizedBox(height: 6),
            Container(
              decoration: BoxDecoration(
                border: Border.all(color: BK.line),
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Column(
                children: [
                  for (var i = 0; i < g.choices.length; i++) ...[
                    if (i > 0) const Divider(height: 1, color: BK.line),
                    _choiceRow(g, g.choices[i]),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 16),
          ],
          Row(
            children: [
              _step(Icons.remove_rounded, () => setState(() => _qty = (_qty - 1).clamp(1, 999))),
              SizedBox(
                width: 34,
                child: Text('$_qty', textAlign: TextAlign.center, style: BKText.bodyStrong),
              ),
              _step(Icons.add_rounded, () => setState(() => _qty = (_qty + 1).clamp(1, 999))),
              const SizedBox(width: 12),
              Expanded(
                child: SizedBox(
                  height: 48,
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                    ),
                    onPressed: error != null
                        ? null
                        : () => Navigator.of(context).pop((choiceIds: _picked, qty: _qty)),
                    child: Text(
                      error ?? 'Tambah · Rp${rupiah((item.price + d.delta) * _qty)}',
                      style: BKText.bodyLg.copyWith(color: Colors.white, fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _choiceRow(MenuOptionGroup g, MenuOptionChoice c) {
    final on = _picked.contains(c.id);
    return InkWell(
      onTap: () => _toggle(g, c.id),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        child: Row(
          children: [
            Icon(
              g.single
                  ? (on ? Icons.radio_button_checked_rounded : Icons.radio_button_off_rounded)
                  : (on ? Icons.check_box_rounded : Icons.check_box_outline_blank_rounded),
              size: 20,
              color: on ? BK.accent : BK.ink3,
            ),
            const SizedBox(width: 12),
            Expanded(child: Text(c.name, style: BKText.bodyN.copyWith(color: BK.ink))),
            if (c.priceDelta > 0) Text(formatDelta(c.priceDelta), style: BKText.bodySmN),
          ],
        ),
      ),
    );
  }

  Widget _step(IconData icon, VoidCallback onTap) => Material(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.rSm),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(BK.rSm),
          child: SizedBox(width: 40, height: 40, child: Icon(icon, size: 20, color: BK.ink)),
        ),
      );
}
