import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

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
  List<InventoryItem> _ingredients = const []; // bahan baku
  // Tab tampil mengikuti isi (PRD onboarding Stok): Produk | Bahan baku | Menu.
  // Tab yang kosong disembunyikan; toko barang jadi cukup melihat "Produk".
  String _tab = '';
  bool _hideNext = false; // banner langkah berikutnya ditutup (sesi ini)
  List<InventoryItem> _untracked = const []; // belum dilacak
  List<RecipeMenu> _recipeMenus = const []; // menu berbasis resep
  bool _loading = true;
  String? _error;
  bool _paywall = false; // plan tak mendukung (403)

  @override
  void initState() {
    super.initState();
    _load();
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
      _stockHero(),
      const SizedBox(height: 14),
      ..._nextStep(),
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

  // Satu banner = satu langkah berikutnya (menggantikan checklist 1/3).
  List<Widget> _nextStep() {
    if (_hideNext || !_canAdjust || _ingredients.isEmpty || _untracked.isEmpty) return const [];
    final none = _recipeMenus.isEmpty;
    final msg = none
        ? 'Bahan sudah dicatat. Pasang resep ke menu supaya stok bahan terpotong otomatis saat menu terjual.'
        : '${_untracked.length} menu lagi belum pakai resep atau belum dilacak.';
    return [
      Container(
        padding: const EdgeInsets.fromLTRB(12, 10, 6, 6),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: BK.accent.withValues(alpha: 0.25)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.lightbulb_outline_rounded, size: 18, color: BK.accent),
            const SizedBox(width: 8),
            Expanded(child: Text(msg, style: BKText.bodySm.copyWith(color: BK.ink, height: 1.4))),
          ]),
          Row(mainAxisAlignment: MainAxisAlignment.end, children: [
            TextButton(
              onPressed: () => setState(() => _hideNext = true),
              style: TextButton.styleFrom(foregroundColor: BK.ink3),
              child: const Text('Nanti saja'),
            ),
            TextButton(
              onPressed: () => _openTrackPicker(recipeMode: true),
              style: TextButton.styleFrom(foregroundColor: BK.accent),
              child: Text(none ? 'Pasang resep' : 'Lanjutkan',
                  style: const TextStyle(fontWeight: FontWeight.w800)),
            ),
          ]),
        ]),
      ),
      const SizedBox(height: 14),
    ];
  }

  // Kartu harian (paritas web AttentionCards): Perlu dibeli & Menu hampir habis.
  List<Widget> _attention() {
    final buy = [..._ingredients, ..._items]
        .where((e) => (e.status == 'low' || e.status == 'out') && !_fresh(e))
        .toList();
    final menus = _recipeMenus.where((m) => m.portions >= 0 && m.portions <= 5).toList();
    if (buy.isEmpty && menus.isEmpty) return const [];
    Widget chip(String t, bool bad) => Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
          decoration: BoxDecoration(
            color: bad ? BK.critSoft : BK.pendSoft,
            borderRadius: BorderRadius.circular(BK.r20),
          ),
          child: Text(t,
              style: BKText.micro.copyWith(color: bad ? BK.crit : BK.ink, fontWeight: FontWeight.w700)),
        );
    Widget card(String title, String action, VoidCallback onTap, List<Widget> chips, Color border) => Container(
          margin: const EdgeInsets.only(bottom: 10),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.r14),
            border: Border.all(color: border),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text(title, style: BKText.bodyStrong)),
              GestureDetector(
                onTap: onTap,
                child: Text(action, style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
              ),
            ]),
            const SizedBox(height: 8),
            Wrap(spacing: 6, runSpacing: 6, children: chips),
          ]),
        );
    return [
      if (buy.isNotEmpty)
        card('⚠️ Perlu dibeli (${buy.length})', 'Restock', () => setState(() => _tab = buy.first.kind == 'ingredient' ? 'bahan' : 'produk'), [
          for (final e in buy.take(8)) chip('${e.name} · ${e.qtyLabel}', e.status == 'out'),
          if (buy.length > 8) Text('+${buy.length - 8} lagi', style: BKText.micro.copyWith(color: BK.ink3)),
        ], BK.pend.withValues(alpha: 0.35)),
      if (menus.isNotEmpty)
        card('🍽️ Menu hampir habis (${menus.length})', 'Lihat', () => setState(() => _tab = 'menu'), [
          for (final m in menus.take(8))
            chip('${m.name} · ${m.portions == 0 ? 'habis' : '${m.portions.toStringAsFixed(0)} porsi'}', m.portions == 0),
        ], BK.crit.withValues(alpha: 0.25)),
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

  List<Widget> _bahanBody() {
    return [
      if (_canAdjust)
        FilledButton.icon(
          style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(46)),
          onPressed: _addIngredient,
          icon: const Icon(Icons.add_rounded, size: 18),
          label: const Text('Tambah bahan'),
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
        Row(children: [
          Expanded(
            child: Text('BAHAN BAKU',
                style: BKText.hintN.copyWith(fontWeight: FontWeight.w800, letterSpacing: 1)),
          ),
          Text('${_ingredients.length}', style: BKText.hintN.copyWith(fontWeight: FontWeight.w800)),
        ]),
        const SizedBox(height: 8),
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
          child: Column(children: [
            for (int i = 0; i < _ingredients.length; i++) ...[
              _itemRow(_ingredients[i]),
              if (i < _ingredients.length - 1) const Divider(height: 1, color: BK.line),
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
              '${_items.length}',
              style: BKText.hintN.copyWith(fontWeight: FontWeight.w800),
            ),
          ],
        ),
        const SizedBox(height: 8),
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
          child: Column(
            children: [
              for (int i = 0; i < _items.length; i++) ...[
                _itemRow(_items[i]),
                if (i < _items.length - 1)
                  const Divider(height: 1, color: BK.line),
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

  Widget _itemRow(InventoryItem it) {
    final fresh = _fresh(it);
    final (color, label) = fresh ? (BK.ink3, 'Belum diisi') : _statusStyle(it.status);
    return InkWell(
      onTap: () => _showMovements(it),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          it.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.bodyStrong,
                        ),
                      ),
                      if (it.kind == 'ingredient') ...[
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 1,
                          ),
                          decoration: BoxDecoration(
                            color: BK.ink3.withValues(alpha: 0.12),
                            borderRadius: BorderRadius.circular(BK.r4),
                          ),
                          child: Text(
                            'Bahan',
                            style: BKText.micro.copyWith(
                              color: BK.ink2,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: color.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(BK.r20),
                        ),
                        child: Text(
                          label,
                          style: BKText.small.copyWith(
                            color: color,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(it.qtyLabel, style: BKText.hintN),
                    ],
                  ),
                  if (it.hasMargin) ...[
                    const SizedBox(height: 3),
                    Text(
                      'Modal ${rupiah(it.costPrice.round())} · untung ${rupiah(it.margin.round())}'
                      ' (${(it.margin / it.price * 100).round()}%)',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.micro.copyWith(
                        color: it.margin < 0 ? BK.crit : BK.ink3,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            if (_canAdjust) ...[
              if (it.kind == 'ingredient') ...[
                const SizedBox(width: 4),
                IconButton(
                  onPressed: () => _editIngredient(it),
                  visualDensity: VisualDensity.compact,
                  tooltip: 'Edit bahan',
                  icon: const Icon(Icons.edit_outlined, size: 18, color: BK.ink2),
                ),
              ] else ...[
                const SizedBox(width: 4),
                IconButton(
                  onPressed: () => _productMenu(it),
                  visualDensity: VisualDensity.compact,
                  tooltip: 'Lainnya',
                  icon: const Icon(Icons.more_horiz_rounded, size: 20, color: BK.ink2),
                ),
              ],
              const SizedBox(width: 4),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: BK.accent,
                  side: const BorderSide(color: BK.line),
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                ),
                onPressed: () => _restock(it),
                icon: const Icon(Icons.add_rounded, size: 16),
                label: Text(fresh ? 'Isi stok' : 'Stok'),
              ),
            ],
          ],
        ),
      ),
    );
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

  // --- Restock / adjust ---
  Future<void> _restock(InventoryItem it) async {
    final result = await showAdaptiveSheet<_AdjustResult>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _AdjustSheet(item: it),
    );
    if (result == null) return;
    try {
      await _repo.adjust(
        itemId: it.id,
        delta: result.delta,
        reason: result.reason,
        unitCost: result.unitCost,
        note: result.note,
        purchaseUnit: result.buy.label,
        purchaseFactor: result.buy.factor,
        purchase: result.purchase,
      );
      if (!mounted) return;
      BkToast.success(context, result.purchase != null ? 'Stok diperbarui & pembelian dicatat' : 'Stok diperbarui');
      await _load();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  // --- Menu produk dilacak: kartu stok / berhenti lacak (salah pilih) ---
  Future<void> _productMenu(InventoryItem it) async {
    final act = await showAdaptiveSheet<String>(
      context: context,
      maxWidth: kCompactDialogWidth,
      backgroundColor: Colors.transparent,
      builder: (ctx) => BkSheetFrame(
        title: it.name,
        subtitle: 'Stok ${it.qtyLabel}',
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          _MenuGroup(children: [
            _MenuAction(
              icon: Icons.tune_rounded,
              title: 'Pengaturan lacak',
              subtitle: 'Satuan & batas pengingat stok menipis',
              onTap: () => Navigator.pop(ctx, 'settings'),
            ),
            _MenuAction(
              icon: Icons.history_rounded,
              title: 'Lihat kartu stok',
              subtitle: 'Riwayat stok masuk & keluar',
              onTap: () => Navigator.pop(ctx, 'history'),
            ),
          ]),
          const SizedBox(height: 10),
          _MenuGroup(children: [
            _MenuAction(
              icon: Icons.restaurant_menu_rounded,
              title: 'Ubah jadi menu resep',
              subtitle: 'Stok dihitung dari bahan baku',
              onTap: () => Navigator.pop(ctx, 'recipe'),
            ),
            _MenuAction(
              icon: Icons.do_not_disturb_on_outlined,
              title: 'Berhenti lacak stok',
              subtitle: 'Tetap dijual, stok tak dihitung lagi',
              danger: true,
              onTap: () => Navigator.pop(ctx, 'untrack'),
            ),
          ]),
        ]),
      ),
    );
    if (!mounted || act == null) return;
    if (act == 'history') return _showMovements(it);
    if (act == 'recipe') return _convertToRecipe(it);
    if (act == 'settings') {
      final saved = await showAdaptiveSheet<bool>(
        context: context,
        isScrollControlled: true,
        maxWidth: kCompactDialogWidth,
        backgroundColor: Colors.transparent,
        builder: (_) => _TrackSettingsSheet(item: it, repo: _repo),
      );
      if (saved == true && mounted) _load();
      return;
    }
    final yes = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        backgroundColor: BK.card,
        title: Text('Berhenti lacak ${it.name}?', style: BKText.title),
        content: Text(
            'Stok produk ini tidak lagi dihitung & tidak muncul di daftar Stok. Riwayat mutasinya tetap tersimpan, dan bisa dilacak lagi kapan saja.',
            style: BKText.bodyN.copyWith(height: 1.4)),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(d, false),
              style: TextButton.styleFrom(foregroundColor: BK.ink3),
              child: const Text('Batal')),
          TextButton(
              onPressed: () => Navigator.pop(d, true),
              style: TextButton.styleFrom(foregroundColor: BK.crit),
              child: const Text('Berhenti lacak')),
        ],
      ),
    );
    if (yes != true || !mounted) return;
    try {
      await _repo.setTracking(itemId: it.id, track: false);
      if (!mounted) return;
      BkToast.success(context, '${it.name} tidak dilacak lagi');
      await _load();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal', subtitle: '$e');
    }
  }

  // --- Barang jadi → menu resep ---
  Future<void> _convertToRecipe(InventoryItem it) async {
    if (it.stockQty != 0) {
      final yes = await showDialog<bool>(
        context: context,
        builder: (d) => AlertDialog(
          backgroundColor: BK.card,
          title: Text('Ubah ${it.name} jadi menu resep?', style: BKText.title),
          content: Text(
              'Sisa stok ${it.qtyLabel} akan dinolkan saat resep disimpan (tercatat di kartu stok). '
              'Setelah itu tiap terjual memotong stok bahan baku.',
              style: BKText.bodyN.copyWith(height: 1.4)),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(d, false),
                style: TextButton.styleFrom(foregroundColor: BK.ink3),
                child: const Text('Batal')),
            TextButton(onPressed: () => Navigator.pop(d, true), child: const Text('Lanjut isi resep')),
          ],
        ),
      );
      if (yes != true || !mounted) return;
    }
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => RecipeEditorScreen(itemId: it.id, itemName: it.name)),
    );
    if (changed == true && mounted) _load();
  }

  // --- Edit konfigurasi bahan ---
  Future<void> _editIngredient(InventoryItem it) async {
    final saved = await showAdaptiveSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _EditIngredientSheet(item: it, repo: _repo),
    );
    if (saved == true && mounted) _load();
  }

  // --- Kartu stok ---
  Future<void> _showMovements(InventoryItem it) async {
    showAdaptiveSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _MovementsSheet(item: it, repo: _repo),
    );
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
  const _AdjustSheet({required this.item});
  @override
  State<_AdjustSheet> createState() => _AdjustSheetState();
}

