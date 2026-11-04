import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/inventory.dart';
import '../repositories/inventory_repository.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../utils/stock_units.dart';
import '../utils/money_input.dart';
import '../ui/skeletons.dart';

/// Editor resep (BOM) satu menu: pilih bahan baku + takaran per porsi. Menu
/// ber-resep memotong stok bahan baku (bukan stok item jual) saat terjual.
class RecipeEditorScreen extends StatefulWidget {
  final String itemId;
  final String itemName;
  final int itemPrice; // untuk estimasi margin
  const RecipeEditorScreen({
    super.key,
    required this.itemId,
    required this.itemName,
    this.itemPrice = 0,
  });

  @override
  State<RecipeEditorScreen> createState() => _RecipeEditorScreenState();
}

class _LineDraft {
  final String ingredientId;
  final String name;
  final String ingredientUnit;
  final double stockQty;
  final int costPrice;
  final TextEditingController qty;
  String unit;
  _LineDraft({
    required this.ingredientId,
    required this.name,
    required this.ingredientUnit,
    required this.stockQty,
    required this.costPrice,
    required this.unit,
    double? initialQty,
  }) : qty = TextEditingController(
          text: initialQty == null
              ? ''
              : (initialQty == initialQty.roundToDouble()
                  ? initialQty.toStringAsFixed(0)
                  : initialQty.toStringAsFixed(2)),
        );
}

