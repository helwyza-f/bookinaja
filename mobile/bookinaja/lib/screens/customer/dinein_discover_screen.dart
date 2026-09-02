import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../repositories/dinein_repository.dart';
import '../../utils/cdn_image.dart';
import 'dinein_menu_screen.dart';

/// Feed "Makan di tempat" (Fase 2 Pesan di Meja): tenant yang opt-in dine-in.
/// Tap tenant → menu tanpa scan; meja/bawa-pulang dipilih saat kirim.
class DineInDiscoverScreen extends StatefulWidget {
  const DineInDiscoverScreen({super.key});

  @override
  State<DineInDiscoverScreen> createState() => _DineInDiscoverScreenState();
}

class _DineInDiscoverScreenState extends State<DineInDiscoverScreen> {
  late final DineInRepository _repo = context.read<DineInRepository>();

  bool _loading = true;
  String? _error;
  List<DineInTenant> _tenants = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  /// Ambil lokasi best-effort untuk urut "terdekat". Diam-diam gagal (tanpa
  /// prompt paksa) → feed tetap tampil, hanya tanpa jarak.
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
        locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.medium, timeLimit: Duration(seconds: 10)),
      );
    } catch (_) {
      return null;
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final pos = await _myPosition();
      final list = await _repo.discover(lat: pos?.latitude, lng: pos?.longitude);
      if (!mounted) return;
      setState(() {
        _tenants = list;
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

  void _open(DineInTenant t) {
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => DineInMenuScreen.forTenant(tenantId: t.id, tenantName: t.name),
    ));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        foregroundColor: BK.ink,
        elevation: 0,
        title: const Text('Makan di tempat', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
      ),
      body: _buildBody(),
    );
  }

  Widget _buildBody() {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.error_outline, color: BK.crit, size: 44),
              const SizedBox(height: 12),
              Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: BK.ink2)),
              const SizedBox(height: 16),
              FilledButton(onPressed: _load, child: const Text('Coba lagi')),
            ],
          ),
        ),
      );
    }
    if (_tenants.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.restaurant_menu_outlined, size: 48, color: BK.ink3),
              SizedBox(height: 12),
              Text('Belum ada tempat makan di sekitar.',
                  textAlign: TextAlign.center, style: TextStyle(color: BK.ink2, fontWeight: FontWeight.w700)),
            ],
          ),
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
        itemCount: _tenants.length,
        separatorBuilder: (context, index) => const SizedBox(height: 10),
        itemBuilder: (context, i) => _tenantTile(_tenants[i]),
      ),
    );
  }

  Widget _tenantTile(DineInTenant t) {
    return InkWell(
      onTap: () => _open(t),
      borderRadius: BorderRadius.circular(14),
      child: Container(
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: BK.line),
        ),
        padding: const EdgeInsets.all(12),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: t.logoUrl.isNotEmpty
                  ? Image.network(
                      cdnImage(t.logoUrl, width: 120),
                      width: 56,
                      height: 56,
                      fit: BoxFit.cover,
                      errorBuilder: (context, error, stack) => _logoFallback(),
                    )
                  : _logoFallback(),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(t.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: BK.ink)),
                  if (t.address.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text(t.address,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 12, color: BK.ink3)),
                    ),
                  if (t.distanceKm >= 0)
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: Text('${t.distanceKm.toStringAsFixed(1)} km',
                          style: const TextStyle(fontSize: 11.5, color: BK.accent, fontWeight: FontWeight.w700)),
                    ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right, color: BK.ink3),
          ],
        ),
      ),
    );
  }

  Widget _logoFallback() => Container(
        width: 56,
        height: 56,
        decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(12)),
        child: const Icon(Icons.storefront, color: BK.accent),
      );
}
