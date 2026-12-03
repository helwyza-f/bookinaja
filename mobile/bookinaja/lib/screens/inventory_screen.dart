import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/api_client.dart';
import '../models/inventory.dart';
import '../models/permissions.dart';
import '../repositories/inventory_repository.dart';
import '../state/auth_controller.dart';
import '../state/inventory_controller.dart';
import '../theme.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/bk_sheet_frame.dart';
import '../ui/mascot.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../ui/center_dialog.dart';
import '../ui/skeletons.dart';
import '../utils/stock_units.dart';
import '../utils/money_input.dart';
import '../widgets/feature_gate_wall.dart';
import '../widgets/ingredient_create_form.dart';
import 'inventory_settings_screen.dart';
import 'recipe_editor_screen.dart';
import 'track_items_screen.dart';
import '../utils/catalog_labels.dart';

/// Hub Inventory (stok) tenant: setelan modul, daftar item terlacak + stok,
/// terima stok (restock), kartu stok, dan stock opname. Gated backend
/// (inventory.read/adjust/opname) + opt-in per tenant.
class InventoryScreen extends StatefulWidget {
  const InventoryScreen({super.key});

  @override
  State<InventoryScreen> createState() => _InventoryScreenState();
}

class _InventoryScreenState extends State<InventoryScreen> {
  InventoryRepository get _repo => context.read<InventoryRepository>();
  bool get _canAdjust =>
      context.read<AuthController>().can(Perm.inventoryAdjust);
  bool get _canOpname =>
      context.read<AuthController>().can(Perm.inventoryOpname);
  List<InventoryItem> _items = const []; // menu dilacak (stok satuan)
  String _q = ''; // pencarian daftar (paritas web, tampil bila > 3 item)

  List<InventoryItem> _match(List<InventoryItem> l) {
    final t = _q.trim().toLowerCase();
    return t.isEmpty ? l : l.where((e) => e.name.toLowerCase().contains(t)).toList();
  }

