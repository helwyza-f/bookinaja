import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/admin_resource.dart';
import '../repositories/catalog_repository.dart';
import '../repositories/resource_admin_repository.dart';
import '../repositories/settings_repository.dart';
import '../state/resource_admin_controller.dart';
import '../state/auth_controller.dart';
import '../models/permissions.dart';
import '../theme.dart';
import '../widgets/booking_flow_sheet.dart';
import '../widgets/category_chip_picker.dart';
import '../ui/haptics.dart';
import '../ui/toast.dart';
import '../ui/skeletons.dart';
import '../ui/bk_image.dart';
import '../widgets/adaptive_page.dart';
import 'resource_detail_screen.dart';
import '../ui/mascot.dart';
import '../ui/scroll_hide_header.dart';

/// Layar admin: daftar resource (unit/tempat yang dibooking). Kartu ringkas
/// dengan toggle Aktif/Nonaktif + badge jumlah opsi & addon. Buat baru cukup
/// nama, lalu langsung diarahkan menambah opsi harga.
class ResourcesScreen extends StatelessWidget {
  const ResourcesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => ResourcesController(
        ctx.read<ResourceAdminRepository>(),
        ctx.read<SettingsRepository>(),
        ctx.read<CatalogRepository>(),
      ),
      child: const _View(),
    );
  }
}

class _View extends StatelessWidget {
  const _View();

