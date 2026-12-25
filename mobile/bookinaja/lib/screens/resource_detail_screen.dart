import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../models/admin_resource.dart';
import '../repositories/resource_admin_repository.dart';
import '../state/resource_admin_controller.dart';
import 'package:flutter/services.dart';

import '../theme.dart';
import '../models/package_groups.dart';
import '../models/package_twins.dart';
import '../widgets/category_chip_picker.dart';
import '../widgets/package_category_list.dart';
import '../utils/money_input.dart';
import '../ui/toast.dart';
import '../ui/haptics.dart';
import '../ui/mascot.dart';
import '../ui/bk_image.dart';
import '../ui/skeletons.dart';
import '../ui/time_picker_sheet.dart';

/// Detail/edit satu resource. Fokus: opsi harga (yang bikin resource bisa
/// dibooking) + addon. Pengaturan lain disembunyikan di panel lanjutan.
class ResourceDetailScreen extends StatelessWidget {
  final String resourceId;
  final bool promptAddOption;
  const ResourceDetailScreen({super.key, required this.resourceId, this.promptAddOption = false});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => ResourceDetailController(ctx.read<ResourceAdminRepository>(), resourceId),
      child: _View(promptAddOption: promptAddOption),
    );
  }
}

class _View extends StatefulWidget {
  final bool promptAddOption;
  const _View({required this.promptAddOption});

  @override
  State<_View> createState() => _ViewState();
}

class _ViewState extends State<_View> {
  bool _prompted = false;

