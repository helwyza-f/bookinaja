import 'dart:io';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../models/fnb_item.dart';
import '../models/menu_option.dart';
import 'menu_options_screen.dart';
import '../repositories/fnb_repository.dart';
import '../state/fnb_menu_controller.dart';
import '../state/auth_controller.dart';
import '../state/inventory_controller.dart';
import '../repositories/inventory_repository.dart';
import '../models/permissions.dart';
import 'recipe_editor_screen.dart';
import '../theme.dart';
import '../ui/adaptive_sheet.dart';
import '../ui/bk_sheet_frame.dart';
import '../ui/haptics.dart';
import '../ui/toast.dart';
import '../utils/fnb_category.dart';
import '../utils/catalog_labels.dart';
import '../utils/cdn_image.dart';
import '../ui/mascot.dart';
import '../ui/scroll_hide_header.dart';

/// Layar admin: kelola menu F&B. Fokus operasional — toggle Ready/Habis cepat
/// per item, plus tambah/edit lewat form ringkas.
class FnbMenuScreen extends StatelessWidget {
  const FnbMenuScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => FnbMenuController(ctx.read<FnbRepository>()),
      child: const _View(),
    );
  }
}

/// Buka form "Tambah item menu" dari layar mana pun (mis. Kasir) tanpa pindah
/// halaman — biar staf tak perlu keluar ke pengelolaan menu saat ada item yang
/// belum terdaftar. Membuat [FnbMenuController] transient (auto-load kategori)
/// dari [FnbRepository] app-wide, menyimpan, lalu dispose. Mengembalikan item
/// yang berhasil dibuat (null bila batal/gagal); pemanggil me-refresh daftarnya.
Future<FnbItem?> showAddFnbItemSheet(BuildContext context) async {
  final c = FnbMenuController(context.read<FnbRepository>());
  try {
    final result = await showAdaptiveSheet<_FormResult>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _ItemFormSheet(controller: c),
    );
    if (result?.item == null) return null;
    final ok = await c.save(
      result!.item!,
      optionGroupIds: result.optionGroupIds,
      optionOverrides: result.optionOverrides,
      variants: result.variants,
    );
    if (context.mounted) {
      ok
          ? BkToast.success(context, 'Item ditambahkan')
          : BkToast.error(context, c.error ?? 'Gagal menyimpan');
    }
    return ok ? result.item : null;
  } finally {
    c.dispose();
  }
}

class _View extends StatelessWidget {
  const _View();

  @override
  Widget build(BuildContext context) {
    final c = context.watch<FnbMenuController>();
    final auth = context.watch<AuthController>();
    final canCreate = auth.can(Perm.fnbCreate);
    final labels = catalogLabels(auth.businessCategory);
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: Text(labels.title, style: BKText.title),
        actions: [
          if (auth.can(Perm.fnbUpdate))
            TextButton.icon(
              onPressed: () async {
                await Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const MenuOptionsScreen()),
                );
                c.load(silent: true);
              },
              icon: const Icon(Icons.tune_rounded, size: 18),
              label: const Text('Opsi'),
            ),
          const SizedBox(width: 4),
        ],
      ),
      floatingActionButton: (c.state.hasData && canCreate)
          ? FloatingActionButton.extended(
              backgroundColor: BK.accent,
              onPressed: () => _openForm(context, c),
              icon: const Icon(Icons.add, color: Colors.white),
              label: const Text('Tambah item',
                  style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
            )
          : null,
      body: c.state.when(
        loading: () => const LoadingList(),
        error: (e) => StateView(
          mascot: MascotPose.error,
          icon: Icons.wifi_off_rounded,
          color: BK.crit,
          title: 'Gagal memuat ${labels.noun}',
          hint: '$e',
          action: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: c.load,
            child: const Text('Coba lagi'),
          ),
        ),
        data: (_) => _content(context, c),
      ),
    );
  }

  Widget _content(BuildContext context, FnbMenuController c) {
    final grouped = c.grouped;
    // Header (stats + search) auto-hide saat scroll — paritas kasir.
    return ScrollHideHeader(
      background: BK.bg,
      header: _header(context, c),
      child: c.items.isEmpty
              ? StateView(
                  mascot: MascotPose.empty,
                  icon: Icons.ramen_dining_outlined,
                  color: BK.ink3,
                  title: catalogLabels(context.read<AuthController>().businessCategory).emptyTitle,
                  hint: 'Tambahkan item pertama lewat tombol di bawah.',
                  action: context.watch<AuthController>().can(Perm.fnbCreate)
                      ? FilledButton.icon(
                          style: FilledButton.styleFrom(backgroundColor: BK.accent),
                          onPressed: () => _openForm(context, c),
                          icon: const Icon(Icons.add),
                          label: const Text('Tambah item'),
                        )
                      : null,
                )
              : grouped.isEmpty
                  ? const StateView(
                      mascot: MascotPose.noResult,
                      icon: Icons.search_off_rounded,
                      color: BK.ink3,
                      title: 'Tidak ada hasil',
                      hint: 'Coba kata kunci lain.')
                  : ListView(
                      padding: const EdgeInsets.fromLTRB(16, 104, 16, 96),
                      children: [
                        for (final entry in grouped.entries) ...[
                          Padding(
                            padding: const EdgeInsets.fromLTRB(2, 14, 2, 8),
                            child: Row(children: [
                              Text(entry.key.toUpperCase(),
                                  style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
                              const SizedBox(width: 8),
                              Text('${entry.value.length}',
                                  style: BKText.small.copyWith(color: BK.ink3)),
                            ]),
                          ),
                          BKCard(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                            child: Column(children: [
                              for (int i = 0; i < entry.value.length; i++) ...[
                                _ItemRow(
                                  item: entry.value[i],
                                  onToggle: () => _toggle(context, c, entry.value[i]),
                                  onTap: () => _openForm(context, c, item: entry.value[i]),
                                ),
                                if (i < entry.value.length - 1)
                                  const Divider(height: 1, color: BK.line),
                              ],
                            ]),
                          ),
                        ],
                      ],
                    ),
    );
  }

  Widget _header(BuildContext context, FnbMenuController c) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            onChanged: c.search,
            style: BKText.bodyLgN.copyWith(color: BK.ink),
            decoration: InputDecoration(
              hintText: catalogLabels(context.read<AuthController>().businessCategory).searchHint,
              hintStyle: BKText.bodyLgN.copyWith(color: BK.ink3),
              prefixIcon: const Icon(Icons.search, color: BK.ink3, size: 20),
              isDense: true,
              filled: true,
              fillColor: BK.card,
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.rSm),
                borderSide: const BorderSide(color: BK.line),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.rSm),
                borderSide: const BorderSide(color: BK.line),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.rSm),
                borderSide: const BorderSide(color: BK.accent),
              ),
            ),
          ),
          const SizedBox(height: 10),
          // Chip filter kategori (+ Habis) — menggantikan statistik item/habis.
          SizedBox(
            height: 34,
            child: ListView(scrollDirection: Axis.horizontal, children: [
              _chip('Semua', c.total, c.filter == null, () => c.setFilter(null)),
              for (final e in c.categoryCounts.entries)
                _chip(e.key, e.value, c.filter == e.key, () => c.setFilter(e.key)),
              if (c.outOfStock > 0)
                _chip('Habis', c.outOfStock, c.filter == FnbMenuController.outFilter,
                    () => c.setFilter(FnbMenuController.outFilter), warn: true),
            ]),
          ),
        ],
      ),
    );
  }

  Widget _chip(String label, int count, bool on, VoidCallback onTap, {bool warn = false}) {
    final fg = on ? Colors.white : (warn ? BK.pend : BK.ink2);
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: Material(
        color: on ? (warn ? BK.pend : BK.accent) : (warn ? BK.pendSoft : BK.card),
        shape: StadiumBorder(side: BorderSide(color: on ? Colors.transparent : (warn ? BK.pend.withValues(alpha: .35) : BK.line))),
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: () {
            BkHaptic.selection();
            onTap();
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Text(label, style: BKText.bodySmN.copyWith(color: fg, fontWeight: FontWeight.w700)),
              const SizedBox(width: 6),
              Text('$count', style: BKText.captionN.copyWith(color: on ? Colors.white70 : BK.ink3)),
            ]),
          ),
        ),
      ),
    );
  }

  Future<void> _toggle(BuildContext context, FnbMenuController c, FnbItem item) async {
    BkHaptic.selection();
    final ok = await c.toggleAvailability(item);
    if (!context.mounted) return;
    if (!ok) BkToast.error(context, c.error ?? 'Gagal mengubah status');
  }

  Future<void> _openForm(BuildContext context, FnbMenuController c, {FnbItem? item}) async {
    final result = await showAdaptiveSheet<_FormResult>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _ItemFormSheet(
        controller: c,
        existing: item,
      ),
    );
    if (result == null || !context.mounted) return;
    if (result.deleted) {
      final ok = await c.remove(item!);
      if (!context.mounted) return;
      ok
          ? BkToast.success(context, 'Item dihapus')
          : BkToast.error(context, c.error ?? 'Gagal menghapus');
      return;
    }
    final ok = await c.save(
      result.item!,
      optionGroupIds: result.optionGroupIds,
      optionOverrides: result.optionOverrides,
      variants: result.variants,
    );
    if (!context.mounted) return;
    ok
        ? BkToast.success(context, item == null ? 'Item ditambahkan' : 'Item disimpan')
        : BkToast.error(context, c.error ?? 'Gagal menyimpan');
  }
}