  Widget _searchBox(String hint) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextField(
          onChanged: (v) => setState(() => _q = v),
          decoration: bkInputDecoration(hint).copyWith(prefixIcon: const Icon(Icons.search_rounded, size: 20, color: BK.ink3)),
        ),
      );
  List<InventoryItem> _ingredients = const []; // bahan baku
  // Tab tampil mengikuti isi (PRD onboarding Stok): Produk | Bahan baku | Menu.
  // Tab yang kosong disembunyikan; toko barang jadi cukup melihat "Produk".
  String _tab = '';
  bool _hideNext = false; // kartu Siapkan stok disembunyikan (tersimpan per tenant)
  List<InventoryItem> _untracked = const []; // belum dilacak
  List<RecipeMenu> _recipeMenus = const []; // menu berbasis resep
  bool _loading = true;
  String? _error;
  bool _paywall = false; // plan tak mendukung (403)

  @override
  void initState() {
    super.initState();
    _load();
    _loadHidden();
  }

  String get _hideKey => 'inv_setup_hidden_${context.read<AuthController>().workspace?.slug ?? ''}';

  Future<void> _loadHidden() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    if (prefs.getBool(_hideKey) == true) setState(() => _hideNext = true);
  }

  Future<void> _hideSetup() async {
    setState(() => _hideNext = true);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_hideKey, true);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _paywall = false;
    });
    try {
      final all = await _repo.items();
      final menus = await _repo.recipeMenus();
      if (!mounted) return;
      setState(() {
        _items = all.where((e) => e.trackStock && e.kind != 'ingredient').toList();
        _ingredients = all.where((e) => e.kind == 'ingredient').toList()
          ..sort((a, b) {
            int r(String st) => st == 'out' ? 0 : st == 'low' ? 1 : 2;
            final c = r(a.status) - r(b.status);
            return c != 0 ? c : a.name.toLowerCase().compareTo(b.name.toLowerCase());
          });
        // Kandidat lacak = menu jual yang belum dilacak & belum ber-resep
        // (bahan baku selalu dilacak; menu resep punya bagiannya sendiri).
        final recipeIds = menus.map((m) => m.itemId).toSet();
        _untracked = all
            .where((e) => !e.trackStock && e.kind != 'ingredient' && !recipeIds.contains(e.id))
            .toList();
        _recipeMenus = menus;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        if (e.statusCode == 403) {
          _paywall = true;
        } else {
          _error = e.message;
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottomPad = MediaQuery.of(context).padding.bottom + 24;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          titleSpacing: 16,
          // "Stok" (= judul web) — "Stok & Inventory" ukuran h2 terpotong oleh
          // ikon pengaturan + tombol "Hitung stok" di HP.
          title: Text(
            'Stok',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: BKText.title,
          ),
          actions: [
            if (context.read<AuthController>().can(Perm.settingsContent))
              IconButton(
                tooltip: 'Pengaturan stok',
                icon: const Icon(Icons.settings_outlined, color: BK.ink2),
                onPressed: () async {
                  await Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const InventorySettingsScreen(),
                    ),
                  );
                  if (!context.mounted) return;
                  if (!context.read<InventoryController>().enabled) {
                    Navigator.of(context).maybePop();
                  } else {
                    _load();
                  }
                },
              ),
            if (!_paywall && _error == null && !_loading && _canAdjust && !_isEmpty)
              IconButton(
                tooltip: 'Tambah bahan',
                icon: const Icon(Icons.add_rounded, color: BK.ink2),
                onPressed: _addIngredient,
              ),
            if (!_paywall && _error == null && !_loading && _canOpname && !_isEmpty)
              TextButton.icon(
                onPressed: _openOpname,
                icon: const Icon(
                  Icons.fact_check_outlined,
                  size: 18,
                  color: BK.accent,
                ),
                label: Text(
                  'Hitung stok',
                  style: BKText.bodyStrong.copyWith(color: BK.accent),
                ),
              ),
          ],
        ),
        body: RefreshIndicator(
          color: BK.accent,
          onRefresh: _load,
          child: _loading
              ? const Padding(
                  padding: EdgeInsets.fromLTRB(16, 16, 16, 0),
                  child: BKInlineListSkeleton(rows: 5),
                )
              : _paywall
              ? _paywallView()
              : _error != null
              ? _errorView()
              : ListView(
                  padding: EdgeInsets.fromLTRB(16, 8, 16, bottomPad),
                  children: _listBody(),
                ),
        ),
      ),
    );
  }

  Widget _paywallView() => const FeatureGateWall(
    title: 'Kelola stok & inventory',
    description:
        'Lacak stok, terima barang, dan stock opname. Aktif mulai paket Pro.',
    planLabel: 'Pro',
  );

  Widget _errorView() => ListView(
    padding: const EdgeInsets.all(24),
    children: [
      const SizedBox(height: 80),
      const Icon(Icons.cloud_off_rounded, size: 40, color: BK.ink3),
      const SizedBox(height: 12),
      Text('Gagal memuat', textAlign: TextAlign.center, style: BKText.title),
      const SizedBox(height: 6),
      Text('$_error', textAlign: TextAlign.center, style: BKText.hintN),
      const SizedBox(height: 16),
      Center(
        child: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent),
          onPressed: _load,
          child: const Text('Coba lagi'),
        ),
      ),
    ],
  );

  // Alur "bahan dulu" (paritas web): checklist → segmen Bahan baku | Menu.
  bool get _isEmpty => _ingredients.isEmpty && _items.isEmpty && _recipeMenus.isEmpty;

  List<Widget> _listBody() {
    // Pertama kali: satu pertanyaan saja (paritas web FirstRunChoice).
    if (_isEmpty) return [_emptyStart()];
    final tabs = _tabs;
    final cur = _curTab;
    return [
      if (_setupDone) _stockHero() else _setupCard(),
      const SizedBox(height: 14),
      ..._attention(),
      if (tabs.length > 1) ...[_segSwitch(tabs, cur), const SizedBox(height: 14)],
      ...switch (cur) {
        'produk' => _menuBody(produk: true),
        'bahan' => _bahanBody(),
        _ => _menuBody(produk: false),
      },
    ];
  }

  /// Hero ringkasan stok — PARITAS StockHero web (inventory/page.tsx).
  /// Nilai stok = Σ max(qty,0) × harga beli; Habis tak termasuk "Belum diisi".
  Widget _stockHero() {
    final all = [..._items, ..._ingredients];
    bool fresh(InventoryItem it) => !it.hasMovements && it.stockQty == 0;
    final value = all.fold<double>(0, (s, it) => s + (it.stockQty > 0 ? it.stockQty : 0) * it.costPrice);
    final freshN = all.where(fresh).length;
    final low = all.where((it) => it.isLow).length;
    final out = all.where((it) => it.isOut && !fresh(it)).length;
    final noCost = all.where((it) => it.costPrice <= 0).length;
    Widget stat(String label, int n, Color? tone) => Expanded(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Column(children: [
              Text('$n', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900, color: tone ?? Colors.white)),
              const SizedBox(height: 2),
              Text(label, style: BKText.micro.copyWith(color: Colors.white70, fontWeight: FontWeight.w600)),
            ]),
          ),
        );
    Widget sep() => Container(width: 1, height: 34, color: Colors.white24);
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: BK.heroGradient),
        borderRadius: BorderRadius.circular(BK.r20),
        boxShadow: const [BoxShadow(color: BK.shadowHero, blurRadius: 24, offset: Offset(0, 10))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('NILAI STOK',
            style: BKText.micro.copyWith(color: Colors.white70, letterSpacing: 1.4, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text('Rp${rupiah(value.round())}',
              style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, color: Colors.white, height: 1.1)),
        ),
        const SizedBox(height: 2),
        Text('${all.length} item dilacak${noCost > 0 ? ' · $noCost belum ada harga beli' : ''}',
            style: BKText.captionN.copyWith(color: Colors.white70)),
        const SizedBox(height: 14),
        Container(
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: 0.10),
            borderRadius: BorderRadius.circular(BK.r10),
            border: Border.all(color: Colors.white24),
          ),
          child: Row(children: [
            stat('Menipis', low, low > 0 ? const Color(0xFFFCD34D) : null), // design-ok: amber-300 = web
            sep(),
            stat('Habis', out, out > 0 ? const Color(0xFFFDA4AF) : null), // design-ok: rose-300 = web
            sep(),
            stat('Belum diisi', freshN, null),
          ]),
        ),
      ]),
    );
  }

  List<(String, String)> get _tabs => [
        if (_items.isNotEmpty) ('produk', 'Produk'),
        if (_ingredients.isNotEmpty) ('bahan', 'Bahan baku'),
        if (_ingredients.isNotEmpty || _recipeMenus.isNotEmpty) ('menu', 'Menu'),
      ];

  String get _curTab {
    final t = _tabs;
    if (t.isEmpty) return '';
    return t.any((e) => e.$1 == _tab) ? _tab : t.first.$1;
  }

  bool get _isFnb => isFnbCategory(context.read<AuthController>().businessCategory);

  // Layar kosong: dua jalur setara, urutan mengikuti kategori usaha.
  Widget _emptyStart() {
    Widget option(IconData icon, String title, String body, String cta, VoidCallback onTap, {bool primary = false}) =>
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: primary ? BK.accentSoft : BK.card,
            borderRadius: BorderRadius.circular(BK.r16),
            border: Border.all(color: primary ? BK.accent.withValues(alpha: 0.35) : BK.line),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Icon(icon, color: BK.accent, size: 22),
              const SizedBox(width: 10),
              Expanded(child: Text(title, style: BKText.bodyStrong)),
            ]),
            const SizedBox(height: 4),
            Text(body, style: BKText.hintN.copyWith(height: 1.4)),
            const SizedBox(height: 10),
            SizedBox(
              width: double.infinity,
              child: primary
                  ? FilledButton.icon(
                      style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(44)),
                      onPressed: onTap,
                      icon: const Icon(Icons.add_rounded, size: 18),
                      label: Text(cta),
                    )
                  : OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: BK.accent,
                        side: const BorderSide(color: BK.line),
                        minimumSize: const Size.fromHeight(44),
                      ),
                      onPressed: onTap,
                      icon: const Icon(Icons.add_rounded, size: 18),
                      label: Text(cta),
                    ),
            ),
          ]),
        );
    final produk = option(
      Icons.inventory_2_outlined,
      'Produk yang dijual langsung',
      _untracked.isEmpty
          ? 'Belum ada produk di katalog. Tambahkan produk dulu, lalu lacak stoknya di sini.'
          : 'Air mineral, snack, kue titipan, sabun, sparepart. Stok dihitung per unit.',
      'Pilih produk',
      _openTrackPicker,
      primary: !_isFnb,
    );
    final bahan = option(
      Icons.blender_outlined,
      'Bahan yang diolah jadi menu',
      'Biji kopi, susu, tepung, daging. Stok bahan terpotong sesuai resep tiap menu terjual.',
      'Tambah bahan',
      _addIngredient,
      primary: _isFnb,
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 16, 4, 0),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const Center(child: Mascot(pose: MascotPose.inventoryEmpty, size: 110)),
        const SizedBox(height: 12),
        Text('Stok kamu masih kosong',
            textAlign: TextAlign.center, style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
        const SizedBox(height: 6),
        Text('Lacak barang yang kamu jual atau bahan yang kamu olah. Stoknya berkurang otomatis tiap transaksi di kasir.',
            textAlign: TextAlign.center, style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4)),
        const SizedBox(height: 18),
        if (!_canAdjust)
          Text('Minta owner atau manajer menambahkan produk atau bahan untuk dilacak.',
              textAlign: TextAlign.center, style: BKText.hintN)
        else if (_isFnb) ...[
          bahan,
          const SizedBox(height: 10),
          produk,
        ] else ...[
          produk,
          const SizedBox(height: 12),
          Center(
            child: TextButton(
              onPressed: _addIngredient,
              child: Text('Mengolah bahan sendiri? Tambah bahan',
                  style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
            ),
          ),
        ],
      ]),
    );
  }

  // ── A. Setup belum selesai → satu kartu checklist (ganti hero Rp0 + banner).
  int get _filledN => _ingredients.where((e) => !_fresh(e)).length;
  int get _menuTotal => _recipeMenus.length + _untracked.length;
  bool get _setupDone =>
      // Lacak sebagian saja itu sah: resep tak wajib di semua menu (≥1 cukup),
      // bahan dihitung dari yg dibuat; bisa juga disembunyikan permanen.
      !_canAdjust ||
      _hideNext ||
      ((_ingredients.isEmpty || _filledN == _ingredients.length) && (_menuTotal == 0 || _recipeMenus.isNotEmpty));

  Widget _setupCard() {
    Widget row(int no, String title, int done, int total, VoidCallback onTap, {bool? okOverride, String? right}) {
      final ok = okOverride ?? (total > 0 && done >= total);
      return InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(BK.r10),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Row(children: [
            Container(
              width: 24,
              height: 24,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: ok ? BK.accent : BK.card2,
                shape: BoxShape.circle,
              ),
              child: ok
                  ? const Icon(Icons.check_rounded, size: 15, color: Colors.white)
                  : Text('$no', style: BKText.micro.copyWith(fontWeight: FontWeight.w800, color: BK.ink2)),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyStrong.copyWith(color: ok ? BK.ink3 : BK.ink)),
                const SizedBox(height: 6),
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(
                    value: ok ? 1 : (total == 0 ? 0 : done / total),
                    minHeight: 4,
                    backgroundColor: BK.card2,
                    color: BK.accent,
                  ),
                ),
              ]),
            ),
            const SizedBox(width: 12),
            Text(right ?? '$done/$total', style: BKText.small.copyWith(color: BK.ink3, fontWeight: FontWeight.w700)),
            const Icon(Icons.chevron_right_rounded, color: BK.ink3),
          ]),
        ),
      );
    }

    return BKCard(
      padding: const EdgeInsets.fromLTRB(14, 12, 10, 6),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text('Siapkan stok', style: BKText.title)),
          // Lacak sebagian saja / pakai tanpa checklist → sembunyikan permanen.
          TextButton(
              onPressed: _hideSetup,
              style: TextButton.styleFrom(foregroundColor: BK.ink3, visualDensity: VisualDensity.compact),
              child: const Text('Sembunyikan'),
            ),
        ]),
        Text('Lacak bahan & menu pilihanmu saja — tak harus semua.', style: BKText.captionN.copyWith(color: BK.ink3)),
        const SizedBox(height: 4),
        if (_ingredients.isNotEmpty) row(1, 'Isi stok awal', _filledN, _ingredients.length, _openReceive),
        if (_menuTotal > 0)
          row(2, 'Pasang resep', _recipeMenus.length, _menuTotal, () => _openTrackPicker(recipeMode: true),
              okOverride: _recipeMenus.isNotEmpty,
              right: _recipeMenus.isEmpty ? 'belum ada' : '${_recipeMenus.length} menu'),
      ]),
    );
  }

  Future<void> _openReceive() async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => _ReceiveScreen(items: _ingredients, repo: _repo)),
    );
    if (changed == true && mounted) _load();
  }

  // ── C. Habis (merah) terpisah dari Menipis (amber); yg belum diisi diabaikan.
  List<Widget> _attention() {
    final freshNames = {for (final e in _ingredients.where(_fresh)) e.name};
    final stocked = [..._ingredients, ..._items].where((e) => !_fresh(e));
    final outItems = stocked.where((e) => e.isOut).toList();
    final lowItems = stocked.where((e) => e.isLow).toList();
    final menus = _recipeMenus.where((m) => m.portions >= 0 && !freshNames.contains(m.bottleneckName));
    final outMenus = menus.where((m) => m.portions == 0).toList();
    final lowMenus = menus.where((m) => m.portions > 0 && m.portions <= 5).toList();
    if (outItems.isEmpty && lowItems.isEmpty && outMenus.isEmpty && lowMenus.isEmpty) return const [];

    Widget card(String title, Color tone, List<String> labels, String tab) => GestureDetector(
          onTap: () => setState(() => _tab = tab),
          child: Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.r14),
              border: Border.all(color: BK.line),
            ),
            child: Row(children: [
              Container(width: 8, height: 8, decoration: BoxDecoration(color: tone, shape: BoxShape.circle)),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: BKText.bodyStrong),
                  const SizedBox(height: 2),
                  Text(
                    labels.take(4).join(' · ') + (labels.length > 4 ? ' +${labels.length - 4}' : ''),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.captionN.copyWith(color: BK.ink3),
                  ),
                ]),
              ),
              const Icon(Icons.chevron_right_rounded, color: BK.ink3),
            ]),
          ),
        );
    String tabOf(List<InventoryItem> xs) =>
        xs.isNotEmpty && xs.first.kind != 'ingredient' ? 'produk' : (xs.isEmpty ? 'menu' : 'bahan');
    final out = [...outItems.map((e) => e.name), ...outMenus.map((m) => m.name)];
    final low = [
      ...lowItems.map((e) => '${e.name} ${e.qtyLabel}'),
      ...lowMenus.map((m) => '${m.name} ${m.portions.toStringAsFixed(0)} porsi'),
    ];
    return [
      if (out.isNotEmpty) card('Habis (${out.length})', BK.crit, out, tabOf(outItems)),
      if (low.isNotEmpty) card('Menipis (${low.length})', BK.pend, low, tabOf(lowItems)),
      const SizedBox(height: 4),
    ];
  }

  // Segmen dgn pil yang menggeser — jumlah tab mengikuti isi (2–3).
  Widget _segSwitch(List<(String, String)> tabs, String cur) {
    final alertBahan = _ingredients.any((e) => e.status == 'low' || e.status == 'out');
    final n = tabs.length;
    final idx = tabs.indexWhere((t) => t.$1 == cur).clamp(0, n - 1);
    Widget label((String, String) t) => Expanded(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => setState(() => _tab = t.$1),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 10),
              child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                AnimatedDefaultTextStyle(
                  duration: const Duration(milliseconds: 200),
                  style: BKText.bodyStrong.copyWith(color: cur == t.$1 ? BK.ink : BK.ink3),
                  child: Text(t.$2),
                ),
                if (t.$1 == 'bahan' && alertBahan) ...[
                  const SizedBox(width: 6),
                  Container(width: 7, height: 7, decoration: const BoxDecoration(color: BK.pend, shape: BoxShape.circle)),
                ],
              ]),
            ),
          ),
        );
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
      child: Stack(children: [
        Positioned.fill(
          child: AnimatedAlign(
            duration: const Duration(milliseconds: 240),
            curve: Curves.easeOutCubic,
            alignment: Alignment(n == 1 ? 0 : -1 + 2 * idx / (n - 1), 0),
            child: FractionallySizedBox(
              widthFactor: 1 / n,
              heightFactor: 1,
              child: Container(
                decoration: BoxDecoration(
                  color: BK.card,
                  borderRadius: BorderRadius.circular(BK.r8),
                  boxShadow: BK.elev1,
                ),
              ),
            ),
          ),
        ),
        Row(children: [for (final t in tabs) label(t)]),
      ]),
    );
  }

  Widget _noMatch() => Padding(
        padding: const EdgeInsets.symmetric(vertical: 24),
        child: Center(child: Text('Tidak ada item yang cocok.', style: BKText.captionN)),
      );

  List<Widget> _bahanBody() {
    return [
      if (_canAdjust)
        FilledButton.icon(
          style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(46)),
          onPressed: _ingredients.isEmpty ? _addIngredient : _openReceive,
          icon: Icon(_ingredients.isEmpty ? Icons.add_rounded : Icons.move_to_inbox_outlined, size: 18),
          label: Text(_ingredients.isEmpty ? 'Tambah bahan' : 'Terima barang'),
        ),
      const SizedBox(height: 14),
      if (_ingredients.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 28),
          child: Column(children: [
            const Mascot(pose: MascotPose.inventoryEmpty, size: 110),
            const SizedBox(height: 10),
            Text('Belum ada bahan baku', style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
            const SizedBox(height: 6),
            Text(
              'Bahan baku = barang yang kamu beli untuk diolah (biji kopi, susu, cup). Tambahkan dulu, lalu pakai di resep menu.',
              textAlign: TextAlign.center,
              style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4),
            ),
          ]),
        )
      else ...[
        if (_ingredients.length > 3) _searchBox('Cari bahan…'),
        Row(children: [
          Expanded(
            child: Text('BAHAN BAKU',
                style: BKText.hintN.copyWith(fontWeight: FontWeight.w800, letterSpacing: 1)),
          ),
          Text('${_match(_ingredients).length}', style: BKText.hintN.copyWith(fontWeight: FontWeight.w800)),
        ]),
        const SizedBox(height: 8),
        if (_match(_ingredients).isEmpty)
          _noMatch()
        else
          BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
            child: Column(children: [
              for (final (i, it) in _match(_ingredients).indexed) ...[
                if (i > 0) const Divider(height: 1, color: BK.line),
                _itemRow(it),
              ],
            ]),
          ),
      ],
    ];
  }

  // Tambah bahan: satu sheet berisi form yang sama dgn web (tanpa tumpukan).
  Future<void> _addIngredient() async {
    setState(() => _tab = 'bahan');
    final created = await showAdaptiveSheet<InventoryItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => BkSheetFrame(
        title: 'Tambah bahan baku',
        child: IngredientCreateForm(
          onCreated: (it) => Navigator.of(ctx).pop(it),
          onCancel: () => Navigator.of(ctx).pop(),
        ),
      ),
    );
    if (created != null && mounted) _load();
  }

  /// [produk]=true → tab Produk (barang jadi dilacak per unit);
  /// false → tab Menu (menu berbasis resep).
  List<Widget> _menuBody({required bool produk}) {
    if (produk && _items.isEmpty) return [_emptyState()];
    if (!produk && _recipeMenus.isEmpty) return [_recipeEmpty()];
    return [
      if (produk && _items.isNotEmpty) ...[
        if (_items.length > 3) _searchBox('Cari item dilacak…'),
        Row(
          children: [
            Expanded(
              child: Text(
                'PRODUK DILACAK',
                style: BKText.hintN.copyWith(
                  fontWeight: FontWeight.w800,
                  letterSpacing: 1,
                ),
              ),
            ),
            Text(
              '${_match(_items).length}',
              style: BKText.hintN.copyWith(fontWeight: FontWeight.w800),
            ),
          ],
        ),
        const SizedBox(height: 8),
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
          child: Column(
            children: [
              if (_match(_items).isEmpty) _noMatch(),
              for (final (i, it) in _match(_items).indexed) ...[
                if (i > 0) const Divider(height: 1, color: BK.line),
                _itemRow(it),
              ],
            ],
          ),
        ),
      ],
      if (!produk && _recipeMenus.isNotEmpty) ...[
        Row(
          children: [
            Expanded(
              child: Text(
                'MENU BERBASIS RESEP · ${_recipeMenus.length}',
                style: BKText.hintN.copyWith(
                  fontWeight: FontWeight.w800,
                  letterSpacing: 1,
                ),
              ),
            ),
            if (_canAdjust)
              GestureDetector(
                onTap: () => _openTrackPicker(recipeMode: true),
                child: Text('Kelola resep',
                    style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
              ),
          ],
        ),
        const SizedBox(height: 8),
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
          child: Column(
            children: [
              for (int i = 0; i < _recipeMenus.length; i++) ...[
                _recipeMenuRow(_recipeMenus[i]),
                if (i < _recipeMenus.length - 1)
                  const Divider(height: 1, color: BK.line),
              ],
            ],
          ),
        ),
      ],
      if (produk && _untracked.isNotEmpty && _canAdjust) ...[
        const SizedBox(height: 14),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            foregroundColor: BK.accent,
            side: const BorderSide(color: BK.line),
            minimumSize: const Size.fromHeight(46),
          ),
          onPressed: _openTrackPicker,
          icon: const Icon(Icons.add_circle_outline_rounded, size: 18),
          label: Text('Lacak item lain (${_untracked.length} belum dilacak)'),
        ),
      ],
    ];
  }

  /// Baris menu berbasis resep: nama + "cukup N porsi" + tap → kelola resep.
  Widget _recipeMenuRow(RecipeMenu m) {
    final out = m.portions == 0;
    return InkWell(
      onTap: !_canAdjust
          ? null
          : () async {
              final changed = await Navigator.of(context).push<bool>(
                MaterialPageRoute(
                  builder: (_) =>
                      RecipeEditorScreen(itemId: m.itemId, itemName: m.name),
                ),
              );
              if (changed == true) _load();
            },
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    m.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong,
                  ),
                  const SizedBox(height: 3),
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: out
                              ? BK.crit.withValues(alpha: 0.12)
                              : BK.accentSoft,
                          borderRadius: BorderRadius.circular(BK.r6),
                        ),
                        child: Text(
                          out ? 'Bahan habis' : 'Cukup ${m.portionLabel}',
                          style: BKText.micro.copyWith(
                            color: out ? BK.crit : BK.accent,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          m.bottleneckName.isNotEmpty && !out
                              ? 'dibatasi ${m.bottleneckName}'
                              : '${m.lineCount} bahan',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.micro.copyWith(color: BK.ink3),
                        ),
                      ),
                    ],
                  ),
                  if (m.itemPrice > 0 && m.hppPerPortion > 0) ...[
                    const SizedBox(height: 3),
                    Text(
                      'Modal ${rupiah(m.hppPerPortion)} · untung ${rupiah(m.margin)}'
                      ' (${(m.margin / m.itemPrice * 100).round()}%)',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.micro.copyWith(
                        color: m.margin < 0 ? BK.crit : BK.ink3,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            if (_canAdjust)
              const Icon(Icons.chevron_right, size: 20, color: BK.ink3),
          ],
        ),
      ),
    );
  }

  /// Tab Menu tanpa resep: ajakan memasang resep ke menu.
  Widget _recipeEmpty() => Padding(
        padding: const EdgeInsets.fromLTRB(4, 32, 4, 0),
        child: Column(children: [
          Text('Belum ada menu yang pakai resep', style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
          const SizedBox(height: 6),
          Text('Pasang takaran bahan per porsi ke menu. Porsi tersedia & HPP langsung terhitung.',
              textAlign: TextAlign.center, style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4)),
          const SizedBox(height: 16),
          if (_canAdjust)
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(46)),
                onPressed: () => _openTrackPicker(recipeMode: true),
                icon: const Icon(Icons.receipt_long_outlined, size: 18),
                label: const Text('Pasang resep'),
              ),
            ),
        ]),
      );

  /// Empty state: maskot + CTA memilih item untuk dilacak (atau arahan ke Menu).
  Widget _emptyState() {
    final hasCandidates = _untracked.isNotEmpty;
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 40, 4, 0),
      child: Column(
        children: [
          const Mascot(pose: MascotPose.inventoryEmpty, size: 120),
          const SizedBox(height: 14),
          Text(
            'Belum ada item dilacak',
            style: BKText.title.copyWith(fontWeight: FontWeight.w900),
          ),
          const SizedBox(height: 6),
          Text(
            hasCandidates
                ? 'Pilih produk/menu yang ingin dihitung stoknya. Setelah dilacak, '
                      'stok berkurang otomatis tiap terjual.'
                : 'Belum ada produk/menu. Tambahkan item di Menu dulu, lalu lacak stoknya di sini.',
            textAlign: TextAlign.center,
            style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4),
          ),
          const SizedBox(height: 18),
          if (hasCandidates && _canAdjust)
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  minimumSize: const Size.fromHeight(48),
                ),
                onPressed: _openTrackPicker,
                icon: const Icon(Icons.playlist_add_check_rounded, size: 18),
                label: Text('Pilih item untuk dilacak (${_untracked.length})'),
              ),
            ),
        ],
      ),
    );
  }

  // Lacak item → layar penuh (paritas web /admin/inventory/lacak), bukan
  // sheet + dialog bertumpuk. [recipeMode] = kelola resep semua menu.
  Future<void> _openTrackPicker({bool recipeMode = false}) async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => TrackItemsScreen(recipeMode: recipeMode)),
    );
    if (changed == true && mounted) _load();
  }

  // Baru dilacak & belum pernah diisi (stok 0, tanpa harga) → bukan "Habis".
  static bool _fresh(InventoryItem it) => !it.hasMovements && it.stockQty == 0;

  /// Baris ringkas: nama, status + sisa, modal/untung. Semua aksi (terima
  /// stok, pengaturan, kartu stok, resep, berhenti lacak) ada di layar detail.
  Widget _itemRow(InventoryItem it) {
    final fresh = _fresh(it);
    final (color, label) = fresh ? (BK.ink3, 'Belum diisi') : _statusStyle(it.status);
    return InkWell(
      onTap: () => _openDetail(it),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Flexible(child: Text(it.name, style: BKText.bodyStrong)),
                if (it.kind == 'ingredient') ...[
                  const SizedBox(width: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                    decoration: BoxDecoration(color: BK.ink3.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.r4)),
                    child: Text('Bahan', style: BKText.micro.copyWith(color: BK.ink2, fontWeight: FontWeight.w700)),
                  ),
                ],
              ]),
              const SizedBox(height: 4),
              Row(children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.r20)),
                  child: Text(label, style: BKText.small.copyWith(color: color, fontWeight: FontWeight.w800)),
                ),
              ]),
              // Harga di baris sendiri & boleh membungkus — tanpa terpotong
              // (paritas StockRow web): jual · beli; bahan = beli/satuan.
              const SizedBox(height: 3),
              Text(_priceLine(it), style: BKText.micro.copyWith(color: BK.ink3)),
            ]),
          ),
          const SizedBox(width: 10),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(it.qtyLabel, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: fresh ? BK.ink3 : BK.ink)),
            if (_sideLine(it) case (final String t, final Color c)) ...[
              const SizedBox(height: 2),
              Text(t, style: BKText.micro.copyWith(color: c, fontWeight: FontWeight.w700)),
            ],
          ]),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right_rounded, color: BK.ink3),
        ]),
      ),
    );
  }

  static String _rp(double v) => 'Rp${rupiah(v.round())}';

  /// "Jual Rp8.000 · Beli Rp2.875" (produk) / "Beli Rp24/g" (bahan). Harga
  /// yg belum diisi ditulis "belum diisi" agar jelas kenapa untung kosong.
  String _priceLine(InventoryItem it) {
    final beli = it.costPrice > 0 ? 'Beli ${_rp(it.costPrice)}' : 'Beli belum diisi';
    if (it.kind == 'ingredient') return it.costPrice > 0 ? '$beli/${it.unit}' : beli;
    final jual = it.price > 0 ? 'Jual ${_rp(it.price)}' : '';
    return [if (jual.isNotEmpty) jual, beli].join(' · ');
  }

  /// Info kecil di bawah jumlah: untung % (produk) / nilai stok (bahan).
  (String, Color)? _sideLine(InventoryItem it) {
    if (it.hasMargin) {
      final pct = (it.margin / it.price * 100).round();
      return ('untung $pct%', it.margin < 0 ? BK.crit : BK.live);
    }
    final value = (it.stockQty > 0 ? it.stockQty : 0) * it.costPrice;
    if (value > 0) return ('nilai ${_rp(value)}', BK.ink3);
    return null;
  }

  Future<void> _openDetail(InventoryItem it) async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => _StockItemScreen(item: it, repo: _repo, canAdjust: _canAdjust)),
    );
    if (changed == true && mounted) _load();
  }

  (Color, String) _statusStyle(String status) {
    switch (status) {
      case 'out':
        return (BK.crit, 'Habis');
      case 'low':
        return (BK.pend, 'Menipis');
      case 'ok':
        return (BK.live, 'Aman');
      default:
        return (BK.ink3, 'Tak dilacak');
    }
  }

  // --- Opname ---
  Future<void> _openOpname() async {
    await Navigator.of(
      context,
    ).push(MaterialPageRoute(builder: (_) => const OpnameScreen()));
    if (mounted) _load();
  }
}