  @override
  Widget build(BuildContext context) {
    final c = context.watch<ResourceDetailController>();

    // Dorong tambah opsi harga sekali, setelah resource baru dimuat & masih kosong.
    if (widget.promptAddOption && !_prompted && c.resource != null && c.resource!.mainOptions.isEmpty) {
      _prompted = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _openItemForm(context, c, isMain: true);
      });
    }

    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Detail resource',
            style: BKText.title),
        actions: [
          if (c.resource != null)
            IconButton(
              icon: const Icon(Icons.edit_outlined, color: BK.ink2, size: 20),
              onPressed: () => _openBasics(context, c),
            ),
        ],
      ),
      body: c.state.when(
        loading: () => const BKDetailSkeleton(),
        error: (e) => StateView(
          mascot: MascotPose.error,
          icon: Icons.wifi_off_rounded,
          color: BK.crit,
          title: 'Gagal memuat',
          hint: '$e',
          action: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: c.load,
            child: const Text('Coba lagi'),
          ),
        ),
        data: (r) => _content(context, c, r),
      ),
    );
  }

  Widget _content(BuildContext context, ResourceDetailController c, AdminResource r) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
      children: [
        _headerCard(context, c, r),
        const SizedBox(height: 20),
        _gallerySection(context, c, r),
        const SizedBox(height: 20),
        _itemsSection(
          context, c,
          title: 'OPSI HARGA',
          hint: r.mainOptions.any((i) => i.group.isNotEmpty)
              ? 'Paket yang bisa dibooking customer, per kategori. Foto kategori tampil di halaman depan bergaya "Paket dulu".'
              : 'Paket/tarif yang bisa dibooking customer.',
          items: r.mainOptions,
          isMain: true,
        ),
        const SizedBox(height: 20),
        _itemsSection(
          context, c,
          title: 'ADDON',
          hint: 'Tambahan opsional saat booking.',
          items: r.addons,
          isMain: false,
        ),
        const SizedBox(height: 20),
        _advancedPanel(context, c, r),
      ],
    );
  }

  Widget _headerCard(BuildContext context, ResourceDetailController c, AdminResource r) {
    return BKCard(
      child: Row(
        children: [
          _cover(context, c, r),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Ketuk nama/kategori → edit basics (lebih mudah ditemukan
                // ketimbang hanya ikon pensil di app bar).
                GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => _openBasics(context, c),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(children: [
                        Flexible(
                          child: Text(r.name.isEmpty ? 'Tanpa nama' : r.name,
                              maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.t17),
                        ),
                        const SizedBox(width: 6),
                        const Icon(Icons.edit_outlined, size: 15, color: BK.ink3),
                      ]),
                      const SizedBox(height: 3),
                      Text(r.category.isEmpty ? 'Tanpa kategori' : r.category,
                          style: BKText.bodySmN),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                Row(children: [
                  r.isActive ? Pill.live('Aktif') : Pill.mut('Nonaktif'),
                  const Spacer(),
                  Transform.scale(
                    scale: 0.85,
                    child: Switch(
                      value: r.isActive,
                      activeThumbColor: BK.live,
                      onChanged: c.saving ? null : (_) => _toggleActive(context, c),
                    ),
                  ),
                ]),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _cover(BuildContext context, ResourceDetailController c, AdminResource r) {
    return GestureDetector(
      onTap: () => _pickCover(context, c, r),
      child: Container(
        width: 72,
        height: 72,
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
        child: BkImage(
          r.imageUrl,
          width: 72,
          height: 72,
          cdnWidth: 72,
          error: const Icon(Icons.add_a_photo_outlined, color: BK.ink3),
        ),
      ),
    );
  }

  Widget _gallerySection(BuildContext context, ResourceDetailController c, AdminResource r) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(children: [
          Text('GALERI',
              style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(width: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r20)),
            child: Text('${r.gallery.length}', style: BKText.small.copyWith(color: BK.ink3)),
          ),
          const Spacer(),
          TextButton.icon(
            onPressed: c.saving ? null : () => _addGallery(context, c),
            style: TextButton.styleFrom(foregroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 8)),
            icon: const Icon(Icons.add_photo_alternate_outlined, size: 18),
            label: const Text('Tambah', style: BKText.bodyMd),
          ),
        ]),
        const SizedBox(height: 2),
        const Text('Foto tambahan yang tampil di halaman resource untuk customer.',
            style: BKText.captionN),
        const SizedBox(height: 10),
        if (r.gallery.isEmpty)
          GestureDetector(
            onTap: c.saving ? null : () => _addGallery(context, c),
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: BK.card,
                borderRadius: BorderRadius.circular(BK.radius),
                border: Border.all(color: BK.line),
              ),
              child: const Column(children: [
                Icon(Icons.photo_library_outlined, color: BK.ink3, size: 26),
                SizedBox(height: 8),
                Text('Belum ada foto galeri. Ketuk untuk menambah.',
                    textAlign: TextAlign.center, style: BKText.bodySmN),
              ]),
            ),
          )
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [for (final url in r.gallery) _galleryThumb(context, c, url)],
          ),
      ],
    );
  }

  Widget _galleryThumb(BuildContext context, ResourceDetailController c, String url) {
    return SizedBox(
      width: 88,
      height: 88,
      child: Stack(
        children: [
          BkImage(
            url,
            width: 88,
            height: 88,
            cdnWidth: 88,
            radius: BK.rSm,
            error: Container(
              width: 88, height: 88,
              color: BK.card2,
              child: const Icon(Icons.broken_image_outlined, color: BK.ink3),
            ),
          ),
          Positioned(
            top: 4,
            right: 4,
            child: GestureDetector(
              onTap: c.saving ? null : () => _removeGallery(context, c, url),
              child: Container(
                width: 24,
                height: 24,
                decoration: const BoxDecoration(color: Color(0xCC0D1526), shape: BoxShape.circle), // design-ok: shadow ink custom
                child: const Icon(Icons.close, size: 15, color: Colors.white),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _itemsSection(
    BuildContext context,
    ResourceDetailController c, {
    required String title,
    required String hint,
    required List<ResourceItem> items,
    required bool isMain,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(children: [
          Text(title,
              style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
          const SizedBox(width: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r20)),
            child: Text('${items.length}', style: BKText.small.copyWith(color: BK.ink3)),
          ),
          const Spacer(),
          if (isMain && items.length > 1)
            TextButton.icon(
              onPressed: c.savingOrder ? null : c.toggleItemReorder,
              style: TextButton.styleFrom(foregroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 8)),
              icon: Icon(c.reorderingItems ? Icons.check_rounded : Icons.swap_vert_rounded, size: 18),
              label: Text(c.reorderingItems ? 'Selesai' : 'Atur urutan', style: BKText.bodyMd),
            ),
          if (!(isMain && c.reorderingItems))
          TextButton.icon(
            onPressed: () => _openItemForm(context, c, isMain: isMain),
            style: TextButton.styleFrom(foregroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 8)),
            icon: const Icon(Icons.add, size: 18),
            label: const Text('Tambah', style: BKText.bodyMd),
          ),
        ]),
        const SizedBox(height: 2),
        Text(hint, style: BKText.captionN),
        const SizedBox(height: 10),
        if (isMain && c.reorderingItems)
          _itemReorderList(context, c)
        else if (items.isEmpty)
          _emptyItem(context, c, isMain)
        else if (isMain && items.any((i) => i.group.isNotEmpty))
          PackageCategoryList(
            items: items,
            images: c.resource?.groupImages ?? const {},
            busy: c.saving,
            rowBuilder: (item) => _ItemRow(
              item: item,
              grouped: true,
              onTap: () => _openItemForm(context, c, isMain: true, existing: item),
            ),
            onAdd: (group) => _openItemForm(context, c, isMain: true, group: group),
            onPickPhoto: (group) => _pickGroupPhoto(context, c, group),
            onRemovePhoto: (group) => _saveGroupPhoto(context, c, group, ''),
          )
        else
          BKCard(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
            child: Column(children: [
              for (int i = 0; i < items.length; i++) ...[
                _ItemRow(
                  item: items[i],
                  onTap: () => _openItemForm(context, c, isMain: isMain, existing: items[i]),
                ),
                if (i < items.length - 1) const Divider(height: 1, color: BK.line),
              ],
            ]),
          ),
      ],
    );
  }

  /// Mode atur urutan paket: baris ringkas, tahan & seret handle (pola layar
  /// Resource). Urutan disimpan otomatis saat dilepas.
  Widget _itemReorderList(BuildContext context, ResourceDetailController c) {
    final items = c.orderMain ?? const <ResourceItem>[];
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Text(
          'Seret ikon ≡ untuk mengubah urutan. Urutan ini juga dipakai di halaman booking publik.'
          '${c.savingOrder ? ' Menyimpan…' : ''}',
          style: BKText.hintN,
        ),
      ),
      ReorderableListView.builder(
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        buildDefaultDragHandles: false,
        itemCount: items.length,
        onReorderItem: (from, to) async {
          BkHaptic.selection();
          final ok = await c.reorderItem(from, to);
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
                child: Row(children: [
                  SizedBox(width: 24, child: Text('${i + 1}', style: BKText.hintN)),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(item.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                          style: BKText.body.copyWith(fontWeight: FontWeight.w800)),
                      Text('Rp${rupiah(item.price)}', style: BKText.hintN),
                    ]),
                  ),
                  ReorderableDragStartListener(
                    index: i,
                    child: const Padding(
                      padding: EdgeInsets.all(10),
                      child: Icon(Icons.drag_handle_rounded, color: BK.ink3),
                    ),
                  ),
                ]),
              ),
            ),
          );
        },
      ),
    ]);
  }

  Widget _emptyItem(BuildContext context, ResourceDetailController c, bool isMain) {
    // Empty-state langsung bisa diketuk → buka form tambah (tak perlu cari tombol
    // "Tambah" di header seksi).
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => _openItemForm(context, c, isMain: isMain),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: isMain ? BK.pendSoft : BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: isMain ? BK.pend.withValues(alpha: .3) : BK.line),
        ),
        child: Row(children: [
          Icon(isMain ? Icons.priority_high_rounded : Icons.add_circle_outline,
              size: 18, color: isMain ? BK.pend : BK.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              isMain
                  ? 'Wajib. Ketuk untuk tambah opsi harga agar resource bisa dibooking.'
                  : 'Belum ada addon. Ketuk untuk menambah (opsional).',
              style: TextStyle(
                  fontSize: 12.5,
                  color: isMain ? BK.pend : BK.ink3,
                  fontWeight: isMain ? FontWeight.w600 : FontWeight.w400),
            ),
          ),
          Icon(Icons.add, size: 18, color: isMain ? BK.pend : BK.ink3),
        ]),
      ),
    );
  }

  Widget _advancedPanel(BuildContext context, ResourceDetailController c, AdminResource r) {
    return Container(
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      child: Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          tilePadding: const EdgeInsets.symmetric(horizontal: 16),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
          leading: const Icon(Icons.tune_rounded, color: BK.ink2, size: 20),
          title: Text('Pengaturan lanjutan',
              style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
          subtitle: const Text('Deskripsi, hapus',
              style: BKText.hintN),
          children: [
            _advancedRow('Fasilitas', r.description.isEmpty ? '-' : r.description),
            if (r.about.isNotEmpty) _advancedRow('Tentang', r.about),
            const SizedBox(height: 14),
            _slotIntervalSection(context, c, r),
            const SizedBox(height: 14),
            const Divider(height: 1, color: BK.line),
            const SizedBox(height: 12),
            _dpOverrideSection(context, c, r),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.ink,
                side: const BorderSide(color: BK.line),
                minimumSize: const Size.fromHeight(44),
              ),
              onPressed: () => _openBasics(context, c),
              icon: const Icon(Icons.edit_outlined, size: 18),
              label: const Text('Edit info dasar', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.crit,
                side: const BorderSide(color: BK.critSoft),
                minimumSize: const Size.fromHeight(44),
              ),
              onPressed: () => _confirmDelete(context, c, r),
              icon: const Icon(Icons.delete_outline, size: 18),
              label: const Text('Hapus resource', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
          ],
        ),
      ),
    );
  }

  /// Granularitas jam-mulai booking (menit antar-slot) - terpisah dari durasi
  /// paket. Mis. 15 → customer bisa mulai 09:00/09:15/09:30… selama muat & tak
  /// bentrok. Disimpan langsung saat dipilih.
  Widget _slotIntervalSection(BuildContext context, ResourceDetailController c, AdminResource r) {
    Future<void> pick(int v) async {
      if (v == r.slotIntervalMinutes) return;
      final ok = await c.saveBasics(r.copyWith(slotIntervalMinutes: v));
      if (!context.mounted) return;
      ok
          ? BkToast.success(context, v == 0 ? 'Granularitas slot: Auto' : 'Granularitas slot: $v menit')
          : BkToast.error(context, c.error ?? 'Gagal menyimpan');
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('Granularitas slot mulai',
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
        const Text('Auto = customer bisa mulai tiap 15 menit selama slot kosong. Paket di bawah 15 menit mengikuti durasinya. Pilih 30 atau 60 kalau mau pilihan jam lebih sedikit.',
            style: BKText.smallN),
        const SizedBox(height: 8),
        Row(
          children: [
            for (final v in const [0, 15, 30, 60]) ...[
              Expanded(
                child: GestureDetector(
                  onTap: c.saving ? null : () => pick(v),
                  child: Container(
                    alignment: Alignment.center,
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    decoration: BoxDecoration(
                      color: r.slotIntervalMinutes == v ? BK.ink : BK.card,
                      borderRadius: BorderRadius.circular(BK.r10),
                      border: Border.all(color: r.slotIntervalMinutes == v ? BK.ink : BK.line),
                    ),
                    child: Text(v == 0 ? 'Auto' : '$v mnt',
                        style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: r.slotIntervalMinutes == v ? Colors.white : BK.ink2)),
                  ),
                ),
              ),
              if (v != 60) const SizedBox(width: 8),
            ],
          ],
        ),
      ],
    );
  }

  /// DP override section - toggle + percentage input untuk override global policy.
  Widget _dpOverrideSection(BuildContext context, ResourceDetailController c, AdminResource r) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Override DP', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
                  Text('Gunakan % custom untuk resource ini', style: BKText.smallN),
                ],
              ),
            ),
            Transform.scale(
              scale: 0.8,
              child: Switch(
                value: r.dpEnabled,
                activeThumbColor: BK.live,
                onChanged: (v) => c.editResource(r.copyWith(dpEnabled: v)),
              ),
            ),
          ],
        ),
        if (r.dpEnabled) ...[
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: TextEditingController(text: r.dpPercentage == 0 ? '' : r.dpPercentage.toStringAsFixed(0)),
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    hintText: '0-100',
                    hintStyle: const TextStyle(color: BK.ink3),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r8)),
                  ),
                  onChanged: (v) {
                    final pct = double.tryParse(v) ?? 0;
                    c.editResource(r.copyWith(dpPercentage: pct.clamp(0, 100)));
                  },
                ),
              ),
              const SizedBox(width: 10),
              Text('%', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
            ],
          ),
        ],
      ],
    );
  }

  Widget _advancedRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 110, child: Text(label, style: BKText.bodySmN)),
        Expanded(child: Text(value, style: BKText.bodySm.copyWith(color: BK.ink))),
      ]),
    );
  }

  // --- actions ---

  Future<void> _toggleActive(BuildContext context, ResourceDetailController c) async {
    final ok = await c.toggleActive();
    if (!context.mounted) return;
    if (!ok) BkToast.error(context, c.error ?? 'Gagal mengubah status');
  }

  Future<void> _pickCover(BuildContext context, ResourceDetailController c, AdminResource r) async {
    final picker = ImagePicker();
    try {
      final x = await picker.pickImage(source: ImageSource.gallery, imageQuality: 78, maxWidth: 1080);
      if (x == null) return;
      final t = context.mounted ? BkToast.loading(context, 'Mengunggah foto…') : null;
      final url = await c.uploadCover(x.path);
      final ok = await c.saveBasics(r.copyWith(imageUrl: url));
      t?.dismiss();
      if (!context.mounted) return;
      ok ? BkToast.success(context, 'Foto diperbarui') : BkToast.error(context, c.error ?? 'Gagal menyimpan foto');
    } catch (e) {
      if (!context.mounted) return;
      BkToast.error(context, 'Gagal upload foto', subtitle: '$e');
    }
  }

  /// Foto kategori paket (metadata.group_images).
  Future<void> _pickGroupPhoto(BuildContext context, ResourceDetailController c, String group) async {
    ToastHandle? t;
    try {
      final x = await ImagePicker().pickImage(source: ImageSource.gallery, imageQuality: 78, maxWidth: 1080);
      if (x == null || !context.mounted) return;
      t = BkToast.loading(context, 'Mengunggah foto…');
      final url = await c.uploadCover(x.path);
      t.dismiss();
      if (!context.mounted || !await _saveGroupPhoto(context, c, group, url)) return;
      if (context.mounted) await _offerPhotoToOtherRooms(context, c, group, url);
    } catch (e) {
      t?.dismiss();
      if (context.mounted) BkToast.error(context, 'Gagal upload foto', subtitle: '$e');
    }
  }

  /// Kategori yang sama di ruang lain biasanya memakai foto yang sama.
  Future<void> _offerPhotoToOtherRooms(
      BuildContext context, ResourceDetailController c, String group, String url) async {
    final rooms = await c.otherRoomsWithGroup(group);
    if (rooms.isEmpty || !context.mounted) return;
    final names = joinNames(rooms.map((r) => readableName(r.name)));
    final yes = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: Text('Pakai foto ini di $names juga?', style: BKText.title),
        content: Text('Kategori ${readableName(group)} juga ada di sana.', style: BKText.bodyN),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx, false), child: const Text('Di sini saja')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () => Navigator.pop(dctx, true),
            child: const Text('Pakai juga'),
          ),
        ],
      ),
    );
    if (yes != true) return;
    final ok = await c.setGroupImageIn(rooms, group, url);
    if (!context.mounted) return;
    ok
        ? BkToast.success(context, 'Foto dipasang di $names juga')
        : BkToast.error(context, 'Gagal memasang foto di $names');
  }

  Future<bool> _saveGroupPhoto(BuildContext context, ResourceDetailController c, String group, String url) async {
    final ok = await c.setGroupImage(group, url);
    if (!context.mounted) return false;
    ok
        ? BkToast.success(context, url.isEmpty ? 'Foto kategori dihapus' : 'Foto kategori tersimpan')
        : BkToast.error(context, 'Gagal menyimpan foto kategori');
    return ok;
  }

  Future<void> _addGallery(BuildContext context, ResourceDetailController c) async {
    final source = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (_) => _GallerySourceSheet(),
    );
    if (source == null || !context.mounted) return;

    final picker = ImagePicker();
    try {
      final List<String> paths;
      if (source == 'camera') {
        final x = await picker.pickImage(source: ImageSource.camera, imageQuality: 80, maxWidth: 1080);
        if (x == null) return;
        paths = [x.path];
      } else if (source == 'single') {
        final x = await picker.pickImage(source: ImageSource.gallery, imageQuality: 80, maxWidth: 1080);
        if (x == null) return;
        paths = [x.path];
      } else {
        final imgs = await picker.pickMultiImage(imageQuality: 80, maxWidth: 1080);
        if (imgs.isEmpty) return;
        paths = imgs.map((e) => e.path).toList();
      }
      if (!context.mounted) return;
      final t = BkToast.loading(context, 'Mengunggah ${paths.length} foto…');
      final ok = await c.addGalleryImages(paths);
      t.dismiss();
      if (!context.mounted) return;
      ok
          ? BkToast.success(context, paths.length > 1 ? '${paths.length} foto ditambahkan' : 'Foto ditambahkan')
          : BkToast.error(context, c.error ?? 'Gagal menambah foto');
    } catch (e) {
      if (!context.mounted) return;
      BkToast.error(context, 'Gagal upload foto', subtitle: '$e');
    }
  }

  Future<void> _removeGallery(BuildContext context, ResourceDetailController c, String url) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Hapus foto?', style: BKText.title),
        content: const Text('Foto ini akan dihapus dari galeri resource.',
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
    if (yes != true || !context.mounted) return;
    final ok = await c.removeGalleryImage(url);
    if (!context.mounted) return;
    ok
        ? BkToast.success(context, 'Foto dihapus')
        : BkToast.error(context, c.error ?? 'Gagal menghapus foto');
  }

  Future<void> _openBasics(BuildContext context, ResourceDetailController c) async {
    final r = c.resource;
    if (r == null) return;
    final cats = await c.existingCategories();
    if (!context.mounted) return;
    final updated = await showModalBottomSheet<AdminResource>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _BasicsSheet(resource: r, categories: cats),
    );
    if (updated == null || !context.mounted) return;
    final ok = await c.saveBasics(updated);
    if (!context.mounted) return;
    ok ? BkToast.success(context, 'Info tersimpan') : BkToast.error(context, c.error ?? 'Gagal menyimpan');
  }

  Future<void> _openItemForm(BuildContext context, ResourceDetailController c,
      {required bool isMain, ResourceItem? existing, String group = ''}) async {
    final result = await showModalBottomSheet<_ItemResult>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _ItemFormSheet(
        isMain: isMain,
        existing: existing,
        initialGroup: group,
        repo: context.read<ResourceAdminRepository>(),
        currentResourceId: c.resource?.id ?? '',
        groupOptions: [for (final i in c.resource?.items ?? const <ResourceItem>[]) i.group],
      ),
    );
    if (result == null || !context.mounted) return;
    if (result.deleted && existing != null) {
      final ok = await c.deleteItem(existing.id);
      if (!context.mounted) return;
      ok ? BkToast.success(context, 'Item dihapus') : BkToast.error(context, c.error ?? 'Gagal menghapus');
      return;
    }
    final ok = await c.saveItem(result.item!);
    final failed = ok ? await c.saveTwins(result.twins) : const <String>[];
    if (!context.mounted) return;
    if (failed.isNotEmpty) {
      BkToast.warning(context, 'Tersimpan di sini, tapi gagal diterapkan ke ${joinNames(failed)}');
      return;
    }
    ok
        ? BkToast.success(context, existing == null ? 'Item ditambahkan' : 'Item disimpan')
        : BkToast.error(context, c.error ?? 'Gagal menyimpan');
  }

  Future<void> _confirmDelete(BuildContext context, ResourceDetailController c, AdminResource r) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Hapus resource?', style: BKText.title),
        content: Text('“${r.name}” beserta semua opsi harga & addon akan dihapus.',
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
    if (ok != true || !context.mounted) return;
    final removed = await c.deleteItemResource(context);
    if (removed && context.mounted) Navigator.of(context).pop();
  }
}