int _optCount(FnbItem item) =>
    item.optionGroups.isNotEmpty ? item.optionGroups.length : item.optionGroupNames.length;

class _ItemRow extends StatelessWidget {
  final FnbItem item;
  final VoidCallback onToggle;
  final VoidCallback onTap;
  const _ItemRow({required this.item, required this.onToggle, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final ready = item.isAvailable;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Row(children: [
          _thumb(),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(item.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700, color: ready ? BK.ink : BK.ink3, decoration: ready ? null : TextDecoration.lineThrough, decorationColor: BK.ink3)),
              const SizedBox(height: 2),
              Row(children: [
                Flexible(
                  child: Text(
                    [
                      'Rp ${rupiah(item.price)}',
                      if (item.variants.isNotEmpty) '${item.variants.length} varian',
                    ].join(' · '),
                    style: BKText.bodySm,
                  ),
                ),
                // Opsi cukup penanda ringkas; detail di form/Opsi menu.
                if (_optCount(item) > 0) ...[
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r8)),
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                      const Icon(Icons.tune_rounded, size: 11, color: BK.ink3),
                      const SizedBox(width: 3),
                      Text('${_optCount(item)} opsi', style: BKText.captionN),
                    ]),
                  ),
                ],
              ]),
            ]),
          ),
          const SizedBox(width: 8),
          Column(mainAxisSize: MainAxisSize.min, children: [
            Switch(
              value: ready,
              activeThumbColor: BK.live,
              onChanged: (_) => onToggle(),
            ),
            Text(ready ? 'Ready' : 'Habis',
                style: BKText.micro.copyWith(fontWeight: FontWeight.w700, color: ready ? BK.live : BK.pend)),
          ]),
        ]),
      ),
    );
  }

  Widget _thumb() {
    final url = item.imageUrl;
    if (url == null || url.isEmpty) {
      return Container(
        width: 44,
        height: 44,
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
        child: const Icon(Icons.ramen_dining_outlined, color: BK.ink3, size: 20),
      );
    }
    return ClipRRect(
      borderRadius: BorderRadius.circular(BK.rSm),
      child: Image.network(cdnImage(url, width: 44), width: 44, height: 44, fit: BoxFit.cover,
          errorBuilder: (_, _, _) => Container(
                width: 44,
                height: 44,
                color: BK.card2,
                child: const Icon(Icons.broken_image_outlined, color: BK.ink3, size: 20),
              )),
    );
  }
}

