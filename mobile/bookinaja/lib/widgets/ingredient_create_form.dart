import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/inventory.dart';
import '../repositories/inventory_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../utils/money_input.dart';

/// Form bahan baku baru — PARITAS komponen web `IngredientCreateForm`: nama,
/// chip satuan gram/ml/pcs, 3 kolom opsional (stok awal, harga beli, ingatkan
/// di) + peringatan stok awal 0. Dipakai tab Bahan baku & jalan pintas di
/// pemilih bahan resep (tanpa sheet/dialog tambahan).
class IngredientCreateForm extends StatefulWidget {
  const IngredientCreateForm({
    super.key,
    this.initialName = '',
    this.nameEditable = true,
    this.submitLabel = 'Simpan bahan',
    required this.onCreated,
    this.onCancel,
  });

  final String initialName;
  final bool nameEditable;
  final String submitLabel;
  final ValueChanged<InventoryItem> onCreated;
  final VoidCallback? onCancel;

  @override
  State<IngredientCreateForm> createState() => _IngredientCreateFormState();
}

class _IngredientCreateFormState extends State<IngredientCreateForm> {
  late final _name = TextEditingController(text: widget.initialName);
  final _stock = TextEditingController();
  final _cost = TextEditingController();
  final _min = TextEditingController();
  String _unit = 'g';
  bool _busy = false;

  static const _units = [('g', 'gram'), ('ml', 'ml'), ('pcs', 'pcs')];

  @override
  void dispose() {
    _name.dispose();
    _stock.dispose();
    _cost.dispose();
    _min.dispose();
    super.dispose();
  }

  bool get _noStock {
    final v = double.tryParse(_stock.text.trim().replaceAll(',', '.'));
    return v == null || v == 0;
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      BkToast.warning(context, 'Nama bahan wajib diisi');
      return;
    }
    setState(() => _busy = true);
    try {
      final item = await context.read<InventoryRepository>().createIngredient(
            name: name,
            unit: _unit,
            initialQty: double.tryParse(_stock.text.trim().replaceAll(',', '.')) ?? 0,
            costPrice: parseThousands(_cost.text),
            lowStockThreshold: double.tryParse(_min.text.trim().replaceAll(',', '.')),
          );
      if (!mounted) return;
      BkToast.success(context, 'Bahan ${item.name} dibuat');
      widget.onCreated(item);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal membuat bahan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (widget.nameEditable)
          _field(_name, hint: 'Nama bahan, mis. Biji kopi Arabica', autofocus: true)
        else
          Text.rich(TextSpan(children: [
            TextSpan(text: 'Bahan baru: ', style: BKText.bodyN.copyWith(color: BK.ink2)),
            TextSpan(text: _name.text, style: BKText.bodyStrong),
          ])),
        const SizedBox(height: 12),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text('Satuan', style: BKText.small.copyWith(color: BK.ink3)),
            for (final (v, label) in _units)
              ChoiceChip(
                label: Text(label),
                selected: _unit == v,
                onSelected: (_) => setState(() => _unit = v),
                showCheckmark: false,
                labelStyle: BKText.small.copyWith(
                  fontWeight: FontWeight.w800,
                  color: _unit == v ? Colors.white : BK.ink,
                ),
                selectedColor: BK.accent,
                backgroundColor: BK.card,
                side: BorderSide(color: _unit == v ? BK.accent : BK.line),
                shape: const StadiumBorder(),
                visualDensity: VisualDensity.compact,
              ),
          ],
        ),
        const SizedBox(height: 4),
        Text('Pakai satuan terkecil agar takaran resep akurat.',
            style: BKText.micro.copyWith(color: BK.ink3)),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: _field(_stock, hint: 'Stok awal', suffix: _unit, number: true)),
          const SizedBox(width: 8),
          Expanded(child: _field(_cost, hint: 'Harga beli', prefix: 'Rp', suffix: '/$_unit', money: true)),
          const SizedBox(width: 8),
          Expanded(child: _field(_min, hint: 'Ingatkan di', suffix: _unit, number: true)),
        ]),
        const SizedBox(height: 8),
        if (_noStock)
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.warning_amber_rounded, size: 15, color: BK.pend),
            const SizedBox(width: 6),
            Expanded(
              child: Text('Stok awal 0 — menu yang memakai bahan ini akan tampil "Bahan habis" sampai di-restock.',
                  style: BKText.micro.copyWith(color: BK.pend, fontWeight: FontWeight.w700)),
            ),
          ])
        else
          Text('Harga beli dipakai menghitung HPP (opsional).', style: BKText.micro.copyWith(color: BK.ink3)),
        const SizedBox(height: 14),
        Row(children: [
          if (widget.onCancel != null) ...[
            Expanded(
              child: OutlinedButton(
                onPressed: _busy ? null : widget.onCancel,
                style: OutlinedButton.styleFrom(
                  foregroundColor: BK.ink,
                  side: const BorderSide(color: BK.line),
                  minimumSize: const Size.fromHeight(46),
                ),
                child: const Text('Batal'),
              ),
            ),
            const SizedBox(width: 10),
          ],
          Expanded(
            flex: 2,
            child: FilledButton.icon(
              onPressed: _busy ? null : _submit,
              style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(46)),
              icon: _busy
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : const Icon(Icons.check_rounded, size: 18),
              label: Text(widget.submitLabel),
            ),
          ),
        ]),
      ],
    );
  }

  Widget _field(
    TextEditingController c, {
    required String hint,
    String? suffix,
    String? prefix,
    bool number = false,
    bool money = false,
    bool autofocus = false,
  }) {
    return TextField(
      controller: c,
      autofocus: autofocus,
      onChanged: (_) => setState(() {}),
      keyboardType: (number || money) ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
      inputFormatters: money
          ? const [ThousandsInputFormatter()]
          : number
              ? [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))]
              : null,
      style: BKText.bodyN.copyWith(color: BK.ink),
      decoration: InputDecoration(
        isDense: true,
        hintText: hint,
        hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
        prefixText: prefix == null ? null : '$prefix ',
        prefixStyle: BKText.small.copyWith(color: BK.ink3),
        suffixText: suffix,
        suffixStyle: BKText.small.copyWith(color: BK.ink3),
        filled: true,
        fillColor: BK.card,
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
        enabledBorder:
            OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
      ),
    );
  }
}