extension on ResourceDetailController {
  /// Hapus resource ini lewat repo list. Ditaruh di sini agar dialog rapi.
  Future<bool> deleteItemResource(BuildContext context) async {
    final repo = context.read<ResourceAdminRepository>();
    final r = resource;
    if (r == null) return false;
    try {
      await repo.delete(r.id);
      if (context.mounted) BkToast.success(context, 'Resource dihapus');
      return true;
    } catch (e) {
      if (context.mounted) BkToast.error(context, 'Gagal menghapus', subtitle: '$e');
      return false;
    }
  }
}

/// Subjudul baris item: pola jual + durasi sesi + tanda batasan jam/hari.
String _itemSubtitle(ResourceItem item) {
  final parts = <String>[priceUnitLabel(item.priceUnit)];
  if (item.priceUnit.toLowerCase() == 'session' && item.unitDuration > 0) {
    final h = item.unitDuration ~/ 60;
    final m = item.unitDuration % 60;
    parts.add(h == 0 ? '$m mnt' : (m == 0 ? '$h jam' : '${h}j ${m}m'));
  }
  if (item.timeLock.enabled || item.dayLock.enabled) parts.add('terbatas');
  return parts.join(' · ');
}

class _ItemRow extends StatelessWidget {
  final ResourceItem item;
  final VoidCallback onTap;