  @override
  Widget build(BuildContext context) {
    final c = context.watch<ResourcesController>();
    final canCreate = context.watch<AuthController>().can(Perm.resourcesCreate);
    final canReorder = c.items.length > 1 && context.watch<AuthController>().can(Perm.resourcesUpdate);
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Resource',
            style: BKText.title),
        actions: [
          if (c.reordering)
            TextButton.icon(
              onPressed: c.toggleReorder,
              icon: const Icon(Icons.check_rounded, color: BK.accent),
              label: const Text('Selesai', style: TextStyle(color: BK.accent, fontWeight: FontWeight.w700)),
            )
          else if (canReorder || c.packageFirst != null)
            PopupMenuButton<VoidCallback>(
              tooltip: 'Pengaturan lain',
              icon: const Icon(Icons.more_vert_rounded, color: BK.ink2),
              color: BK.card,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
              onSelected: (run) => run(),
              itemBuilder: (_) => [
                if (canReorder) _menuItem(Icons.swap_vert_rounded, 'Atur urutan', c.toggleReorder),
                if (c.packageFirst != null)
                  _menuItem(Icons.format_list_numbered_rounded, 'Alur booking', () => _bookingFlow(context, c)),
              ],
            ),
          const SizedBox(width: 4),
        ],
      ),
      floatingActionButton: (c.state.hasData && canCreate && !c.reordering)
          ? FloatingActionButton.extended(
              backgroundColor: BK.accent,
              onPressed: () => _create(context, c),
              icon: const Icon(Icons.add, color: Colors.white),
              label: const Text('Buat resource',
                  style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
            )
          : null,
      body: c.state.when(
        loading: () => const BKResourceListSkeleton(),
        error: (e) => StateView(
          mascot: MascotPose.error,
          icon: Icons.wifi_off_rounded,
          color: BK.crit,
          title: 'Gagal memuat resource',
          hint: '$e',
          action: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: c.load,
            child: const Text('Coba lagi'),
          ),
        ),
        data: (items) => items.isEmpty
            ? StateView(
                mascot: MascotPose.empty,
                icon: Icons.storefront_outlined,
                color: BK.ink3,
                title: 'Belum ada resource',
                hint: 'Resource adalah unit/tempat yang dibooking, mis. ruangan, lapangan, atau konsol.',
                action: canCreate
                    ? FilledButton.icon(
                        style: FilledButton.styleFrom(backgroundColor: BK.accent),
                        onPressed: () => _create(context, c),
                        icon: const Icon(Icons.add),
                        label: const Text('Buat resource'),
                      )
                    : null,
              )
            : c.categories.isEmpty || c.reordering
                ? RefreshIndicator(color: BK.accent, onRefresh: c.load, child: _resourceList(context, c, 8))
                // Chip kategori auto-hide saat scroll - paritas kasir.
                : ScrollHideHeader(
                    background: BK.bg,
                    header: _categoryChips(c),
                    child: RefreshIndicator(color: BK.accent, onRefresh: c.load, child: _resourceList(context, c, 56)),
                  ),
      ),
    );
  }

  PopupMenuItem<VoidCallback> _menuItem(IconData icon, String label, VoidCallback run) => PopupMenuItem(
        value: run,
        child: Row(children: [
          Icon(icon, size: 20, color: BK.ink2),
          const SizedBox(width: 12),
          Text(label, style: BKText.bodyMd),
        ]),
      );

  Future<void> _bookingFlow(BuildContext context, ResourcesController c) async {
    final saved = await showBookingFlowSheet(
      context,
      packageFirst: c.packageFirst ?? false,
      hasPackageGroups: c.hasPackageGroups,
      onSave: (next) async {
        final ok = await c.setPackageFirst(next);
        if (!ok && context.mounted) BkToast.error(context, 'Gagal menyimpan pilihan');
        return ok;
      },
    );
    if (saved == true && context.mounted) {
      BkToast.success(
          context, c.packageFirst! ? 'Booking sekarang mulai dari paket' : 'Booking sekarang mulai dari ruang');
    }
  }

  Widget _resourceList(BuildContext context, ResourcesController c, double topPad) {
    if (c.reordering) return _reorderList(context, c, topPad);
    return ListView.separated(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: EdgeInsets.fromLTRB(16, topPad, 16, 96),
      itemCount: c.filtered.length,
      separatorBuilder: (_, _) => const SizedBox(height: 12),
      itemBuilder: (_, i) {
        final item = c.filtered[i];
        return _ResourceCard(
          item: item,
          busy: c.isBusy(item.id),
          onToggle: () => _toggle(context, c, item),
          onTap: () => _openDetail(context, c, item.id),
        );
      },
    );
  }

  /// Mode atur urutan: baris ringkas, tahan & seret handle untuk memindah.
  Widget _reorderList(BuildContext context, ResourcesController c, double topPad) {
    final items = c.items;
    return ReorderableListView.builder(
      padding: EdgeInsets.fromLTRB(16, topPad, 16, 96),
      buildDefaultDragHandles: false,
      itemCount: items.length,
      header: Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Text('Seret ikon ≡ untuk mengubah urutan. Urutan ini juga dipakai di halaman booking publik.',
            style: BKText.hintN),
      ),
      onReorderItem: (from, to) async {
        BkHaptic.selection();
        final ok = await c.reorder(from, to);
        if (!context.mounted) return;
        if (!ok) BkToast.error(context, c.error ?? 'Gagal menyimpan urutan');
      },
      itemBuilder: (_, i) {
        final item = items[i];
        return Padding(
          key: ValueKey(item.id),
          padding: const EdgeInsets.only(bottom: 8),
          child: Material(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.r16),
            child: Container(
              padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(BK.r16),
                border: Border.all(color: BK.line),
              ),
              child: Row(
                children: [
                  SizedBox(width: 24, child: Text('${i + 1}', style: BKText.hintN)),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(item.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: BKText.body.copyWith(fontWeight: FontWeight.w800)),
                        if (item.category.trim().isNotEmpty)
                          Text(item.category, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
                      ],
                    ),
                  ),
                  ReorderableDragStartListener(
                    index: i,
                    child: const Padding(
                      padding: EdgeInsets.all(10),
                      child: Icon(Icons.drag_handle_rounded, color: BK.ink3),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Future<void> _toggle(BuildContext context, ResourcesController c, ResourceListItem item) async {
    BkHaptic.selection();
    final ok = await c.toggleStatus(item);
    if (!context.mounted) return;
    if (!ok) BkToast.error(context, c.error ?? 'Gagal mengubah status');
  }

  Future<void> _openDetail(BuildContext context, ResourcesController c, String id) async {
    await Navigator.of(context).push(
      adaptiveRoute(ResourceDetailScreen(resourceId: id)),
    );
    if (!context.mounted) return;
    c.load(); // segarkan count opsi/addon setelah kembali
    c.loadBookingFlow(); // kategori paket bisa baru diisi di detail
  }

  Widget _categoryChips(ResourcesController c) {
    final cats = c.categories;
    return SizedBox(
      height: 48,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
        children: [
          _chip('Semua', c.categoryFilter.isEmpty, () => c.setCategory('')),
          for (final cat in cats) ...[
            const SizedBox(width: 7),
            _chip(cat, c.categoryFilter.toLowerCase() == cat.toLowerCase(), () => c.setCategory(cat)),
          ],
        ],
      ),
    );
  }

  Widget _chip(String label, bool on, VoidCallback onTap) {
    return Center(
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          decoration: BoxDecoration(
            color: on ? BK.ink : BK.card,
            borderRadius: BorderRadius.circular(BK.r20),
            border: Border.all(color: on ? BK.ink : BK.line),
          ),
          child: Text(label,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: on ? Colors.white : BK.ink2)),
        ),
      ),
    );
  }

  Future<void> _create(BuildContext context, ResourcesController c) async {
    final created = await showModalBottomSheet<AdminResource>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _CreateSheet(
        repo: context.read<ResourceAdminRepository>(),
        categories: {for (final r in c.items) if (r.category.trim().isNotEmpty) r.category.trim().toUpperCase()}.toList(),
      ),
    );
    if (created == null || !context.mounted) return;
    c.load();
    // Langsung buka detail dengan dorongan menambah opsi harga.
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ResourceDetailScreen(resourceId: created.id, promptAddOption: true),
      ),
    );
    if (context.mounted) c.load();
  }
}