class _FormResult {
  final FnbItem? item;
  final bool deleted;
  // Grup opsi yg dipilih di form (null = tidak diubah).
  final List<String>? optionGroupIds;
  final List<Map<String, dynamic>>? optionOverrides;
  final Map<String, dynamic>? variants; // null = tidak diubah
  const _FormResult({this.item, this.deleted = false, this.optionGroupIds, this.optionOverrides, this.variants});
}

class _ItemFormSheet extends StatefulWidget {
  final FnbMenuController controller;
  final FnbItem? existing;
  const _ItemFormSheet({required this.controller, this.existing});

  @override
  State<_ItemFormSheet> createState() => _ItemFormSheetState();
}

class _ItemFormSheetState extends State<_ItemFormSheet> {
  final _picker = ImagePicker();
  late final TextEditingController _name;
  late final TextEditingController _price;
  late final TextEditingController _desc;
  late String _category;
  String? _imageUrl;
  String? _localPreview;
  bool _available = true;
  bool _uploading = false;
  bool _saving = false;
  // Inventory (stok). Harga beli TIDAK di sini — diisi saat "Terima stok".
  bool _track = false; // kelola stok aktif (stok satuan ATAU berbasis resep)
  bool _recipeMode = false; // true → tipe berbasis resep bahan baku
  bool _hadRecipe = false; // status resep saat form dibuka (utk cleanup)
  late final TextEditingController _unit;
  late final TextEditingController _threshold;

  bool get _isEdit => widget.existing != null;

  // Opsi bersama (Wadah/Cup …): null = belum diubah → ikut tautan yg ada.
  MenuOptionCatalog? _optCatalog;
  List<String>? _optSel;
  // Harga khusus opsi (choiceId → "2750"; kosong = default). null = tak diubah.
  Map<String, String>? _optOverrides;
  // Grup yg bagian "harga khusus"-nya dibuka (default tertutup).
  final Set<String> _ovOpen = {};
  // Varian (Fase 3).
  late final TextEditingController _variantDefault;
  final List<_VariantDraft> _variantRows = [];
  bool _variantsDirty = false;

  Map<String, String> _initialOverrides(MenuOptionCatalog cat) {
    final out = <String, String>{};
    for (final g in widget.existing?.optionGroups ?? const <MenuOptionGroup>[]) {
      final def = cat.groups.where((x) => x.id == g.id).firstOrNull;
      for (final c in g.choices) {
        final d = def?.choices.where((x) => x.id == c.id).firstOrNull;
        if (d != null && d.priceDelta != c.priceDelta) out[c.id] = '${c.priceDelta}';
      }
    }
    // Harga khusus per varian: kunci "choiceId@variantId".
    for (final v in widget.existing?.variants ?? const <MenuVariant>[]) {
      if (v.isDefault) continue;
      v.optionOverrides.forEach((cid, d) => out['$cid@${v.id}'] = '$d');
    }
    return out;
  }

  Future<void> _loadOptions() async {
    final cat = await widget.controller.optionCatalog();
    if (mounted && cat != null) setState(() => _optCatalog = cat);
  }

  // F&B → chip kategori kanonik (Makanan/Minuman/Snack) + default "Makanan";
  // non-F&B → tanpa kanonik, kategori bebas lewat "+ Baru".
  late final bool _isFnb;
  late final CatalogLabels _labels;

  @override
  void initState() {
    super.initState();
    _labels = catalogLabels(context.read<AuthController>().businessCategory);
    _isFnb = _labels.isFnb;
    final e = widget.existing;
    _name = TextEditingController(text: e?.name ?? '');
    _price = TextEditingController(text: e != null && e.price > 0 ? rupiah(e.price) : '');
    _category = _initialCategory(e?.category);
    _desc = TextEditingController(text: e?.description ?? '');
    _imageUrl = e?.imageUrl;
    _available = e?.isAvailable ?? true;
    _hadRecipe = e?.hasRecipe ?? false;
    _recipeMode = _hadRecipe;
    _track = (e?.trackStock ?? false) || _hadRecipe;
    _unit = TextEditingController(text: e?.unit ?? 'pcs');
    _threshold = TextEditingController(
      text: (e?.lowStockThreshold != null) ? _fmtNum(e!.lowStockThreshold!) : '',
    );
    _loadOptions();
    final vs = e?.variants ?? const <MenuVariant>[];
    _variantDefault = TextEditingController(
      text: vs.where((v) => v.isDefault).firstOrNull?.name ?? 'Reguler',
    );
    for (final v in vs.where((v) => !v.isDefault)) {
      _variantRows.add(_VariantDraft(
        id: v.id,
        name: v.name,
        price: v.price,
        available: v.isAvailable,
        track: v.trackStock,
        hasRecipe: v.hasRecipe,
      ));
    }
  }

  static String _fmtNum(double v) => v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toStringAsFixed(2);

  @override
  void dispose() {
    _name.dispose();
    _price.dispose();
    _desc.dispose();
    _unit.dispose();
    _threshold.dispose();
    _variantDefault.dispose();
    for (final v in _variantRows) {
      v.dispose();
    }
    super.dispose();
  }