  /// Di dalam kategorinya: nama tanpa awalan kategori + isi paket.
  final bool grouped;
  const _ItemRow({required this.item, required this.onTap, this.grouped = false});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                  item.name.isEmpty
                      ? 'Tanpa nama'
                      : grouped
                          ? readableName(shortPackageName(item.name, item.group))
                          : item.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
              const SizedBox(height: 4),
              Row(children: [
                Flexible(
                  child: Text(_itemSubtitle(item),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.hintN),
                ),
                if (item.isDefault) ...[
                  const SizedBox(width: 7),
                  Pill.acc('Default'),
                ],
              ]),
              if (item.points.isNotEmpty || grouped) ...[
                const SizedBox(height: 4),
                Text(
                  item.points.isEmpty ? 'Isi paket belum ditulis' : item.points.join(' · '),
                  style: BKText.hintN.copyWith(
                      color: item.points.isEmpty ? BK.ink3 : BK.ink2, height: 1.35),
                ),
              ],
            ]),
          ),
          const SizedBox(width: 8),
          Text('Rp ${rupiah(item.price)}',
              style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right, color: BK.ink3, size: 20),
        ]),
      ),
    );
  }
}

// --- Basics edit sheet (nama, kategori, deskripsi, mode) ---

class _BasicsSheet extends StatefulWidget {
  final AdminResource resource;
  final List<String> categories;
  const _BasicsSheet({required this.resource, this.categories = const []});

  @override
  State<_BasicsSheet> createState() => _BasicsSheetState();
}

class _BasicsSheetState extends State<_BasicsSheet> {
  late final TextEditingController _name;
  late String _category;
  late final TextEditingController _desc;
  late final TextEditingController _about;
  late final TextEditingController _dpPercentage;
  late bool _dpEnabled;

  @override
  void initState() {
    super.initState();
    _name = TextEditingController(text: widget.resource.name);
    _category = widget.resource.category.trim().toUpperCase();
    _desc = TextEditingController(text: widget.resource.description);
    _about = TextEditingController(text: widget.resource.about);
    _dpPercentage = TextEditingController(text: widget.resource.dpPercentage == 0 ? '' : widget.resource.dpPercentage.toStringAsFixed(0));
    _dpEnabled = widget.resource.dpEnabled;
  }

