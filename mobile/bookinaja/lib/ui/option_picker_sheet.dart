import 'package:flutter/material.dart';

import '../models/menu_item.dart';
import '../models/menu_option.dart';
import '../state/pos_controller.dart';
import '../theme.dart';
import 'adaptive_sheet.dart';
import 'bk_sheet_frame.dart';
import 'responsive.dart';

/// Hasil pemilih opsi: pilihan (id) + jumlah.
typedef OptionPick = ({List<String> choiceIds, int qty, String? variantId});

/// Pemilih opsi menu di kasir (Wadah, gula, extra…) — PARITAS
/// OptionPickerDialog web. Default grup wajib sudah terpilih.
/// [initial*] = buka ulang utk ubah baris keranjang (tombol jadi "Simpan").
Future<OptionPick?> showOptionPicker(
  BuildContext context,
  MenuItem item, {
  Color accent = BK.accent,
  List<String>? initialChoiceIds,
  int? initialQty,
  String? initialVariantId,
}) {
  final variants = item.variants.length >= 2 ? item.variants.where((v) => v.isAvailable).toList() : <MenuVariant>[];
  return showOptionPickerFor(
    context,
    name: item.name,
    price: item.price,
    groups: item.optionGroups,
    variants: variants,
    selectedVariantId: initialVariantId ?? item.id,
    soldOutVariantIds: {
      for (final v in variants)
        if (PosController.stockLimit(item.asVariant(v.id)) == 0) v.id,
    },
    accent: accent,
    initialChoiceIds: initialChoiceIds,
    initialQty: initialQty,
  );
}

/// Versi umum (mis. pesan-di-meja pelanggan yg memakai FnbItem).
Future<OptionPick?> showOptionPickerFor(
  BuildContext context, {
  required String name,
  required int price,
  required List<MenuOptionGroup> groups,
  List<MenuVariant> variants = const [],
  String? selectedVariantId,
  Set<String>? soldOutVariantIds,
  Color accent = BK.accent,
  List<String>? initialChoiceIds,
  int? initialQty,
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
      soldOutVariantIds: soldOutVariantIds ?? {for (final v in variants) if (variantSoldOut(v)) v.id},
      accent: accent,
      initialChoiceIds: initialChoiceIds,
      initialQty: initialQty,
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
    this.soldOutVariantIds = const {},
    this.initialChoiceIds,
    this.initialQty,
  });
  final String name;
  final int price;
  final List<MenuOptionGroup> groups;
  final Color accent;
  final List<MenuVariant> variants;
  final String? selectedVariantId;
  final Set<String> soldOutVariantIds;
  final List<String>? initialChoiceIds;
  final int? initialQty;

  @override
  State<_OptionPickerSheet> createState() => _OptionPickerSheetState();
}

class _OptionPickerSheetState extends State<_OptionPickerSheet> {
  late List<String> _picked = widget.initialChoiceIds ?? defaultChoiceIds(widget.groups);
  late int _qty = widget.initialQty ?? 1;
  late String? _variantId = _initialVariant();
  // Grup wajib yg belum dipilih ditandai merah setelah kasir mencoba Tambah.
  bool _tried = false;

  bool get _editing => widget.initialChoiceIds != null;

  String? _initialVariant() {
    final vs = widget.variants;
    if (vs.isEmpty) return null;
    bool ok(MenuVariant v) => !widget.soldOutVariantIds.contains(v.id);
    final sel = vs.where((v) => v.id == widget.selectedVariantId).firstOrNull;
    if (sel != null && ok(sel)) return sel.id;
    return (vs.where(ok).firstOrNull ?? sel ?? vs.first).id;
  }

  MenuVariant? get _variant => widget.variants.where((v) => v.id == _variantId).firstOrNull;

  int get _basePrice => _variant?.price ?? widget.price;

  /// Tambahan harga pilihan — harga khusus varian terpilih menang.
  int _delta(MenuOptionChoice c) => _variant?.optionOverrides[c.id] ?? c.priceDelta;

  List<({String name, int delta})> get _pickedLines => [
        for (final g in widget.groups)
          for (final c in g.choices)
            if (_picked.contains(c.id)) (name: c.name, delta: _delta(c)),
      ];

  bool _missing(MenuOptionGroup g) => g.required && !g.choices.any((c) => _picked.contains(c.id));

  // Pilihan tunggal ≤4 dgn nama pendek → chip (1 ketukan, dialog lebih pendek).
  bool _asChips(MenuOptionGroup g) =>
      g.single && g.choices.length <= 4 && g.choices.every((c) => c.name.length <= 14);

