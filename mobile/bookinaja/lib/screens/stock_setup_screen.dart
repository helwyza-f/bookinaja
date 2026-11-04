import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/inventory.dart';
import '../repositories/inventory_repository.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../utils/ingredient_suggestions.dart';
import '../widgets/ingredient_create_form.dart';
import 'recipe_editor_screen.dart';

class _Row {
  final TextEditingController name;
  String unit;
  late BuyUnit buy = purchaseUnits(unit).first; // satuan saat membeli
  final TextEditingController stock = TextEditingController();
  final TextEditingController cost = TextEditingController();
  _Row(String n, this.unit) : name = TextEditingController(text: n);
  void dispose() {
    name.dispose();
    stock.dispose();
    cost.dispose();
  }
}

/// Wizard setup stok "menu olahan" — PARITAS halaman web /admin/inventory/mulai:
/// 1. Bahan yang kamu beli (saran per kategori usaha, isi banyak sekaligus)
/// 2. Pasang resep ke menu (porsi & HPP langsung tampil)
/// 3. Selesai. Pop(true) bila ada perubahan.
class StockSetupScreen extends StatefulWidget {
  const StockSetupScreen({super.key, this.initialStep = 1});
  final int initialStep;

  @override
  State<StockSetupScreen> createState() => _StockSetupScreenState();
}