class _RecipeEditorScreenState extends State<RecipeEditorScreen> {
  InventoryRepository get _repo => context.read<InventoryRepository>();
  bool _loading = true;
  bool _saving = false;
  bool _active = true;
  int _itemPrice = 0; // harga jual menu (untuk margin)
  final List<_LineDraft> _lines = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final l in _lines) {
      l.qty.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    _itemPrice = widget.itemPrice;
    try {
      final rec = await _repo.getRecipe(widget.itemId);
      if (!mounted) return;
      _lines.clear();
      if (rec != null) {
        _active = rec.isActive;
        if (rec.itemPrice > 0) _itemPrice = rec.itemPrice;
        for (final ln in rec.lines) {
          _lines.add(_LineDraft(
            ingredientId: ln.ingredientId,
            name: ln.ingredientName,
            ingredientUnit: ln.ingredientUnit.isEmpty ? 'g' : ln.ingredientUnit,
            stockQty: ln.stockQty,
            costPrice: ln.costPrice,
            unit: ln.unit.isEmpty ? ln.ingredientUnit : ln.unit,
            initialQty: ln.qty,
          ));
        }
      }
      setState(() => _loading = false);
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      BkToast.error(context, 'Gagal memuat resep', subtitle: '$e');
    }
  }

  // Estimasi hidup: porsi minimum & HPP per porsi dari draft.
  (double portions, int hpp) _estimate() {
    if (_lines.isEmpty) return (-1, 0);
    double minP = -1;
    double hpp = 0;
    for (final l in _lines) {
      final q = double.tryParse(l.qty.text.trim().replaceAll(',', '.')) ?? 0;
      if (q <= 0) continue;
      final needBase = toBaseUnit(q, l.unit);
      final stockBase = toBaseUnit(l.stockQty, l.ingredientUnit);
      if (needBase > 0) {
        final p = (stockBase / needBase).floorToDouble();
        if (minP < 0 || p < minP) minP = p;
      }
      hpp += needBase * l.costPrice; // cost per satuan dasar bahan
    }
    return (minP, hpp.round());
  }

  Future<void> _addIngredient() async {
    final picked = await showModalBottomSheet<InventoryItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _IngredientPicker(
        repo: _repo,
        excludeIds: _lines.map((e) => e.ingredientId).toSet(),
      ),
    );
    if (picked == null || !mounted) return;
    setState(() {
      _lines.add(_LineDraft(
        ingredientId: picked.id,
        name: picked.name,
        ingredientUnit: picked.unit.isEmpty ? 'g' : picked.unit,
        stockQty: picked.stockQty,
        costPrice: picked.costPrice,
        unit: picked.unit.isEmpty ? 'g' : picked.unit,
      ));
    });
  }

  Future<void> _save() async {
    if (_active && _lines.isEmpty) {
      BkToast.warning(context, 'Tambahkan minimal satu bahan');
      return;
    }
    // Tanpa bahan & tidak aktif → hapus resep bila ada.
    if (_lines.isEmpty) {
      setState(() => _saving = true);
      try {
        await _repo.deleteRecipe(widget.itemId);
        if (mounted) {
          BkToast.success(context, 'Resep dihapus');
          Navigator.of(context).pop(true);
        }
      } catch (e) {
        if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
      } finally {
        if (mounted) setState(() => _saving = false);
      }
      return;
    }
    final lines = <RecipeLine>[];
    for (final l in _lines) {
      final q = double.tryParse(l.qty.text.trim().replaceAll(',', '.')) ?? 0;
      if (q <= 0) {
        BkToast.warning(context, 'Takaran ${l.name} harus > 0');
        return;
      }
      lines.add(RecipeLine(ingredientId: l.ingredientId, qty: q, unit: l.unit));
    }
    setState(() => _saving = true);
    try {
      await _repo.saveRecipe(widget.itemId, lines: lines, isActive: _active);
      if (mounted) {
        BkToast.success(context, 'Resep disimpan');
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal simpan resep', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final (portions, hpp) = _estimate();
    final margin = _itemPrice - hpp;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text('Resep — ${widget.itemName}', style: BKText.title, overflow: TextOverflow.ellipsis),
        ),
        body: _loading
            ? const Padding(padding: EdgeInsets.fromLTRB(16, 16, 16, 0), child: BKInlineListSkeleton(rows: 4))
            : ListView(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 120),
                children: [
                  Text(
                    'Menu ber-resep memotong stok bahan baku (bukan stok menu) tiap terjual. '
                    'Ketersediaan dihitung otomatis dari bahan.',
                    style: BKText.captionN.copyWith(color: BK.ink3),
                  ),
                  const SizedBox(height: 14),
                  ..._lines.asMap().entries.map((e) => _lineCard(e.key, e.value)),
                  const SizedBox(height: 6),
                  OutlinedButton.icon(
                    onPressed: _addIngredient,
                    icon: const Icon(Icons.add, size: 18),
                    label: const Text('Tambah bahan'),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: BK.accent,
                      side: const BorderSide(color: BK.accent),
                      minimumSize: const Size.fromHeight(46),
                    ),
                  ),
                  if (_lines.isNotEmpty) ...[
                    const SizedBox(height: 16),
                    _summaryCard(portions, hpp, margin),
                    const SizedBox(height: 12),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      activeThumbColor: BK.accent,
                      value: _active,
                      onChanged: (v) => setState(() => _active = v),
                      title: Text('Resep aktif', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
                      subtitle: Text(
                        _active
                            ? 'Penjualan memotong bahan baku'
                            : 'Nonaktif — menu kembali pakai stok item sendiri',
                        style: BKText.captionN.copyWith(color: BK.ink3),
                      ),
                    ),
                  ],
                ],
              ),
        bottomNavigationBar: _loading
            ? null
            : SafeArea(
                minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: FilledButton(
                  onPressed: _saving ? null : _save,
                  style: FilledButton.styleFrom(
                    backgroundColor: BK.accent,
                    minimumSize: const Size.fromHeight(50),
                  ),
                  child: _saving
                      ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : Text(_lines.isEmpty ? 'Hapus resep' : 'Simpan resep',
                          style: BKText.bodyStrong.copyWith(color: Colors.white)),
                ),
              ),
      ),
    );
  }

  // ingredientId bahan yang paling membatasi porsi (untuk penanda "pembatas").
  String? _bottleneckId() {
    String? id;
    double minP = -1;
    for (final l in _lines) {
      final q = double.tryParse(l.qty.text.trim().replaceAll(',', '.')) ?? 0;
      if (q <= 0) continue;
      final needBase = toBaseUnit(q, l.unit);
      if (needBase <= 0) continue;
      final p = toBaseUnit(l.stockQty, l.ingredientUnit) / needBase;
      if (minP < 0 || p < minP) {
        minP = p;
        id = l.ingredientId;
      }
    }
    return id;
  }

  Widget _lineCard(int idx, _LineDraft l) {
    final units = unitsInFamily(l.ingredientUnit);
    final isBottleneck = _lines.length > 1 && _bottleneckId() == l.ingredientId;
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Expanded(
              child: Text(l.name, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
            ),
            if (isBottleneck)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(color: BK.pend.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(BK.r6)),
                child: Text('Pembatas porsi', style: BKText.micro.copyWith(color: BK.pend, fontWeight: FontWeight.w800)),
              ),
            IconButton(
              onPressed: () => setState(() {
                _lines.removeAt(idx).qty.dispose();
              }),
              icon: const Icon(Icons.close, size: 18, color: BK.ink3),
              visualDensity: VisualDensity.compact,
            ),
          ]),
          const SizedBox(height: 4),
          Row(children: [
            Expanded(
              flex: 2,
              child: TextField(
                controller: l.qty,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
                onChanged: (_) => setState(() {}),
                style: BKText.bodyN.copyWith(color: BK.ink),
                decoration: InputDecoration(
                  isDense: true,
                  hintText: 'Takaran / porsi',
                  hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
                  filled: true,
                  fillColor: BK.bg,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              flex: 1,
              child: DropdownButtonFormField<String>(
                initialValue: units.contains(l.unit) ? l.unit : units.first,
                items: units
                    .map((u) => DropdownMenuItem(value: u, child: Text(u, style: BKText.bodyN.copyWith(color: BK.ink))))
                    .toList(),
                onChanged: (v) => setState(() => l.unit = v ?? l.unit),
                dropdownColor: BK.card,
                decoration: InputDecoration(
                  isDense: true,
                  filled: true,
                  fillColor: BK.bg,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 14),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                ),
              ),
            ),
          ]),
          const SizedBox(height: 6),
          Text(
            'Stok bahan: ${_fmt(l.stockQty)} ${l.ingredientUnit}',
            style: BKText.micro.copyWith(color: BK.ink3),
          ),
        ],
      ),
    );
  }

  Widget _summaryCard(double portions, int hpp, int margin) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.accent.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.accent.withValues(alpha: 0.3)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _summaryRow('Cukup untuk', portions < 0 ? '—' : '${portions.toStringAsFixed(0)} porsi'),
        const SizedBox(height: 6),
        _summaryRow('HPP / porsi (modal bahan)', hpp > 0 ? 'Rp${_rupiah(hpp)}' : '—'),
        if (_itemPrice > 0 && hpp > 0) ...[
          const SizedBox(height: 6),
          _summaryRow('Margin / porsi', 'Rp${_rupiah(margin)}',
              color: margin >= 0 ? BK.live : BK.crit),
          const SizedBox(height: 6),
          // Paritas web: porsi modal bahan terhadap harga jual.
          _summaryRow('HPP dari harga jual',
              '${(hpp * 100 / _itemPrice).round()}% · Rp${_rupiah(_itemPrice)}'),
        ],
      ]),
    );
  }

  Widget _summaryRow(String label, String value, {Color? color}) {
    return Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
      Text(label, style: BKText.bodyN.copyWith(color: BK.ink2)),
      Text(value, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: color ?? BK.ink)),
    ]);
  }

  static String _fmt(double v) => v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toStringAsFixed(2);
  static String _rupiah(int v) {
    final s = v.abs().toString();
    final b = StringBuffer();
    for (int i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
      b.write(s[i]);
    }
    return (v < 0 ? '-' : '') + b.toString();
  }
}