class _AdjustSheetState extends State<_AdjustSheet> {
  String _mode = 'restock'; // restock | waste | manual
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

  void _submit() {
    final qty = parseIdNum(_qty.text) ?? 0;
    if (qty <= 0) {
      BkToast.warning(context, 'Isi jumlah dulu');
      return;
    }
    // Konversi ke satuan dasar (mis. 1 kg → 1000 g) sebelum simpan.
    final baseQty = qty * _buy.factor;
    // restock = tambah (+), waste = kurang (−), manual = koreksi (+).
    final delta = _mode == 'waste' ? -baseQty : baseQty;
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

  @override
  Widget build(BuildContext context) {
    final qtyLabel = _mode == 'waste'
        ? 'Jumlah keluar'
        : _mode == 'manual'
            ? 'Hitungan fisik'
            : 'Jumlah masuk';
    return BkSheetFrame(
      title: widget.item.name,
      subtitle: 'Stok saat ini: ${widget.item.qtyLabel}',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _segmented(),
          const SizedBox(height: 16),
          // Paritas web: isi per satuan BELI (kg/liter/lusin/kemasan isi N).
          bkFieldLabel('Diisi per', required: true),
          BuyUnitPicker(
            base: ['g', 'ml'].contains(widget.item.unit) ? widget.item.unit : 'pcs',
            value: _buy,
            onChanged: (u) => setState(() => _buy = u),
          ),
          const SizedBox(height: 12),
          bkFieldLabel(qtyLabel, required: true),
          bkTextField(_qty, 'mis. 2', number: true, suffix: _buy.label),
          if (_buy.factor != 1 && (parseIdNum(_qty.text) ?? 0) > 0)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text('= ${fmtNum((parseIdNum(_qty.text) ?? 0) * _buy.factor)} ${widget.item.unit}',
                  style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
            ),
          if (_mode == 'restock') ...[
            const SizedBox(height: 12),
            bkFieldLabel('Harga beli'),
            bkTextField(_cost, 'mis. 180.000', money: true, prefix: 'Rp', suffix: '/${_buy.label}'),
            if (_showPurchase) _purchaseBlock(),
          ],
          const SizedBox(height: 12),
          bkFieldLabel('Catatan'),
          bkTextField(_note, _mode == 'waste' ? 'mis. tumpah, kedaluwarsa' : 'mis. nota #123'),
          const SizedBox(height: 20),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: BK.accent,
              minimumSize: const Size.fromHeight(48),
            ),
            onPressed: _submit,
            child: const Text('Simpan'),
          ),
        ],
      ),
    );
  }

  Widget _segmented() {
    final opts = [
      ('restock', 'Terima'),
      ('waste', 'Rusak/Buang'),
      ('manual', 'Koreksi'),
    ];
    return Row(
      children: [
        for (final o in opts)
          Expanded(
            child: GestureDetector(
              onTap: () => setState(() => _mode = o.$1),
              child: Container(
                margin: const EdgeInsets.only(right: 6),
                padding: const EdgeInsets.symmetric(vertical: 10),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: _mode == o.$1 ? BK.accentSoft : BK.card2,
                  borderRadius: BorderRadius.circular(BK.r10),
                  border: Border.all(
                    color: _mode == o.$1 ? BK.accent : BK.line,
                  ),
                ),
                child: Text(
                  o.$2,
                  style: BKText.bodySm.copyWith(
                    fontWeight: FontWeight.w800,
                    color: _mode == o.$1 ? BK.accent : BK.ink2,
                  ),
                ),
              ),
            ),
          ),
      ],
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
class _MovementsSheet extends StatelessWidget {
  final InventoryItem item;
  final InventoryRepository repo;
  const _MovementsSheet({required this.item, required this.repo});

  String _reasonLabel(String r) {
    switch (r) {
      case 'restock':
        return 'Terima stok';
      case 'sale':
        return 'Terjual';
      case 'void_return':
        return 'Dikembalikan';
      case 'opname_adjust':
        return 'Penyesuaian opname';
      case 'waste':
        return 'Rusak/Buang';
      default:
        return 'Koreksi';
    }
  }

  static String _fmtNumU(double v) =>
      v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toStringAsFixed(2);

  static String _fmtDate(DateTime d) {
    const bulan = [
      '',
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'Mei',
      'Jun',
      'Jul',
      'Agu',
      'Sep',
      'Okt',
      'Nov',
      'Des',
    ];
    final hh = d.hour.toString().padLeft(2, '0');
    final mm = d.minute.toString().padLeft(2, '0');
    return '${d.day} ${bulan[d.month]} $hh:$mm';
  }

  @override
  Widget build(BuildContext context) {
    return BkDraggableSheet(
      builder: (_, controller) => BkSheetFrame(
        title: item.name,
        subtitle: 'Kartu stok · ${item.qtyLabel}',
        scrollable: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: FutureBuilder<List<StockMovement>>(
                future: repo.movements(item.id),
                builder: (_, snap) {
                  if (!snap.hasData) {
                    return const Center(
                      child: CircularProgressIndicator(color: BK.accent),
                    );
                  }
                  final rows = snap.data!;
                  if (rows.isEmpty) {
                    return Center(
                      child: Text('Belum ada mutasi', style: BKText.hintN),
                    );
                  }
                  // Saldo berjalan: baris terbaru (i=0) berakhir di stok saat ini;
                  // mundur dgn mengurangi delta baris yang lebih baru.
                  final balances = <double>[];
                  double run = item.stockQty;
                  for (int i = 0; i < rows.length; i++) {
                    balances.add(run);
                    run -= rows[i].delta;
                  }
                  return ListView.separated(
                    controller: controller,
                    itemCount: rows.length,
                    separatorBuilder: (_, _) =>
                        const Divider(height: 1, color: BK.line),
                    itemBuilder: (_, i) {
                      final m = rows[i];
                      final pos = m.delta >= 0;
                      final qtyStr = _fmtNumU(m.delta.abs());
                      final meta = [
                        if (m.createdAt != null) _fmtDate(m.createdAt!),
                        if (m.actorName.isNotEmpty) m.actorName,
                        if (m.note.isNotEmpty) m.note,
                      ].join(' · ');
                      return Padding(
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    _reasonLabel(m.reason),
                                    style: BKText.bodyStrong,
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    meta,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: BKText.hintN,
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Text(
                                  '${pos ? '+' : '−'}$qtyStr ${item.unit}',
                                  style: BKText.bodyStrong.copyWith(
                                    fontWeight: FontWeight.w800,
                                    color: pos ? BK.live : BK.crit,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  '→ ${_fmtNumU(balances[i])} ${item.unit}',
                                  style: BKText.micro.copyWith(color: BK.ink3),
                                ),
                              ],
                            ),
                          ],
                        ),
                      );
                    },
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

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
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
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
                Text(
                  it.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.bodyStrong,
                ),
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

  @override
  Widget build(BuildContext context) {
    return BkSheetFrame(
      title: 'Pengaturan lacak',
      subtitle: '${widget.item.name} · stok ${widget.item.qtyLabel}',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          bkFieldLabel('Satuan'),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final u in _units)
                ChoiceChip(
                  label: Text(u),
                  selected: _unit == u,
                  showCheckmark: false,
                  selectedColor: BK.accent,
                  labelStyle: BKText.smallN.copyWith(
                    color: _unit == u ? Colors.white : BK.ink,
                    fontWeight: FontWeight.w600,
                  ),
                  onSelected: _saving
                      ? null
                      : (_) {
                          _custom.text = '';
                          setState(() => _unit = u);
                        },
                ),
            ],
          ),
          const SizedBox(height: 8),
          bkTextField(_custom, 'Satuan lain (opsional), mis. bungkus', enabled: !_saving),
          const SizedBox(height: 14),
          bkFieldLabel('Ingatkan bila tinggal'),
          bkTextField(_threshold, 'mis. 5', number: true, suffix: _unit, enabled: !_saving),
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text('Status jadi "Menipis" saat stok ≤ angka ini. Kosongkan bila tidak perlu.',
                style: BKText.micro.copyWith(color: BK.ink3, height: 1.35)),
          ),
          const SizedBox(height: 14),
          bkFieldLabel('Harga beli (modal)'),
          bkTextField(_cost, 'mis. 2.900', money: true, prefix: 'Rp', suffix: '/$_unit', enabled: !_saving),
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
                'Dipakai menghitung modal & untung penjualan berikutnya. Laporan yang sudah lewat tidak berubah. '
                'Terima stok dengan harga beli juga memperbarui angka ini (rata-rata).',
                style: BKText.micro.copyWith(color: BK.ink3, height: 1.35)),
          ),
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
          if (i > 0) const Divider(height: 1, thickness: 1, indent: 64, color: BK.line),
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
    final fg = danger ? BK.crit : BK.accent;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        child: Row(children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: danger ? BK.crit.withValues(alpha: 0.10) : BK.accentSoft,
              borderRadius: BorderRadius.circular(BK.r10),
            ),
            child: Icon(icon, size: 20, color: fg),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: BKText.bodyLg.copyWith(color: danger ? BK.crit : BK.ink)),
              const SizedBox(height: 2),
              Text(subtitle, style: BKText.captionN),
            ]),
          ),
          Icon(Icons.chevron_right_rounded, size: 20, color: danger ? BK.crit.withValues(alpha: 0.6) : BK.ink3),
        ]),
      ),
    );
  }
}