  @override
  void dispose() {
    _name.dispose();
    _desc.dispose();
    _about.dispose();
    _dpPercentage.dispose();
    super.dispose();
  }

  void _submit() {
    final name = _name.text.trim().toUpperCase();
    if (name.isEmpty) {
      BkToast.warning(context, 'Nama wajib diisi');
      return;
    }
    final dpPct = double.tryParse(_dpPercentage.text) ?? 0;
    Navigator.of(context).pop(widget.resource.copyWith(
      name: name,
      category: _category,
      description: _desc.text.trim(),
      about: _about.text.trim(),
      dpEnabled: _dpEnabled,
      dpPercentage: dpPct.clamp(0, 100),
    ));
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Container(
        decoration: const BoxDecoration(color: BK.bg, borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22))),
        child: SafeArea(
          top: false,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(18, 12, 18, 18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)))),
                const SizedBox(height: 14),
                const Text('Edit info', style: BKText.h2),
                const SizedBox(height: 16),
                _field('Nama resource', _name),
                const SizedBox(height: 12),
                CategoryChipPicker(
                  value: _category,
                  options: widget.categories,
                  onChanged: (v) => setState(() => _category = v),
                ),
                const SizedBox(height: 5),
                Text('Jadi chip filter di katalog. Pilih kategori yang sudah ada agar unit sejenis tergabung.',
                    style: BKText.smallN.copyWith(height: 1.3)),
                const SizedBox(height: 12),
                _field('Fasilitas', _desc, hint: 'mis. AC, Shower, Parkir luas', maxLines: 3),
                const SizedBox(height: 5),
                Text('Pisahkan tiap fasilitas dengan koma. Tampil sebagai daftar & tagline singkat di halaman unit.',
                    style: BKText.smallN.copyWith(height: 1.3)),
                const SizedBox(height: 12),
                _field('Tentang unit ini (opsional)', _about, hint: 'Deskripsi naratif, bukan daftar', maxLines: 4),
                const SizedBox(height: 18),
                const Divider(height: 1, color: BK.line),
                const SizedBox(height: 12),
                // DP Override section
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Override DP', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
                          Text('Gunakan % custom untuk unit ini', style: BKText.smallN),
                        ],
                      ),
                    ),
                    Transform.scale(
                      scale: 0.8,
                      child: Switch(
                        value: _dpEnabled,
                        activeThumbColor: BK.live,
                        onChanged: (v) => setState(() => _dpEnabled = v),
                      ),
                    ),
                  ],
                ),
                if (_dpEnabled) ...[
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _dpPercentage,
                          keyboardType: TextInputType.number,
                          decoration: InputDecoration(
                            hintText: '0-100',
                            hintStyle: const TextStyle(color: BK.ink3),
                            contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r8)),
                          ),
                          onChanged: (v) => setState(() {}),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Text('%', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                    ],
                  ),
                ],
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      padding: const EdgeInsets.symmetric(vertical: 15),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                    ),
                    onPressed: _submit,
                    child: const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _field(String label, TextEditingController controller, {String? hint, int maxLines = 1}) =>
      _LabeledField(label: label, controller: controller, hint: hint, maxLines: maxLines);
}

// --- Item form sheet (opsi harga / addon) ---

class _ItemResult {
  final ResourceItem? item;
  final bool deleted;
  final List<PackageTwin> twins; // paket kembar di ruang lain, sudah disamakan
  const _ItemResult({this.item, this.deleted = false, this.twins = const []});
}

class _ItemFormSheet extends StatefulWidget {
  final bool isMain;
  final ResourceItem? existing;
  final ResourceAdminRepository? repo; // untuk saran "salin addon"
  final String currentResourceId;
  final List<String> groupOptions; // kategori paket yang sudah dipakai
  final String initialGroup; // kategori awal untuk paket baru
  const _ItemFormSheet({
    required this.isMain,
    this.existing,
    this.repo,
    this.currentResourceId = '',
    this.groupOptions = const [],
    this.initialGroup = '',
  });

  @override
  State<_ItemFormSheet> createState() => _ItemFormSheetState();
}

const _sessionPresets = [60, 90, 120, 180];

class _ItemFormSheetState extends State<_ItemFormSheet> {
  late final TextEditingController _name;
  late final TextEditingController _price;
  late final TextEditingController _points; // isi paket, satu per baris
  late final TextEditingController _customDur; // menit, saat "Durasi lain"
  late String _unit;
  late String _group;
  late bool _isDefault;
  late int _durationMinutes;
  late bool _customDuration;

  // Batasi jam / hari (metadata) - hanya untuk paket utama.
  late bool _lockEnabled;
  late String _lockFrom;
  late String _lockTo;
  late bool _dayLockEnabled;
  late List<int> _lockDays;

  bool get _isEdit => widget.existing != null;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _name = TextEditingController(text: e?.name ?? '');
    _price = TextEditingController(text: e != null && e.price > 0 ? rupiah(e.price) : '');
    // Addon selalu per-pcs (mengikuti web); hanya paket utama yang punya pola jual.
    _unit = e?.priceUnit ?? (widget.isMain ? 'hour' : 'pcs');
    _isDefault = e?.isDefault ?? false;
    _group = e?.group ?? widget.initialGroup;
    _points = TextEditingController(text: (e?.points ?? const <String>[]).join('\n'));
    _durationMinutes = (e != null && e.unitDuration > 0) ? e.unitDuration : defaultUnitMinutes(_unit);
    _customDuration = _unit == 'session' && !_sessionPresets.contains(_durationMinutes);
    _customDur = TextEditingController(text: _customDuration ? '$_durationMinutes' : '');

    final tl = e?.timeLock ?? const ItemTimeLock();
    _lockEnabled = tl.enabled;
    _lockFrom = tl.from;
    _lockTo = tl.to;
    final dl = e?.dayLock ?? const ItemDayLock();
    _dayLockEnabled = dl.enabled;
    _lockDays = [...dl.days];

