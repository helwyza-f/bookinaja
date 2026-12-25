import 'package:flutter/material.dart';

import '../models/catalog.dart';
import '../models/package_groups.dart';
import '../models/package_offers.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import 'package_group_view.dart';

/// Langkah pertama Buat Booking untuk alur "Paket dulu": pilih kategori, lalu
/// paketnya. Ruang yang dibooking ikut paket yang dipilih.
/// Paritas web: components/booking/package-first-picker.tsx.
class PackageFirstPicker extends StatefulWidget {
  final List<ResourceEntry> resources;

  /// Kategori yang terakhir dibuka, supaya tidak hilang saat kembali.
  final String? group;
  final ValueChanged<String> onGroup;
  final void Function(ResourceEntry resource, ResourcePackage package) onPick;
  const PackageFirstPicker({
    super.key,
    required this.resources,
    this.group,
    required this.onGroup,
    required this.onPick,
  });

  @override
  State<PackageFirstPicker> createState() => _PackageFirstPickerState();
}

class _PackageFirstPickerState extends State<PackageFirstPicker> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final offers = packageOffersOf(widget.resources);
    final searching = _query.trim().isNotEmpty;
    final active = offers.where((o) => o.key == widget.group).firstOrNull ?? offers.firstOrNull;
    final shown = searching ? searchPackageOffers(offers, _query) : [?active];
    OutlineInputBorder border(Color color) => OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.rSm),
          borderSide: BorderSide(color: color),
        );

    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 760),
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
              child: TextField(
                onChanged: (v) => setState(() => _query = v),
                decoration: InputDecoration(
                  hintText: 'Cari paket…',
                  prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
                  isDense: true,
                  filled: true,
                  fillColor: BK.card,
                  border: border(BK.line),
                  enabledBorder: border(BK.line),
                  focusedBorder: border(BK.accent),
                ),
              ),
            ),
            if (!searching && offers.length > 1)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 0, 0),
                child: PackageGroupTabs(
                  groups: [for (final o in offers) o.key],
                  active: active!.key,
                  onChanged: widget.onGroup,
                ),
              ),
            Expanded(
              child: shown.isEmpty
                  ? StateView(
                      mascot: searching ? MascotPose.noResult : MascotPose.empty,
                      icon: Icons.search_off,
                      color: BK.ink3,
                      title: searching ? 'Tidak ketemu' : 'Belum ada paket',
                      hint: searching ? 'Tidak ada paket yang cocok.' : 'Belum ada paket yang bisa dibooking.',
                    )
                  : ListView(
                      key: ValueKey(searching ? '?' : active!.key),
                      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
                      children: [
                        for (final offer in shown)
                          for (final room in offer.rooms) ..._room(offer, room, searching),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _room(PackageOffer offer, PackageRoom room, bool searching) {
    final group = readableName(offer.key);
    final name = readableName(room.resource.resourceName);
    return [
      Padding(
        padding: const EdgeInsets.fromLTRB(4, 0, 4, 8),
        child: Text(
          searching && group != name ? '$group · $name' : name,
          style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink2),
        ),
      ),
      BKCard(
        padding: EdgeInsets.zero,
        child: Column(
          children: [
            for (final p in room.packages) ...[
              if (p != room.packages.first) const Divider(height: 1, color: BK.line),
              _row(room.resource, p),
            ],
          ],
        ),
      ),
      const SizedBox(height: 18),
    ];
  }

  Widget _row(ResourceEntry resource, ResourcePackage p) {
    final title = splitPackageDetail(shortPackageName(p.name, p.group));
    final unit = p.unitLabel == 'sesi' ? '' : '/${p.unitLabel}';
    return InkWell(
      onTap: () => widget.onPick(resource, p),
      borderRadius: BorderRadius.circular(BK.radius),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title.name, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                  if (title.detail.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(title.detail, style: BKText.hintN),
                  ],
                ],
              ),
            ),
            const SizedBox(width: 10),
            Text('Rp${rupiah(p.price)}$unit',
                style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
            const SizedBox(width: 4),
            const Icon(Icons.chevron_right, color: BK.ink3, size: 20),
          ],
        ),
      ),
    );
  }
}