/// Bottom sheet pemilih bahan baku. Membuat bahan baru ditangani sebagai
/// DYNAMIC CONTENT di dalam sheet yang sama (mode list ⇄ form) — tidak menumpuk
/// bottom sheet baru di atasnya.
class _IngredientPicker extends StatefulWidget {
  final InventoryRepository repo;
  final Set<String> excludeIds;
  const _IngredientPicker({required this.repo, required this.excludeIds});

  @override
  State<_IngredientPicker> createState() => _IngredientPickerState();
}

class _IngredientPickerState extends State<_IngredientPicker> {
  List<InventoryItem> _items = const [];
  bool _loading = true;
  bool _createMode = false;
  String _q = ''; // cari bahan (paritas web)

  // Form bahan baru.
  final _name = TextEditingController();
  final _qty = TextEditingController();
  final _cost = TextEditingController();
  final _threshold = TextEditingController();
  String _unit = 'g';
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _name.dispose();
    _qty.dispose();
    _cost.dispose();
    _threshold.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final items = await widget.repo.ingredients();
      if (!mounted) return;
      setState(() {
        _items = items.where((e) => !widget.excludeIds.contains(e.id)).toList();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      BkToast.error(context, 'Gagal memuat bahan', subtitle: '$e');
    }
  }

  // Buat baru dari kata cari → nama langsung terisi.
  void _openCreate() => setState(() {
        if (_name.text.trim().isEmpty && _q.trim().isNotEmpty) _name.text = _q.trim();
        _createMode = true;
      });
  void _cancelCreate() => setState(() => _createMode = false);

