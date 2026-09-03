import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:provider/provider.dart';
import '../../theme.dart';
import '../../utils/cdn_image.dart';
import '../../ui/responsive.dart';
import '../../models/discovery.dart';
import '../../state/discovery_controller.dart';
import '../../repositories/favorites_repository.dart';
import '../../repositories/reviews_repository.dart';
import 'tenant_profile_screen.dart';
import '../../ui/mascot.dart';

/// Tab **Booking** — jelajah tenant yang bisa dibooking (booking_only /
/// booking_pos). Tenant kasir/F&B ada di tab Makan tersendiri. Diurut terdekat
/// bila posisi device tersedia. Lihat docs/kategori-bisnis-taxonomy.md.
class DiscoverScreen extends StatefulWidget {
  const DiscoverScreen({super.key});
  @override
  State<DiscoverScreen> createState() => _DiscoverScreenState();
}

class _DiscoverScreenState extends State<DiscoverScreen> {
  Set<String> _favIds = {};
  Map<String, ({double average, int count})> _ratings = {};
  bool _metaLoaded = false;
  String _category = ''; // '' = semua
  String _query = '';
  String _type = ''; // '' = semua | 'booking' | 'makan'
  Position? _pos;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final c = context.read<DiscoveryController>();
      if (c.state.data == null) c.load();
      _ensurePosition();
    });
  }

  Future<void> _ensurePosition() async {
    if (_pos != null) return;
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) return;
      if (!await Geolocator.isLocationServiceEnabled()) return;
      final p = await Geolocator.getLastKnownPosition() ??
          await Geolocator.getCurrentPosition(
            locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium, timeLimit: Duration(seconds: 10)),
          );
      if (mounted) setState(() => _pos = p);
    } catch (_) {}
  }

  double? _distanceKm(double? lat, double? lng) {
    final pos = _pos;
    if (pos == null || lat == null || lng == null) return null;
    const r = 6371.0;
    double rad(double d) => d * math.pi / 180.0;
    final dLat = rad(lat - pos.latitude);
    final dLng = rad(lng - pos.longitude);
    final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(rad(pos.latitude)) * math.cos(rad(lat)) * math.sin(dLng / 2) * math.sin(dLng / 2);
    return r * 2 * math.asin(math.min(1.0, math.sqrt(a)));
  }

  Future<void> _loadMeta(List<TenantDirectoryItem> items) async {
    if (_metaLoaded || items.isEmpty) return;
    _metaLoaded = true;
    final ids = items.map((e) => e.id).where((e) => e.isNotEmpty).toList();
    final favRepo = context.read<FavoritesRepository>();
    final reviewRepo = context.read<ReviewsRepository>();
    try {
      final favs = await favRepo.ids();
      final ratings = await reviewRepo.aggregates(ids);
      if (!mounted) return;
      setState(() {
        _favIds = favs;
        _ratings = ratings;
      });
    } catch (_) {}
  }

  Future<void> _toggleFav(String tenantId) async {
    final repo = context.read<FavoritesRepository>();
    final wasFav = _favIds.contains(tenantId);
    setState(() {
      _favIds = {..._favIds};
      wasFav ? _favIds.remove(tenantId) : _favIds.add(tenantId);
    });
    try {
      wasFav ? await repo.remove(tenantId) : await repo.add(tenantId);
    } catch (_) {
      if (mounted) {
        setState(() {
          _favIds = {..._favIds};
          wasFav ? _favIds.add(tenantId) : _favIds.remove(tenantId);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<DiscoveryController>();
    return Scaffold(
      backgroundColor: BK.bg,
      body: SafeArea(
        child: Column(
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 12, 16, 6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Jelajah', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: BK.ink)),
                  SizedBox(height: 2),
                  Text('Booking & tempat makan di sekitarmu', style: TextStyle(fontSize: 13, color: BK.ink3)),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
              child: TextField(
                onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
                decoration: InputDecoration(
                  hintText: 'Cari tempat / kategori…',
                  prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
                  isDense: true,
                  filled: true,
                  fillColor: BK.card,
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: BK.line)),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: BK.line)),
                ),
              ),
            ),
            Expanded(
              child: c.state.when(
                loading: () => const LoadingList(),
                error: (e) => StateView(
                  mascot: MascotPose.error,
                  icon: Icons.wifi_off_rounded,
                  color: BK.crit,
                  title: 'Gagal memuat tenant',
                  hint: '$e',
                  action: FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: BK.accent),
                    onPressed: c.load,
                    child: const Text('Coba lagi'),
                  ),
                ),
                data: (_) {
                  final all = c.state.data ?? const [];
                  _loadMeta(all);
                  final filtered = _query.isEmpty
                      ? all
                      : all.where((t) {
                          if (t.name.toLowerCase().contains(_query)) return true;
                          if (t.businessCategory.toLowerCase().contains(_query)) return true;
                          return t.tags.any((tag) => tag.toLowerCase().contains(_query));
                        }).toList();
                  // Filter jenis (Semua/Booking/Makan) dulu, baru kategori.
                  final byType = _type.isEmpty
                      ? filtered
                      : filtered.where((t) => _type == 'makan' ? t.offersDinein : t.offersBooking).toList();
                  final categories = _categories(byType);
                  var list = _category.isEmpty ? byType : byType.where((t) => t.businessCategory == _category).toList();
                  if (_pos != null) {
                    list = [...list]..sort((a, b) {
                        final da = _distanceKm(a.latitude, a.longitude) ?? double.infinity;
                        final db = _distanceKm(b.latitude, b.longitude) ?? double.infinity;
                        return da.compareTo(db);
                      });
                  }
                  return Column(
                    children: [
                      _typeBar(),
                      if (categories.isNotEmpty) _categoryBar(categories),
                      Expanded(
                        child: list.isEmpty
                            ? const StateView(mascot: MascotPose.noResult, icon: Icons.search_off, color: BK.ink3, title: 'Tidak ketemu', hint: 'Coba kata kunci / kategori lain.')
                            : RefreshIndicator(
                                color: BK.accent,
                                onRefresh: () async {
                                  _metaLoaded = false;
                                  await c.load();
                                },
                                child: ListView.separated(
                                  padding: const EdgeInsets.fromLTRB(16, 6, 16, kFloatingNavReserve),
                                  physics: const AlwaysScrollableScrollPhysics(),
                                  itemCount: list.length,
                                  separatorBuilder: (_, _) => const SizedBox(height: 12),
                                  itemBuilder: (_, i) {
                                    final t = list[i];
                                    return _TenantCard(
                                      t,
                                      isFavorite: _favIds.contains(t.id),
                                      rating: _ratings[t.id],
                                      distanceKm: _distanceKm(t.latitude, t.longitude),
                                      onToggleFav: () => _toggleFav(t.id),
                                    );
                                  },
                                ),
                              ),
                      ),
                    ],
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  List<String> _categories(List<TenantDirectoryItem> items) {
    final set = <String>{};
    for (final t in items) {
      if (t.businessCategory.isNotEmpty) set.add(t.businessCategory);
    }
    final list = set.toList()..sort();
    return list;
  }

  Widget _categoryBar(List<String> categories) => SizedBox(
        height: 42,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          children: [
            _chip('Semua', _category.isEmpty, () => setState(() => _category = '')),
            for (final cat in categories) _chip(cat, _category == cat, () => setState(() => _category = cat)),
          ],
        ),
      );

  Widget _chip(String label, bool active, VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(right: 8),
        child: ChoiceChip(
          label: Text(label),
          selected: active,
          onSelected: (_) => onTap(),
          labelStyle: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: active ? Colors.white : BK.ink2),
          selectedColor: BK.accent,
          backgroundColor: BK.card,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: const BorderSide(color: BK.line)),
        ),
      );

  /// Filter jenis bisnis (Semua/Booking/Makan). Ganti jenis mereset kategori.
  Widget _typeBar() => SizedBox(
        height: 42,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          children: [
            _typeChip('Semua', '', BK.accent),
            _typeChip('Booking', 'booking', BK.accent),
            _typeChip('Makan', 'makan', BK.makan),
          ],
        ),
      );

  Widget _typeChip(String label, String value, Color color) {
    final active = _type == value;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: ChoiceChip(
        label: Text(label),
        selected: active,
        onSelected: (_) => setState(() {
          _type = value;
          _category = ''; // kategori berbeda per jenis → reset
        }),
        labelStyle: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: active ? Colors.white : BK.ink2),
        selectedColor: color,
        backgroundColor: BK.card,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: const BorderSide(color: BK.line)),
      ),
    );
  }
}