  Future<void> _pickImage() async {
    try {
      // maxWidth 1080: Cloudflare resize di edge menangani downscale per konteks,
      // jadi original tak perlu besar — hemat upload & storage.
      final x = await _picker.pickImage(source: ImageSource.gallery, imageQuality: 78, maxWidth: 1080);
      if (x == null) return;
      setState(() {
        _uploading = true;
        _localPreview = x.path;
      });
      final url = await widget.controller.uploadImage(x.path);
      if (!mounted) return;
      setState(() {
        _imageUrl = url;
        _uploading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _uploading = false);
      BkToast.error(context, 'Gagal upload foto', subtitle: '$e');
    }
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      BkToast.warning(context, 'Nama item wajib diisi');
      return;
    }
    final price = int.tryParse(_price.text.trim().replaceAll('.', '')) ?? 0;
    if (price <= 0) {
      BkToast.warning(context, 'Harga harus lebih dari 0');
      return;
    }
    setState(() => _saving = true);
    // Tipe berbasis resep → item tak melacak stok sendiri (dikontrol resep).
    final simpleTrack = _track && !_recipeMode;
    // Item keluar dari mode resep (dimatikan / pindah ke stok satuan) → buang resep.
    if (_hadRecipe && !(_track && _recipeMode)) {
      try {
        await context.read<InventoryRepository>().deleteRecipe(widget.existing!.id);
      } catch (_) {/* best-effort; abaikan bila sudah tak ada */}
    }
    final base = widget.existing ?? const FnbItem(id: '');
    final unit = _unit.text.trim().isEmpty ? 'pcs' : _unit.text.trim();
    final threshold = double.tryParse(_threshold.text.trim().replaceAll(',', '.'));
    final item = base.copyWith(
      name: name,
      price: price,
      category: _category,
      description: _desc.text.trim(),
      imageUrl: _imageUrl,
      isAvailable: _available,
      trackStock: simpleTrack,
      unit: unit,
      // costPrice tak diubah dari editor — diperbarui saat "Terima stok".
      lowStockThreshold: simpleTrack ? threshold : null,
      clearThreshold: !simpleTrack || threshold == null,
    );
    if (!mounted) return;
    final cat = _optCatalog;
    final overridesDirty = _optOverrides != null && cat != null;
    Navigator.of(context).pop(_FormResult(
      item: item,
      // Harga khusus butuh daftar grup juga (server menyimpan keduanya sekaligus).
      optionGroupIds: _optSel ?? (overridesDirty ? cat.groupIdsForItem(widget.existing?.id, _category) : null),
      optionOverrides: overridesDirty
          ? [
              for (final e in _optOverrides!.entries)
                if (e.value.isNotEmpty)
                  {
                    'choice_id': e.key.split('@').first,
                    'price_delta': int.tryParse(e.value.replaceAll('.', '')) ?? 0,
                    if (e.key.contains('@')) 'item_id': e.key.split('@').last,
                  },
            ]
          : null,
      variants: _variantsDirty
          ? {
              'default_name': _variantDefault.text.trim().isEmpty ? 'Reguler' : _variantDefault.text.trim(),
              'variants': [
                for (final v in _variantRows)
                  if (v.name.text.trim().isNotEmpty)
                    {
                      if (v.id != null) 'id': v.id,
                      'name': v.name.text.trim(),
                      'price': int.tryParse(v.price.text.replaceAll('.', '').trim()) ?? 0,
                      'is_available': v.available,
                      'track_stock': v.track,
                    },
              ],
            }
          : null,
    ));
  }