  Future<void> _saveNew() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      BkToast.warning(context, 'Nama bahan wajib diisi');
      return;
    }
    setState(() => _saving = true);
    try {
      final item = await widget.repo.createIngredient(
        name: name,
        unit: _unit,
        initialQty: double.tryParse(_qty.text.trim().replaceAll(',', '.')) ?? 0,
        costPrice: parseThousands(_cost.text),
        lowStockThreshold: double.tryParse(_threshold.text.trim().replaceAll(',', '.')),
      );
      if (mounted) Navigator.of(context).pop(item); // langsung dipakai di resep
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal buat bahan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return DraggableScrollableSheet(
      initialChildSize: 0.7,
      minChildSize: 0.4,
      maxChildSize: 0.92,
      expand: false,
      builder: (_, scroll) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
        child: Container(
          decoration: BoxDecoration(
            color: BK.bg,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
          ),
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            children: [
              Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(4))),
              const SizedBox(height: 12),
              _header(),
              const SizedBox(height: 8),
              Expanded(
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 180),
                  child: _createMode ? _createForm() : _listView(scroll),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _header() {
    if (_createMode) {
      return Row(children: [
        IconButton(
          onPressed: _cancelCreate,
          icon: const Icon(Icons.arrow_back, size: 20),
          visualDensity: VisualDensity.compact,
          padding: EdgeInsets.zero,
        ),
        const SizedBox(width: 4),
        Expanded(child: Text('Bahan baku baru', style: BKText.title)),
      ]);
    }
    return Row(children: [
      Expanded(child: Text('Pilih bahan baku', style: BKText.title)),
      TextButton.icon(
        onPressed: _openCreate,
        icon: const Icon(Icons.add, size: 18),
        label: const Text('Buat baru'),
        style: TextButton.styleFrom(foregroundColor: BK.accent),
      ),
    ]);
  }

  Widget _listView(ScrollController scroll) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_items.isEmpty) {
      return Center(
        key: const ValueKey('empty'),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text('Belum ada bahan baku', style: BKText.bodyMd.copyWith(color: BK.ink2)),
          const SizedBox(height: 8),
          FilledButton.icon(
            onPressed: _openCreate,
            icon: const Icon(Icons.add),
            label: const Text('Buat bahan baru'),
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
          ),
        ]),
      );
    }
    final q = _q.trim().toLowerCase();
    final shown = q.isEmpty ? _items : _items.where((e) => e.name.toLowerCase().contains(q)).toList();
    return Column(
      key: const ValueKey('list'),
      children: [
        TextField(
          onChanged: (v) => setState(() => _q = v),
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: _dec().copyWith(
            hintText: 'Cari bahan…',
            hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
            prefixIcon: const Icon(Icons.search_rounded, size: 20, color: BK.ink3),
          ),
        ),
        const SizedBox(height: 10),
        if (shown.isEmpty)
          Expanded(
            child: Center(
              child: TextButton.icon(
                onPressed: _openCreate,
                icon: const Icon(Icons.add, size: 18),
                label: Text(q.isEmpty ? 'Buat bahan baru' : 'Buat bahan "${_q.trim()}"'),
                style: TextButton.styleFrom(foregroundColor: BK.accent),
              ),
            ),
          )
        else
          Expanded(child: _ingredientList(shown, scroll)),
      ],
    );
  }

  Widget _ingredientList(List<InventoryItem> shown, ScrollController scroll) {
    return ListView.separated(
      controller: scroll,
      itemCount: shown.length,
      separatorBuilder: (_, _) => const SizedBox(height: 8),
      itemBuilder: (_, i) {
        final it = shown[i];
        return InkWell(
          onTap: () => Navigator.of(context).pop(it),
          borderRadius: BorderRadius.circular(BK.rSm),
          child: Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.rSm),
              border: Border.all(color: BK.line),
            ),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(it.name, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
                  Text('Stok: ${it.qtyLabel}', style: BKText.micro.copyWith(color: BK.ink3)),
                ]),
              ),
              const Icon(Icons.add_circle_outline, color: BK.accent),
            ]),
          ),
        );
      },
    );
  }

  Widget _createForm() {
    final units = ['g', 'ml', 'pcs', 'lembar', 'sachet', 'pack', 'renceng'];
    return ListView(
      key: const ValueKey('create'),
      children: [
        Text('Simpan dalam satuan terkecil (mis. gram/ml) agar takaran resep akurat.',
            style: BKText.captionN.copyWith(color: BK.ink3)),
        const SizedBox(height: 14),
        _tf('Nama bahan', _name, hint: 'mis. Biji kopi, Susu UHT'),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Satuan', style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
              const SizedBox(height: 5),
              DropdownButtonFormField<String>(
                initialValue: _unit,
                items: units.map((u) => DropdownMenuItem(value: u, child: Text(u, style: BKText.bodyN.copyWith(color: BK.ink)))).toList(),
                onChanged: (v) => setState(() => _unit = v ?? 'g'),
                dropdownColor: BK.card,
                decoration: _dec(),
              ),
            ]),
          ),
          const SizedBox(width: 12),
          Expanded(child: _tf('Stok awal', _qty, hint: '0', number: true)),
        ]),
        const SizedBox(height: 12),
        _tf('Harga beli / $_unit (opsional)', _cost, hint: 'mis. 120', money: true),
        const SizedBox(height: 12),
        _tf('Ingatkan bila stok menipis di (opsional)', _threshold, hint: 'mis. 200 $_unit', number: true),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _saving ? null : _saveNew,
          style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(50)),
          child: _saving
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : Text('Simpan bahan', style: BKText.bodyStrong.copyWith(color: Colors.white)),
        ),
      ],
    );
  }

  InputDecoration _dec() => InputDecoration(
        isDense: true,
        filled: true,
        fillColor: BK.card,
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
      );

  Widget _tf(String label, TextEditingController c, {String? hint, bool number = false, bool money = false}) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(label, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
      const SizedBox(height: 5),
      TextField(
        controller: c,
        keyboardType: (number || money) ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
        inputFormatters: money
            ? const [ThousandsInputFormatter()]
            : number
                ? [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))]
                : null,
        style: BKText.bodyN.copyWith(color: BK.ink),
        decoration: _dec().copyWith(hintText: hint, hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3)),
      ),
    ]);
  }
}
