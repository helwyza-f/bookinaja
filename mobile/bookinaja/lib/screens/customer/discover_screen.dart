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
import '../../repositories/dinein_repository.dart';
import 'tenant_profile_screen.dart';
import 'dinein_menu_screen.dart';
import '../../ui/mascot.dart';

/// Warna kode model bisnis — dipakai konsisten sebagai sistem, bukan hiasan:
/// biru = Booking (pesan jadwal), oranye = Makan (pesan sekarang).
const _bookAccent = BK.accent;
const _makanAccent = Color(0xFFF5730A);
const _makanSoft = Color(0xFFFDEEDD);

/// Layar Discover mode segmen: **Booking** (reservasi berbasis waktu) vs
/// **Makan** (self-order F&B di tempat). Dua model bisnis, dua feed, kategori
/// masing-masing. Lihat docs/kategori-bisnis-taxonomy.md.
class DiscoverScreen extends StatefulWidget {
  const DiscoverScreen({super.key});
  @override
  State<DiscoverScreen> createState() => _DiscoverScreenState();
}

class _DiscoverScreenState extends State<DiscoverScreen> {
  int _segment = 0; // 0 = Booking, 1 = Makan

  // --- Booking segment ---
  Set<String> _favIds = {};
  Map<String, ({double average, int count})> _ratings = {};
  bool _metaLoaded = false;
  String _bookCategory = ''; // '' = semua
  String _bookQuery = '';

  // --- Makan segment ---
  bool _makanLoaded = false;
  bool _makanLoading = false;
  String? _makanError;
  List<DineInTenant> _makanTenants = const [];
  String _makanCategory = '';
  String _makanQuery = '';

  // Posisi device (best-effort) — dipakai urut-terdekat di kedua segmen.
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

  /// Ambil posisi sekali; segmen Booking diurut ulang saat tersedia.
  Future<void> _ensurePosition() async {
    if (_pos != null) return;
    final p = await _myPosition();
    if (!mounted || p == null) return;
    setState(() => _pos = p);
  }

  /// Jarak Haversine (km) dari device ke tenant; null bila salah satu tak ada.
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

  // ---------- Booking meta (favorit + rating) ----------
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