class _AdjustResult {
  final double delta;
  final String reason;
  final double unitCost;
  final String note;
  final BuyUnit buy;
  final Map<String, dynamic>? purchase;
  const _AdjustResult(this.delta, this.reason, this.unitCost, this.note, this.buy, [this.purchase]);
}

/// Sheet terima stok / penyesuaian: pilih jenis (masuk/keluar/koreksi) + jumlah.
class _AdjustSheet extends StatefulWidget {
  final InventoryItem item;
  final String initialMode;
  const _AdjustSheet({required this.item, this.initialMode = 'restock'});
  @override
  State<_AdjustSheet> createState() => _AdjustSheetState();
}

class _AdjustSheetState extends State<_AdjustSheet> {
  late String _mode = widget.initialMode; // restock | waste | manual
  final _qty = TextEditingController();
  final _cost = TextEditingController();
  final _note = TextEditingController();
  final _vendor = TextEditingController();
  // Catat sbg pembelian (default nyala) → Pengeluaran "Pembelian stok"; tak
  // mengurangi laba dua kali (biaya sudah lewat HPP saat terjual).
  bool _record = true;
  String _payMethod = 'Cash';
  // Satuan input (kg/liter/kemasan…) → dikonversi ke satuan dasar item.
  // Default = satuan beli terakhir (diingat per item) — cegah "2" tercatat 2 g.
  late BuyUnit _buy = savedBuyUnit(widget.item.unit, widget.item.purchaseUnit, widget.item.purchaseFactor);

