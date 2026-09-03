import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:provider/provider.dart';
import '../../theme.dart';
import '../../utils/cdn_image.dart';
import '../../ui/responsive.dart';
import '../../ui/mascot.dart';
import '../../repositories/dinein_repository.dart';
import 'dinein_menu_screen.dart';

/// Warna kode model Makan (F&B self-order) — oranye hangat, beda dari biru
/// Booking. Kini di theme (BK.makan) agar konsisten di seluruh sub-flow Makan.
/// Lihat docs/kategori-bisnis-taxonomy.md.
const _makanAccent = BK.makan;
const _makanSoft = BK.makanSoft;

/// Tab **Makan** — jelajah tenant kasir/F&B yang tayang "Makan di tempat"
/// (self-order dine-in). Diurut terdekat via feed server. Tap tenant → menu.
class MakanScreen extends StatefulWidget {
  const MakanScreen({super.key});
  @override
  State<MakanScreen> createState() => _MakanScreenState();
}

class _MakanScreenState extends State<MakanScreen> {
  bool _loaded = false;
  bool _loading = false;
  String? _error;
  List<DineInTenant> _tenants = const [];
  String _category = '';
  String _query = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<Position?> _myPosition() async {
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        // Pra-konteks: jelaskan kenapa butuh lokasi sebelum minta izin sistem,
        // supaya customer paham & lebih jarang menolak.
        if (mounted) {
          final ok = await showDialog<bool>(
            context: context,
            builder: (ctx) => AlertDialog(
              icon: const Icon(Icons.near_me_rounded, color: _makanAccent),
              title: const Text('Tampilkan tempat makan terdekat?'),
              content: const Text(
                  'Kami memakai lokasimu hanya untuk mengurutkan tempat makan dari yang paling dekat. Kamu tetap bisa menjelajah tanpa lokasi.'),
              actions: [
                TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Nanti saja')),
                FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: _makanAccent),
                  onPressed: () => Navigator.pop(ctx, true),
                  child: const Text('Izinkan'),
                ),
              ],
            ),
          );
          if (ok != true) return null;
        }
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) return null;
      if (!await Geolocator.isLocationServiceEnabled()) return null;
      return await Geolocator.getLastKnownPosition() ??
          await Geolocator.getCurrentPosition(
            locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium, timeLimit: Duration(seconds: 10)),
          );
    } catch (_) {
      return null;
    }
  }

  Future<void> _load({bool force = false}) async {
    if (_loading) return;
    if (_loaded && !force) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = context.read<DineInRepository>();
      final pos = await _myPosition();
      final list = await repo.discover(lat: pos?.latitude, lng: pos?.longitude);
      if (!mounted) return;
      setState(() {
        _tenants = list;
        _loaded = true;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e'.replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  List<String> _distinctCategories(Iterable<String> raw) {
    final set = <String>{};
    for (final v in raw) {
      final s = v.trim();
      if (s.isNotEmpty) set.add(s);
    }
    final list = set.toList()..sort();
    return list;
  }

  @override
  Widget build(BuildContext context) {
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
                  Text('Makan', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: BK.ink)),
                  SizedBox(height: 2),
                  Text('Pesan langsung dari meja — tempat makan terdekat', style: TextStyle(fontSize: 13, color: BK.ink3)),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
              child: TextField(
                onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
                decoration: InputDecoration(
                  hintText: 'Cari tempat makan / menu…',
                  prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
                  isDense: true,
                  filled: true,
                  fillColor: BK.card,
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: BK.line)),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: BK.line)),
                  focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: _makanAccent)),
                ),
              ),
            ),
            Expanded(child: _body()),
          ],
        ),
      ),
    );
  }

  Widget _body() {
    if (_loading && !_loaded) return const LoadingList();
    if (_error != null && !_loaded) {
      return StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat',
        hint: _error!,
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: _makanAccent),
          onPressed: () => _load(force: true),
          child: const Text('Coba lagi'),
        ),
      );
    }
    final q = _query;
    final filtered = q.isEmpty
        ? _tenants
        : _tenants.where((t) => t.name.toLowerCase().contains(q) || t.categoryLabel.toLowerCase().contains(q)).toList();
    final categories = _distinctCategories(filtered.map((t) => t.categoryLabel));
    final list = _category.isEmpty ? filtered : filtered.where((t) => t.categoryLabel == _category).toList();
    return Column(
      children: [
        if (categories.isNotEmpty) _categoryBar(categories),
        Expanded(
          child: list.isEmpty
              ? StateView(
                  mascot: MascotPose.empty,
                  icon: Icons.restaurant_menu_outlined,
                  color: BK.ink3,
                  title: 'Belum ada tempat makan',
                  hint: _tenants.isEmpty ? 'Belum ada tempat makan yang tayang di sekitarmu.' : 'Coba kata kunci / kategori lain.',
                )
              : RefreshIndicator(
                  color: _makanAccent,
                  onRefresh: () => _load(force: true),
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

  Widget _categoryBar(List<String> categories) {
    Widget chip(String label, String value, bool active) => Padding(
          padding: const EdgeInsets.only(right: 8),
          child: ChoiceChip(
            label: Text(label),
            selected: active,
            onSelected: (_) => setState(() => _category = value),
            labelStyle: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: active ? Colors.white : BK.ink2),
            selectedColor: _makanAccent,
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
          chip('Semua', '', _category.isEmpty),
          for (final cat in categories) chip(cat, cat, _category == cat),
        ],
      ),
    );
  }
}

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
                  ? Image.network(cdnImage(t.logoUrl, width: 120), width: 56, height: 56, fit: BoxFit.cover,
                      loadingBuilder: (_, child, p) => p == null ? child : _logoFallback(),
                      errorBuilder: (_, _, _) => _logoFallback())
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