  // ---------- Makan feed ----------
  /// Lokasi best-effort untuk urut "terdekat"; gagal diam-diam → tanpa jarak.
  Future<Position?> _myPosition() async {
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        return null;
      }
      if (!await Geolocator.isLocationServiceEnabled()) return null;
      final last = await Geolocator.getLastKnownPosition();
      if (last != null) return last;
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium, timeLimit: Duration(seconds: 10)),
      );
    } catch (_) {
      return null;
    }
  }

  Future<void> _loadMakan({bool force = false}) async {
    if (_makanLoading) return;
    if (_makanLoaded && !force) return;
    setState(() {
      _makanLoading = true;
      _makanError = null;
    });
    try {
      final repo = context.read<DineInRepository>();
      await _ensurePosition();
      final pos = _pos;
      final list = await repo.discover(lat: pos?.latitude, lng: pos?.longitude);
      if (!mounted) return;
      setState(() {
        _makanTenants = list;
        _makanLoaded = true;
        _makanLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _makanError = '$e'.replaceFirst('Exception: ', '');
        _makanLoading = false;
      });
    }
  }

  void _selectSegment(int i) {
    if (_segment == i) return;
    setState(() => _segment = i);
    if (i == 1) _loadMakan();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      body: SafeArea(
        child: Column(
          children: [
            _header(),
            _segmentBar(),
            Expanded(child: _segment == 0 ? _bookingSegment() : _makanSegment()),
          ],
        ),
      ),
    );
  }

  Widget _header() {
    final booking = _segment == 0;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Jelajahi', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: BK.ink)),
          const SizedBox(height: 2),
          Text(
            booking ? 'Tempat & layanan siap kamu booking' : 'Makan di tempat — pesan langsung dari meja',
            style: const TextStyle(fontSize: 13, color: BK.ink3),
          ),
        ],
      ),
    );
  }

  Widget _segmentBar() {
    Widget seg(int i, IconData icon, String label, Color on) {
      final active = _segment == i;
      return Expanded(
        child: GestureDetector(
          onTap: () => _selectSegment(i),
          behavior: HitTestBehavior.opaque,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 160),
            padding: const EdgeInsets.symmetric(vertical: 9),
            decoration: BoxDecoration(
              color: active ? on : Colors.transparent,
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(icon, size: 15, color: active ? Colors.white : BK.ink2),
                const SizedBox(width: 6),
                Text(label,
                    style: TextStyle(
                        fontSize: 13, fontWeight: FontWeight.w800, color: active ? Colors.white : BK.ink2)),
              ],
            ),
          ),
        ),
      );
    }

    return Container(
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(13),
        border: Border.all(color: BK.line),
      ),
      child: Row(
        children: [
          seg(0, Icons.event_available_rounded, 'Booking', _bookAccent),
          seg(1, Icons.restaurant_rounded, 'Makan', _makanAccent),
        ],
      ),
    );
  }

  Widget _searchField({required String hint, required Color accent, required ValueChanged<String> onChanged}) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      child: TextField(
        onChanged: onChanged,
        decoration: InputDecoration(
          hintText: hint,
          prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
          isDense: true,
          filled: true,
          fillColor: BK.card,
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: BK.line)),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: BK.line)),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: accent)),
        ),
      ),
    );
  }

  Widget _chipBar(List<String> categories, String selected, Color accent, ValueChanged<String> onSelect) {
    if (categories.isEmpty) return const SizedBox.shrink();
    Widget chip(String label, String value, bool active) => Padding(
          padding: const EdgeInsets.only(right: 8),
          child: ChoiceChip(
            label: Text(label),
            selected: active,
            onSelected: (_) => onSelect(value),
            labelStyle: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: active ? Colors.white : BK.ink2),
            selectedColor: accent,
            backgroundColor: BK.card,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: const BorderSide(color: BK.line)),
          ),
        );
    return SizedBox(
      height: 42,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        children: [
          chip('Semua', '', selected.isEmpty),
          for (final cat in categories) chip(cat, cat, selected == cat),
        ],
      ),
    );
  }

  // ================= BOOKING SEGMENT =================
  Widget _bookingSegment() {
    final c = context.watch<DiscoveryController>();
    return Column(
      children: [
        _searchField(
          hint: 'Cari tempat / kategori…',
          accent: _bookAccent,
          onChanged: (v) => setState(() => _bookQuery = v.trim().toLowerCase()),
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
                style: FilledButton.styleFrom(backgroundColor: _bookAccent),
                onPressed: c.load,
                child: const Text('Coba lagi'),
              ),
            ),
            data: (_) {
              final all = c.state.data ?? const [];
              _loadMeta(all);
              final filtered = _bookQuery.isEmpty
                  ? all
                  : all.where((t) {
                      if (t.name.toLowerCase().contains(_bookQuery)) return true;
                      if (t.businessCategory.toLowerCase().contains(_bookQuery)) return true;
                      return t.tags.any((tag) => tag.toLowerCase().contains(_bookQuery));
                    }).toList();
              final categories = _distinct(filtered.map((t) => t.businessCategory));
              var list = _bookCategory.isEmpty ? filtered : filtered.where((t) => t.businessCategory == _bookCategory).toList();
              // Urut terdekat bila posisi device tersedia (tenant tanpa koordinat
              // ditaruh paling akhir). Tanpa posisi → urutan server (prioritas).
              if (_pos != null) {
                list = [...list]..sort((a, b) {
                    final da = _distanceKm(a.latitude, a.longitude) ?? double.infinity;
                    final db = _distanceKm(b.latitude, b.longitude) ?? double.infinity;
                    return da.compareTo(db);
                  });
              }
              return Column(
                children: [
                  _chipBar(categories, _bookCategory, _bookAccent, (v) => setState(() => _bookCategory = v)),
                  Expanded(
                    child: list.isEmpty
                        ? const StateView(mascot: MascotPose.noResult, icon: Icons.search_off, color: BK.ink3, title: 'Tidak ketemu', hint: 'Coba kata kunci / kategori lain.')
                        : RefreshIndicator(
                            color: _bookAccent,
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
    );
  }

  // ================= MAKAN SEGMENT =================
  Widget _makanSegment() {
    if (_makanLoading && !_makanLoaded) return const LoadingList();
    if (_makanError != null && !_makanLoaded) {
      return StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat',
        hint: _makanError!,
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: _makanAccent),
          onPressed: () => _loadMakan(force: true),
          child: const Text('Coba lagi'),
        ),
      );
    }
    final q = _makanQuery;
    final filtered = q.isEmpty
        ? _makanTenants
        : _makanTenants.where((t) {
            if (t.name.toLowerCase().contains(q)) return true;
            return t.categoryLabel.toLowerCase().contains(q);
          }).toList();
    final categories = _distinct(filtered.map((t) => t.categoryLabel));
    final list = _makanCategory.isEmpty ? filtered : filtered.where((t) => t.categoryLabel == _makanCategory).toList();
    return Column(
      children: [
        _searchField(
          hint: 'Cari tempat makan / menu…',
          accent: _makanAccent,
          onChanged: (v) => setState(() => _makanQuery = v.trim().toLowerCase()),
        ),
        _chipBar(categories, _makanCategory, _makanAccent, (v) => setState(() => _makanCategory = v)),
        Expanded(
          child: list.isEmpty
              ? StateView(
                  mascot: MascotPose.empty,
                  icon: Icons.restaurant_menu_outlined,
                  color: BK.ink3,
                  title: 'Belum ada tempat makan',
                  hint: _makanTenants.isEmpty ? 'Belum ada tempat makan yang tayang di sekitarmu.' : 'Coba kata kunci / kategori lain.',
                )
              : RefreshIndicator(
                  color: _makanAccent,
                  onRefresh: () => _loadMakan(force: true),
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 6, 16, kFloatingNavReserve),
                    physics: const AlwaysScrollableScrollPhysics(),
                    itemCount: list.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 10),
                    itemBuilder: (_, i) => _MakanCard(list[i]),
                  ),
                ),
        ),
      ],
    );
  }

  List<String> _distinct(Iterable<String> raw) {
    final set = <String>{};
    for (final v in raw) {
      final s = v.trim();
      if (s.isNotEmpty) set.add(s);
    }
    final list = set.toList()..sort();
    return list;
  }
}