  @override
  void initState() {
    super.initState();
    // Perbarui keterangan konversi "= … g" saat mengetik jumlah.
    _qty.addListener(() {
      if (mounted) setState(() {});
    });
    _cost.addListener(() {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _qty.dispose();
    _cost.dispose();
    _note.dispose();
    _vendor.dispose();
    super.dispose();
  }

  /// Perubahan stok (satuan dasar) dari input saat ini — dipakai pratinjau &
  /// simpan. Koreksi = SETEL ke hitungan fisik (delta = hitungan − stok),
  /// paritas web; dulu mobile malah menambahkan hitungan ke stok.
  double get _baseQty => (parseIdNum(_qty.text) ?? 0) * _buy.factor;
  bool get _hasQty => _qty.text.trim().isNotEmpty && parseIdNum(_qty.text) != null;
  double get _delta => switch (_mode) {
        'waste' => -_baseQty,
        'manual' => _baseQty - widget.item.stockQty,
        _ => _baseQty,
      };

  void _submit() {
    final qty = parseIdNum(_qty.text) ?? 0;
    // Koreksi boleh 0 (stok fisik habis); lainnya wajib > 0.
    if (!_hasQty || (_mode != 'manual' && qty <= 0) || qty < 0) {
      BkToast.warning(context, 'Isi jumlah dulu');
      return;
    }
    final delta = _delta;
    if (delta == 0) {
      BkToast.warning(context, 'Tidak ada perubahan stok');
      return;
    }
    // Harga beli diinput per satuan input → konversi ke per satuan dasar.
    final costInput = parseIdNum(_cost.text) ?? 0;
    final cost = costInput <= 0 ? 0.0 : (costInput / _buy.factor * 100).round() / 100;
    final purchase = _showPurchase && _record
        ? <String, dynamic>{
            'record': true,
            'amount': (qty * costInput).round(),
            'vendor': _vendor.text.trim(),
            'payment_method': _payMethod,
          }
        : null;
    Navigator.of(
      context,
    ).pop(_AdjustResult(delta, _mode, cost, _note.text.trim(), _buy, purchase));
  }

  bool get _showPurchase =>
      _mode == 'restock' && (parseIdNum(_qty.text) ?? 0) > 0 && (parseIdNum(_cost.text) ?? 0) > 0;

  Widget _purchaseBlock() {
    final total = ((parseIdNum(_qty.text) ?? 0) * (parseIdNum(_cost.text) ?? 0)).round();
    final rp = total.toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => '.');
    const methods = [('Cash', 'Tunai'), ('Transfer', 'Transfer'), ('QRIS', 'QRIS'), ('Belum dibayar', 'Belum')];
    return Container(
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.fromLTRB(12, 4, 8, 12),
      decoration: BoxDecoration(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SwitchListTile.adaptive(
          contentPadding: EdgeInsets.zero,
          value: _record,
          activeTrackColor: BK.accent,
          onChanged: (v) => setState(() => _record = v),
          title: const Text('Catat sebagai pembelian', style: BKText.bodyN),
          subtitle: Text('Rp$rp masuk ke Pengeluaran (Pembelian stok). Tidak mengurangi laba dua kali.',
              style: BKText.smallN),
        ),
        if (_record) ...[
          bkFieldLabel('Supplier'),
          bkTextField(_vendor, 'mis. Toko Makmur'),
          const SizedBox(height: 10),
          bkFieldLabel('Dibayar dengan'),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final m in methods)
              ChoiceChip(
                label: Text(m.$2),
                selected: _payMethod == m.$1,
                onSelected: (_) => setState(() => _payMethod = m.$1),
                selectedColor: BK.accentSoft,
              ),
          ]),
        ],
      ]),
    );
  }

  static const _modes = [
    ('restock', 'Terima'),
    ('waste', 'Rusak/Buang'),
    ('manual', 'Koreksi'),
  ];

  void _step(double by) {
    final cur = parseIdNum(_qty.text) ?? 0;
    final next = (cur + by).clamp(0, 999999).toDouble();
    _qty.text = fmtNum(next);
    _qty.selection = TextSelection.collapsed(offset: _qty.text.length);
  }

  String get _ctaLabel {
    if (!_hasQty) return 'Simpan';
    final q = '${fmtNum(parseIdNum(_qty.text) ?? 0)} ${_buy.label}';
    return switch (_mode) {
      'waste' => 'Catat $q keluar',
      'manual' => 'Setel stok jadi $q',
      _ => 'Tambah $q',
    };
  }

  @override
  Widget build(BuildContext context) {
    final it = widget.item;
    final after = it.stockQty + (_hasQty ? _delta : 0);
    return BkSheetFrame(
      title: it.name,
      subtitle: 'Stok saat ini: ${it.qtyLabel}',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _modeCards(),
          const SizedBox(height: 16),
          // Satuan input (kg/lusin/kemasan isi N) — paritas web.
          Row(children: [
            Text('Diisi per', style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink2)),
            const SizedBox(width: 10),
            Expanded(
              child: BuyUnitPicker(
                base: ['g', 'ml'].contains(it.unit) ? it.unit : 'pcs',
                value: _buy,
                onChanged: (u) => setState(() => _buy = u),
              ),
            ),
          ]),
          const SizedBox(height: 14),
          // Input jumlah besar + stepper.
          Container(
            padding: const EdgeInsets.fromLTRB(6, 10, 6, 8),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.r10),
              border: Border.all(color: BK.line),
            ),
            child: Column(children: [
              Text(
                _mode == 'manual' ? 'Hitungan fisik' : (_mode == 'waste' ? 'Jumlah keluar' : 'Jumlah masuk'),
                style: BKText.captionN,
              ),
              const SizedBox(height: 2),
              Row(children: [
                _stepBtn(Icons.remove_rounded, () => _step(-1)),
                Expanded(
                  child: TextField(
                    controller: _qty,
                    autofocus: true,
                    textAlign: TextAlign.center,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: BK.ink, height: 1.1),
                    decoration: InputDecoration(
                      border: InputBorder.none,
                      isDense: true,
                      hintText: '0',
                      hintStyle: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: BK.line),
                      suffixText: _buy.label,
                      suffixStyle: BKText.bodyMd.copyWith(color: BK.ink3, fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                _stepBtn(Icons.add_rounded, () => _step(1)),
              ]),
              if (_buy.factor != 1 && _baseQty > 0)
                Text('= ${fmtNum(_baseQty)} ${it.unit}',
                    style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
            ]),
          ),
          const SizedBox(height: 10),
          // Pratinjau halus: stok sekarang → sesudah.
          Padding(
            padding: const EdgeInsets.only(top: 8, left: 2),
            child: Text(
              'Stok ${fmtNum(it.stockQty)} → ${fmtNum(after < 0 ? 0 : after)} ${it.unit}',
              style: BKText.captionN.copyWith(color: after < 0 ? BK.crit : BK.ink3),
            ),
          ),
          if (_mode == 'restock') ...[
            const SizedBox(height: 14),
            bkFieldLabel('Harga beli'),
            bkTextField(_cost, 'mis. 180.000', money: true, prefix: 'Rp', suffix: '/${_buy.label}'),
            if (_showPurchase) _purchaseBlock(),
          ],
          const SizedBox(height: 14),
          bkFieldLabel('Catatan'),
          if (_mode == 'waste') ...[
            Wrap(spacing: 6, runSpacing: 6, children: [
              for (final r in const ['Kedaluwarsa', 'Tumpah/jatuh', 'Rusak', 'Dipakai sendiri'])
                bkChoiceChip(r, _note.text == r, () => setState(() => _note.text = _note.text == r ? '' : r)),
            ]),
            const SizedBox(height: 8),
          ],
          bkTextField(_note, _mode == 'waste' ? 'atau tulis alasan lain' : 'mis. nota #123'),
          const SizedBox(height: 20),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: BK.accent,
              minimumSize: const Size.fromHeight(48),
            ),
            onPressed: _submit,
            child: Text(_ctaLabel),
          ),
        ],
      ),
    );
  }

  Widget _stepBtn(IconData icon, VoidCallback onTap) => Material(
        color: Colors.transparent,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: Padding(padding: const EdgeInsets.all(10), child: Icon(icon, color: BK.ink2)),
        ),
      );

  // Segmented minimalis: satu warna aksen, tanpa ikon (paritas web).
  // Tab mode: indikator putih MELUNCUR ke tab terpilih (bukan fade di tempat).
  Widget _modeCards() {
    final idx = _modes.indexWhere((m) => m.$1 == _mode).clamp(0, _modes.length - 1);
    final n = _modes.length;
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
      child: Stack(children: [
        Positioned.fill(
          child: AnimatedAlign(
            duration: const Duration(milliseconds: 240),
            curve: Curves.easeOutCubic,
            alignment: Alignment(n == 1 ? 0 : -1 + 2 * idx / (n - 1), 0),
            child: FractionallySizedBox(
              widthFactor: 1 / n,
              heightFactor: 1,
              child: Container(
                decoration: BoxDecoration(
                  color: BK.card,
                  borderRadius: BorderRadius.circular(BK.r8),
                  boxShadow: const [BoxShadow(color: Color(0x14000000), blurRadius: 4, offset: Offset(0, 1))], // design-ok: bayangan halus
                ),
              ),
            ),
          ),
        ),
        Row(children: [
          for (final m in _modes)
            Expanded(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => setState(() => _mode = m.$1),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 9),
                  child: Center(
                    child: AnimatedDefaultTextStyle(
                      duration: const Duration(milliseconds: 200),
                      style: BKText.small.copyWith(
                          fontWeight: FontWeight.w700, color: _mode == m.$1 ? BK.ink : BK.ink3),
                      child: Text(m.$2),
                    ),
                  ),
                ),
              ),
            ),
        ]),
      ]),
    );
  }
}

/// Sheet edit konfigurasi bahan baku: nama, satuan, cost, ambang menipis.
/// Ganti satuan lintas-keluarga (mis. pcs → g) hanya boleh bila bahan belum
/// punya mutasi/pakai resep — backend yang menegakkan; sheet menampilkan error.
class _EditIngredientSheet extends StatefulWidget {
  final InventoryItem item;
  final InventoryRepository repo;
  const _EditIngredientSheet({required this.item, required this.repo});
  @override
  State<_EditIngredientSheet> createState() => _EditIngredientSheetState();
}

class _EditIngredientSheetState extends State<_EditIngredientSheet> {
  late final TextEditingController _name;
  late final TextEditingController _cost;
  late final TextEditingController _threshold;
  late String _unit;
  bool _saving = false;

  // Satuan dasar per keluarga (yang disimpan backend). Takaran turunan
  // (mg/ons/kg, sdt/sdm/cup/l, buah/lusin, dst) tersedia otomatis di editor
  // resep & sheet stok sesuai keluarga yang dipilih di sini.
  static const _unitOpts = [
    ('g', 'Berat — gram (mg, ons, kg)'),
    ('ml', 'Volume — ml (sdt, sdm, cup, liter)'),
    ('pcs', 'Hitungan — pcs (buah, butir, lusin)'),
    ('lembar', 'Lembar'),
    ('sachet', 'Sachet'),
    ('pack', 'Pack'),
    ('renceng', 'Renceng'),
  ];

  @override
  void initState() {
    super.initState();
    _name = TextEditingController(text: widget.item.name);
    _cost = TextEditingController(
      text: widget.item.costPrice > 0 ? widget.item.costPrice.toString() : '',
    );
    final th = widget.item.lowStockThreshold;
    _threshold = TextEditingController(
      text: th == null
          ? ''
          : (th == th.roundToDouble()
              ? th.toStringAsFixed(0)
              : th.toStringAsFixed(2)),
    );
    _unit = baseUnitOf(widget.item.unit);
  }

  @override
  void dispose() {
    _name.dispose();
    _cost.dispose();
    _threshold.dispose();
    super.dispose();
  }

  bool get _familyChanged => baseUnitOf(_unit) != baseUnitOf(widget.item.unit);