class _StockSetupScreenState extends State<StockSetupScreen> {
  InventoryRepository get _repo => context.read<InventoryRepository>();
  late int _step = widget.initialStep.clamp(1, 3);
  List<InventoryItem>? _items;
  List<RecipeMenu> _menus = const [];
  final List<_Row> _rows = [];
  bool _saving = false;
  bool _changed = false;
  final _search = TextEditingController();
  final Map<String, _Fill> _fills = {};
  String? _filling;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final r in _rows) {
      r.dispose();
    }
    for (final f in _fills.values) {
      f.dispose();
    }
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final all = await _repo.items();
      final menus = await _repo.recipeMenus();
      if (!mounted) return;
      setState(() {
        _items = all;
        _menus = menus;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _items = const []);
      BkToast.error(context, 'Gagal memuat data', subtitle: '$e');
    }
  }

  List<InventoryItem> get _ingredients => (_items ?? const []).where((e) => e.kind == 'ingredient').toList();
  Set<String> get _existing => _ingredients.map((e) => e.name.toLowerCase()).toSet();
  Set<String> get _picked => _rows.map((r) => r.name.text.trim().toLowerCase()).toSet();

  void _toggle(IngredientSuggestion sg) {
    final k = sg.name.toLowerCase();
    setState(() {
      if (_picked.contains(k)) {
        final i = _rows.indexWhere((r) => r.name.text.trim().toLowerCase() == k);
        _rows.removeAt(i).dispose();
      } else {
        _rows.add(_Row(sg.name, sg.unit));
      }
    });
  }

  Future<void> _saveIngredients() async {
    final valid = _rows.where((r) => r.name.text.trim().isNotEmpty && !_existing.contains(r.name.text.trim().toLowerCase()));
    if (valid.isEmpty) {
      if (_ingredients.isNotEmpty) {
        setState(() => _step = 2);
      } else {
        BkToast.warning(context, 'Pilih atau tulis minimal satu bahan');
      }
      return;
    }
    final badPack = valid.where((r) => r.buy.isPack && r.buy.factor <= 1).firstOrNull;
    if (badPack != null) {
      BkToast.warning(context, 'Isi kemasan ${badPack.name.text.trim()} (dalam ${badPack.unit}) wajib diisi');
      return;
    }
    setState(() => _saving = true);
    var ok = 0;
    for (final r in valid.toList()) {
      try {
        await _repo.createIngredient(
          name: r.name.text.trim(),
          unit: r.unit,
          initialQty: (parseIdNum(r.stock.text) ?? 0) * r.buy.factor,
          costPrice: (((parseIdNum(r.cost.text) ?? 0) / r.buy.factor) * 100).round() / 100,
          purchaseUnit: r.buy.factor != 1 ? r.buy.label : '',
          purchaseFactor: r.buy.factor,
        );
        ok++;
      } catch (e) {
        if (mounted) BkToast.error(context, 'Gagal membuat ${r.name.text}', subtitle: '$e');
      }
    }
    if (!mounted) return;
    setState(() => _saving = false);
    if (ok > 0) {
      _changed = true;
      BkToast.success(context, '$ok bahan dibuat');
      for (final r in _rows) {
        r.dispose();
      }
      _rows.clear();
      await _load();
      if (mounted) setState(() => _step = 2);
    }
  }

  Future<void> _openRecipe(InventoryItem it) async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => RecipeEditorScreen(itemId: it.id, itemName: it.name)),
    );
    if (changed == true) {
      _changed = true;
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.of(context).pop(_changed);
      },
      child: TabletCentered(
        background: BK.bg,
        child: Scaffold(
          backgroundColor: BK.bg,
          appBar: AppBar(
            backgroundColor: BK.bg,
            surfaceTintColor: Colors.transparent,
            scrolledUnderElevation: 0,
            elevation: 0,
            title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Atur stok menu olahan', style: BKText.title),
              Text('3 langkah singkat', style: BKText.micro.copyWith(color: BK.ink3)),
            ]),
          ),
          body: _items == null
              ? const Padding(padding: EdgeInsets.all(16), child: BKInlineListSkeleton(rows: 5))
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
                  children: [
                    _progress(),
                    const SizedBox(height: 18),
                    if (_step == 1) ..._step1() else if (_step == 2) ..._step2() else ..._step3(),
                  ],
                ),
          bottomNavigationBar: _items == null || _step == 3
              ? null
              : SafeArea(
                  minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                  child: Row(children: [
                    if (_step == 2) ...[
                      TextButton(onPressed: () => setState(() => _step = 1), child: const Text('Kembali')),
                      const SizedBox(width: 8),
                    ] else
                      Expanded(
                        child: Text(
                          '${_ingredients.length} bahan tersimpan${_rows.isEmpty ? '' : ' · ${_rows.length} baru'}',
                          style: BKText.small.copyWith(color: BK.ink3),
                        ),
                      ),
                    if (_step == 2) const Spacer(),
                    FilledButton(
                      onPressed: _saving
                          ? null
                          : _step == 1
                              ? _saveIngredients
                              : (_menus.isEmpty ? null : () => setState(() => _step = 3)),
                      style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size(0, 48)),
                      child: _saving
                          ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                          : Text(_step == 1
                              ? (_rows.isEmpty ? 'Lanjut' : 'Simpan & lanjut')
                              : (_menus.isEmpty ? 'Atur minimal 1 resep' : 'Lanjut (${_menus.length} menu)')),
                    ),
                  ]),
                ),
        ),
      ),
    );
  }

  Widget _progress() {
    const labels = ['Bahan', 'Resep', 'Selesai'];
    return Row(children: [
      for (int i = 0; i < 3; i++) ...[
        if (i > 0) const SizedBox(width: 8),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            AnimatedContainer(
              duration: const Duration(milliseconds: 240),
              height: 6,
              decoration: BoxDecoration(
                color: i < _step ? BK.accent : BK.line,
                borderRadius: BorderRadius.circular(BK.r4),
              ),
            ),
            const SizedBox(height: 6),
            Text('${i + 1}. ${labels[i]}',
                style: BKText.small.copyWith(
                  fontWeight: FontWeight.w800,
                  color: i + 1 == _step ? BK.ink : BK.ink3,
                )),
          ]),
        ),
      ],
    ]);
  }

  List<Widget> _step1() {
    final sugg = ingredientSuggestions(context.read<AuthController>().businessCategory);
    final existing = _existing;
    final picked = _picked;
    return [
      Text('Bahan apa saja yang kamu beli?', style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
      const SizedBox(height: 4),
      Text('Ketuk saran di bawah. Wajib: nama & satuan pakai. Stok & harga boleh menyusul — isi sesuai satuan saat membeli (mis. per kg), sistem yang mengonversi.',
          style: BKText.bodyMdN.copyWith(color: BK.ink3)),
      const SizedBox(height: 14),
      Wrap(spacing: 6, runSpacing: 6, children: [
        for (final sg in sugg)
          Builder(builder: (_) {
            final has = existing.contains(sg.name.toLowerCase());
            final on = picked.contains(sg.name.toLowerCase());
            return ActionChip(
              onPressed: has ? null : () => _toggle(sg),
              avatar: Icon(has || on ? Icons.check_rounded : Icons.add_rounded,
                  size: 16, color: has ? BK.live : (on ? Colors.white : BK.accent)),
              label: Text(sg.name),
              labelStyle: BKText.small.copyWith(
                fontWeight: FontWeight.w800,
                color: has ? BK.live : (on ? Colors.white : BK.ink),
              ),
              backgroundColor: has ? BK.liveSoft : (on ? BK.accent : BK.card),
              disabledColor: BK.liveSoft,
              side: BorderSide(color: has ? BK.liveSoft : (on ? BK.accent : BK.line)),
              shape: const StadiumBorder(),
              visualDensity: VisualDensity.compact,
            );
          }),
      ]),
      const SizedBox(height: 14),
      for (final r in _rows) _rowCard(r),
      Align(
        alignment: Alignment.centerLeft,
        child: OutlinedButton.icon(
          onPressed: () => setState(() => _rows.add(_Row('', 'g'))),
          icon: const Icon(Icons.add_rounded, size: 18),
          label: const Text('Bahan lain'),
          style: OutlinedButton.styleFrom(foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
        ),
      ),
      if (_rows.any((r) => r.name.text.trim().isNotEmpty && !((double.tryParse(r.stock.text.replaceAll(',', '.')) ?? 0) > 0))) ...[
        const SizedBox(height: 10),
        Text(
          'Bahan dgn stok 0: kasir tetap bisa jual, tapi stok jadi minus & "Perlu dibeli" tak akurat. Bisa diisi nanti.',
          style: BKText.micro.copyWith(color: BK.pend, fontWeight: FontWeight.w700),
        ),
      ],
    ];
  }

  Widget _rowCard(_Row r) {
    InputDecoration dec(String hint, {String? prefix, String? suffix}) => InputDecoration(
          isDense: true,
          hintText: hint,
          hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
          prefixText: prefix == null ? null : '$prefix ',
          prefixStyle: BKText.small.copyWith(color: BK.ink3),
          suffixText: suffix,
          suffixStyle: BKText.small.copyWith(color: BK.ink3),
          filled: true,
          fillColor: BK.bg,
          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
          enabledBorder:
              OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
        );
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      child: Column(children: [
        Row(children: [
          Expanded(
            child: TextField(
              controller: r.name,
              onChanged: (_) => setState(() {}),
              style: BKText.bodyStrong,
              decoration: dec('Nama bahan *'),
            ),
          ),
          IconButton(
            onPressed: () => setState(() {
              _rows.remove(r);
              r.dispose();
            }),
            icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
            visualDensity: VisualDensity.compact,
          ),
        ]),
        const SizedBox(height: 10),
        Align(alignment: Alignment.centerLeft, child: bkFieldLabel('Dipakai di resep dalam', required: true)),
        Row(children: [
          for (final u in const [('g', 'gram · berat'), ('ml', 'ml · cairan'), ('pcs', 'pcs · hitungan')]) ...[
            Expanded(
              child: GestureDetector(
                onTap: () => setState(() {
                  r.unit = u.$1;
                  r.buy = purchaseUnits(u.$1).first;
                }),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 150),
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  decoration: BoxDecoration(
                    color: r.unit == u.$1 ? BK.accent : BK.bg,
                    borderRadius: BorderRadius.circular(BK.r8),
                    border: Border.all(color: r.unit == u.$1 ? BK.accent : BK.line),
                  ),
                  child: Text(u.$2,
                      textAlign: TextAlign.center,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.small.copyWith(
                          fontWeight: FontWeight.w800, color: r.unit == u.$1 ? Colors.white : BK.ink)),
                ),
              ),
            ),
            if (u.$1 != 'pcs') const SizedBox(width: 6),
          ],
        ]),
        const SizedBox(height: 4),
        Align(
          alignment: Alignment.centerLeft,
          child: Text('Satuan terkecil yang dipotong tiap porsi terjual.',
              style: BKText.micro.copyWith(color: BK.ink3)),
        ),
        const SizedBox(height: 12),
        Align(alignment: Alignment.centerLeft, child: bkFieldLabel('Biasanya beli per')),
        Align(
          alignment: Alignment.centerLeft,
          child: BuyUnitPicker(
            key: ValueKey('buy-${r.unit}'),
            base: r.unit,
            value: r.buy,
            onChanged: (b) => setState(() => r.buy = b),
          ),
        ),
        const SizedBox(height: 12),
        _stockCostFields(r.stock, r.cost, r.unit, r.buy, dec),
      ]),
    );
  }

  /// Kolom stok + harga dlm SATUAN BELI, satuan selalu tampil (suffixIcon,
  /// bukan suffixText yg baru muncul saat fokus) + keterangan konversi.
  Widget _stockCostFields(TextEditingController stock, TextEditingController cost, String base, BuyUnit buy,
      InputDecoration Function(String, {String? prefix, String? suffix}) dec) {
    Widget unitTag(String t) => Padding(
          padding: const EdgeInsets.only(right: 10),
          child: Text(t, style: BKText.small.copyWith(color: BK.ink3, fontWeight: FontWeight.w700)),
        );
    const tagBox = BoxConstraints(minWidth: 0, minHeight: 0);
    final sN = parseIdNum(stock.text) ?? 0;
    final cN = parseIdNum(cost.text) ?? 0;
    final same = buy.factor == 1;
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          bkFieldLabel('Stok sekarang'),
          TextField(
            controller: stock,
            onChanged: (_) => setState(() {}),
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
            style: BKText.bodyN.copyWith(color: BK.ink),
            decoration: dec('0').copyWith(suffixIcon: unitTag(buy.label), suffixIconConstraints: tagBox),
          ),
          if (!same && sN > 0)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text('= ${fmtNum(sN * buy.factor)} $base',
                  style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
            ),
        ]),
      ),
      const SizedBox(width: 8),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          bkFieldLabel('Harga beli'),
          TextField(
            controller: cost,
            onChanged: (_) => setState(() {}),
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
            style: BKText.bodyN.copyWith(color: BK.ink),
            decoration: dec('0').copyWith(
              prefixIcon: Padding(
                padding: const EdgeInsets.only(left: 10, right: 4),
                child: Text('Rp', style: BKText.small.copyWith(color: BK.ink3)),
              ),
              prefixIconConstraints: tagBox,
              suffixIcon: unitTag('/${buy.label}'),
              suffixIconConstraints: tagBox,
            ),
          ),
          if (cN > 0)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text('= Rp${fmtNum(cN / buy.factor)} / $base',
                  style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
            ),
        ]),
      ),
    ]);
  }

  List<Widget> _step2() {
    final recipeIds = _menus.map((m) => m.itemId).toSet();
    final q = _search.text.trim().toLowerCase();
    final ingNames = _ingredients.map((e) => e.name).toList();
    final scored = (_items ?? const <InventoryItem>[])
        .where((e) => e.kind != 'ingredient' && !(e.trackStock && !recipeIds.contains(e.id)))
        .where((e) => q.isEmpty || e.name.toLowerCase().contains(q) || e.category.toLowerCase().contains(q))
        .map((e) => (it: e, match: matchedIngredients(e.name, ingNames)))
        .toList()
      ..sort((a, b) => b.match.length.compareTo(a.match.length));
    final sellable = scored.map((e) => e.it).toList();
    final matchOf = {for (final e in scored) e.it.id: e.match};
    return [
      Text('Pasang resep ke menu', style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
      const SizedBox(height: 4),
      Text('Menu yang cocok dengan bahanmu tampil paling atas. Cukup 1–2 dulu, sisanya bisa nanti.',
          style: BKText.bodyMdN.copyWith(color: BK.ink3)),
      const SizedBox(height: 12),
      TextField(
        controller: _search,
        onChanged: (_) => setState(() {}),
        style: BKText.bodyN.copyWith(color: BK.ink),
        decoration: bkInputDecoration('Cari menu atau kategori…').copyWith(
          prefixIcon: const Icon(Icons.search_rounded, size: 20, color: BK.ink3),
        ),
      ),
      const SizedBox(height: 12),
      if (sellable.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 30),
          child: Text(q.isNotEmpty ? 'Tidak ada menu yang cocok.' : 'Belum ada menu. Tambahkan menu dulu.',
              textAlign: TextAlign.center, style: BKText.bodyMdN.copyWith(color: BK.ink3)),
        )
      else
        Container(
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: BK.line),
          ),
          child: Column(children: [
            for (int i = 0; i < sellable.length; i++) ...[
              if (i > 0) const Divider(height: 1, color: BK.line),
              Builder(builder: (_) {
                final it = sellable[i];
                final m = _menus.where((x) => x.itemId == it.id).firstOrNull;
                return InkWell(
                  onTap: () => _openRecipe(it),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    child: Row(children: [
                      Icon(m != null ? Icons.check_circle_rounded : Icons.receipt_long_outlined,
                          size: 20, color: m != null ? BK.live : BK.ink3),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
                          Text(
                            m != null
                                ? '${m.portions < 0 ? '—' : 'Cukup ${m.portions.toStringAsFixed(0)} porsi'}${m.hppPerPortion > 0 ? ' · Modal Rp${rupiah(m.hppPerPortion)}' : ''}'
                                : [
                                    if (it.category.isNotEmpty) it.category,
                                    if (matchOf[it.id]!.isNotEmpty) 'Cocok: ${matchOf[it.id]!.join(', ')}',
                                  ].join(' · '),
                            style: BKText.micro.copyWith(color: BK.ink3),
                          ),
                        ]),
                      ),
                      Text(m != null ? 'Ubah' : 'Atur resep',
                          style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
                      const Icon(Icons.chevron_right_rounded, size: 18, color: BK.ink3),
                    ]),
                  ),
                );
              }),
            ],
          ]),
        ),
    ];
  }

  List<Widget> _step3() {
    return [
      Container(
        padding: const EdgeInsets.fromLTRB(20, 28, 20, 24),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.line),
        ),
        child: Column(children: [
          const Icon(Icons.celebration_rounded, size: 44, color: BK.accent),
          const SizedBox(height: 10),
          Text('Stok siap dipakai', style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
          const SizedBox(height: 6),
          Text(
            '${_ingredients.length} bahan dan ${_menus.length} menu terhubung. Tiap menu terjual di kasir, '
            'stok bahan berkurang otomatis. Bahan yang menipis muncul di "Perlu dibeli".',
            textAlign: TextAlign.center,
            style: BKText.bodyMdN.copyWith(color: BK.ink2, height: 1.4),
          ),
          const SizedBox(height: 18),
          if (_ingredients.any((e) => e.stockQty <= 0)) ...[
            _zeroStockPanel(),
            const SizedBox(height: 18),
          ],
          Row(children: [
            Expanded(
              child: OutlinedButton(
                onPressed: () => setState(() => _step = 2),
                style: OutlinedButton.styleFrom(
                    foregroundColor: BK.ink, side: const BorderSide(color: BK.line), minimumSize: const Size.fromHeight(46)),
                child: const Text('Atur menu lain'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: FilledButton(
                onPressed: () => Navigator.of(context).pop(true),
                style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(46)),
                child: const Text('Ke halaman Stok'),
              ),
            ),
          ]),
        ]),
      ),
    ];
  }

  /// Isi cepat bahan stok 0 — tanpa ini stok bahan jadi minus saat dijual
  /// & HPP 0. Restock dgn unit_cost juga mengisi harga beli (HPP).
  Widget _zeroStockPanel() {
    final zero = _ingredients.where((e) => e.stockQty <= 0).toList();
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.pendSoft,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.pend.withValues(alpha: 0.4)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const Icon(Icons.warning_amber_rounded, size: 18, color: BK.pend),
          const SizedBox(width: 6),
          Expanded(
            child: Text('${zero.length} bahan masih stok 0',
                style: BKText.bodyStrong.copyWith(color: BK.ink)),
          ),
        ]),
        const SizedBox(height: 4),
        Text('Kasir tetap bisa jual, tapi stoknya jadi minus & modal per porsi belum terhitung. Isi sekarang atau nanti lewat + Stok.',
            style: BKText.micro.copyWith(color: BK.ink2)),
        const SizedBox(height: 10),
        for (final it in zero) _fillRow(it),
      ]),
    );
  }

  Widget _fillRow(InventoryItem it) {
    final f = _fills.putIfAbsent(
        it.id,
        () => _Fill(it.purchaseUnit.isNotEmpty
            ? savedBuyUnit(it.unit, it.purchaseUnit, it.purchaseFactor)
            : purchaseUnits(it.unit).first));
    InputDecoration dec(String hint, {String? prefix, String? suffix}) =>
        bkInputDecoration(hint, prefix: prefix, suffix: suffix);
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(it.name, style: BKText.bodyStrong),
        const SizedBox(height: 8),
        BuyUnitPicker(base: it.unit, value: f.buy, onChanged: (b) => setState(() => f.buy = b)),
        const SizedBox(height: 10),
        _stockCostFields(f.stock, f.cost, it.unit, f.buy, dec),
        const SizedBox(height: 10),
        Align(
          alignment: Alignment.centerRight,
          child: FilledButton(
            onPressed: _filling != null ? null : () => _saveFill(it, f),
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            child: _filling == it.id
                ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : const Text('Simpan stok'),
          ),
        ),
      ]),
    );
  }

  Future<void> _saveFill(InventoryItem it, _Fill f) async {
    final qty = parseIdNum(f.stock.text) ?? 0;
    final cost = parseIdNum(f.cost.text) ?? 0;
    if (qty <= 0) {
      BkToast.warning(context, 'Isi stok ${it.name} dulu');
      return;
    }
    if (f.buy.isPack && f.buy.factor <= 1) {
      BkToast.warning(context, 'Isi kemasan (dalam ${it.unit}) wajib diisi');
      return;
    }
    setState(() => _filling = it.id);
    try {
      await _repo.adjust(
        itemId: it.id,
        delta: qty * f.buy.factor,
        reason: 'restock',
        unitCost: cost > 0 ? ((cost / f.buy.factor) * 100).round() / 100 : 0,
        note: 'Stok awal (setup)',
        purchaseUnit: f.buy.label,
        purchaseFactor: f.buy.factor,
      );
      _changed = true;
      _fills.remove(it.id)?.dispose();
      if (mounted) BkToast.success(context, 'Stok ${it.name} tersimpan');
      await _load();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan stok', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _filling = null);
    }
  }
}

class _Fill {
  BuyUnit buy;
  final stock = TextEditingController();
  final cost = TextEditingController();
  _Fill(this.buy);
  void dispose() {
    stock.dispose();
    cost.dispose();
  }
}
