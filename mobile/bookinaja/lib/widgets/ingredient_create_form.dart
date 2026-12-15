import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../utils/money_input.dart';
import 'package:provider/provider.dart';

import '../models/inventory.dart';
import '../repositories/inventory_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';

/// Satuan BELI (kg/liter/lusin, atau kemasan isi N) untuk bahan bersatuan dasar
/// g/ml/pcs. Stok, harga & ambang diisi dlm satuan beli lalu dikonversi ke
/// satuan dasar - paritas web `purchaseUnits` + `BuyUnitPicker`.
class BuyUnit {
  final String key;
  final String label;
  final double factor;
  const BuyUnit(this.key, this.label, this.factor);
  bool get isPack => key == 'pack';
}

List<BuyUnit> purchaseUnits(String base) {
  switch (base) {
    case 'g':
      return const [
        BuyUnit('kg', 'kg', 1000),
        BuyUnit('ons', 'ons', 100),
        BuyUnit('g', 'gram', 1),
      ];
    case 'ml':
      return const [BuyUnit('l', 'liter', 1000), BuyUnit('ml', 'ml', 1)];
    default:
      return [
        BuyUnit('pcs', base.isEmpty ? 'pcs' : base, 1),
        const BuyUnit('lusin', 'lusin', 12),
      ];
  }
}

/// Angka id-ID: "240.000" (ribuan) atau "1,5" (desimal).
double? parseIdNum(String v) {
  final t = v.trim();
  if (t.isEmpty) return null;
  final thousands = RegExp(r'^\d{1,3}(\.\d{3})+(,\d+)?$').hasMatch(t);
  final norm = thousands
      ? t.replaceAll('.', '').replaceAll(',', '.')
      : t.replaceAll(',', '.');
  return double.tryParse(norm);
}

/// Satuan beli tersimpan → BuyUnit (default restock/opname). Belum pernah
/// dipilih → satuan dasar (faktor 1). Paritas web `savedBuyUnit`.
BuyUnit savedBuyUnit(String unit, String purchaseUnit, double purchaseFactor) {
  final base = (unit == 'g' || unit == 'ml') ? unit : 'pcs';
  final presets = purchaseUnits(base);
  final pu = purchaseUnit.trim();
  if (pu.isNotEmpty) {
    for (final p in presets) {
      if (p.label == pu || p.key == pu) return p;
    }
    return BuyUnit('pack', pu, purchaseFactor > 0 ? purchaseFactor : 1);
  }
  for (final p in presets) {
    if (p.factor == 1) return p;
  }
  return BuyUnit(unit, unit, 1);
}

String fmtNum(double n) {
  final r = (n * 100).round() / 100;
  final whole = r.truncate();
  final s = whole.abs().toString();
  final b = StringBuffer();
  for (int i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
    b.write(s[i]);
  }
  final frac = ((r - whole).abs() * 100).round();
  final fracStr = frac == 0
      ? ''
      : ',${frac.toString().padLeft(2, '0').replaceAll(RegExp(r'0$'), '')}';
  return '${r < 0 ? '-' : ''}$b$fracStr';
}

/// Pilih satuan beli: preset keluarga + "Kemasan…" (nama + isi N satuan dasar).
class BuyUnitPicker extends StatefulWidget {
  const BuyUnitPicker({
    super.key,
    required this.base,
    required this.value,
    required this.onChanged,
  });
  final String base;
  final BuyUnit value;
  final ValueChanged<BuyUnit> onChanged;

  @override
  State<BuyUnitPicker> createState() => _BuyUnitPickerState();
}

class _BuyUnitPickerState extends State<BuyUnitPicker> {
  late final _packName = TextEditingController(
    text: widget.value.isPack ? widget.value.label : 'pack',
  );
  late final _packSize = TextEditingController(
    text: widget.value.isPack ? fmtNum(widget.value.factor) : '',
  );

  @override
  void dispose() {
    _packName.dispose();
    _packSize.dispose();
    super.dispose();
  }