  Future<void> _submit() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      BkToast.warning(context, 'Nama bahan wajib diisi');
      return;
    }
    final thText = _threshold.text.trim().replaceAll(',', '.');
    setState(() => _saving = true);
    try {
      await widget.repo.updateIngredient(
        widget.item.id,
        name: name,
        unit: _unit,
        costPrice: parseThousands(_cost.text),
        lowStockThreshold: thText.isEmpty ? null : double.tryParse(thText),
        clearThreshold: thText.isEmpty,
      );
      if (mounted) {
        BkToast.success(context, 'Bahan diperbarui');
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        backgroundColor: BK.card,
        title: Text('Hapus ${widget.item.name}?', style: BKText.title),
        content: Text(
            'Bahan hilang dari daftar stok. Riwayat mutasi & HPP penjualan lama tetap tersimpan. '
            'Bahan yang masih dipakai di resep harus dihapus dari resep dulu.',
            style: BKText.bodyN.copyWith(height: 1.4)),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(d, false),
              style: TextButton.styleFrom(foregroundColor: BK.ink3),
              child: const Text('Batal')),
          TextButton(
              onPressed: () => Navigator.pop(d, true),
              style: TextButton.styleFrom(foregroundColor: BK.crit),
              child: const Text('Hapus')),
        ],
      ),
    );
    if (yes != true || !mounted) return;
    setState(() => _saving = true);
    try {
      await widget.repo.deleteIngredient(widget.item.id);
      if (mounted) {
        BkToast.success(context, 'Bahan dihapus');
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Tidak bisa dihapus', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final units = [
      ..._unitOpts,
      if (!_unitOpts.any((o) => o.$1 == _unit)) (_unit, _unit),
    ];
    return BkSheetFrame(
      title: 'Edit bahan',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          bkFieldLabel('Nama bahan', required: true),
          bkTextField(_name, 'mis. Susu UHT', enabled: !_saving),
          const SizedBox(height: 12),
          bkFieldLabel('Satuan', required: true),
          DropdownButtonFormField<String>(
            initialValue: _unit,
            isExpanded: true,
            dropdownColor: BK.card,
            items: units
                .map((o) => DropdownMenuItem(
                      value: o.$1,
                      child: Text(o.$2, style: BKText.bodyN.copyWith(color: BK.ink)),
                    ))
                .toList(),
            onChanged: _saving ? null : (v) => setState(() => _unit = v ?? _unit),
            decoration: bkInputDecoration('Pilih satuan'),
          ),
          if (_familyChanged) ...[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: BK.pend.withValues(alpha: 0.10),
                borderRadius: BorderRadius.circular(BK.r10),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.info_outline, size: 16, color: BK.pend),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Mengubah jenis satuan (mis. pcs → gram) hanya bisa bila bahan belum punya mutasi stok atau belum dipakai di resep.',
                      style: BKText.small.copyWith(color: BK.ink2),
                    ),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 12),
          bkFieldLabel('Harga beli'),
          bkTextField(_cost, 'mis. 120', money: true, prefix: 'Rp', suffix: '/$_unit', enabled: !_saving),
          const SizedBox(height: 12),
          bkFieldLabel('Ingatkan bila tinggal'),
          bkTextField(_threshold, 'mis. 200', number: true, suffix: _unit, enabled: !_saving),
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text('Di bawah angka ini bahan ditandai "Menipis" & masuk daftar belanja.',
                style: BKText.micro.copyWith(color: BK.ink3, height: 1.35)),
          ),
          const SizedBox(height: 20),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: BK.accent,
              minimumSize: const Size.fromHeight(48),
            ),
            onPressed: _saving ? null : _submit,
            child: _saving
                ? const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                  )
                : const Text('Simpan perubahan'),
          ),
          const SizedBox(height: 6),
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: BK.crit),
            onPressed: _saving ? null : _delete,
            icon: const Icon(Icons.delete_outline, size: 18),
            label: const Text('Hapus bahan'),
          ),
        ],
      ),
    );
  }
}

/// Sheet kartu stok (riwayat mutasi) satu item.
/// Layar Stock Opname: hitung fisik tiap item terlacak, lihat selisih, tutup.
class OpnameScreen extends StatefulWidget {
  const OpnameScreen({super.key});
  @override
  State<OpnameScreen> createState() => _OpnameScreenState();
}

class _OpnameScreenState extends State<OpnameScreen> {
  InventoryRepository get _repo => context.read<InventoryRepository>();
  OpnameView _view = const OpnameView();
  List<InventoryItem> _items = const [];
  final Map<String, TextEditingController> _ctrls = {};
  // Satuan hitung per item (default satuan beli tersimpan): orang menimbang
  // "1,2 kg", bukan 1200 g. Nilai di controller = dlm satuan ini.
  final Map<String, BuyUnit> _units = {};
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in _ctrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final view = await _repo.currentOpname();
      final items = await _repo.items(trackedOnly: true);
      if (!mounted) return;
      final counted = {for (final l in view.lines) l.itemId: l.countedQty};
      for (final it in items) {
        _ctrls.putIfAbsent(it.id, () => TextEditingController());
        final u = _units.putIfAbsent(it.id, () => savedBuyUnit(it.unit, it.purchaseUnit, it.purchaseFactor));
        final c = counted[it.id];
        if (c != null) _ctrls[it.id]!.text = _fmt(c / u.factor);
      }
      setState(() {
        _view = view;
        _items = items;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      BkToast.error(context, 'Gagal memuat', subtitle: '$e');
    }
  }

  String _fmt(double v) =>
      v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toStringAsFixed(2);