  Future<void> _confirmDelete() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Hapus item?', style: BKText.title),
        content: Text('“${widget.existing!.name}” akan dihapus permanen dari ${_labels.noun}.',
            style: BKText.bodyN),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx, false), child: const Text('Batal')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.crit),
            onPressed: () => Navigator.pop(dctx, true),
            child: const Text('Hapus'),
          ),
        ],
      ),
    );
    if (ok == true && mounted) Navigator.of(context).pop(const _FormResult(deleted: true));
  }

  void _onPriceChanged(String v) {
    final digits = v.replaceAll(RegExp(r'[^0-9]'), '');
    final formatted = digits.isEmpty ? '' : rupiah(int.parse(digits));
    if (formatted == _price.text) return;
    _price.value = TextEditingValue(
      text: formatted,
      selection: TextSelection.collapsed(offset: formatted.length),
    );
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    final maxHeight = MediaQuery.of(context).size.height * 0.92;
    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxHeight),
        child: Container(
          decoration: const BoxDecoration(
            color: BK.bg,
            borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22)),
          ),
          child: SafeArea(
            top: false,
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              // ── Header tetap ──
              const SizedBox(height: 10),
              Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2))),
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 12, 8, 8),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(_isEdit ? 'Edit item' : 'Tambah item',
                          style: BKText.t17),
                      const SizedBox(height: 1),
                      Text(_labels.title, style: BKText.hintN),
                    ]),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: const Icon(Icons.close_rounded, color: BK.ink3),
                  ),
                ]),
              ),
              const Divider(height: 1, color: BK.line),
              // ── Konten scroll ──
              Flexible(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    // Foto (kotak) + ajakan di sampingnya.
                    Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
                      _imageZone(),
                      const SizedBox(width: 14),
                      if (_imageUrl == null && _localPreview == null && !_uploading)
                        Expanded(
                          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text('Tambah foto ${_labels.noun}',
                                style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
                            SizedBox(height: 3),
                            Text('${_labels.nounCap} berfoto lebih menonjol di katalog kasir',
                                style: BKText.hintN.copyWith(height: 1.3)),
                          ]),
                        )
                      else
                        Expanded(
                          child: Text('Ketuk foto untuk ganti atau hapus',
                              style: BKText.hintN.copyWith(height: 1.3)),
                        ),
                    ]),
                    const SizedBox(height: 14),
                    // Nama & Harga sebaris (kiri–kanan).
                    Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Expanded(flex: 3, child: _field('Nama item', _name, hint: _isFnb ? 'mis. Nasi Goreng' : 'mis. Paket cuci')),
                      const SizedBox(width: 12),
                      Expanded(flex: 2, child: _field(_variantRows.isNotEmpty ? 'Harga ${_variantDefault.text.trim().isEmpty ? 'Reguler' : _variantDefault.text.trim()} (Rp)' : 'Harga (Rp)', _price, hint: '25.000', keyboard: TextInputType.number, onChanged: _onPriceChanged)),
                    ]),
                    const SizedBox(height: 14),
                    _categorySelector(),
                    const SizedBox(height: 14),
                    _field('Deskripsi (opsional)', _desc, hint: 'Catatan singkat ${_labels.noun}', maxLines: 2),
                    const SizedBox(height: 14),
                    // Opsi (paling sering dipakai, mis. Gelas/Cup) di atas Varian.
                    if (_optCatalog != null) ...[
                      _optionsSection(_optCatalog!),
                      const SizedBox(height: 12),
                    ],
                    _variantsSection(),
                    const SizedBox(height: 12),
                    _availabilityToggle(),
                    // Bagian stok hanya muncul bila modul Stok & Inventory aktif.
                    if (context.watch<InventoryController>().enabled) ...[
                      const SizedBox(height: 14),
                      _stockSection(),
                    ],
                  ]),
                ),
              ),
              // ── Footer aksi sticky ──
              Container(
                padding: const EdgeInsets.fromLTRB(18, 10, 18, 12),
                decoration: const BoxDecoration(color: BK.bg, border: Border(top: BorderSide(color: BK.line))),
                child: Row(children: [
                  if (_isEdit) ...[
                    OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: BK.crit,
                        side: const BorderSide(color: BK.critSoft),
                        padding: const EdgeInsets.symmetric(vertical: 15, horizontal: 16),
                      ),
                      onPressed: _saving ? null : _confirmDelete,
                      child: const Icon(Icons.delete_outline, size: 20),
                    ),
                    const SizedBox(width: 10),
                  ],
                  Expanded(
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                          backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 15)),
                      onPressed: (_saving || _uploading) ? null : _submit,
                      child: _saving
                          ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                          : Text(_isEdit ? 'Simpan perubahan' : 'Tambah item',
                              style: const TextStyle(fontWeight: FontWeight.w700)),
                    ),
                  ),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }

  /// Zona foto full-width. Kosong → area besar bergaya "drop zone" (highlight
  /// aksen) yang jelas mengajak isi foto. Terisi → preview lebar dengan aksi
  /// Ganti / Hapus overlay. Foto berdampak besar di katalog kasir → sengaja
  /// diberi bobot visual paling atas di form.
  /// Kotak foto (square) — kompak, bukan full-width. Kosong → ajakan aksen;
  /// terisi → preview + badge hapus di pojok, ketuk untuk ganti.
  Widget _imageZone() {
    const size = 88.0;
    final preview = _localPreview;
    final hasImage = !_uploading && (preview != null || (_imageUrl != null && _imageUrl!.isNotEmpty));

    Widget inner;
    if (_uploading) {
      inner = const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: BK.accent)));
    } else if (hasImage) {
      inner = ClipRRect(
        borderRadius: BorderRadius.circular(BK.r16),
        child: preview != null
            ? Image.file(File(preview), fit: BoxFit.cover, width: size, height: size)
            : Image.network(cdnImage(_imageUrl, width: 88), fit: BoxFit.cover, width: size, height: size,
                errorBuilder: (_, _, _) => const Icon(Icons.broken_image_outlined, color: BK.ink3)),
      );
    } else {
      inner = Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        Icon(Icons.add_a_photo_outlined, color: BK.accent, size: 24),
        SizedBox(height: 4),
        Text('Foto', style: BKText.micro.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
      ]);
    }

    return GestureDetector(
      onTap: _uploading ? null : _pickImage,
      child: Stack(clipBehavior: Clip.none, children: [
        Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            color: hasImage ? BK.card : BK.accentSoft,
            borderRadius: BorderRadius.circular(BK.r16),
            border: Border.all(color: BK.accent.withValues(alpha: hasImage ? .35 : .45), width: 1.4),
          ),
          child: inner,
        ),
        if (hasImage)
          Positioned(
            top: -6, right: -6,
            child: GestureDetector(
              onTap: () => setState(() {
                _imageUrl = null;
                _localPreview = null;
              }),
              child: Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(
                  color: BK.crit,
                  shape: BoxShape.circle,
                  border: Border.all(color: BK.bg, width: 2),
                ),
                child: const Icon(Icons.close_rounded, size: 12, color: Colors.white),
              ),
            ),
          ),
      ]),
    );
  }

  /// Kategori awal: item baru default "Makanan" (F&B) atau kosong (non-F&B);
  /// edit → ternormalisasi.
  String _initialCategory(String? raw) => (raw ?? '').trim().isEmpty
      ? (_isFnb ? 'Makanan' : '')
      : normalizeFnbCategory(raw);

  /// Kategori kustom yang dibuat lewat dialog dalam sesi form ini (belum
  /// tersimpan di item mana pun, jadi tak muncul di controller.categories).
  final _adhocCategories = <String>{};

  /// Opsi chip = 3 kanonik + kategori tenant yang sudah ada (dari item lain) +
  /// kategori ad-hoc sesi ini + kategori item saat ini bila di luar daftar.
  /// Semua ternormalisasi & dedup, urutan: kanonik dulu lalu sisanya A–Z.
  List<String> get _categoryOptions {
    final canonical = _isFnb ? [...fnbCategories] : <String>[];
    final extras = <String>{};
    for (final raw in widget.controller.categories) {
      final norm = normalizeFnbCategory(raw);
      if (!canonical.contains(norm)) extras.add(norm);
    }
    extras.addAll(_adhocCategories);
    if (!canonical.contains(_category) && _category.trim().isNotEmpty) {
      extras.add(_category);
    }
    final sortedExtras = extras.toList()..sort();
    return [...canonical, ...sortedExtras];
  }

  Widget _categorySelector() {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('Kategori', style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
      const SizedBox(height: 7),
      Wrap(spacing: 8, runSpacing: 8, children: [
        for (final cat in _categoryOptions) _categoryChip(cat),
        _addCategoryChip(),
      ]),
    ]);
  }

  /// Chip "+ Baru" — buka dialog input kategori kustom.
  Widget _addCategoryChip() {
    return GestureDetector(
      onTap: _promptNewCategory,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: BK.accent.withValues(alpha: .4)),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.add_rounded, size: 15, color: BK.accent),
          SizedBox(width: 4),
          Text('Baru',
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.accent, letterSpacing: .3)),
        ]),
      ),
    );
  }

  Future<void> _promptNewCategory() async {
    final ctrl = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Kategori baru', style: BKText.title),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          textCapitalization: TextCapitalization.words,
          style: BKText.bodyLgN.copyWith(color: BK.ink),
          decoration: InputDecoration(
            hintText: 'mis. Barista Signature',
            hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
            filled: true,
            fillColor: BK.bg,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.accent),
            ),
          ),
          onSubmitted: (v) => Navigator.pop(dctx, v),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx), child: const Text('Batal')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () => Navigator.pop(dctx, ctrl.text),
            child: const Text('Tambah'),
          ),
        ],
      ),
    );
    if (name == null) return;
    final norm = normalizeFnbCategory(name);
    if (norm.trim().isEmpty || norm == 'Lainnya') return;
    setState(() {
      _adhocCategories.add(norm);
      _category = norm; // langsung terpilih
    });
  }

  Widget _categoryChip(String cat) {
    final on = _category == cat;
    return GestureDetector(
      onTap: () => setState(() => _category = cat),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 120),
        padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 10),
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (on) ...[
            const Icon(Icons.check_rounded, size: 15, color: Colors.white),
            const SizedBox(width: 5),
          ],
          Text(cat,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: on ? Colors.white : BK.ink2, letterSpacing: .3)),
        ]),
      ),
    );
  }

  /// Bagian Opsi — paritas ItemOptionsSection web.
  /// Harga khusus per menu: tertutup default — link ringkas; terisi → ringkasan.
  Widget _overrideBlock(MenuOptionCatalog cat, MenuOptionGroup g, List<MenuVariant> variants) {
    final ov = _optOverrides ?? _initialOverrides(cat);
    final ids = g.choices.map((c) => c.id).toSet();
    final set = ov.entries.where((e) => ids.contains(e.key.split('@').first) && e.value.isNotEmpty).toList();
    final open = _ovOpen.contains(g.id);
    String nameOf(String key) {
      final parts = key.split('@');
      final c = g.choices.where((x) => x.id == parts.first).firstOrNull?.name ?? '';
      final v = parts.length > 1 ? variants.where((x) => x.id == parts[1]).firstOrNull?.name : null;
      return v == null ? c : '$c ($v)';
    }
    final summary = set.isEmpty
        ? 'Atur harga khusus ${g.name} di menu ini'
        : 'Harga khusus: ${set.map((e) => '${nameOf(e.key)} +${rupiah(int.tryParse(e.value) ?? 0)}').join(', ')}';
    return Padding(
      padding: const EdgeInsets.only(bottom: 8, right: 6),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        InkWell(
          onTap: () => setState(() => open ? _ovOpen.remove(g.id) : _ovOpen.add(g.id)),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(children: [
              Flexible(
                child: Text(summary,
                    style: BKText.captionN.copyWith(color: set.isEmpty ? BK.accent : BK.ink2, fontWeight: FontWeight.w600)),
              ),
              Icon(open ? Icons.expand_less_rounded : Icons.chevron_right_rounded, size: 16, color: BK.ink3),
            ]),
          ),
        ),
        if (open) ...[
          Text('Kosong = ikut harga default${variants.isNotEmpty ? '; baris varian menimpa harga menu' : ''}.',
              style: BKText.captionN),
          const SizedBox(height: 4),
          for (final c in g.choices.where((c) => c.isActive)) ...[
            _overrideRow(cat, c.id, c.name, 'ikut ${rupiah(c.priceDelta)}'),
            for (final v in variants)
              Padding(
                padding: const EdgeInsets.only(left: 12),
                child: _overrideRow(cat, '${c.id}@${v.id}', '↳ varian ${v.name}',
                    'ikut ${rupiah(int.tryParse(ov[c.id] ?? '') ?? c.priceDelta)}'),
              ),
          ],
        ],
      ]),
    );
  }

  Widget _overrideRow(MenuOptionCatalog cat, String key, String label, String hint) {
    return Row(children: [
      Expanded(child: Text(label, style: BKText.bodySmN)),
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: SizedBox(
        width: 120,
        child: TextFormField(
          key: ValueKey('ov-$key'),
          initialValue: (_optOverrides ?? _initialOverrides(cat))[key] ?? '',
          keyboardType: TextInputType.number,
          textAlign: TextAlign.right,
          style: BKText.bodySmN.copyWith(color: BK.ink),
          // Gaya kotak seperti field lain di form; placeholder "ikut 2.750".
          decoration: InputDecoration(
            isDense: true,
            prefixText: '+Rp ',
            prefixStyle: BKText.captionN,
            hintText: hint,
            hintStyle: BKText.captionN,
            filled: true,
            fillColor: BK.card2,
            contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r8), borderSide: BorderSide.none),
          ),
          onChanged: (v) {
            final m = Map<String, String>.from(_optOverrides ?? _initialOverrides(cat));
            final digits = v.replaceAll(RegExp(r'\D'), '');
            if (digits.isEmpty) {
              m.remove(key);
            } else {
              m[key] = digits;
            }
            setState(() => _optOverrides = m);
          },
        ),
      ),
      ),
    ]);
  }

  Widget _optionsSection(MenuOptionCatalog cat) {
    final variants = (widget.existing?.variants ?? const <MenuVariant>[]).where((v) => !v.isDefault).toList();
    final groups = cat.groups.where((g) => g.isActive).toList();
    final selected = _optSel ?? cat.groupIdsForItem(widget.existing?.id, _category);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(14, 10, 8, 6),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Expanded(child: Text('Opsi', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700))),
            TextButton(
              onPressed: () async {
                await Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const MenuOptionsScreen()),
                );
                _loadOptions();
              },
              child: const Text('Kelola opsi'),
            ),
          ]),
          if (groups.isEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8, right: 6),
              child: Text(
                'Belum ada grup opsi. Buat di Kelola opsi, mis. Wadah: Gelas / Cup +Rp2.750.',
                style: BKText.captionN,
              ),
            )
          else
            for (final g in groups)
              Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(g.name, style: BKText.bodyN.copyWith(color: BK.ink)),
                    Text(
                      g.choices
                          .where((c) => c.isActive)
                          .map((c) => c.priceDelta > 0 ? '${c.name} ${formatDelta(c.priceDelta)}' : c.name)
                          .join(' · '),
                      style: BKText.captionN,
                    ),
                  ]),
                ),
                Switch(
                  value: selected.contains(g.id),
                  activeThumbColor: BK.accent,
                  onChanged: (v) => setState(() {
                    _optSel = v ? [...selected, g.id] : selected.where((id) => id != g.id).toList();
                  }),
                ),
              ]),
          for (final g in groups)
            if (selected.contains(g.id) && g.choices.any((c) => c.priceDelta > 0)) _overrideBlock(cat, g, variants),
        ],
      ),
    );
  }

  /// Bagian Varian — paritas VariantsSection web. Menu ini = varian default;
  /// tiap varian lain = item sendiri (harga, stok & resep sendiri).
  Widget _variantsSection() {
    final canStock = context.read<AuthController>().hasFeature('inventory');
    InputDecoration deco(String hint) => InputDecoration(
          isDense: true,
          hintText: hint,
          hintStyle: BKText.bodySmN,
          filled: true,
          fillColor: BK.card2,
          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r8), borderSide: BorderSide.none),
        );
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(14, 10, 10, 6),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Varian', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
        Text('Ukuran/jenis dgn harga sendiri, mis. Reguler & 1L. Stok & resep diatur per varian.',
            style: BKText.captionN),
        if (_variantRows.isNotEmpty) ...[
          const SizedBox(height: 10),
          Row(children: [
            Expanded(
              child: TextField(
                controller: _variantDefault,
                onChanged: (_) => setState(() => _variantsDirty = true),
                style: BKText.bodySmN.copyWith(color: BK.ink),
                decoration: deco('Reguler'),
              ),
            ),
            const SizedBox(width: 8),
            Text('= harga di atas', style: BKText.captionN),
          ]),
          for (final v in _variantRows)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(
                    child: TextField(
                      controller: v.name,
                      onChanged: (_) => _variantsDirty = true,
                      style: BKText.bodySmN.copyWith(color: BK.ink),
                      decoration: deco('mis. 1L'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 110,
                    child: TextField(
                      controller: v.price,
                      keyboardType: TextInputType.number,
                      textAlign: TextAlign.right,
                      onChanged: (_) => _variantsDirty = true,
                      style: BKText.bodySmN.copyWith(color: BK.ink),
                      decoration: deco('Rp 0'),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Hapus varian',
                    visualDensity: VisualDensity.compact,
                    onPressed: () => setState(() {
                      _variantRows.remove(v);
                      v.dispose();
                      _variantsDirty = true;
                    }),
                    icon: const Icon(Icons.delete_outline_rounded, size: 20, color: BK.ink3),
                  ),
                ]),
                Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 4, children: [
                  Switch(
                    value: v.available,
                    activeThumbColor: BK.live,
                    onChanged: (x) => setState(() {
                      v.available = x;
                      _variantsDirty = true;
                    }),
                  ),
                  Text(v.available ? 'Ready' : 'Habis', style: BKText.captionN),
                  if (canStock) ...[
                    const SizedBox(width: 8),
                    Switch(
                      value: v.track,
                      activeThumbColor: BK.accent,
                      onChanged: (x) => setState(() {
                        v.track = x;
                        _variantsDirty = true;
                      }),
                    ),
                    Text('Lacak stok', style: BKText.captionN),
                    const SizedBox(width: 8),
                    if (v.id != null)
                      TextButton(
                        onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                          builder: (_) => RecipeEditorScreen(
                            itemId: v.id!,
                            itemName: '${_name.text.trim()} ${v.name.text.trim()}'.toUpperCase(),
                            itemPrice: int.tryParse(v.price.text.replaceAll('.', '').trim()) ?? 0,
                          ),
                        )),
                        child: Text(v.hasRecipe ? 'Ubah resep' : 'Atur resep'),
                      )
                    else
                      Text('Simpan dulu utk atur resep', style: BKText.captionN),
                  ],
                ]),
              ]),
            ),
        ],
        Wrap(spacing: 4, children: [
          TextButton.icon(
            onPressed: () => setState(() {
              _variantRows.add(_VariantDraft());
              _variantsDirty = true;
            }),
            icon: const Icon(Icons.add_rounded, size: 18),
            label: const Text('Tambah varian'),
          ),
          TextButton.icon(
            onPressed: _mergeExisting,
            icon: const Icon(Icons.call_merge_rounded, size: 18),
            label: const Text('Jadikan menu lain varian'),
          ),
        ]),
      ]),
    );
  }

  /// Gabungkan menu lama jadi varian (mis. "BW CLASSIC 1L" → varian 1L):
  /// riwayat penjualan, stok & resepnya ikut pindah.
  Future<void> _mergeExisting() async {
    final taken = {widget.existing?.id, ..._variantRows.map((v) => v.id)};
    final candidates = widget.controller.items
        .where((i) => !taken.contains(i.id) && i.variants.isEmpty)
        .toList();
    final picked = await showAdaptiveSheet<FnbItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => BkSheetFrame(
        title: 'Jadikan menu lain varian',
        subtitle: 'Mis. BW CLASSIC 1L → varian 1L dari BW CLASSIC. Riwayat penjualan, stok & resepnya ikut.',
        child: Column(children: [
          if (candidates.isEmpty) Text('Tidak ada menu lain.', style: BKText.bodySmN),
          for (final i in candidates)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(i.name, style: BKText.bodyN.copyWith(color: BK.ink)),
              trailing: Text('Rp ${rupiah(i.price)}', style: BKText.captionN),
              onTap: () => Navigator.of(ctx).pop(i),
            ),
        ]),
      ),
    );
    if (picked == null || !mounted) return;
    final p = _name.text.trim().toLowerCase();
    final n = picked.name;
    final label = p.isNotEmpty && n.toLowerCase().startsWith(p) ? n.substring(p.length).trim() : n;
    setState(() {
      _variantRows.add(_VariantDraft(
        id: picked.id,
        name: label.isEmpty ? n : label,
        price: picked.price,
        available: picked.isAvailable,
        track: picked.trackStock,
        hasRecipe: picked.hasRecipe,
      ));
      _variantsDirty = true;
    });
  }

  Widget _availabilityToggle() {
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 6, 8, 6),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Row(children: [
        Icon(_available ? Icons.check_circle_outline : Icons.remove_circle_outline,
            size: 20, color: _available ? BK.live : BK.pend),
        const SizedBox(width: 10),
        Expanded(
          child: Text(_available ? 'Ready — tersedia dijual' : 'Habis — disembunyikan dari kasir',
              style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w600)),
        ),
        Switch(
          value: _available,
          activeThumbColor: BK.live,
          onChanged: (v) => setState(() => _available = v),
        ),
      ]),
    );
  }

  // Bagian inventory: aktifkan pelacakan stok + satuan, ambang menipis, harga beli.
  // Jumlah stok TIDAK diedit di sini — via "Terima stok" di layar Inventory.
  Widget _stockSection() {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const Icon(Icons.inventory_2_outlined, size: 20, color: BK.accent),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Lacak stok', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
              Text('Potong otomatis saat terjual & peringatan menipis',
                  style: BKText.captionN.copyWith(color: BK.ink3)),
            ]),
          ),
          Switch(
            value: _track,
            activeThumbColor: BK.accent,
            onChanged: (v) => setState(() => _track = v),
          ),
        ]),
        if (_track) ...[
          // Pemilihan tipe hanya bila modul stok aktif; jika tidak, stok satuan.
          if (context.watch<InventoryController>().enabled) ...[
            const SizedBox(height: 14),
            Text('Tipe stok', style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(
                child: _typeCard(
                  selected: !_recipeMode,
                  icon: Icons.inventory_2_outlined,
                  title: 'Stok satuan',
                  subtitle: 'Barang jadi (botol, snack)',
                  onTap: () => setState(() => _recipeMode = false),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: _typeCard(
                  selected: _recipeMode,
                  icon: Icons.receipt_long_outlined,
                  title: 'Berbasis resep',
                  subtitle: 'Menu olahan (kopi, dll)',
                  onTap: () => setState(() => _recipeMode = true),
                ),
              ),
            ]),
          ],
          const SizedBox(height: 14),
          if (!_recipeMode) ..._simpleStockFields() else ..._recipeStockBlock(),
        ],
      ]),
    );
  }

  Widget _typeCard({
    required bool selected,
    required IconData icon,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(BK.rSm),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: selected ? BK.accent.withValues(alpha: 0.08) : BK.bg,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: selected ? BK.accent : BK.line, width: selected ? 1.6 : 1),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(icon, size: 18, color: selected ? BK.accent : BK.ink3),
            const Spacer(),
            if (selected) const Icon(Icons.check_circle, size: 18, color: BK.accent),
          ]),
          const SizedBox(height: 8),
          Text(title, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w700)),
          Text(subtitle, style: BKText.micro.copyWith(color: BK.ink3)),
        ]),
      ),
    );
  }

  List<Widget> _simpleStockFields() {
    return [
      Row(children: [
        Expanded(child: _field('Satuan', _unit, hint: 'pcs / porsi / botol')),
        const SizedBox(width: 12),
        Expanded(child: _field('Stok menipis di', _threshold, hint: 'mis. 5', keyboard: TextInputType.number)),
      ]),
      const SizedBox(height: 8),
      Text(
        _isEdit && (widget.existing?.trackStock ?? false)
            ? 'Stok saat ini: ${_fmtNum(widget.existing!.stockQty)} ${_unit.text.trim().isEmpty ? 'pcs' : _unit.text.trim()} · isi/ubah stok & harga beli lewat "Terima stok" di layar Stok.'
            : 'Stok awal & harga beli diisi lewat "Terima stok" di layar Stok setelah item disimpan.',
        style: BKText.captionN.copyWith(color: BK.ink3),
      ),
    ];
  }

  List<Widget> _recipeStockBlock() {
    if (!_isEdit) {
      return [
        Text('Simpan menu dulu, lalu atur bahan bakunya di sini.',
            style: BKText.captionN.copyWith(color: BK.ink3)),
      ];
    }
    final e = widget.existing!;
    final portions = e.recipePortions < 0 ? null : e.recipePortions.toStringAsFixed(0);
    return [
      Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: BK.bg,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: BK.line),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(
            _hadRecipe
                ? (portions == null
                    ? 'Menu olahan — stok dihitung dari bahan baku.'
                    : 'Cukup untuk $portions porsi (dari stok bahan).')
                : 'Belum ada resep. Tambahkan bahan baku & takarannya.',
            style: BKText.captionN.copyWith(color: BK.ink3),
          ),
          const SizedBox(height: 10),
          InkWell(
            onTap: () => _openRecipe(e),
            borderRadius: BorderRadius.circular(BK.rSm),
            child: Row(children: [
              Expanded(
                child: Text(_hadRecipe ? 'Kelola resep bahan baku' : 'Atur resep bahan baku',
                    style: BKText.bodyMd.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
              ),
              const Icon(Icons.chevron_right, color: BK.accent),
            ]),
          ),
        ]),
      ),
    ];
  }

  /// Buka editor resep; saat kembali, muat ulang menu & tutup form agar status
  /// resep (badge, blok stok) ikut ter-refresh.
  Future<void> _openRecipe(FnbItem e) async {
    final changed = await Navigator.of(context).push<bool>(MaterialPageRoute(
      builder: (_) => RecipeEditorScreen(itemId: e.id, itemName: e.name, itemPrice: e.price),
    ));
    if (changed == true && mounted) {
      await widget.controller.load(silent: true);
      if (mounted) Navigator.of(context).pop();
    }
  }

  Widget _field(String label, TextEditingController controller,
      {String? hint, int maxLines = 1, TextInputType? keyboard, ValueChanged<String>? onChanged}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
        const SizedBox(height: 5),
        TextField(
          controller: controller,
          maxLines: maxLines,
          keyboardType: keyboard,
          onChanged: onChanged,
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
            isDense: true,
            filled: true,
            fillColor: BK.card,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.accent),
            ),
          ),
        ),
      ],
    );
  }
}

class _VariantDraft {
  final String? id;
  final TextEditingController name;
  final TextEditingController price;
  bool available;
  bool track;
  final bool hasRecipe;
  _VariantDraft({this.id, String name = '', int price = 0, this.available = true, this.track = false, this.hasRecipe = false})
      : name = TextEditingController(text: name),
        price = TextEditingController(text: price > 0 ? '$price' : '');
  void dispose() {
    name.dispose();
    price.dispose();
  }
}