  void _emitPack() {
    final f = parseIdNum(_packSize.text) ?? 0;
    widget.onChanged(
      BuyUnit(
        'pack',
        _packName.text.trim().isEmpty ? 'pack' : _packName.text.trim(),
        f > 0 ? f : 1,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final presets = purchaseUnits(widget.base);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final p in presets)
              bkChoiceChip(
                p.label,
                widget.value.key == p.key,
                () => widget.onChanged(p),
              ),
            bkChoiceChip('Kemasan…', widget.value.isPack, _emitPack),
          ],
        ),
        if (widget.value.isPack) ...[
          const SizedBox(height: 8),
          Row(
            children: [
              Text('1', style: BKText.bodyN.copyWith(color: BK.ink3)),
              const SizedBox(width: 6),
              Expanded(
                flex: 3,
                child: TextField(
                  controller: _packName,
                  onChanged: (_) => _emitPack(),
                  style: BKText.bodyN.copyWith(color: BK.ink),
                  decoration: bkInputDecoration('pack / dus / karton'),
                ),
              ),
              const SizedBox(width: 6),
              Text('isi', style: BKText.bodyN.copyWith(color: BK.ink3)),
              const SizedBox(width: 6),
              Expanded(
                flex: 2,
                child: TextField(
                  controller: _packSize,
                  onChanged: (_) => _emitPack(),
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]')),
                  ],
                  style: BKText.bodyN.copyWith(color: BK.ink),
                  decoration: bkInputDecoration('50', suffix: widget.base),
                ),
              ),
            ],
          ),
        ],
      ],
    );
  }
}

Widget bkChoiceChip(String label, bool on, VoidCallback onTap) => ChoiceChip(
  label: Text(label),
  selected: on,
  onSelected: (_) => onTap(),
  showCheckmark: false,
  labelStyle: BKText.small.copyWith(
    fontWeight: FontWeight.w800,
    color: on ? Colors.white : BK.ink,
  ),
  selectedColor: BK.accent,
  backgroundColor: BK.card,
  side: BorderSide(color: on ? BK.accent : BK.line),
  shape: const StadiumBorder(),
  visualDensity: VisualDensity.compact,
);