  Future<void> _start() async {
    setState(() => _busy = true);
    try {
      final v = await _repo.openOpname();
      if (!mounted) return;
      setState(() => _view = v);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mulai', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveLine(InventoryItem it) async {
    final val = parseIdNum(_ctrls[it.id]?.text ?? '');
    if (val == null || val.isNaN) return;
    final u = _unitOf(it);
    try {
      await _repo.saveOpnameLine(
        itemId: it.id,
        countedQty: val * u.factor,
        purchaseUnit: u.factor != 1 ? u.label : '',
        purchaseFactor: u.factor,
      );
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal simpan', subtitle: '$e');
    }
  }

  Future<void> _close() async {
    // Simpan semua baris terisi dulu.
    for (final it in _items) {
      final raw = _ctrls[it.id]?.text.trim() ?? '';
      if (raw.isNotEmpty) await _saveLine(it);
    }
    setState(() => _busy = true);
    try {
      final v = await _repo.closeOpname();
      if (!mounted) return;
      final adjusted = v.lines.where((l) => (l.variance ?? 0) != 0).length;
      BkToast.success(
        context,
        'Opname selesai',
        subtitle: adjusted == 0
            ? 'Tidak ada selisih'
            : '$adjusted item disesuaikan',
      );
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal tutup', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  int _countedCount() {
    var n = 0;
    for (final it in _items) {
      final raw = _ctrls[it.id]?.text.trim() ?? '';
      if (raw.isNotEmpty && double.tryParse(raw.replaceAll(',', '.')) != null) {
        n++;
      }
    }
    return n;
  }

  // Konfirmasi tutup: tampilkan ringkasan selisih (center dialog) sebelum eksekusi.
  Future<void> _confirmClose() async {
    final counted = _countedCount();
    if (counted == 0) {
      BkToast.warning(context, 'Isi minimal satu hitungan fisik dulu');
      return;
    }
    final changes = <(String, double, String)>[]; // (nama, selisih, unit)
    for (final it in _items) {
      final d = _diff(it);
      if (d != null && d != 0) changes.add((it.name, d, it.unit));
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => BkDialog(
        maxHeightFactor: 0.7,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Tutup opname?',
              style: BKText.title.copyWith(fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 4),
            Text(
              changes.isEmpty
                  ? 'Semua cocok — tidak ada selisih. Stok tetap.'
                  : '${changes.length} item disesuaikan ke hasil hitung fisik:',
              style: BKText.hintN,
            ),
            if (changes.isNotEmpty) ...[
              const SizedBox(height: 12),
              Flexible(
                child: SingleChildScrollView(
                  child: Column(
                    children: [
                      for (final c in changes)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 5),
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  c.$1,
                                  style: BKText.bodyN.copyWith(color: BK.ink),
                                ),
                              ),
                              Text(
                                '${c.$2 > 0 ? '+' : '−'}${_fmt(c.$2.abs())} ${c.$3}',
                                style: BKText.bodyMd.copyWith(
                                  fontWeight: FontWeight.w800,
                                  color: c.$2 > 0 ? BK.accent : BK.crit,
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ],
            const SizedBox(height: 18),
            Row(
              children: [
                Expanded(
                  child: TextButton(
                    onPressed: () => Navigator.pop(dctx, false),
                    child: Text(
                      'Batal',
                      style: BKText.bodyStrong.copyWith(color: BK.ink2),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: BK.accent),
                    onPressed: () => Navigator.pop(dctx, true),
                    child: const Text('Ya, sesuaikan'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    if (ok == true) _close();
  }

  Future<void> _confirmCancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: Text('Batalkan opname?', style: BKText.title),
        content: Text(
          'Hitungan yang sudah kamu masukkan akan dibuang. Stok tidak berubah.',
          style: BKText.bodyN.copyWith(color: BK.ink2),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dctx, false),
            child: const Text('Kembali'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dctx, true),
            child: Text('Ya, batalkan', style: TextStyle(color: BK.crit)),
          ),
        ],
      ),
    );
    if (ok == true) _cancel();
  }

  Future<void> _cancel() async {
    setState(() => _busy = true);
    try {
      await _repo.cancelOpname();
      if (mounted) Navigator.of(context).pop();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal batal', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final open = _view.session?.isOpen ?? false;
    final bottomPad = MediaQuery.of(context).padding.bottom + 90;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text('Hitung ulang stok', style: BKText.title),
          actions: [
            if (open)
              TextButton(
                onPressed: _busy ? null : _confirmCancel,
                child: Text(
                  'Batal',
                  style: BKText.bodyStrong.copyWith(color: BK.crit),
                ),
              ),
          ],
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator(color: BK.accent))
            : !open
            ? _startView()
            : ListView(
                padding: EdgeInsets.fromLTRB(16, 8, 16, bottomPad),
                children: [
                  Text(
                    'Hitung fisik tiap item, lalu Tutup. Selisih terhadap sistem akan disesuaikan otomatis.',
                    style: BKText.hintN,
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      const Icon(
                        Icons.checklist_rtl_rounded,
                        size: 16,
                        color: BK.accent,
                      ),
                      const SizedBox(width: 6),
                      Text(
                        '${_countedCount()}/${_items.length} item dihitung',
                        style: BKText.bodySm.copyWith(
                          color: BK.ink2,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  BKCard(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 2,
                    ),
                    child: Column(
                      children: [
                        for (int i = 0; i < _items.length; i++) ...[
                          _countRow(_items[i]),
                          if (i < _items.length - 1)
                            const Divider(height: 1, color: BK.line),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
        bottomNavigationBar: open
            ? SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      minimumSize: const Size.fromHeight(50),
                    ),
                    onPressed: _busy ? null : _confirmClose,
                    child: _busy
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Text('Tutup opname & sesuaikan'),
                  ),
                ),
              )
            : null,
      ),
    );
  }

  Widget _startView() => ListView(
    padding: const EdgeInsets.all(20),
    children: [
      const SizedBox(height: 40),
      BKCard(
        child: Column(
          children: [
            Container(
              width: 56,
              height: 56,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.r14),
              ),
              child: const Icon(
                Icons.fact_check_outlined,
                color: BK.accent,
                size: 28,
              ),
            ),
            const SizedBox(height: 14),
            Text(
              'Mulai sesi opname',
              style: BKText.title.copyWith(fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 6),
            Text(
              'Sistem akan mencatat stok saat ini sebagai pembanding. Kamu tetap bisa '
              'berjualan selama opname — selisih dihitung saat ditutup.',
              textAlign: TextAlign.center,
              style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4),
            ),
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  minimumSize: const Size.fromHeight(48),
                ),
                onPressed: _busy ? null : _start,
                child: _busy
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Text('Mulai opname'),
              ),
            ),
          ],
        ),
      ),
    ],
  );

  // selisih (fisik − sistem) bila baris terisi valid, else null.
  double? _diff(InventoryItem it) {
    final v = parseIdNum(_ctrls[it.id]?.text ?? '');
    if (v == null || v.isNaN) return null;
    return v * _unitOf(it).factor - it.stockQty;
  }

  BuyUnit _unitOf(InventoryItem it) =>
      _units[it.id] ?? savedBuyUnit(it.unit, it.purchaseUnit, it.purchaseFactor);

  List<BuyUnit> _unitOptions(InventoryItem it) {
    final base = (it.unit == 'g' || it.unit == 'ml') ? it.unit : 'pcs';
    final u = _unitOf(it);
    return [...purchaseUnits(base), if (u.isPack) u];
  }

  Widget _countRow(InventoryItem it) {
    final ctrl = _ctrls[it.id]!;
    final diff = _diff(it);
    final (Color, String)? diffBadge = diff == null
        ? null
        : diff == 0
        ? (BK.live, 'Cocok')
        : diff > 0
        ? (BK.accent, '+${_fmt(diff)} ${it.unit}')
        : (BK.crit, '−${_fmt(diff.abs())} ${it.unit}');
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(it.name, style: BKText.bodyStrong),
                const SizedBox(height: 3),
                Row(
                  children: [
                    Text('Sistem: ${it.qtyLabel}', style: BKText.hintN),
                    if (diffBadge != null) ...[
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 1,
                        ),
                        decoration: BoxDecoration(
                          color: diffBadge.$1.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(BK.r4),
                        ),
                        child: Text(
                          diffBadge.$2,
                          style: BKText.micro.copyWith(
                            color: diffBadge.$1,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
          // Tombol samakan (fisik = sistem) untuk item tanpa selisih.
          IconButton(
            tooltip: 'Samakan dgn sistem',
            onPressed: () {
              ctrl.text = _fmt(it.stockQty / _unitOf(it).factor);
              _saveLine(it);
              setState(() {});
            },
            icon: const Icon(
              Icons.check_circle_outline,
              size: 20,
              color: BK.ink3,
            ),
            visualDensity: VisualDensity.compact,
          ),
          SizedBox(
            width: 120,
            child: TextField(
              controller: ctrl,
              textAlign: TextAlign.center,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              inputFormatters: [
                FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]')),
              ],
              onChanged: (_) => setState(() {}),
              onEditingComplete: () => _saveLine(it),
              decoration: InputDecoration(
                hintText: 'fisik',
                suffixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
                suffixIcon: _unitOptions(it).length < 2
                    ? Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: Text(it.unit, style: BKText.micro.copyWith(color: BK.ink3)),
                      )
                    : PopupMenuButton<BuyUnit>(
                        tooltip: 'Satuan hitungan',
                        initialValue: _unitOf(it),
                        onSelected: (nu) {
                          setState(() => _units[it.id] = nu);
                          if (ctrl.text.trim().isNotEmpty) _saveLine(it);
                        },
                        itemBuilder: (_) => [
                          for (final o in _unitOptions(it))
                            PopupMenuItem(value: o, child: Text(o.label)),
                        ],
                        child: Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: Row(mainAxisSize: MainAxisSize.min, children: [
                            Text(_unitOf(it).label,
                                style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
                            const Icon(Icons.arrow_drop_down_rounded, size: 16, color: BK.accent),
                          ]),
                        ),
                      ),
                isDense: true,
                filled: true,
                fillColor: BK.card2,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(BK.r10),
                  borderSide: BorderSide.none,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Sheet memilih item yang belum dilacak untuk dinyalakan pelacakan stoknya.

/// Pengaturan lacak produk: satuan & ambang "Menipis" (paritas web).
class _TrackSettingsSheet extends StatefulWidget {
  final InventoryItem item;
  final InventoryRepository repo;
  const _TrackSettingsSheet({required this.item, required this.repo});

  @override
  State<_TrackSettingsSheet> createState() => _TrackSettingsSheetState();
}

class _TrackSettingsSheetState extends State<_TrackSettingsSheet> {
  static const _units = ['pcs', 'porsi', 'cup', 'botol', 'gelas', 'pack', 'kaleng', 'slice'];

  late String _unit;
  late final TextEditingController _custom;
  late final TextEditingController _threshold;
  late final TextEditingController _cost;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _unit = widget.item.unit.trim().isEmpty ? 'pcs' : widget.item.unit.trim();
    _custom = TextEditingController(text: _units.contains(_unit) ? '' : _unit);
    final th = widget.item.lowStockThreshold;
    _threshold = TextEditingController(
      text: th == null ? '' : (th == th.roundToDouble() ? th.toStringAsFixed(0) : th.toStringAsFixed(2)),
    );
    final cp = widget.item.costPrice.round();
    _cost = TextEditingController(text: cp > 0 ? rupiah(cp) : '');
    _custom.addListener(() {
      final v = _custom.text.trim();
      setState(() => _unit = v.isEmpty ? (_units.contains(_unit) ? _unit : 'pcs') : v);
    });
  }

  @override
  void dispose() {
    _custom.dispose();
    _threshold.dispose();
    _cost.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final t = _threshold.text.trim().replaceAll(',', '.');
    final n = t.isEmpty ? null : double.tryParse(t);
    if (t.isNotEmpty && (n == null || n < 0)) {
      BkToast.warning(context, '"Ingatkan bila tinggal" harus angka ≥ 0');
      return;
    }
    // Kirim hanya bila diubah — harga beli rata-rata (pecahan) tak tertimpa pembulatan.
    final costText = _cost.text.trim();
    final cost = parseThousands(costText);
    final costChanged = costText.isNotEmpty && cost != widget.item.costPrice.round();
    setState(() => _saving = true);
    try {
      await widget.repo.setTracking(
        itemId: widget.item.id,
        track: true,
        unit: _unit.trim().isEmpty ? 'pcs' : _unit.trim(),
        lowStockThreshold: n,
        costPrice: costChanged ? cost.toDouble() : null,
      );
      if (mounted) {
        BkToast.success(context, 'Pengaturan lacak disimpan');
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  bool _customMode = false;

  @override
  Widget build(BuildContext context) {
    final custom = _customMode || !_units.contains(_unit);
    Widget chip(String label, bool on, VoidCallback onTap) => Padding(
          padding: const EdgeInsets.only(right: 6),
          child: bkChoiceChip(label, on, _saving ? () {} : onTap),
        );
    // Urutan = yg paling sering diubah dulu: harga beli → ambang → satuan.
    // Paritas TrackingDialog web.
    return BkSheetFrame(
      title: 'Pengaturan lacak',
      subtitle: '${widget.item.name} · stok ${widget.item.qtyLabel}',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          bkFieldLabel('Harga beli'),
          bkTextField(_cost, 'mis. 2.900', money: true, prefix: 'Rp', suffix: '/$_unit', enabled: !_saving),
          _hint('Untuk modal & untung penjualan berikutnya.'),
          const SizedBox(height: 14),
          bkFieldLabel('Ingatkan bila tinggal'),
          bkTextField(_threshold, 'mis. 5', number: true, suffix: _unit, enabled: !_saving),
          _hint('Jadi "Menipis" saat stok ≤ angka ini.'),
          const SizedBox(height: 14),
          bkFieldLabel('Satuan'),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(children: [
              for (final u in _units)
                chip(u, !custom && _unit == u, () {
                  _custom.text = '';
                  setState(() {
                    _customMode = false;
                    _unit = u;
                  });
                }),
              chip('Lainnya', custom, () => setState(() => _customMode = true)),
            ]),
          ),
          if (custom) ...[
            const SizedBox(height: 8),
            bkTextField(_custom, 'mis. bungkus', enabled: !_saving),
          ],
          const SizedBox(height: 20),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(48)),
            onPressed: _saving ? null : _submit,
            child: _saving
                ? const SizedBox(
                    width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : const Text('Simpan'),
          ),
        ],
      ),
    );
  }

  Widget _hint(String t) => Padding(
        padding: const EdgeInsets.only(top: 4, left: 2),
        child: Text(t, style: BKText.micro.copyWith(color: BK.ink3)),
      );
}

/// Kelompok baris aksi dalam kartu bergaris (menu produk Stok).
class _MenuGroup extends StatelessWidget {
  final List<Widget> children;
  const _MenuGroup({required this.children});

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        border: Border.all(color: BK.line),
        borderRadius: BorderRadius.circular(BK.r14),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(children: [
        for (var i = 0; i < children.length; i++) ...[
          if (i > 0) const Divider(height: 1, thickness: 1, indent: 48, color: BK.line),
          children[i],
        ],
      ]),
    );
  }
}

class _MenuAction extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final bool danger;
  final VoidCallback onTap;
  const _MenuAction({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.danger = false,
  });

  @override
  Widget build(BuildContext context) {
    // Minimalis: ikon polos (tanpa kotak warna); merah hanya utk aksi bahaya.
    final fg = danger ? BK.crit : BK.ink2;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        child: Row(children: [
          Icon(icon, size: 20, color: fg),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: BKText.bodyStrong.copyWith(color: danger ? BK.crit : BK.ink)),
              const SizedBox(height: 1),
              Text(subtitle, style: BKText.captionN),
            ]),
          ),
          const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
        ]),
      ),
    );
  }
}

// ============================================================================
// Detail item stok (produk dilacak / bahan baku) — PARITAS halaman web
// /admin/inventory/item/[id]. Hero status+stok, aksi cepat (Terima / Kurangi /
// Koreksi), pengaturan, lalu riwayat stok (timeline per hari, saldo berjalan).
// Pop dgn `true` bila ada perubahan agar daftar memuat ulang.
// ============================================================================
class _StockItemScreen extends StatefulWidget {
  final InventoryItem item;
  final InventoryRepository repo;
  final bool canAdjust;
  const _StockItemScreen({required this.item, required this.repo, required this.canAdjust});
  @override
  State<_StockItemScreen> createState() => _StockItemScreenState();
}

class _StockItemScreenState extends State<_StockItemScreen> {
  late InventoryItem _it = widget.item;
  List<StockMovement>? _rows; // null = memuat (≤200 terbaru: ringkasan 7 hari)
  int _total = 0;
  bool _changed = false;
  static const _previewRows = 5;

  @override
  void initState() {
    super.initState();
    _loadMoves();
  }