class _ResourceCard extends StatelessWidget {
  final ResourceListItem item;
  final bool busy;
  final VoidCallback onToggle;
  final VoidCallback onTap;
  const _ResourceCard({
    required this.item,
    required this.busy,
    required this.onToggle,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final active = item.isActive;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () {
        BkHaptic.selection();
        onTap();
      },
      child: BKCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                _thumb(),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(item.name.isEmpty ? 'Tanpa nama' : item.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
                      const SizedBox(height: 3),
                      Text(item.category.isEmpty ? 'Tanpa kategori' : item.category,
                          style: BKText.captionN),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                // Saat busy: switch dinonaktifkan + diredupkan (bukan diganti
                // spinner) supaya tak "meloncat" & tetap terbaca posisinya.
                Opacity(
                  opacity: busy ? 0.5 : 1,
                  child: Switch(
                    value: active,
                    activeThumbColor: BK.live,
                    onChanged: busy ? null : (_) => onToggle(),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Row(children: [
              active ? Pill.live('Aktif') : Pill.mut('Nonaktif'),
              const SizedBox(width: 8),
              _countChip(Icons.sell_outlined, '${item.mainOptionCount} opsi',
                  warn: item.mainOptionCount == 0),
              const SizedBox(width: 8),
              _countChip(Icons.add_circle_outline, '${item.addonCount} addon'),
              const Spacer(),
              const Icon(Icons.chevron_right, color: BK.ink3),
            ]),
            if (item.mainOptionCount == 0) ...[
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.r8)),
                child: Row(children: [
                  Icon(Icons.info_outline, size: 15, color: BK.pend),
                  SizedBox(width: 7),
                  Expanded(
                    child: Text('Belum bisa dibooking, tambahkan minimal 1 opsi harga.',
                        style: BKText.hint.copyWith(color: BK.pend)),
                  ),
                ]),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _countChip(IconData icon, String label, {bool warn = false}) {
    final color = warn ? BK.pend : BK.ink3;
    return Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(icon, size: 14, color: color),
      const SizedBox(width: 4),
      Text(label, style: BKText.hint.copyWith(color: color)),
    ]);
  }

  Widget _thumb() => BkImage(
        item.imageUrl,
        width: 52,
        height: 52,
        cdnWidth: 52,
        radius: BK.rSm,
        // Placeholder gradient tint aksen + ikon (biar tak polos saat belum
        // ada foto) - selaras thumbnail list resource web.
        error: Container(
          width: 52,
          height: 52,
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [BK.accentSoft, BK.card2],
            ),
            borderRadius: BorderRadius.circular(BK.rSm),
          ),
          child: Icon(Icons.storefront_outlined, color: BK.accent.withValues(alpha: .7), size: 24),
        ),
      );
}

/// Sheet buat resource - sengaja minimal: nama wajib, kategori opsional.
class _CreateSheet extends StatefulWidget {
  final ResourceAdminRepository repo;
  final List<String> categories;
  const _CreateSheet({required this.repo, this.categories = const []});

  @override
  State<_CreateSheet> createState() => _CreateSheetState();
}

class _CreateSheetState extends State<_CreateSheet> {
  final _name = TextEditingController();
  String _category = '';
  bool _saving = false;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final name = _name.text.trim().toUpperCase();
    if (name.isEmpty) {
      BkToast.warning(context, 'Nama resource wajib diisi');
      return;
    }
    setState(() => _saving = true);
    try {
      // Nama & kategori dinormalkan kapital agar konsisten (hindari "Badminton"
      // vs "BADMINTON" jadi dua kategori berbeda).
      final res = await widget.repo.create(name: name, category: _category);
      if (!mounted) return;
      Navigator.of(context).pop(res);
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal membuat resource', subtitle: '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Container(
        decoration: const BoxDecoration(
          color: BK.bg,
          borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22)),
        ),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(18, 12, 18, 18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)),
                  ),
                ),
                const SizedBox(height: 14),
                const Text('Buat resource',
                    style: BKText.h2),
                const SizedBox(height: 4),
                Text('Unit/tempat yang dibooking. Cukup nama dulu, opsi harga ditambah di langkah berikutnya.',
                    style: BKText.bodySmN.copyWith(height: 1.35)),
                const SizedBox(height: 16),
                _field('Nama resource', _name, hint: 'mis. Ruang Meeting A / Lapangan 1 / PS5 #2'),
                const SizedBox(height: 12),
                CategoryChipPicker(
                  label: 'Kategori (opsional)',
                  value: _category,
                  options: widget.categories,
                  onChanged: (v) => setState(() => _category = v),
                ),
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      padding: const EdgeInsets.symmetric(vertical: 15),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                    ),
                    onPressed: _saving ? null : _submit,
                    child: _saving
                        ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                        : const Text('Lanjut: tambah opsi harga', style: TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _field(String label, TextEditingController controller, {String? hint}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
        const SizedBox(height: 5),
        TextField(
          controller: controller,
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
            isDense: true,
            filled: true,
            fillColor: BK.card,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
          ),
        ),
      ],
    );
  }
}
