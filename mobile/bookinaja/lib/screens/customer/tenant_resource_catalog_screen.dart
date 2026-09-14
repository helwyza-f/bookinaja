import 'package:flutter/material.dart';

import '../../models/discovery.dart';
import '../../theme.dart';
import '../../ui/bk_image.dart';
import '../../ui/mascot.dart';
import '../../widgets/adaptive_page.dart';
import 'resource_detail_screen.dart';

/// Katalog SEMUA unit/resource tenant — pencarian + filter kategori. Dibuka dari
/// "Lihat semua" pada section Resource di profil tenant. Tap kartu → detail.
class TenantResourceCatalogScreen extends StatefulWidget {
  const TenantResourceCatalogScreen({super.key, required this.tenant});
  final TenantProfile tenant;

  @override
  State<TenantResourceCatalogScreen> createState() => _TenantResourceCatalogScreenState();
}

class _TenantResourceCatalogScreenState extends State<TenantResourceCatalogScreen> {
  String _query = '';
  String _category = ''; // '' = semua

  List<TenantResource> get _all => widget.tenant.resources;

  /// Kategori unik dari resource (untuk chip filter).
  List<String> get _categories {
    final set = <String>{};
    for (final r in _all) {
      final c = r.category.trim();
      if (c.isNotEmpty) set.add(c);
    }
    final list = set.toList()..sort();
    return list;
  }

  List<TenantResource> get _filtered {
    return _all.where((r) {
      if (_category.isNotEmpty && r.category.trim() != _category) return false;
      if (_query.isEmpty) return true;
      final q = _query;
      return r.name.toLowerCase().contains(q) ||
          r.category.toLowerCase().contains(q) ||
          r.description.toLowerCase().contains(q);
    }).toList();
  }

  @override
  Widget build(BuildContext context) {
    final cats = _categories;
    final list = _filtered;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        titleSpacing: 0,
        title: Text(
          widget.tenant.name.isEmpty ? 'Pilih unit' : widget.tenant.name,
          style: BKText.titleSm,
        ),
      ),
      body: Column(
        children: [
          // Search
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
            child: SizedBox(
              height: 42,
              child: TextField(
                onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
                style: BKText.bodyN,
                decoration: InputDecoration(
                  hintText: 'Cari unit…',
                  hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
                  prefixIcon: const Icon(Icons.search, size: 19, color: BK.ink3),
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(vertical: 0),
                  filled: true,
                  fillColor: BK.card,
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rPill), borderSide: const BorderSide(color: BK.line)),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rPill), borderSide: const BorderSide(color: BK.line)),
                  focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rPill), borderSide: const BorderSide(color: BK.accent)),
                ),
              ),
            ),
          ),
          // Chip kategori
          if (cats.isNotEmpty)
            SizedBox(
              height: 34,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  _chip('Semua', _category.isEmpty, () => setState(() => _category = '')),
                  for (final c in cats)
                    _chip(_pretty(c), _category == c, () => setState(() => _category = _category == c ? '' : c)),
                ],
              ),
            ),
          const SizedBox(height: 6),
          Expanded(
            child: list.isEmpty
                ? StateView(
                    mascot: MascotPose.noResult,
                    icon: Icons.search_off_rounded,
                    color: BK.ink3,
                    title: _all.isEmpty ? 'Belum ada unit' : 'Tidak ketemu',
                    hint: _all.isEmpty
                        ? 'Tenant ini belum menambahkan unit.'
                        : 'Coba kata kunci / kategori lain.',
                  )
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
                    itemCount: list.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 12),
                    itemBuilder: (_, i) => _card(list[i]),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _chip(String label, bool active, VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(right: 8),
        child: GestureDetector(
          onTap: onTap,
          child: Container(
            alignment: Alignment.center,
            padding: const EdgeInsets.symmetric(horizontal: 13),
            decoration: BoxDecoration(
              color: active ? BK.accent : Colors.transparent,
              borderRadius: BorderRadius.circular(BK.rPill),
              border: Border.all(color: active ? BK.accent : BK.line),
            ),
            child: Text(label,
                style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: active ? Colors.white : BK.ink2)),
          ),
        ),
      );

  Widget _card(TenantResource r) {
    final price = r.startingPrice;
    final ready = r.hasBookable;
    final statusColor = ready ? BK.live : (r.hasAnyPackage ? BK.pend : BK.ink3);
    final statusText = ready ? 'Siap booking' : (r.hasAnyPackage ? 'Cek jadwal' : 'Belum ada paket');
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => Navigator.of(context).push(
        adaptiveRoute(ResourceDetailScreen(tenant: widget.tenant, resourceId: r.id, preview: r)),
      ),
      child: BKCard(
        padding: const EdgeInsets.all(10),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(BK.r10),
              child: SizedBox(
                width: 84,
                height: 84,
                child: BkImage(r.imageUrl, cdnWidth: 240, error: _fallback(r)),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(r.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: BKText.h3),
                  if (r.category.trim().isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(_pretty(r.category), maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.captionN),
                  ],
                  const SizedBox(height: 8),
                  Row(children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(color: statusColor.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.rPill)),
                      child: Text(statusText, style: BKText.micro.copyWith(color: statusColor, fontWeight: FontWeight.w800)),
                    ),
                    const Spacer(),
                    if (price != null && price > 0)
                      Text.rich(TextSpan(children: [
                        const TextSpan(text: 'mulai ', style: BKText.captionN),
                        TextSpan(text: 'Rp${rupiah(price)}',
                            style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
                      ]))
                    else
                      Text('Lihat detail', style: BKText.bodySm.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
                  ]),
                ],
              ),
            ),
            const SizedBox(width: 6),
            const Padding(
              padding: EdgeInsets.only(top: 30),
              child: Icon(Icons.chevron_right_rounded, color: BK.ink3),
            ),
          ],
        ),
      ),
    );
  }

  Widget _fallback(TenantResource r) => Container(
        color: BK.card2,
        alignment: Alignment.center,
        child: Text(
          r.name.trim().isNotEmpty ? r.name.trim()[0].toUpperCase() : '?',
          style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, color: BK.ink3),
        ),
      );

  static String _pretty(String c) => c
      .replaceAll('_', ' ')
      .split(' ')
      .map((w) => w.isEmpty ? w : '${w[0].toUpperCase()}${w.substring(1)}')
      .join(' ');
}