  Future<void> _loadMoves() async {
    try {
      final r = await _repo.movementsPage(_it.id, limit: 200);
      if (mounted) {
        setState(() {
          _rows = r.rows;
          _total = r.total;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _rows = const []);
    }
  }

  InventoryRepository get _repo => widget.repo;
  bool get _isIngredient => _it.kind == 'ingredient';
  bool get _fresh => !_it.hasMovements && _it.stockQty == 0;

  /// Angka gaya Indonesia tanpa nol berlebih: 26 · 0,1 · 1,25.
  static String _num(double v) {
    if (v == v.roundToDouble()) return v.toStringAsFixed(0);
    var t = v.toStringAsFixed(2);
    while (t.endsWith('0')) {
      t = t.substring(0, t.length - 1);
    }
    return t.replaceAll('.', ',');
  }

  Future<void> _refresh() async {
    try {
      final all = await _repo.items();
      final found = all.where((e) => e.id == _it.id);
      if (!mounted) return;
      setState(() {
        if (found.isNotEmpty) _it = found.first;
      });
    } catch (_) {}
    await _loadMoves();
  }

  void _markChanged() => _changed = true;

  Future<void> _adjust(String mode) async {
    final result = await showAdaptiveSheet<_AdjustResult>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _AdjustSheet(item: _it, initialMode: mode),
    );
    if (result == null) return;
    try {
      await _repo.adjust(
        itemId: _it.id,
        delta: result.delta,
        reason: result.reason,
        unitCost: result.unitCost,
        note: result.note,
        purchaseUnit: result.buy.label,
        purchaseFactor: result.buy.factor,
        purchase: result.purchase,
      );
      if (!mounted) return;
      _markChanged();
      BkToast.success(context, result.purchase != null ? 'Stok diperbarui & pembelian dicatat' : 'Stok diperbarui');
      await _refresh();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  Future<void> _settings() async {
    final saved = await showAdaptiveSheet<bool>(
      context: context,
      isScrollControlled: true,
      maxWidth: _isIngredient ? kContentMaxWidth : kCompactDialogWidth,
      backgroundColor: Colors.transparent,
      builder: (_) => _isIngredient
          ? _EditIngredientSheet(item: _it, repo: _repo)
          : _TrackSettingsSheet(item: _it, repo: _repo),
    );
    if (saved == true && mounted) {
      _markChanged();
      await _refresh();
      // Bahan bisa dihapus dari sheet edit → tak ada lagi di daftar.
      if (mounted && _isIngredient) {
        final all = await _repo.items();
        if (mounted && !all.any((e) => e.id == _it.id)) Navigator.of(context).pop(true);
      }
    }
  }

  Future<void> _toRecipe() async {
    if (_it.stockQty != 0) {
      final yes = await showDialog<bool>(
        context: context,
        builder: (d) => AlertDialog(
          backgroundColor: BK.card,
          title: Text('Ubah ${_it.name} jadi menu resep?', style: BKText.title),
          content: Text(
              'Sisa stok ${_it.qtyLabel} akan dinolkan saat resep disimpan (tercatat di kartu stok). '
              'Setelah itu tiap terjual memotong stok bahan baku.',
              style: BKText.bodyN.copyWith(height: 1.4)),
          actions: [
            TextButton(onPressed: () => Navigator.pop(d, false), style: TextButton.styleFrom(foregroundColor: BK.ink3), child: const Text('Batal')),
            TextButton(onPressed: () => Navigator.pop(d, true), child: const Text('Lanjut isi resep')),
          ],
        ),
      );
      if (yes != true || !mounted) return;
    }
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => RecipeEditorScreen(itemId: _it.id, itemName: _it.name)),
    );
    // Jadi menu resep → keluar dari daftar produk dilacak.
    if (changed == true && mounted) Navigator.of(context).pop(true);
  }

  Future<void> _untrack() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        backgroundColor: BK.card,
        title: Text('Berhenti lacak ${_it.name}?', style: BKText.title),
        content: Text(
            'Stok produk ini tidak lagi dihitung & tidak muncul di daftar Stok. Riwayat mutasinya tetap tersimpan, dan bisa dilacak lagi kapan saja.',
            style: BKText.bodyN.copyWith(height: 1.4)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), style: TextButton.styleFrom(foregroundColor: BK.ink3), child: const Text('Batal')),
          TextButton(onPressed: () => Navigator.pop(d, true), style: TextButton.styleFrom(foregroundColor: BK.crit), child: const Text('Berhenti lacak')),
        ],
      ),
    );
    if (yes != true || !mounted) return;
    try {
      await _repo.setTracking(itemId: _it.id, track: false);
      if (!mounted) return;
      BkToast.success(context, '${_it.name} tidak dilacak lagi');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  (Color, String) get _status {
    if (_fresh) return (BK.ink3, 'Belum diisi');
    return switch (_it.status) {
      'out' => (BK.crit, 'Habis'),
      'low' => (BK.pend, 'Menipis'),
      'ok' => (BK.live, 'Aman'),
      _ => (BK.ink3, 'Tak dilacak'),
    };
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
            title: Text(_it.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.title),
          ),
          body: RefreshIndicator(
            color: BK.accent,
            onRefresh: _refresh,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
              children: [
                _hero(),
                if (widget.canAdjust) ...[
                  const SizedBox(height: 14),
                  // Belum pernah diisi → satu CTA jelas, bukan 3 tombol + riwayat kosong.
                  _fresh ? _firstFill() : _quickActions(),
                  ..._completeHint(),
                ],
                if (!_fresh) ...[
                  ..._insight(),
                  const SizedBox(height: 20),
                  _label('RIWAYAT TERBARU'),
                  const SizedBox(height: 9),
                  _history(),
                ],
                if (widget.canAdjust) ...[
                  const SizedBox(height: 20),
                  _label('PENGATURAN'),
                  const SizedBox(height: 9),
                  _MenuGroup(children: [
                    _MenuAction(
                      icon: _isIngredient ? Icons.edit_outlined : Icons.tune_rounded,
                      title: _isIngredient ? 'Edit bahan' : 'Pengaturan lacak',
                      subtitle: _isIngredient ? 'Nama, satuan, harga beli & batas menipis' : 'Satuan, harga beli & batas menipis',
                      onTap: _settings,
                    ),
                    if (!_isIngredient) ...[
                      _MenuAction(
                        icon: Icons.restaurant_menu_rounded,
                        title: 'Ubah jadi menu resep',
                        subtitle: 'Stok dihitung dari bahan baku',
                        onTap: _toRecipe,
                      ),
                      _MenuAction(
                        icon: Icons.do_not_disturb_on_outlined,
                        title: 'Berhenti lacak stok',
                        subtitle: 'Tetap dijual, stok tak dihitung lagi',
                        danger: true,
                        onTap: _untrack,
                      ),
                    ],
                  ]),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _label(String t) => Text(t, style: BKText.hintN.copyWith(fontWeight: FontWeight.w800, letterSpacing: 1));

  /// CTA tunggal item baru dilacak.
  Widget _firstFill() => BKCard(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Stok belum pernah diisi', style: BKText.bodyStrong),
          const SizedBox(height: 2),
          Text('Isi jumlah stok yang ada sekarang (sekalian harga belinya) supaya kasir & laporan menghitung dengan benar.',
              style: BKText.captionN.copyWith(height: 1.4)),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 13)),
              onPressed: () => _adjust('restock'),
              icon: const Icon(Icons.add_box_outlined, size: 18),
              label: const Text('Isi stok awal'),
            ),
          ),
        ]),
      );

  /// Ajakan melengkapi data yg membuat angka hero/laporan kosong.
  List<Widget> _completeHint() {
    final missing = [
      if (_it.costPrice <= 0) 'harga beli',
      if (_it.lowStockThreshold == null) 'batas menipis',
    ];
    if (missing.isEmpty) return const [];
    return [
      const SizedBox(height: 10),
      Material(
        color: BK.pendSoft,
        borderRadius: BorderRadius.circular(BK.r10),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.r10),
          onTap: _settings,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
            child: Row(children: [
              const Icon(Icons.info_outline_rounded, size: 18, color: BK.pend),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Lengkapi ${missing.join(' & ')} — ${_it.costPrice <= 0 ? 'untung & nilai stok belum bisa dihitung' : 'supaya diingatkan sebelum habis'}.',
                  style: BKText.captionN.copyWith(color: BK.ink, height: 1.35),
                ),
              ),
              const Icon(Icons.chevron_right_rounded, color: BK.pend),
            ]),
          ),
        ),
      ),
    ];
  }

  /// Ringkasan 7 hari: keluar (terjual+rusak), masuk, rata-rata/hari, perkiraan habis.
  List<Widget> _insight() {
    final rows = _rows;
    if (rows == null || rows.isEmpty) return const [];
    final since = DateTime.now().subtract(const Duration(days: 7));
    double sold = 0, inn = 0;
    for (final m in rows) {
      final t = m.createdAt?.toLocal();
      if (t == null || t.isBefore(since)) continue;
      if (m.reason == 'sale' || m.reason == 'waste') sold += -m.delta;
      if (m.delta > 0 && m.reason != 'void_return') inn += m.delta;
    }
    final perDay = sold / 7;
    final daysLeft = perDay > 0 && _it.stockQty > 0 ? (_it.stockQty / perDay).floor() : null;
    Widget cell(String v, String l, {Color? c}) => Expanded(
          child: Column(children: [
            FittedBox(fit: BoxFit.scaleDown, child: Text(v, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w900, color: c ?? BK.ink))),
            const SizedBox(height: 2),
            Text(l, textAlign: TextAlign.center, style: BKText.micro.copyWith(color: BK.ink3)),
          ]),
        );
    return [
      const SizedBox(height: 20),
      _label('7 HARI TERAKHIR'),
      const SizedBox(height: 9),
      BKCard(
        padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 8),
        child: Column(children: [
          Row(children: [
            cell('${_num(sold)} ${_it.unit}', 'Keluar'),
            cell('${_num(inn)} ${_it.unit}', 'Masuk'),
            cell(perDay > 0 ? _num(double.parse(perDay.toStringAsFixed(1))) : '0', 'Rata-rata/hari'),
          ]),
          if (daysLeft != null) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
              decoration: BoxDecoration(
                color: daysLeft <= 3 ? BK.critSoft : BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.r10),
              ),
              child: Text(
                daysLeft == 0 ? 'Diperkirakan habis hari ini' : 'Diperkirakan habis ±$daysLeft hari lagi',
                textAlign: TextAlign.center,
                style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: daysLeft <= 3 ? BK.crit : BK.accent),
              ),
            ),
          ],
        ]),
      ),
    ];
  }


  Widget _hero() {
    final (color, label) = _status;
    final th = _it.lowStockThreshold;
    final value = (_it.stockQty > 0 ? _it.stockQty : 0) * _it.costPrice;
    final stats = <(String, String)>[
      ('Harga beli', _it.costPrice > 0 ? 'Rp${rupiah(_it.costPrice.round())}' : '—'),
      if (_it.hasMargin) ...[
        ('Harga jual', 'Rp${rupiah(_it.price.round())}'),
        ('Untung', '${rupiah(_it.margin.round())} (${(_it.margin / _it.price * 100).round()}%)'),
      ] else ...[
        ('Nilai stok', value > 0 ? 'Rp${rupiah(value.round())}' : '—'),
        ('Batas menipis', th != null ? '${_num(th)} ${_it.unit}' : '—'),
      ],
    ];
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: BK.heroGradient),
        borderRadius: BorderRadius.circular(BK.r20),
        boxShadow: const [BoxShadow(color: BK.shadowHero, blurRadius: 24, offset: Offset(0, 10))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Text(_isIngredient ? 'STOK BAHAN' : 'STOK',
              style: BKText.micro.copyWith(color: Colors.white70, letterSpacing: 1.4, fontWeight: FontWeight.w800)),
          const Spacer(),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(BK.rPill)),
            child: Text(label, style: BKText.micro.copyWith(color: color, fontWeight: FontWeight.w900)),
          ),
        ]),
        const SizedBox(height: 4),
        Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, children: [
          Text(_num(_it.stockQty),
              style: const TextStyle(fontSize: 38, fontWeight: FontWeight.w900, color: Colors.white, height: 1.1)),
          const SizedBox(width: 6),
          Text(_it.unit, style: BKText.bodyMd.copyWith(color: Colors.white70, fontWeight: FontWeight.w700)),
        ]),
        const SizedBox(height: 14),
        Container(
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: 0.10),
            borderRadius: BorderRadius.circular(BK.r10),
            border: Border.all(color: Colors.white24),
          ),
          child: Row(children: [
            for (final (i, st) in stats.indexed) ...[
              if (i > 0) Container(width: 1, height: 36, color: Colors.white24),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
                  child: Column(children: [
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(st.$2, style: BKText.bodyStrong.copyWith(color: Colors.white, fontWeight: FontWeight.w900)),
                    ),
                    const SizedBox(height: 2),
                    Text(st.$1, style: BKText.micro.copyWith(color: Colors.white70, fontWeight: FontWeight.w600)),
                  ]),
                ),
              ),
            ],
          ]),
        ),
      ]),
    );
  }

  Widget _quickActions() {
    Widget btn(IconData icon, String label, Color color, String mode, {bool primary = false}) => Expanded(
          child: Material(
            color: primary ? BK.accent : BK.card,
            borderRadius: BorderRadius.circular(BK.r16),
            child: InkWell(
              borderRadius: BorderRadius.circular(BK.r16),
              onTap: () => _adjust(mode),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 14),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(BK.r16),
                  border: primary ? null : Border.all(color: BK.line),
                ),
                child: Column(children: [
                  Icon(icon, size: 22, color: primary ? Colors.white : color),
                  const SizedBox(height: 6),
                  Text(label,
                      style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: primary ? Colors.white : BK.ink)),
                ]),
              ),
            ),
          ),
        );
    return Row(children: [
      btn(Icons.add_box_outlined, _fresh ? 'Isi stok' : 'Terima stok', BK.accent, 'restock', primary: true),
      const SizedBox(width: 10),
      btn(Icons.remove_circle_outline, 'Rusak/Buang', BK.crit, 'waste'),
      const SizedBox(width: 10),
      btn(Icons.edit_note_rounded, 'Koreksi', BK.ink2, 'manual'),
    ]);
  }

  static (IconData, Color, String) _reason(String r) => switch (r) {
        'restock' => (Icons.south_west_rounded, BK.live, 'Terima stok'),
        'sale' => (Icons.shopping_bag_outlined, BK.accent, 'Terjual'),
        'void_return' => (Icons.undo_rounded, BK.live, 'Dikembalikan'),
        'opname_adjust' => (Icons.fact_check_outlined, BK.pend, 'Penyesuaian opname'),
        'waste' => (Icons.delete_outline_rounded, BK.crit, 'Rusak/Buang'),
        _ => (Icons.edit_note_rounded, BK.ink2, 'Koreksi'),
      };

  static String _dayLabel(DateTime d) {
    final now = DateTime.now();
    final diff = DateTime(now.year, now.month, now.day).difference(DateTime(d.year, d.month, d.day)).inDays;
    if (diff == 0) return 'Hari ini';
    if (diff == 1) return 'Kemarin';
    const dow = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return '${dow[d.weekday - 1]}, ${d.day} ${mon[d.month - 1]}${d.year != now.year ? ' ${d.year}' : ''}';
  }

  Widget _history() {
    return Builder(
      builder: (_) {
        final all = _rows;
        if (all == null) return const BKInlineListSkeleton(rows: 3);
        if (all.isEmpty) {
          return BKCard(
            padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 16),
            child: Column(children: [
              const Icon(Icons.history_rounded, size: 30, color: BK.ink3),
              const SizedBox(height: 8),
              Text('Belum ada riwayat', style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text('Stok masuk, terjual & koreksi akan tercatat di sini.',
                  textAlign: TextAlign.center, style: BKText.captionN),
            ]),
          );
        }
        // Detail cukup beberapa terbaru; selengkapnya di layar Riwayat stok
        // (berhalaman, filter, saldo dari server).
        final rows = all.take(_previewRows).toList();
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          ..._movementList(rows, _it.unit),
          if (_total > _previewRows)
            TextButton(
              onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                builder: (_) => _StockHistoryScreen(item: _it, repo: _repo),
              )),
              child: Text('Lihat semua riwayat ($_total)'),
            ),
        ]);
      },
    );
  }
}