    // Saran "salin addon" - hanya untuk addon baru.
    if (!widget.isMain && !_isEdit && widget.repo != null) {
      _loadSuggestions();
    }
    if (widget.isMain && _isEdit && widget.repo != null) _loadTwins();
  }

  // Paket yang sama di ruang lain: perubahannya bisa ikut diterapkan ke sana.
  List<PackageTwin> _twins = const [];
  bool _copyContent = false;
  bool _copyPrice = false;

  Future<void> _loadTwins() async {
    try {
      final found = packageTwinsOf(await widget.repo!.otherRooms(widget.currentResourceId), widget.existing!);
      if (!mounted) return;
      setState(() {
        _twins = found;
        // Isi yang memang sengaja beda jangan tertimpa tanpa diminta.
        _copyContent = found.every((t) => samePoints(t.item, widget.existing!));
      });
    } catch (_) {
      // Tanpa daftar ruang lain, paket tetap bisa disimpan seperti biasa.
    }
  }

  Widget _twinCard() {
    final differs = _twins.any((t) => !samePoints(t.item, widget.existing!));
    final prices = _twins.map((t) => '${_twins.length > 1 ? '${t.roomName} ' : ''}Rp ${rupiah(t.item.price)}').join(', ');
    return Container(
      padding: const EdgeInsets.fromLTRB(4, 12, 12, 6),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 10, bottom: 4),
            child: Text('Paket ini juga ada di ${joinNames(_twins.map((t) => t.roomName))}',
                style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
          ),
          _twinOption(
            'Terapkan nama, kategori, dan isi paket ke sana',
            differs ? 'Isi paket di sana sekarang berbeda, akan ditimpa kalau dicentang.' : '',
            _copyContent,
            (v) => setState(() => _copyContent = v),
          ),
          _twinOption(
            'Samakan harga dan durasinya juga',
            'Sekarang $prices',
            _copyPrice,
            (v) => setState(() => _copyPrice = v),
          ),
        ],
      ),
    );
  }

  Widget _twinOption(String label, String hint, bool value, ValueChanged<bool> onChanged) => MergeSemantics(
        child: InkWell(
          onTap: () => onChanged(!value),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Checkbox(value: value, activeColor: BK.accent, onChanged: (v) => onChanged(v ?? false)),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 13),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(label, style: BKText.bodyMdN),
                      if (hint.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(hint, style: BKText.smallN.copyWith(height: 1.3)),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      );

  List<AddonSuggestion> _suggestions = const [];
  bool _loadingSuggestions = false;

  Future<void> _loadSuggestions() async {
    setState(() => _loadingSuggestions = true);
    try {
      final list = await widget.repo!.addonCatalog(excludeResourceId: widget.currentResourceId);
      if (mounted) setState(() => _suggestions = list);
    } catch (_) {
      // Diam saja - saran bersifat opsional.
    } finally {
      if (mounted) setState(() => _loadingSuggestions = false);
    }
  }

  void _applySuggestion(AddonSuggestion s) {
    setState(() {
      _name.text = s.name;
      _price.text = s.price > 0 ? rupiah(s.price) : '';
      _unit = 'pcs';
    });
  }

  @override
  void dispose() {
    _name.dispose();
    _price.dispose();
    _points.dispose();
    _customDur.dispose();
    super.dispose();
  }

  void _selectUnit(String u) {
    setState(() {
      _unit = u;
      _durationMinutes = defaultUnitMinutes(u);
      _customDuration = false;
      _customDur.text = '';
    });
  }

  void _submit() {
    final name = _name.text.trim();
    if (name.isEmpty) {
      BkToast.warning(context, 'Nama wajib diisi');
      return;
    }
    final price = parseThousands(_price.text);
    if (price <= 0) {
      BkToast.warning(context, 'Harga harus lebih dari 0');
      return;
    }
    var dur = _durationMinutes;
    if (_unit == 'session' && _customDuration) {
      dur = int.tryParse(_customDur.text.trim()) ?? 0;
      if (dur < 1) {
        BkToast.warning(context, 'Durasi harus lebih dari 0 menit');
        return;
      }
    }
    if (widget.isMain && _dayLockEnabled && _lockDays.isEmpty) {
      BkToast.warning(context, 'Pilih minimal satu hari, atau matikan batasi hari');
      return;
    }
    final base = widget.existing ?? ResourceItem(itemType: widget.isMain ? kItemMain : kItemAddon);
    final item = base.copyWith(
        name: name,
        price: price,
        priceUnit: _unit,
        unitDuration: dur < 1 ? defaultUnitMinutes(_unit) : dur,
        itemType: widget.isMain ? kItemMain : kItemAddon,
        isDefault: widget.isMain ? _isDefault : false,
        timeLock: ItemTimeLock(enabled: widget.isMain && _lockEnabled, from: _lockFrom, to: _lockTo),
        dayLock: ItemDayLock(enabled: widget.isMain && _dayLockEnabled, days: _lockDays),
        group: widget.isMain ? _group : '',
        points: widget.isMain ? parsePackagePoints(_points.text) : const [],
    );
    Navigator.of(context).pop(_ItemResult(
      item: item,
      twins: [
        if (_copyContent || _copyPrice)
          for (final t in _twins)
            PackageTwin(t.roomName, t.matched(item, content: _copyContent, price: _copyPrice)),
      ],
    ));
  }

  Future<void> _pickTime(bool isFrom) async {
    final parts = (isFrom ? _lockFrom : _lockTo).split(':');
    final initial = TimeOfDay(
      hour: int.tryParse(parts.first) ?? 8,
      minute: parts.length > 1 ? (int.tryParse(parts[1]) ?? 0) : 0,
    );
    final picked = await showBkTimePicker(context: context, initialTime: initial);
    if (picked == null) return;
    final str = '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
    setState(() => isFrom ? _lockFrom = str : _lockTo = str);
  }

  Future<void> _confirmDelete() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: Text('Hapus ${widget.existing!.name}?', style: BKText.title),
        content: const Text('Tindakan ini tidak bisa dibatalkan.',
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
    if (ok == true && mounted) Navigator.of(context).pop(const _ItemResult(deleted: true));
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    final title = widget.isMain
        ? (_isEdit ? 'Edit opsi harga' : 'Tambah opsi harga')
        : (_isEdit ? 'Edit addon' : 'Tambah addon');
    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Container(
        decoration: const BoxDecoration(color: BK.bg, borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22))),
        child: SafeArea(
          top: false,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(18, 12, 18, 18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)))),
                const SizedBox(height: 14),
                Text(title, style: BKText.h2),
                const SizedBox(height: 16),
                if (!widget.isMain && !_isEdit) _addonSuggestions(),
                _LabeledField(
                    label: 'Nama',
                    controller: _name,
                    hint: widget.isMain ? 'mis. 1 Jam / Paket 3 Jam' : 'mis. Tambahan bola / Sewa stik'),
                const SizedBox(height: 12),
                if (widget.isMain) ...[
                  CategoryChipPicker(
                    label: 'Kategori (opsional)',
                    value: _group,
                    options: widget.groupOptions,
                    onChanged: (v) => setState(() => _group = v),
                    newHint: 'mis. COUPLE / FAMILY',
                  ),
                  const SizedBox(height: 6),
                  Text('Kalau ada dua kategori atau lebih, paket di halaman booking tampil per kategori.',
                      style: BKText.smallN.copyWith(height: 1.3)),
                  const SizedBox(height: 12),
                  _LabeledField(
                    label: 'Isi paket (opsional)',
                    controller: _points,
                    hint: '1 background\n5 foto diedit\n3 cetak 20x25',
                    minLines: 3,
                    maxLines: 8,
                    keyboard: TextInputType.multiline,
                  ),
                  const SizedBox(height: 6),
                  Text('Tulis satu isi per baris. Tampil di halaman depan bergaya "Paket dulu".',
                      style: BKText.smallN.copyWith(height: 1.3)),
                  const SizedBox(height: 12),
                ],
                _LabeledField(
                  label: 'Harga',
                  controller: _price,
                  hint: '50.000',
                  keyboard: TextInputType.number,
                  prefixText: 'Rp ',
                  inputFormatters: const [ThousandsInputFormatter()],
                ),
                if (!widget.isMain) ...[
                  const SizedBox(height: 8),
                  Text('Addon dihitung per pcs (per item). Customer memilih jumlahnya saat booking.',
                      style: BKText.smallN.copyWith(height: 1.3)),
                ],
                if (widget.isMain) ...[
                  const SizedBox(height: 14),
                  Text('Pola jual', style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
                  const SizedBox(height: 7),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    for (final u in kPriceUnits) _unitChip(u),
                  ]),
                  const SizedBox(height: 14),
                  _durationSection(),
                  const SizedBox(height: 14),
                  _defaultToggle(),
                  const SizedBox(height: 14),
                  _lockCard(
                    title: 'Batasi jam paket ini',
                    subtitle: 'Default tersedia semua jam. Aktifkan agar paket hanya bisa dipesan pada rentang jam tertentu.',
                    value: _lockEnabled,
                    onChanged: (v) => setState(() => _lockEnabled = v),
                    child: _timeLockBody(),
                  ),
                  const SizedBox(height: 10),
                  _lockCard(
                    title: 'Batasi hari paket ini',
                    subtitle: 'Default tersedia semua hari. Aktifkan untuk paket khusus hari tertentu (mis. weekend).',
                    value: _dayLockEnabled,
                    onChanged: (v) => setState(() => _dayLockEnabled = v),
                    child: _dayLockBody(),
                  ),
                ],
                if (_twins.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  _twinCard(),
                ],
                const SizedBox(height: 18),
                Row(children: [
                  if (_isEdit) ...[
                    OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: BK.crit,
                        side: const BorderSide(color: BK.critSoft),
                        padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 16),
                      ),
                      onPressed: _confirmDelete,
                      child: const Icon(Icons.delete_outline, size: 20),
                    ),
                    const SizedBox(width: 10),
                  ],
                  Expanded(
                    child: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 15)),
                      onPressed: _submit,
                      child: Text(_isEdit ? 'Simpan' : 'Tambah', style: const TextStyle(fontWeight: FontWeight.w700)),
                    ),
                  ),
                ]),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _unitChip(String u) {
    final on = _unit == u;
    return GestureDetector(
      onTap: () => _selectUnit(u),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(BK.r10),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Text(priceUnitLabel(u),
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: on ? Colors.white : BK.ink2)),
      ),
    );
  }

  /// Durasi satu unit. Untuk "sesi" bisa dipilih preset/kustom; unit lain
  /// durasinya tetap (60 mnt/jam, 1440/hari, dst.) dan cukup ditampilkan.
  Widget _durationSection() {
    if (_unit != 'session') {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
        child: Text.rich(TextSpan(children: [
          TextSpan(
            text: '1 ${_unitWord(_unit)} per unit. ',
            style: BKText.caption.copyWith(fontWeight: FontWeight.w700, color: BK.ink),
          ),
          const TextSpan(
            text: 'Customer memilih jumlahnya saat booking.',
            style: BKText.captionN,
          ),
        ])),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('Durasi per sesi', style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
        const SizedBox(height: 7),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final m in _sessionPresets) _durChip(_durLabel(m), !_customDuration && _durationMinutes == m, () {
            setState(() {
              _customDuration = false;
              _durationMinutes = m;
            });
          }),
          _durChip('Durasi lain', _customDuration, () => setState(() => _customDuration = true)),
        ]),
        if (_customDuration) ...[
          const SizedBox(height: 10),
          Row(children: [
            SizedBox(
              width: 110,
              child: TextField(
                controller: _customDur,
                keyboardType: TextInputType.number,
                onChanged: (v) => setState(() => _durationMinutes = int.tryParse(v.trim()) ?? 0),
                style: BKText.bodyN.copyWith(color: BK.ink),
                decoration: InputDecoration(
                  hintText: '90',
                  isDense: true,
                  filled: true, fillColor: BK.card,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                  focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Text('menit${_durationMinutes > 0 ? ' · ${_durLabel(_durationMinutes)}' : ''}',
                style: BKText.caption.copyWith(fontWeight: FontWeight.w600)),
          ]),
        ],
      ],
    );
  }

  Widget _durChip(String label, bool on, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.card,
          borderRadius: BorderRadius.circular(BK.r10),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Text(label, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: on ? BK.accent : BK.ink2)),
      ),
    );
  }

  Widget _lockCard({
    required String title,
    required String subtitle,
    required bool value,
    required ValueChanged<bool> onChanged,
    required Widget child,
  }) {
    return Container(
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 3),
                Text(subtitle, style: BKText.smallN.copyWith(height: 1.3)),
              ]),
            ),
            const SizedBox(width: 8),
            Switch(value: value, activeThumbColor: BK.accent, onChanged: onChanged),
          ]),
          if (value) ...[const SizedBox(height: 10), child],
        ],
      ),
    );
  }

  Widget _timeLockBody() {
    return Row(children: [
      Expanded(child: _timeField('Dari jam', _lockFrom, () => _pickTime(true))),
      const SizedBox(width: 10),
      Expanded(child: _timeField('Sampai jam', _lockTo, () => _pickTime(false))),
    ]);
  }

  Widget _timeField(String label, String value, VoidCallback onTap) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: BKText.micro.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 5),
        GestureDetector(
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
            child: Row(children: [
              const Icon(Icons.schedule_rounded, size: 16, color: BK.ink3),
              const SizedBox(width: 8),
              Text(value, style: BKText.bodyStrong),
            ]),
          ),
        ),
      ],
    );
  }

  Widget _dayLockBody() {
    const labels = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    return Wrap(spacing: 7, runSpacing: 7, children: [
      for (int d = 1; d <= 7; d++)
        GestureDetector(
          onTap: () => setState(() {
            _lockDays.contains(d) ? _lockDays.remove(d) : _lockDays.add(d);
          }),
          child: Container(
            width: 42,
            padding: const EdgeInsets.symmetric(vertical: 9),
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: _lockDays.contains(d) ? BK.accent : BK.card2,
              borderRadius: BorderRadius.circular(BK.r10),
              border: Border.all(color: _lockDays.contains(d) ? BK.accent : BK.line),
            ),
            child: Text(labels[d - 1],
                style: BKText.caption.copyWith(fontWeight: FontWeight.w700, color: _lockDays.contains(d) ? Colors.white : BK.ink2)),
          ),
        ),
    ]);
  }

  String _unitWord(String u) {
    switch (u.toLowerCase()) {
      case 'day':
        return 'hari';
      case 'week':
        return 'minggu';
      case 'month':
        return 'bulan';
      case 'year':
        return 'tahun';
      default:
        return 'jam';
    }
  }

  String _durLabel(int minutes) {
    if (minutes <= 0) return '';
    final h = minutes ~/ 60;
    final m = minutes % 60;
    if (h == 0) return '$m menit';
    if (m == 0) return '$h jam';
    return '$h jam $m menit';
  }

  /// Tombol ringkas "salin dari addon lain" - buka picker terpisah agar form
  /// tetap lega. Disembunyikan saat loading / tak ada saran.
  Widget _addonSuggestions() {
    if (_loadingSuggestions || _suggestions.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: InkWell(
        onTap: _openCopyPicker,
        borderRadius: BorderRadius.circular(BK.rSm),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: BK.accentSoft,
            borderRadius: BorderRadius.circular(BK.rSm),
          ),
          child: Row(children: [
            const Icon(Icons.content_copy_rounded, size: 18, color: BK.accent),
            const SizedBox(width: 11),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Salin dari addon lain',
                    style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
                const SizedBox(height: 2),
                Text('${_suggestions.length} addon dari resource lain',
                    style: BKText.hintN),
              ]),
            ),
            const Icon(Icons.chevron_right, size: 20, color: BK.accent),
          ]),
        ),
      ),
    );
  }

  Future<void> _openCopyPicker() async {
    // Center dialog (bukan bottom sheet) - dibuka dari dalam sheet editor item,
    // jadi hindari tumpukan bottom sheet.
    final picked = await showDialog<AddonSuggestion>(
      context: context,
      builder: (_) => Dialog(
        backgroundColor: Colors.transparent,
        insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 40),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 460),
          child: _AddonCopySheet(suggestions: _suggestions),
        ),
      ),
    );
    if (picked != null) _applySuggestion(picked);
  }

  Widget _defaultToggle() {
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 4, 8, 4),
      decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
      child: Row(children: [
        const Icon(Icons.star_outline_rounded, size: 19, color: BK.accent),
        const SizedBox(width: 10),
        Expanded(
          child: Text('Jadikan opsi default (dipilih otomatis saat booking)',
              style: BKText.bodySm.copyWith(color: BK.ink)),
        ),
        Switch(value: _isDefault, activeThumbColor: BK.accent, onChanged: (v) => setState(() => _isDefault = v)),
      ]),
    );
  }
}

