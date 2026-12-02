import 'package:flutter/material.dart';

import '../models/menu_item.dart';
import '../models/menu_option.dart';
import '../theme.dart';
import 'adaptive_sheet.dart';
import 'bk_sheet_frame.dart';
import 'responsive.dart';

/// Hasil pemilih opsi: pilihan (id) + jumlah.
typedef OptionPick = ({List<String> choiceIds, int qty, String? variantId});

/// Pemilih opsi menu di kasir (Wadah, gula, extra…) — PARITAS
/// OptionPickerDialog web. Default grup wajib sudah terpilih.
Future<OptionPick?> showOptionPicker(BuildContext context, MenuItem item, {Color accent = BK.accent}) =>
    showOptionPickerFor(
      context,
      name: item.name,
      price: item.price,
      groups: item.optionGroups,
      variants: sellableVariants(item.variants),
      selectedVariantId: item.id,
      accent: accent,
    );

/// Versi umum (mis. pesan-di-meja pelanggan yg memakai FnbItem).
Future<OptionPick?> showOptionPickerFor(
  BuildContext context, {
  required String name,
  required int price,
  required List<MenuOptionGroup> groups,
  List<MenuVariant> variants = const [],
  String? selectedVariantId,
  Color accent = BK.accent,
}) {
  return showAdaptiveSheet<OptionPick>(
    context: context,
    maxWidth: kCompactDialogWidth,
    isScrollControlled: true,
    builder: (_) => _OptionPickerSheet(
      name: name,
      price: price,
      groups: groups,
      variants: variants,
      selectedVariantId: selectedVariantId,
      accent: accent,
    ),
  );
}

class _OptionPickerSheet extends StatefulWidget {
  const _OptionPickerSheet({
    required this.name,
    required this.price,
    required this.groups,
    required this.accent,
    this.variants = const [],
    this.selectedVariantId,
  });
  final String name;
  final int price;
  final List<MenuOptionGroup> groups;
  final Color accent;
  final List<MenuVariant> variants;
  final String? selectedVariantId;

  @override
  State<_OptionPickerSheet> createState() => _OptionPickerSheetState();
}

class _OptionPickerSheetState extends State<_OptionPickerSheet> {
  late List<String> _picked = defaultChoiceIds(widget.groups);
  int _qty = 1;
  late String? _variantId = widget.variants.isEmpty
      ? null
      : (widget.variants.any((v) => v.id == widget.selectedVariantId)
          ? widget.selectedVariantId
          : widget.variants.first.id);

  int get _basePrice =>
      widget.variants.where((v) => v.id == _variantId).firstOrNull?.price ?? widget.price;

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
    final d = describeChoices(widget.groups, _picked);
    final error = validateChoices(widget.groups, _picked);
    return BkSheetFrame(
      title: widget.name,
      subtitle: 'Rp${rupiah(_basePrice)}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (widget.variants.isNotEmpty) ...[
            Row(
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                Text('Varian', style: BKText.bodyStrong),
                const SizedBox(width: 8),
                Text('Wajib · pilih 1', style: BKText.captionN),
              ],
            ),
            const SizedBox(height: 6),
            Container(
              decoration: BoxDecoration(
                border: Border.all(color: BK.line),
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Column(children: [
                for (var i = 0; i < widget.variants.length; i++) ...[
                  if (i > 0) const Divider(height: 1, color: BK.line),
                  InkWell(
                    onTap: () => setState(() => _variantId = widget.variants[i].id),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                      child: Row(children: [
                        Icon(
                          widget.variants[i].id == _variantId
                              ? Icons.radio_button_checked_rounded
                              : Icons.radio_button_off_rounded,
                          size: 20,
                          color: widget.variants[i].id == _variantId ? widget.accent : BK.ink3,
                        ),
                        const SizedBox(width: 12),
                        Expanded(child: Text(widget.variants[i].name, style: BKText.bodyN.copyWith(color: BK.ink))),
                        Text('Rp${rupiah(widget.variants[i].price)}', style: BKText.bodySmN),
                      ]),
                    ),
                  ),
                ],
              ]),
            ),
            const SizedBox(height: 16),
          ],
          for (final g in widget.groups) ...[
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
                      backgroundColor: widget.accent,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                    ),
                    onPressed: error != null
                        ? null
                        : () => Navigator.of(context).pop((choiceIds: _picked, qty: _qty, variantId: _variantId)),
                    child: Text(
                      error ?? 'Tambah · Rp${rupiah((_basePrice + d.delta) * _qty)}',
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
              color: on ? widget.accent : BK.ink3,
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

/// Setelah keranjang dipilih (CartPickerSheet), minta pilihan opsi/varian utk
/// menu yang punya (Gelas/Cup, ukuran) — satu kali per menu, berlaku utk qty-nya.
/// Batal di salah satu pemilih → null (tidak ada yg dikirim).
Future<List<({String id, int qty, List<String> choiceIds})>?> resolveMenuOptions(
  BuildContext context,
  List<({String id, int qty})> picked,
  List<MenuItem> menu,
) async {
  final out = <({String id, int qty, List<String> choiceIds})>[];
  for (final p in picked) {
    final item = menu.where((m) => m.id == p.id).firstOrNull;
    if (item == null || (!item.hasOptions && !item.hasVariants)) {
      out.add((id: p.id, qty: p.qty, choiceIds: const <String>[]));
      continue;
    }
    if (!context.mounted) return null;
    final pick = await showOptionPicker(context, item);
    if (pick == null) return null;
    out.add((id: pick.variantId ?? p.id, qty: p.qty, choiceIds: pick.choiceIds));
  }
  return out;
}