String _mvNum(double v) => _StockItemScreenState._num(v);

/// Daftar mutasi dikelompokkan per hari (header "Hari ini/Kemarin/Sel, 24 Nov").
/// Dipakai detail (pratinjau) & layar Riwayat stok. Saldo = balance_after server.
List<Widget> _movementList(List<StockMovement> rows, String unit) {
  final out = <Widget>[];
  String? lastDay;
  for (final m in rows) {
    final local = m.createdAt?.toLocal();
    final day = local == null ? '—' : _StockItemScreenState._dayLabel(local);
    if (day != lastDay) {
      if (lastDay != null) out.add(const SizedBox(height: 14));
      out.add(Padding(
        padding: const EdgeInsets.only(left: 2, bottom: 6),
        child: Text(day, style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink2)),
      ));
      lastDay = day;
    }
    final (icon, color, title) = _StockItemScreenState._reason(m.reason);
    final pos = m.delta >= 0;
    final meta = [
      if (local != null) '${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}',
      if (m.actorName.isNotEmpty) m.actorName,
      if (m.note.isNotEmpty) m.note,
    ].join(' · ');
    out.add(Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r10),
        border: Border.all(color: BK.line),
      ),
      child: Row(children: [
        Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(color: color.withValues(alpha: 0.12), shape: BoxShape.circle),
          child: Icon(icon, size: 18, color: color),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: BKText.bodyStrong),
            if (meta.isNotEmpty) ...[
              const SizedBox(height: 2),
              Text(meta, style: BKText.captionN),
            ],
          ]),
        ),
        const SizedBox(width: 8),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text('${pos ? '+' : '−'}${_mvNum(m.delta.abs())} $unit',
              style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w900, color: pos ? BK.live : BK.crit)),
          if (m.balanceAfter != null) ...[
            const SizedBox(height: 2),
            Text('sisa ${_mvNum(m.balanceAfter!)}', style: BKText.micro.copyWith(color: BK.ink3)),
          ],
        ]),
      ]),
    ));
  }
  return out;
}

/// Riwayat stok lengkap — berhalaman (30/muat), filter Semua/Masuk/Keluar,
/// muat otomatis saat digulir ke bawah. Paritas tampilan riwayat web.
class _StockHistoryScreen extends StatefulWidget {
  final InventoryItem item;
  final InventoryRepository repo;
  const _StockHistoryScreen({required this.item, required this.repo});
  @override
  State<_StockHistoryScreen> createState() => _StockHistoryScreenState();
}

class _StockHistoryScreenState extends State<_StockHistoryScreen> {
  static const _page = 30;
  final _scroll = ScrollController();
  String _dir = '';
  final List<StockMovement> _rows = [];
  int _total = 0;
  bool _loading = false;
  bool _error = false;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.position.extentAfter < 400) _more();
    });
    _reload();
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  bool get _hasMore => _rows.length < _total;

  Future<void> _reload() async {
    setState(() {
      _rows.clear();
      _total = 0;
      _error = false;
    });
    await _fetch();
  }

  Future<void> _more() async {
    if (_loading || !_hasMore || _error) return;
    await _fetch();
  }

  Future<void> _fetch() async {
    setState(() => _loading = true);
    final dir = _dir;
    try {
      final r = await widget.repo.movementsPage(widget.item.id, limit: _page, offset: _rows.length, dir: dir);
      if (!mounted || dir != _dir) return; // filter berganti saat memuat
      setState(() {
        _rows.addAll(r.rows);
        _total = r.total;
      });
    } catch (_) {
      if (mounted) setState(() => _error = true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Riwayat stok', style: BKText.title),
            Text(widget.item.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.captionN),
          ]),
        ),
        body: RefreshIndicator(
          color: BK.accent,
          onRefresh: _reload,
          child: ListView(
            controller: _scroll,
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
            children: [
              Row(children: [
                for (final (k, l) in const [('', 'Semua'), ('in', 'Masuk'), ('out', 'Keluar')])
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: bkChoiceChip(l, _dir == k, () {
                      if (_dir == k) return;
                      _dir = k;
                      _reload();
                    }),
                  ),
                const Spacer(),
                if (_total > 0) Text('$_total catatan', style: BKText.captionN),
              ]),
              const SizedBox(height: 14),
              if (_rows.isEmpty && _loading)
                const BKInlineListSkeleton(rows: 5)
              else if (_rows.isEmpty && _error)
                Center(
                  child: TextButton(onPressed: _reload, child: const Text('Gagal memuat — coba lagi')),
                )
              else if (_rows.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 40),
                  child: Center(
                    child: Text(
                      _dir == 'in' ? 'Belum ada stok masuk.' : (_dir == 'out' ? 'Belum ada stok keluar.' : 'Belum ada riwayat.'),
                      style: BKText.captionN,
                    ),
                  ),
                )
              else ...[
                ..._movementList(_rows, widget.item.unit),
                if (_hasMore)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Center(
                      child: _loading
                          ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                          : TextButton(onPressed: _more, child: const Text('Muat lagi')),
                    ),
                  )
                else
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Center(child: Text('Sudah semua', style: BKText.micro.copyWith(color: BK.ink3))),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}


// ── B. Terima barang sekaligus: isi qty (+harga beli opsional) per bahan, simpan sekali.
class _ReceiveScreen extends StatefulWidget {
  const _ReceiveScreen({required this.items, required this.repo});
  final List<InventoryItem> items;
  final InventoryRepository repo;
  @override
  State<_ReceiveScreen> createState() => _ReceiveScreenState();
}

class _ReceiveScreenState extends State<_ReceiveScreen> {
  final _qty = <String, TextEditingController>{};
  final _cost = <String, TextEditingController>{};
  String _q = '';
  bool _saving = false;

  TextEditingController _c(Map<String, TextEditingController> m, String id) =>
      m.putIfAbsent(id, () => TextEditingController()..addListener(() => setState(() {})));

  double _num(String s) {
    final t = s.trim();
    final thousands = RegExp(r'^\d{1,3}(\.\d{3})+(,\d+)?$').hasMatch(t);
    return double.tryParse((thousands ? t.replaceAll('.', '') : t).replaceAll(',', '.')) ?? 0;
  }

  List<InventoryItem> get _filled =>
      widget.items.where((it) => _num(_qty[it.id]?.text ?? '') > 0).toList();

  @override
  void dispose() {
    for (final c in [..._qty.values, ..._cost.values]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final rows = _filled;
    if (rows.isEmpty) return;
    setState(() => _saving = true);
    var ok = 0;
    String? err;
    for (final it in rows) {
      try {
        await widget.repo.adjust(
          itemId: it.id,
          delta: _num(_qty[it.id]!.text),
          reason: 'restock',
          unitCost: _num(_cost[it.id]?.text ?? ''),
          note: 'Terima barang',
        );
        ok++;
      } catch (e) {
        err ??= '${it.name}: $e';
      }
    }
    if (!mounted) return;
    setState(() => _saving = false);
    if (err != null) {
      BkToast.error(context, '$ok dari ${rows.length} tersimpan', subtitle: err);
      if (ok > 0) Navigator.of(context).pop(true);
      return;
    }
    BkToast.success(context, '$ok bahan diterima');
    Navigator.of(context).pop(true);
  }

  InputDecoration _dec(String hint, {String? suffix}) => InputDecoration(
        isDense: true,
        hintText: hint,
        suffixText: suffix,
        filled: true,
        fillColor: BK.card2,
        contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10), borderSide: BorderSide.none),
      );

  @override
  Widget build(BuildContext context) {
    final list = widget.items
        .where((it) => _q.isEmpty || it.name.toLowerCase().contains(_q.toLowerCase()))
        .toList();
    final n = _filled.length;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          elevation: 0,
          title: Text('Terima barang', style: BKText.title),
        ),
        body: ListView(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
          children: [
            Text('Isi jumlah yang datang. Kosongkan yang tidak.', style: BKText.captionN.copyWith(color: BK.ink3)),
            const SizedBox(height: 10),
            if (widget.items.length > 6) ...[
              TextField(
                onChanged: (v) => setState(() => _q = v),
                decoration: _dec('Cari bahan…').copyWith(prefixIcon: const Icon(Icons.search_rounded, size: 20)),
              ),
              const SizedBox(height: 10),
            ],
            BKCard(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
              child: Column(children: [
                for (final (i, it) in list.indexed) ...[
                  if (i > 0) const Divider(height: 1, color: BK.line),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    child: Row(children: [
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(it.name, style: BKText.bodyStrong, maxLines: 1, overflow: TextOverflow.ellipsis),
                          Text(
                            _ReceiveScreenState._stockText(it),
                            style: BKText.micro.copyWith(color: BK.ink3),
                          ),
                        ]),
                      ),
                      const SizedBox(width: 8),
                      SizedBox(
                        width: 92,
                        child: TextField(
                          controller: _c(_qty, it.id),
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          textAlign: TextAlign.right,
                          decoration: _dec('0', suffix: it.unit),
                        ),
                      ),
                      const SizedBox(width: 6),
                      SizedBox(
                        width: 96,
                        child: TextField(
                          controller: _c(_cost, it.id),
                          keyboardType: TextInputType.number,
                          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                          textAlign: TextAlign.right,
                          decoration: _dec(it.costPrice > 0 ? rupiah(it.costPrice.round()) : 'Rp/${it.unit}'),
                        ),
                      ),
                    ]),
                  ),
                ],
              ]),
            ),
            const SizedBox(height: 6),
            Text('Kolom kanan: harga beli per satuan (opsional).', style: BKText.micro.copyWith(color: BK.ink3)),
          ],
        ),
        bottomNavigationBar: SafeArea(
          minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
          child: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(48)),
            onPressed: n == 0 || _saving ? null : _save,
            child: Text(_saving ? 'Menyimpan…' : (n == 0 ? 'Simpan' : 'Simpan $n bahan')),
          ),
        ),
      ),
    );
  }

  static String _stockText(InventoryItem it) =>
      !it.hasMovements && it.stockQty == 0 ? 'Belum diisi' : 'Stok ${it.qtyLabel}';
}
