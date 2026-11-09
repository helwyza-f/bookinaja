import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/inventory.dart';
import '../repositories/inventory_repository.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import 'recipe_editor_screen.dart';

/// Layar "Lacak item" — PARITAS halaman web /admin/inventory/lacak. Pengganti
/// sheet picker + dialog tipe yang bertumpuk: tiap baris langsung punya dua
/// pilihan, **Stok satuan** (lacak per unit) atau **Pakai resep** (buka editor
/// resep). [recipeMode] = tab "Resep menu" (kelola resep semua menu olahan).
/// Pop(true) bila ada perubahan.
class TrackItemsScreen extends StatefulWidget {
  const TrackItemsScreen({super.key, this.recipeMode = false});
  final bool recipeMode;

  @override
  State<TrackItemsScreen> createState() => _TrackItemsScreenState();
}

class _TrackItemsScreenState extends State<TrackItemsScreen> {
  InventoryRepository get _repo => context.read<InventoryRepository>();
  late bool _recipeMode = widget.recipeMode;
  List<InventoryItem>? _items;
  Set<String> _recipeIds = {};
  final _done = <String>{};
  String? _busy;
  bool _changed = false;
  String _q = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final all = await _repo.items();
      final menus = await _repo.recipeMenus();
      if (!mounted) return;
      setState(() {
        _items = all;
        _recipeIds = menus.map((m) => m.itemId).toSet();
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _items = const []);
      BkToast.error(context, 'Gagal memuat item', subtitle: '$e');
    }
  }

  List<InventoryItem> get _candidates {
    final menus = (_items ?? const <InventoryItem>[]).where((e) => e.kind != 'ingredient');
    final list = _recipeMode
        ? menus.where((e) => !e.trackStock || _recipeIds.contains(e.id))
        : menus.where((e) => (!e.trackStock && !_recipeIds.contains(e.id)) || _done.contains(e.id));
    final q = _q.trim().toLowerCase();
    return list
        .where((e) => q.isEmpty || e.name.toLowerCase().contains(q) || e.category.toLowerCase().contains(q))
        .toList();
  }

  Map<String, List<InventoryItem>> get _groups {
    final m = <String, List<InventoryItem>>{};
    for (final it in _candidates) {
      m.putIfAbsent(it.category.isEmpty ? 'Lainnya' : it.category, () => []).add(it);
    }
    return m;
  }

  Future<void> _trackUnit(InventoryItem it) async {
    setState(() => _busy = it.id);
    try {
      await _repo.setTracking(itemId: it.id, track: true, unit: it.unit.isEmpty ? 'pcs' : it.unit);
      _changed = true;
      if (!mounted) return;
      setState(() => _done.add(it.id));
      BkToast.success(context, '${it.name} dilacak', subtitle: 'Isi stok awal lewat tombol + Stok.');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal melacak', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  // Undo "Per unit": berhenti melacak lagi (salah tekan).
  Future<void> _untrack(InventoryItem it) async {
    setState(() => _busy = it.id);
    try {
      await _repo.setTracking(itemId: it.id, track: false);
      if (!mounted) return;
      setState(() => _done.remove(it.id));
      BkToast.success(context, '${it.name} batal dilacak');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal membatalkan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _busy = null);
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
    final groups = _groups;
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
            title: Text(_recipeMode ? 'Kelola resep menu' : 'Lacak item', style: BKText.title),
          ),
          // Tombol Selesai jelas di bawah (bukan teks kecil di app bar).
          bottomNavigationBar: _done.isEmpty
              ? null
              : SafeArea(
                  top: false,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                    child: FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: BK.accent,
                        minimumSize: const Size.fromHeight(48),
                      ),
                      onPressed: () => Navigator.of(context).pop(true),
                      icon: const Icon(Icons.check_rounded, size: 18),
                      label: Text('Selesai · ${_done.length} item dilacak'),
                    ),
                  ),
                ),
          body: ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
            children: [
              _modeSwitch(),
              const SizedBox(height: 12),
              if (!_recipeMode) ...[
                _hint(Icons.inventory_2_outlined, 'Per unit',
                    'Beli jadi, jual jadi (botol, snack, kue titipan).'),
                const SizedBox(height: 8),
                _hint(Icons.receipt_long_outlined, 'Pakai resep',
                    'Menu olahan (kopi, dll); tiap terjual memotong bahan baku.'),
                const SizedBox(height: 12),
              ],
              TextField(
                onChanged: (v) => setState(() => _q = v),
                style: BKText.bodyN.copyWith(color: BK.ink),
                decoration: InputDecoration(
                  isDense: true,
                  hintText: 'Cari menu atau kategori…',
                  hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
                  prefixIcon: const Icon(Icons.search_rounded, size: 20, color: BK.ink3),
                  filled: true,
                  fillColor: BK.card,
                  contentPadding: const EdgeInsets.symmetric(vertical: 12),
                  border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                  enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                ),
              ),
              const SizedBox(height: 14),
              if (_items == null)
                const BKInlineListSkeleton(rows: 5)
              else if (groups.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 40),
                  child: Text(
                    _q.isNotEmpty
                        ? 'Tidak ada yang cocok.'
                        : _recipeMode
                            ? 'Belum ada menu.'
                            : 'Semua menu sudah dilacak 🎉',
                    textAlign: TextAlign.center,
                    style: BKText.bodyMdN.copyWith(color: BK.ink3),
                  ),
                )
              else
                for (final e in groups.entries) ...[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(4, 4, 4, 8),
                    child: Row(children: [
                      Expanded(
                        child: Text(e.key.toUpperCase(),
                            style: BKText.hintN.copyWith(fontWeight: FontWeight.w800, letterSpacing: 1)),
                      ),
                      Text('${e.value.length}', style: BKText.hintN.copyWith(fontWeight: FontWeight.w800)),
                    ]),
                  ),
                  Container(
                    decoration: BoxDecoration(
                      color: BK.card,
                      borderRadius: BorderRadius.circular(BK.radius),
                      border: Border.all(color: BK.line),
                    ),
                    child: Column(children: [
                      for (int i = 0; i < e.value.length; i++) ...[
                        _row(e.value[i]),
                        if (i < e.value.length - 1) const Divider(height: 1, color: BK.line),
                      ],
                    ]),
                  ),
                  const SizedBox(height: 16),
                ],
            ],
          ),
        ),
      ),
    );
  }

  // Segmen dgn pil indikator yang MENGGESER (AnimatedAlign), bukan fade.
  Widget _modeSwitch() {
    Widget label(bool recipe, String text) => Expanded(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => setState(() => _recipeMode = recipe),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 10),
              child: AnimatedDefaultTextStyle(
                duration: const Duration(milliseconds: 200),
                style: BKText.bodyStrong.copyWith(color: _recipeMode == recipe ? BK.ink : BK.ink3),
                child: Text(text, textAlign: TextAlign.center),
              ),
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
            alignment: _recipeMode ? Alignment.centerRight : Alignment.centerLeft,
            child: FractionallySizedBox(
              widthFactor: 0.5,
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
        Row(children: [label(false, 'Belum dilacak'), label(true, 'Resep menu')]),
      ]),
    );
  }

  Widget _hint(IconData icon, String title, String body) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r10),
        border: Border.all(color: BK.line),
      ),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icon, size: 18, color: BK.accent),
        const SizedBox(width: 10),
        Expanded(
          child: Text.rich(
            TextSpan(children: [
              TextSpan(text: '$title — ', style: BKText.bodySm.copyWith(color: BK.ink, fontWeight: FontWeight.w800)),
              TextSpan(text: body, style: BKText.bodySmN.copyWith(color: BK.ink2)),
            ]),
          ),
        ),
      ]),
    );
  }

  Widget _row(InventoryItem it) {
    final tracked = _done.contains(it.id);
    final hasRecipe = _recipeIds.contains(it.id);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
            if (hasRecipe)
              Text('Sudah punya resep', style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
          ]),
        ),
        const SizedBox(width: 8),
        if (tracked) ...[
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(color: BK.liveSoft, borderRadius: BorderRadius.circular(BK.r20)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              const Icon(Icons.check_rounded, size: 14, color: BK.live),
              const SizedBox(width: 4),
              Text('Dilacak per unit', style: BKText.small.copyWith(color: BK.live, fontWeight: FontWeight.w800)),
            ]),
          ),
          const SizedBox(width: 4),
          TextButton(
            onPressed: _busy == null ? () => _untrack(it) : null,
            style: TextButton.styleFrom(foregroundColor: BK.ink3, visualDensity: VisualDensity.compact),
            child: Text(_busy == it.id ? '…' : 'Batalkan'),
          ),
        ] else ...[
          if (!_recipeMode) ...[
            _pill(
              label: 'Per unit',
              icon: Icons.inventory_2_outlined,
              busy: _busy == it.id,
              onTap: _busy == null ? () => _trackUnit(it) : null,
            ),
            const SizedBox(width: 6),
          ],
          _pill(
            label: hasRecipe ? 'Ubah resep' : 'Pakai resep',
            icon: Icons.receipt_long_outlined,
            filled: true,
            onTap: () => _openRecipe(it),
          ),
        ],
      ]),
    );
  }

  Widget _pill({
    required String label,
    required IconData icon,
    VoidCallback? onTap,
    bool filled = false,
    bool busy = false,
  }) {
    return Material(
      color: filled ? BK.accentSoft : BK.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(BK.r10),
        side: filled ? BorderSide.none : const BorderSide(color: BK.line),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.r10),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            busy
                ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                : Icon(icon, size: 15, color: BK.accent),
            const SizedBox(width: 5),
            Text(label, style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
          ]),
        ),
      ),
    );
  }
}
