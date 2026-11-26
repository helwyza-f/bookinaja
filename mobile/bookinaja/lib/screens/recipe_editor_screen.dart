import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/inventory.dart';
import '../repositories/inventory_repository.dart';
import '../theme.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/bk_sheet_frame.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../utils/ingredient_suggestions.dart';
import '../utils/stock_units.dart';
import '../widgets/ingredient_create_form.dart';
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
  final double costPrice;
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
  bool _hadRecipe = false; // resep sudah ada di server → tombol bisa "Hapus resep"
  int _itemPrice = 0; // harga jual menu (untuk margin)
  final List<_LineDraft> _lines = [];
  List<String> _packaging = const []; // bahan kemasan tenant (pengingat)

  @override
  void initState() {
    super.initState();
    _load();
    _repo.ingredients().then((list) {
      if (mounted) {
        setState(() => _packaging = list.where((i) => packagingRe.hasMatch(i.name)).map((i) => i.name).toList());
      }
    }).catchError((_) {});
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
        _hadRecipe = true;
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
    final picked = await showAdaptiveSheet<InventoryItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _IngredientPicker(
        repo: _repo,
        excludeIds: {widget.itemId, ..._lines.map((e) => e.ingredientId)},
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

  /// Setelah resep dihapus, menu tak lagi memotong bahan — tawarkan lacak
  /// sebagai barang jadi (stok mulai 0, diisi lewat Terima stok).
  Future<void> _offerTrackAsGoods() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        backgroundColor: BK.card,
        title: Text('Lacak ${widget.itemName} sebagai barang jadi?', style: BKText.title),
        content: Text(
            'Menu ini tak lagi memotong bahan. Bila dijual sebagai barang jadi (mis. minuman botol), '
            'lacak stoknya — mulai dari 0, isi lewat Terima stok.',
            style: BKText.bodyN.copyWith(height: 1.4)),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(d, false),
              style: TextButton.styleFrom(foregroundColor: BK.ink3),
              child: const Text('Tidak usah')),
          TextButton(onPressed: () => Navigator.pop(d, true), child: const Text('Lacak stok')),
        ],
      ),
    );
    if (yes != true || !mounted) return;
    try {
      await _repo.setTracking(itemId: widget.itemId, track: true);
      if (mounted) BkToast.success(context, '${widget.itemName} kini dilacak sebagai barang jadi');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal melacak stok', subtitle: '$e');
    }
  }

  Future<void> _save() async {
    if (_lines.isEmpty && !_hadRecipe) {
      BkToast.warning(context, 'Tambahkan minimal satu bahan');
      return;
    }
    // Tanpa bahan & tidak aktif → hapus resep bila ada.
    if (_lines.isEmpty) {
      setState(() => _saving = true);
      try {
        await _repo.deleteRecipe(widget.itemId);
        if (!mounted) return;
        BkToast.success(context, 'Resep dihapus');
        await _offerTrackAsGoods();
        if (mounted) Navigator.of(context).pop(true);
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

  // PARITAS halaman web /admin/inventory/resep: label bagian, empty state
  // putus-putus, kolom "Tambah bahan", ringkasan 3 angka selalu tampil, kartu
  // resep aktif, Batal + Simpan. Tablet lebar → dua kolom (bahan | ringkasan).
  @override
  Widget build(BuildContext context) {
    final (portions, hpp) = _estimate();
    final margin = _itemPrice - hpp;
    final wide = MediaQuery.of(context).size.width >= 900;
    final deleteMode = _lines.isEmpty && _hadRecipe;

    final ingredients = <Widget>[
      _sectionLabel('Bahan per 1 porsi ${widget.itemName}'),
      if (_lines.isEmpty)
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 22),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.r14),
            border: Border.all(color: BK.line, width: 1.2),
            color: BK.card.withValues(alpha: 0.5),
          ),
          child: Text.rich(
            TextSpan(children: [
              const TextSpan(text: 'Belum ada bahan. Cari atau buat bahan di bawah, mis. '),
              TextSpan(text: 'Espresso', style: BKText.bodySm.copyWith(color: BK.ink, fontWeight: FontWeight.w800)),
              const TextSpan(text: ', '),
              TextSpan(text: 'Susu', style: BKText.bodySm.copyWith(color: BK.ink, fontWeight: FontWeight.w800)),
              const TextSpan(text: ', '),
              TextSpan(text: 'Gula aren', style: BKText.bodySm.copyWith(color: BK.ink, fontWeight: FontWeight.w800)),
              const TextSpan(text: '.'),
            ]),
            textAlign: TextAlign.center,
            style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.4),
          ),
        )
      else
        ..._lines.asMap().entries.map((e) => _lineCard(e.key, e.value)),
      if (_lines.isNotEmpty && _packaging.isNotEmpty && !_lines.any((l) => packagingRe.hasMatch(l.name)))
        Container(
          width: double.infinity,
          margin: const EdgeInsets.only(bottom: 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.rSm)),
          child: Text(
            'Belum ada kemasan (${_packaging.take(3).join(', ')}). Kalau menu ini disajikan pakai kemasan, '
            'tambahkan agar stoknya ikut berkurang.',
            style: BKText.micro.copyWith(color: BK.ink2),
          ),
        ),
      const SizedBox(height: 10),
      // Kolom cari/tambah (buka picker yang sudah berisi pencarian + buat baru).
      InkWell(
        onTap: _addIngredient,
        borderRadius: BorderRadius.circular(BK.r14),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.r14),
            border: Border.all(color: BK.line),
          ),
          child: Row(children: [
            const Icon(Icons.search_rounded, size: 20, color: BK.ink3),
            const SizedBox(width: 10),
            Expanded(
              child: Text('Tambah bahan — cari atau buat baru',
                  style: BKText.bodyMdN.copyWith(color: BK.ink3)),
            ),
            const Icon(Icons.add_circle_outline_rounded, size: 20, color: BK.accent),
          ]),
        ),
      ),
    ];

    final summary = <Widget>[
      _sectionLabel('Ringkasan'),
      _summaryCard(portions, hpp, margin),
      const SizedBox(height: 10),
      Container(
        padding: const EdgeInsets.fromLTRB(14, 4, 6, 4),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: BK.line),
        ),
        child: SwitchListTile(
          contentPadding: EdgeInsets.zero,
          activeThumbColor: BK.accent,
          value: _active,
          onChanged: (v) => setState(() => _active = v),
          title: Text('Resep aktif', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
          subtitle: Text(
            _active ? 'Tiap terjual memotong bahan baku.' : 'Nonaktif — menu tak memotong bahan.',
            style: BKText.captionN.copyWith(color: BK.ink3),
          ),
        ),
      ),
    ];

    final actions = Row(children: [
      Expanded(
        child: OutlinedButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          style: OutlinedButton.styleFrom(
            foregroundColor: BK.ink,
            side: const BorderSide(color: BK.line),
            minimumSize: const Size.fromHeight(50),
          ),
          child: Text('Batal', style: BKText.bodyStrong),
        ),
      ),
      const SizedBox(width: 10),
      Expanded(
        child: FilledButton(
          onPressed: _saving || (_lines.isEmpty && !_hadRecipe) ? null : _save,
          style: FilledButton.styleFrom(
            backgroundColor: deleteMode ? BK.crit : BK.accent,
            minimumSize: const Size.fromHeight(50),
          ),
          child: _saving
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : Text(deleteMode ? 'Hapus resep' : 'Simpan resep',
                  style: BKText.bodyStrong.copyWith(color: Colors.white)),
        ),
      ),
    ]);

    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          titleSpacing: 0,
          title: Row(children: [
            Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
              child: const Icon(Icons.receipt_long_outlined, size: 20, color: BK.accent),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Resep — ${widget.itemName}',
                    style: BKText.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                Text('Tiap porsi terjual memotong bahan di bawah.',
                    style: BKText.micro.copyWith(color: BK.ink3), maxLines: 1, overflow: TextOverflow.ellipsis),
              ]),
            ),
          ]),
        ),
        body: _loading
            ? const Padding(padding: EdgeInsets.fromLTRB(16, 16, 16, 0), child: BKInlineListSkeleton(rows: 4))
            : wide
                ? SingleChildScrollView(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 32),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: ingredients)),
                      const SizedBox(width: 20),
                      SizedBox(
                        width: 320,
                        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                          ...summary,
                          const SizedBox(height: 12),
                          actions,
                        ]),
                      ),
                    ]),
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
                    children: [...ingredients, const SizedBox(height: 18), ...summary],
                  ),
        bottomNavigationBar: _loading || wide
            ? null
            : SafeArea(minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12), child: actions),
      ),
    );
  }

  Widget _sectionLabel(String t) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 4, 4, 8),
        child: Text(t.toUpperCase(),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: BKText.hintN.copyWith(fontWeight: FontWeight.w800, letterSpacing: 1)),
      );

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
                  hintText: suggestedDose(l.name, l.ingredientUnit) != null
                      ? 'mis. ${_fmt(suggestedDose(l.name, l.ingredientUnit)!)}'
                      : 'Takaran / porsi',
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
                isExpanded: true,
                selectedItemBuilder: (_) => units
                    .map((u) => Text(u, style: BKText.bodyN.copyWith(color: BK.ink)))
                    .toList(),
                items: units
                    .map((u) => DropdownMenuItem(
                        value: u,
                        child: Text(unitOptionLabel(u, l.ingredientUnit),
                            style: BKText.bodyN.copyWith(color: BK.ink))))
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
          Row(children: [
            Expanded(
              child: Text(
                'Stok bahan: ${_fmt(l.stockQty)} ${l.ingredientUnit}',
                style: BKText.micro.copyWith(color: BK.ink3),
              ),
            ),
            if (conversionHint(double.tryParse(l.qty.text.trim().replaceAll(',', '.')) ?? 0, l.unit,
                    l.ingredientUnit)
                case final h?)
              Text(h, style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w700))
            else if (l.qty.text.trim().isEmpty && suggestedDose(l.name, l.ingredientUnit) != null)
              GestureDetector(
                onTap: () => setState(() {
                  l.qty.text = _fmt(suggestedDose(l.name, l.ingredientUnit)!);
                  l.unit = l.ingredientUnit;
                }),
                child: Text(
                  'Biasanya ${_fmt(suggestedDose(l.name, l.ingredientUnit)!)} ${l.ingredientUnit} — pakai',
                  style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w700),
                ),
              ),
          ]),
        ],
      ),
    );
  }

  Widget _summaryCard(double portions, int hpp, int margin) {
    final has = _lines.isNotEmpty && hpp > 0;
    Widget stat(String label, String value, {Color? color}) => Expanded(
          child: Column(children: [
            Text(value,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w900, color: color ?? BK.ink)),
            const SizedBox(height: 2),
            Text(label, style: BKText.micro.copyWith(color: BK.ink3)),
          ]),
        );
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 14),
      decoration: BoxDecoration(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      child: Column(children: [
        Row(children: [
          stat('Cukup untuk', portions < 0 ? '—' : '${portions.toStringAsFixed(0)} porsi'),
          stat('Modal / porsi', has ? 'Rp${_rupiah(hpp)}' : '—'),
          stat('Margin', has && _itemPrice > 0 ? 'Rp${_rupiah(margin)}' : '—',
              color: has && _itemPrice > 0 ? (margin >= 0 ? BK.live : BK.crit) : null),
        ]),
        if (has && _itemPrice > 0) ...[
          const SizedBox(height: 10),
          Text('Harga jual Rp${_rupiah(_itemPrice)} · modal ${(hpp * 100 / _itemPrice).round()}% dari harga',
              style: BKText.micro.copyWith(color: BK.ink3)),
        ],
      ]),
    );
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


  @override
  void initState() {
    super.initState();
    _load();
  }


  Future<void> _load() async {
    try {
      final items = await widget.repo.ingredients(includeSellable: true);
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

  void _openCreate() => setState(() => _createMode = true);
  void _cancelCreate() => setState(() => _createMode = false);

  @override
  Widget build(BuildContext context) {
    // BK.bg (bukan card) agar kartu bahan ber-BK.card tetap kontras.
    return BkDraggableSheet(
      builder: (_, scroll) => BkSheetFrame(
        color: BK.bg,
        scrollable: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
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
      Expanded(child: Text('Pilih bahan', style: BKText.title)),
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
        // Paritas web: "Buat bahan \"X\"" langsung dari kata yang diketik.
        if (q.isNotEmpty && !shown.any((e) => e.name.toLowerCase() == q))
          InkWell(
            onTap: _openCreate,
            borderRadius: BorderRadius.circular(BK.rSm),
            child: Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Row(children: [
                const Icon(Icons.add_rounded, size: 18, color: BK.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text('Buat bahan "${_q.trim()}"',
                      style: BKText.bodyStrong.copyWith(color: BK.accent)),
                ),
              ]),
            ),
          ),
        if (shown.isEmpty)
          Expanded(
            child: Center(
              child: Text(
                q.isEmpty ? 'Belum ada bahan. Ketik nama bahan untuk membuatnya.' : 'Tidak ada bahan "${_q.trim()}".',
                textAlign: TextAlign.center,
                style: BKText.bodyMdN.copyWith(color: BK.ink3),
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
                  Row(children: [
                    Flexible(child: Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700))),
                    if (it.isSellable) ...[
                      const SizedBox(width: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                        decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rPill)),
                        child: Text('Produk', style: BKText.micro.copyWith(color: BK.accent)),
                      ),
                    ],
                  ]),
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
    return SingleChildScrollView(
      key: const ValueKey('create'),
      child: IngredientCreateForm(
        initialName: _q.trim(),
        nameEditable: _q.trim().isEmpty,
        submitLabel: 'Buat & tambahkan',
        onCancel: _cancelCreate,
        onCreated: (item) => Navigator.of(context).pop(item), // langsung dipakai di resep
      ),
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
}