InputDecoration bkInputDecoration(
  String hint, {
  String? prefix,
  String? suffix,
}) => InputDecoration(
  isDense: true,
  hintText: hint,
  hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
  // Ikon (bukan prefixText/suffixText) agar "Rp" & satuan selalu tampil,
  // juga saat kolom kosong & belum difokus.
  prefixIcon: prefix == null
      ? null
      : Padding(
          padding: const EdgeInsets.only(left: 12, right: 6),
          child: Text(
            prefix,
            style: BKText.small.copyWith(
              color: BK.ink3,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
  prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
  suffixIcon: suffix == null
      ? null
      : Padding(
          padding: const EdgeInsets.only(left: 6, right: 12),
          child: Text(
            suffix,
            style: BKText.small.copyWith(
              color: BK.ink3,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
  suffixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
  filled: true,
  fillColor: BK.card,
  contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
  border: OutlineInputBorder(
    borderRadius: BorderRadius.circular(BK.rSm),
    borderSide: const BorderSide(color: BK.line),
  ),
  enabledBorder: OutlineInputBorder(
    borderRadius: BorderRadius.circular(BK.rSm),
    borderSide: const BorderSide(color: BK.line),
  ),
);

/// Kolom input standar modul Stok (judul kolom pakai [bkFieldLabel] di atasnya,
/// bukan hint - hint hilang saat mengetik). number = angka desimal; money =
/// pemisah ribuan (Rp).
Widget bkTextField(
  TextEditingController c,
  String hint, {
  bool number = false,
  bool money = false,
  String? prefix,
  String? suffix,
  bool enabled = true,
  ValueChanged<String>? onChanged,
}) => TextField(
  controller: c,
  enabled: enabled,
  onChanged: onChanged,
  keyboardType: (number || money)
      ? const TextInputType.numberWithOptions(decimal: true)
      : TextInputType.text,
  inputFormatters: money
      ? const [ThousandsInputFormatter()]
      : number
      ? [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))]
      : null,
  style: BKText.bodyN.copyWith(color: BK.ink),
  decoration: bkInputDecoration(hint, prefix: prefix, suffix: suffix),
);

/// Label kolom: "*" merah utk wajib, "(opsional)" abu utk opsional.
Widget bkFieldLabel(String text, {bool required = false}) => Padding(
  padding: const EdgeInsets.only(bottom: 6),
  child: Text.rich(
    TextSpan(
      children: [
        TextSpan(
          text: text,
          style: BKText.small.copyWith(
            color: BK.ink,
            fontWeight: FontWeight.w800,
          ),
        ),
        TextSpan(
          text: required ? ' *' : ' (opsional)',
          style: BKText.small.copyWith(
            color: required ? BK.crit : BK.ink3,
            fontWeight: required ? FontWeight.w800 : FontWeight.w400,
          ),
        ),
      ],
    ),
  ),
);

/// Form bahan baku baru - PARITAS web `IngredientCreateForm`. Wajib: nama +
/// "Dipakai di resep dalam". Opsional: "Biasanya beli per", stok, harga,
/// ambang - diisi dlm satuan beli lalu dikonversi ("= 2.000 g · Rp240/g").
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
  String _base = 'g';
  BuyUnit _buy = purchaseUnits('g').first;
  bool _busy = false;
  // Batas menipis diisi otomatis (20% stok sekarang) sampai owner mengubahnya.
  bool _minAuto = true;

  static const _bases = [
    ('g', 'gram', 'berat'),
    ('ml', 'ml', 'cairan'),
    ('pcs', 'pcs', 'hitungan'),
  ];

  @override
  void dispose() {
    _name.dispose();
    _stock.dispose();
    _cost.dispose();
    _min.dispose();
    super.dispose();
  }

  double get _stockBase => (parseIdNum(_stock.text) ?? 0) * _buy.factor;
  double get _costBase => (parseIdNum(_cost.text) ?? 0) / _buy.factor;
  double? get _minBase {
    final m = parseIdNum(_min.text);
    return m == null || m <= 0 ? null : m * _buy.factor;
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      BkToast.warning(context, 'Nama bahan wajib diisi');
      return;
    }
    if (_buy.isPack && _buy.factor <= 1) {
      BkToast.warning(context, 'Isi kemasan (dalam $_base) wajib diisi');
      return;
    }
    setState(() => _busy = true);
    try {
      final item = await context.read<InventoryRepository>().createIngredient(
        name: name,
        unit: _base,
        initialQty: _stockBase,
        costPrice: (_costBase * 100).round() / 100,
        lowStockThreshold: _minBase,
        purchaseUnit: _buy.factor != 1 ? _buy.label : '',
        purchaseFactor: _buy.factor,
      );
      if (!mounted) return;
      BkToast.success(context, 'Bahan ${item.name} dibuat');
      widget.onCreated(item);
    } catch (e) {
      if (mounted)
        BkToast.error(context, 'Gagal membuat bahan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // Saran batas menipis = 20% stok sekarang, dibulatkan wajar.
  void _onStockChanged() {
    if (!_minAuto) return;
    final s = parseIdNum(_stock.text) ?? 0;
    if (s <= 0) {
      _min.text = '';
      return;
    }
    final v = s * 0.2;
    _min.text = v >= 10 ? v.round().toString() : fmtNum((v * 10).round() / 10);
  }

  Widget _desc(String t) => Padding(
    padding: const EdgeInsets.only(top: 4),
    child: Text(t, style: BKText.micro.copyWith(color: BK.ink3, height: 1.35)),
  );

  Widget _hint(String t) => Padding(
    padding: const EdgeInsets.only(top: 4),
    child: Text(
      t,
      style: BKText.micro.copyWith(
        color: BK.accent,
        fontWeight: FontWeight.w700,
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final same = _buy.factor == 1;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (widget.nameEditable) ...[
          bkFieldLabel('Nama bahan', required: true),
          TextField(
            controller: _name,
            autofocus: true,
            style: BKText.bodyN.copyWith(color: BK.ink),
            decoration: bkInputDecoration('mis. Biji kopi Arabica'),
          ),
        ] else
          Text.rich(
            TextSpan(
              children: [
                TextSpan(
                  text: 'Bahan baru: ',
                  style: BKText.bodyN.copyWith(color: BK.ink2),
                ),
                TextSpan(text: _name.text, style: BKText.bodyStrong),
              ],
            ),
          ),
        const SizedBox(height: 14),
        bkFieldLabel('Dipakai di resep dalam', required: true),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final (v, label, hint) in _bases)
              bkChoiceChip(
                '$label · $hint',
                _base == v,
                () => setState(() {
                  _base = v;
                  _buy = purchaseUnits(v).first;
                }),
              ),
          ],
        ),
        const SizedBox(height: 4),
        Text(
          'Satuan terkecil yang dipotong tiap porsi terjual.',
          style: BKText.micro.copyWith(color: BK.ink3),
        ),
        const SizedBox(height: 14),
        bkFieldLabel('Biasanya beli per'),
        BuyUnitPicker(
          key: ValueKey(_base),
          base: _base,
          value: _buy,
          onChanged: (u) => setState(() => _buy = u),
        ),
        if (!same) ...[
          const SizedBox(height: 4),
          Text(
            '1 ${_buy.label} = ${fmtNum(_buy.factor)} $_base. Stok & harga di bawah diisi per ${_buy.label}.',
            style: BKText.micro.copyWith(color: BK.ink3),
          ),
        ],
        const SizedBox(height: 14),
        bkFieldLabel('Stok sekarang'),
        TextField(
          controller: _stock,
          onChanged: (_) => setState(_onStockChanged),
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          inputFormatters: [
            FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]')),
          ],
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: bkInputDecoration('mis. 2', suffix: _buy.label),
        ),
        if (!same && _stockBase > 0) _hint('= ${fmtNum(_stockBase)} $_base'),
        _desc(
          'Berapa yang ada di tempat sekarang? Tiap menu terjual, stok ini berkurang otomatis sesuai resep.',
        ),
        const SizedBox(height: 12),
        bkFieldLabel('Harga beli'),
        _num(_cost, 'mis. 180.000', prefix: 'Rp', suffix: '/${_buy.label}'),
        if (_costBase > 0) _hint('= Rp${fmtNum(_costBase)}/$_base'),
        _desc(
          'Untuk menghitung modal per porsi (HPP) & laba. Bisa juga diisi nanti saat restock.',
        ),
        const SizedBox(height: 12),
        bkFieldLabel('Ingatkan bila tinggal'),
        TextField(
          controller: _min,
          onChanged: (_) => setState(() => _minAuto = false),
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          inputFormatters: [
            FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]')),
          ],
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: bkInputDecoration('mis. 0,5', suffix: _buy.label),
        ),
        if (!same && _minBase != null) _hint('= ${fmtNum(_minBase!)} $_base'),
        _desc(
          _minAuto && _minBase != null
              ? 'Disarankan 20% dari stok sekarang, ubah bila perlu. Di bawah angka ini bahan ditandai "Menipis" & masuk daftar belanja.'
              : 'Di bawah angka ini bahan ditandai "Menipis" & masuk daftar belanja.',
        ),
        const SizedBox(height: 12),
        if (_stockBase <= 0)
          _warn(
            'Stok 0, kasir tetap bisa jual, tapi stok bahan ini jadi minus sampai diisi.',
          ),
        if (_costBase <= 0)
          _warn(
            'Harga beli kosong, HPP & laba belum terhitung untuk bahan ini.',
            quiet: true,
          ),
        const SizedBox(height: 14),
        Row(
          children: [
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
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  minimumSize: const Size.fromHeight(46),
                ),
                icon: _busy
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(Icons.check_rounded, size: 18),
                label: Text(widget.submitLabel),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _warn(String t, {bool quiet = false}) => Padding(
    padding: const EdgeInsets.only(bottom: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(
          quiet ? Icons.info_outline_rounded : Icons.warning_amber_rounded,
          size: 15,
          color: quiet ? BK.ink3 : BK.pend,
        ),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            t,
            style: BKText.micro.copyWith(
              color: quiet ? BK.ink3 : BK.pend,
              fontWeight: quiet ? FontWeight.w500 : FontWeight.w700,
            ),
          ),
        ),
      ],
    ),
  );

  Widget _num(
    TextEditingController c,
    String hint, {
    String? prefix,
    String? suffix,
  }) => TextField(
    controller: c,
    onChanged: (_) => setState(() {}),
    keyboardType: const TextInputType.numberWithOptions(decimal: true),
    inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
    style: BKText.bodyN.copyWith(color: BK.ink),
    decoration: bkInputDecoration(hint, prefix: prefix, suffix: suffix),
  );
}