  void _toggle(MenuOptionGroup g, MenuOptionChoice c) {
    if (c.soldOut) return;
    final id = c.id;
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
    final lines = _pickedLines;
    final delta = lines.fold<int>(0, (a, l) => a + l.delta);
    final error = validateChoices(widget.groups, _picked);
    final variantBlocked = _variantId != null && widget.soldOutVariantIds.contains(_variantId);
    final paid = lines.where((l) => l.delta > 0).toList();
    return BkSheetFrame(
      title: widget.name,
      subtitle: 'Rp${rupiah(_basePrice + delta)}${_variant != null ? ' · ${_variant!.name}' : ''}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (widget.variants.isNotEmpty) ...[
            _header('Ukuran / varian', 'Wajib · pilih 1', missing: false),
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 8, children: [
              for (final v in widget.variants)
                _chip(
                  label: v.name,
                  trailing: 'Rp${rupiah(v.price)}',
                  on: v.id == _variantId,
                  soldOut: widget.soldOutVariantIds.contains(v.id),
                  tall: true,
                  onTap: () => setState(() => _variantId = v.id),
                ),
            ]),
            const SizedBox(height: 16),
          ],
          for (final g in widget.groups) ...[
            _header(
              g.name,
              '${g.required ? 'Wajib' : 'Opsional'}'
                  '${g.single ? ' · pilih 1' : g.maxSelect > 1 ? ' · ${g.choices.where((c) => _picked.contains(c.id)).length}/${g.maxSelect}' : ''}',
              missing: _tried && _missing(g),
            ),
            const SizedBox(height: 8),
            if (_asChips(g))
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final c in g.choices)
                  _chip(
                    label: c.name,
                    trailing: _delta(c) > 0 ? formatDelta(_delta(c)) : null,
                    on: _picked.contains(c.id),
                    soldOut: c.soldOut,
                    // Satu grup sama tinggi: bila ada pilihan 2 baris (harga/Habis),
                    // chip 1 baris ikut setinggi itu — tak turun-naik.
                    tall: g.choices.any((x) => x.soldOut || _delta(x) > 0),
                    onTap: () => _toggle(g, c),
                  ),
              ])
            else
              Container(
                decoration: BoxDecoration(
                  border: Border.all(color: _tried && _missing(g) ? BK.crit : BK.line),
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
          if (paid.isNotEmpty) ...[
            Text(
              'Rp${rupiah(_basePrice)}'
              '${paid.map((l) => ' + ${l.name} ${rupiah(l.delta)}').join()}'
              '${_qty > 1 ? '  ×$_qty' : ''}',
              style: BKText.captionN,
            ),
            const SizedBox(height: 8),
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
                      backgroundColor: error != null || variantBlocked ? BK.ink3 : widget.accent,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                    ),
                    // Tetap bisa diketuk saat belum lengkap → tandai grup yg kurang.
                    onPressed: () {
                      if (error != null || variantBlocked) {
                        setState(() => _tried = true);
                        return;
                      }
                      Navigator.of(context).pop((choiceIds: _picked, qty: _qty, variantId: _variantId));
                    },
                    child: Text(
                      variantBlocked
                          ? 'Varian ini habis'
                          : error ?? '${_editing ? 'Simpan' : 'Tambah'} · Rp${rupiah((_basePrice + delta) * _qty)}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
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

  Widget _header(String title, String hint, {required bool missing}) => Row(
        crossAxisAlignment: CrossAxisAlignment.baseline,
        textBaseline: TextBaseline.alphabetic,
        children: [
          Text(title, style: BKText.bodyStrong),
          const SizedBox(width: 8),
          Text(
            missing ? 'Belum dipilih' : hint,
            style: BKText.captionN.copyWith(color: missing ? BK.crit : null, fontWeight: missing ? FontWeight.w700 : null),
          ),
        ],
      );

  Widget _chip({
    required String label,
    String? trailing,
    required bool on,
    required bool soldOut,
    required VoidCallback onTap,
    bool tall = false,
  }) {
    final fg = soldOut ? BK.ink3 : (on ? widget.accent : BK.ink);
    return Material(
      color: soldOut ? BK.card2 : (on ? widget.accent.withValues(alpha: 0.08) : BK.card),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(BK.rSm),
        side: BorderSide(color: on && !soldOut ? widget.accent : BK.line, width: on && !soldOut ? 1.5 : 1),
      ),
      child: InkWell(
        onTap: soldOut ? null : onTap,
        borderRadius: BorderRadius.circular(BK.rSm),
        child: ConstrainedBox(
          constraints: BoxConstraints(minWidth: 88, minHeight: tall ? 56 : 44),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(
                  label,
                  style: BKText.bodyN.copyWith(
                    color: fg,
                    fontWeight: on ? FontWeight.w700 : FontWeight.w500,
                    decoration: soldOut ? TextDecoration.lineThrough : null,
                  ),
                ),
                if (soldOut)
                  Text('Habis', style: BKText.captionN.copyWith(color: BK.crit, fontWeight: FontWeight.w700))
                else if (trailing != null)
                  Text(trailing, style: BKText.captionN.copyWith(color: on ? widget.accent : BK.ink3)),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _choiceRow(MenuOptionGroup g, MenuOptionChoice c) {
    final on = _picked.contains(c.id);
    final d = _delta(c);
    return InkWell(
      onTap: c.soldOut ? null : () => _toggle(g, c),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        child: Row(
          children: [
            Icon(
              g.single
                  ? (on ? Icons.radio_button_checked_rounded : Icons.radio_button_off_rounded)
                  : (on ? Icons.check_box_rounded : Icons.check_box_outline_blank_rounded),
              size: 20,
              color: c.soldOut ? BK.line : (on ? widget.accent : BK.ink3),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                c.name,
                style: BKText.bodyN.copyWith(
                  color: c.soldOut ? BK.ink3 : BK.ink,
                  decoration: c.soldOut ? TextDecoration.lineThrough : null,
                ),
              ),
            ),
            if (c.soldOut)
              Text('Habis', style: BKText.captionN.copyWith(color: BK.crit, fontWeight: FontWeight.w700))
            else if (d > 0)
              Text(formatDelta(d), style: BKText.bodySmN),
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