// ================= BOOKING CARD =================
class _TenantCard extends StatelessWidget {
  final TenantDirectoryItem t;
  final bool isFavorite;
  final ({double average, int count})? rating;
  final double? distanceKm;
  final VoidCallback onToggleFav;
  const _TenantCard(this.t, {required this.isFavorite, required this.rating, this.distanceKm, required this.onToggleFav});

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
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: _bookAccent)),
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
                    Text('mulai Rp${rupiah(t.startingPrice)}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: _bookAccent)),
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

// ================= MAKAN CARD =================
class _MakanCard extends StatelessWidget {
  final DineInTenant t;
  const _MakanCard(this.t);

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => DineInMenuScreen.forTenant(tenantId: t.id, tenantName: t.name)),
      ),
      child: Container(
        decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(14), border: Border.all(color: BK.line)),
        padding: const EdgeInsets.all(12),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: t.logoUrl.isNotEmpty
                  ? Image.network(cdnImage(t.logoUrl, width: 120), width: 56, height: 56, fit: BoxFit.cover, errorBuilder: (_, _, _) => _logoFallback())
                  : _logoFallback(),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(t.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: BK.ink)),
                  const SizedBox(height: 3),
                  Row(
                    children: [
                      if (t.distanceKm >= 0) ...[
                        Text('${t.distanceKm.toStringAsFixed(1)} km',
                            style: const TextStyle(fontSize: 11.5, color: _makanAccent, fontWeight: FontWeight.w800)),
                        if (t.categoryLabel.isNotEmpty) _dot(),
                      ],
                      if (t.categoryLabel.isNotEmpty)
                        Flexible(
                          child: Text(t.categoryLabel, maxLines: 1, overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
                        ),
                    ],
                  ),
                  if (t.address.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(t.address, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: BK.ink3)),
                  ],
                ],
              ),
            ),
            const Icon(Icons.chevron_right, color: BK.ink3),
          ],
        ),
      ),
    );
  }

  Widget _dot() => Container(
        margin: const EdgeInsets.symmetric(horizontal: 6),
        width: 3,
        height: 3,
        decoration: const BoxDecoration(color: BK.ink3, shape: BoxShape.circle),
      );

  Widget _logoFallback() => Container(
        width: 56,
        height: 56,
        decoration: BoxDecoration(color: _makanSoft, borderRadius: BorderRadius.circular(12)),
        child: const Icon(Icons.storefront, color: _makanAccent),
      );
}