class _TenantCard extends StatelessWidget {
  final TenantDirectoryItem t;
  final bool isFavorite;
  final ({double average, int count})? rating;
  final double? distanceKm;
  final VoidCallback onToggleFav;
  const _TenantCard(this.t, {required this.isFavorite, required this.rating, this.distanceKm, required this.onToggleFav});

  /// Badge jenis bisnis di kartu: Booking / Makan / keduanya.
  Widget _typeBadge() {
    final (label, color) = t.isMakanOnly
        ? ('Makan', BK.makan)
        : t.isHybrid
            ? ('Booking · Makan', BK.accent)
            : ('Booking', BK.accent);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(20)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(t.isMakanOnly ? Icons.restaurant_rounded : Icons.event_available_rounded, size: 11, color: Colors.white),
        const SizedBox(width: 4),
        Text(label, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Colors.white)),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => TenantProfileScreen(slug: t.slug, fallbackName: t.name)),
      ),
      child: BKCard(
        padding: EdgeInsets.zero,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Stack(
              children: [
                ClipRRect(
                  borderRadius: const BorderRadius.vertical(top: Radius.circular(BK.radius)),
                  child: AspectRatio(
                    aspectRatio: 16 / 8,
                    child: t.heroImage.isNotEmpty
                        ? Image.network(cdnImage(t.heroImage, width: 800), fit: BoxFit.cover, errorBuilder: (_, _, _) => _imgFallback())
                        : _imgFallback(),
                  ),
                ),
                Positioned(top: 8, left: 8, child: _typeBadge()),
                Positioned(
                  top: 8,
                  right: 8,
                  child: Material(
                    color: Colors.black.withValues(alpha: 0.32),
                    shape: const CircleBorder(),
                    child: IconButton(
                      iconSize: 20,
                      visualDensity: VisualDensity.compact,
                      icon: Icon(isFavorite ? Icons.favorite : Icons.favorite_border, color: isFavorite ? BK.crit : Colors.white),
                      onPressed: onToggleFav,
                      tooltip: isFavorite ? 'Hapus dari favorit' : 'Tambah ke favorit',
                    ),
                  ),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(t.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: BK.ink)),
                      ),
                      if (t.promoLabel.isNotEmpty)
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(color: BK.critSoft, borderRadius: BorderRadius.circular(20)),
                          child: Text(t.promoLabel, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: BK.crit)),
                        ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Row(
                    children: [
                      if (distanceKm != null) ...[
                        Text('${distanceKm!.toStringAsFixed(1)} km',
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: BK.accent)),
                        const Text(' · ', style: TextStyle(fontSize: 12, color: BK.ink3)),
                      ],
                      Expanded(
                        child: Text(
                          [
                            if (t.businessCategory.isNotEmpty) t.businessCategory,
                            if (t.resourceCount > 0) '${t.resourceCount} unit',
                          ].join(' · '),
                          style: const TextStyle(fontSize: 12, color: BK.ink3),
                        ),
                      ),
                      if (rating != null && rating!.count > 0) ...[
                        const Icon(Icons.star_rounded, size: 15, color: Color(0xFFF5A524)),
                        const SizedBox(width: 2),
                        Text('${rating!.average.toStringAsFixed(1)} (${rating!.count})',
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: BK.ink2)),
                      ],
                    ],
                  ),
                  if (t.startingPrice > 0) ...[
                    const SizedBox(height: 6),
                    Text('mulai Rp${rupiah(t.startingPrice)}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: BK.accent)),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _imgFallback() => Container(
        color: BK.card2,
        alignment: Alignment.center,
        child: Text(
          t.name.trim().isNotEmpty ? t.name.trim()[0].toUpperCase() : '?',
          style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w900, color: BK.ink3),
        ),
      );
}