/// Picker untuk menyalin addon yang sudah ada di resource lain.
class _AddonCopySheet extends StatefulWidget {
  final List<AddonSuggestion> suggestions;
  const _AddonCopySheet({required this.suggestions});

  @override
  State<_AddonCopySheet> createState() => _AddonCopySheetState();
}

class _AddonCopySheetState extends State<_AddonCopySheet> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    final q = _q.trim().toLowerCase();
    final list = q.isEmpty
        ? widget.suggestions
        : widget.suggestions.where((s) =>
            s.name.toLowerCase().contains(q) || s.resourceName.toLowerCase().contains(q)).toList();
    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Container(
        constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.75),
        decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(BK.r16)),
        clipBehavior: Clip.antiAlias,
        child: SafeArea(
          top: false,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(height: 16),
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 18),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text('Salin addon', style: BKText.h2),
                ),
              ),
              const SizedBox(height: 12),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 18),
                child: TextField(
                  onChanged: (v) => setState(() => _q = v),
                  decoration: InputDecoration(
                    hintText: 'Cari addon / resource…',
                    prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
                    isDense: true,
                    filled: true, fillColor: BK.card,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                    enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                  ),
                ),
              ),
              const SizedBox(height: 10),
              Flexible(
                child: list.isEmpty
                    ? const Padding(
                        padding: EdgeInsets.all(28),
                        child: Text('Tidak ada addon cocok.', textAlign: TextAlign.center, style: TextStyle(color: BK.ink3)),
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
                        itemCount: list.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 8),
                        itemBuilder: (_, i) {
                          final s = list[i];
                          return InkWell(
                            borderRadius: BorderRadius.circular(BK.radius),
                            onTap: () => Navigator.of(context).pop(s),
                            child: BKCard(
                              child: Row(children: [
                                Container(
                                  width: 38, height: 38,
                                  decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
                                  child: const Icon(Icons.add_circle_outline, size: 19, color: BK.accent),
                                ),
                                const SizedBox(width: 11),
                                Expanded(
                                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                    Text(s.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                                        style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                                    const SizedBox(height: 2),
                                    Text(s.resourceName.isEmpty ? 'pcs' : 'dari ${s.resourceName}',
                                        maxLines: 1, overflow: TextOverflow.ellipsis,
                                        style: BKText.hintN),
                                  ]),
                                ),
                                const SizedBox(width: 8),
                                Text('Rp ${rupiah(s.price)}',
                                    style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                              ]),
                            ),
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Sheet pilihan sumber foto galeri: kamera, satu dari galeri, atau beberapa.
class _GallerySourceSheet extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(color: BK.bg, borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r22))),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 12, 18, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)))),
              const SizedBox(height: 14),
              const Text('Tambah foto galeri', style: BKText.t17),
              const SizedBox(height: 12),
              _option(context, Icons.photo_camera_outlined, 'Ambil dari kamera', 'Potret satu foto langsung', 'camera'),
              _option(context, Icons.image_outlined, 'Satu dari galeri', 'Pilih satu foto', 'single'),
              _option(context, Icons.photo_library_outlined, 'Pilih beberapa', 'Pilih banyak foto sekaligus', 'multi'),
              const SizedBox(height: 6),
            ],
          ),
        ),
      ),
    );
  }

  Widget _option(BuildContext context, IconData icon, String title, String sub, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () => Navigator.of(context).pop(value),
        child: BKCard(
          child: Row(children: [
            Container(
              width: 40, height: 40,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
              child: Icon(icon, color: BK.accent, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                Text(sub, style: BKText.hintN),
              ]),
            ),
            const Icon(Icons.chevron_right, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}

/// Field berlabel yang dipakai berulang di sheet.
class _LabeledField extends StatelessWidget {
  final String label;
  final TextEditingController controller;
  final String? hint;
  final int maxLines;
  final int? minLines;
  final TextInputType? keyboard;
  final List<TextInputFormatter>? inputFormatters;
  final String? prefixText;
  const _LabeledField({
    required this.label,
    required this.controller,
    this.hint,
    this.maxLines = 1,
    this.minLines,
    this.keyboard,
    this.inputFormatters,
    this.prefixText,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
        const SizedBox(height: 5),
        TextField(
          controller: controller,
          maxLines: maxLines,
          minLines: minLines,
          keyboardType: keyboard,
          inputFormatters: inputFormatters,
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: InputDecoration(
            hintText: hint,
            hintMaxLines: maxLines,
            hintStyle: BKText.bodyMdN.copyWith(color: BK.ink3),
            prefixText: prefixText,
            prefixStyle: BKText.bodyN.copyWith(color: BK.ink2, fontWeight: FontWeight.w700),
            isDense: true,
            filled: true,
            fillColor: BK.card,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
          ),
        ),
      ],
    );
  }
}
