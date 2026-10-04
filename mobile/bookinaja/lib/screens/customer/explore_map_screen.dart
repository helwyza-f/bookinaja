import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../models/discovery.dart';
import '../../theme.dart';
import '../../ui/toast.dart';
import 'tenant_profile_screen.dart';

/// Jelajah peta (dari "Lihat semua"): peta interaktif sebagai latar + marker per
/// tenant, dan sheet tarik-geser berisi kartu tenant (susunan sama seperti feed
/// Jelajah lewat [cardBuilder]). Fase 1: sheet menampilkan semua tenant statis;
/// pan-to-filter menyusul.
class ExploreMapScreen extends StatefulWidget {
  const ExploreMapScreen({
    super.key,
    required this.tenants,
    required this.cardBuilder,
    this.userLat,
    this.userLng,
  });

  final List<TenantDirectoryItem> tenants;
  final Widget Function(TenantDirectoryItem tenant) cardBuilder;
  final double? userLat;
  final double? userLng;

  @override
  State<ExploreMapScreen> createState() => _ExploreMapScreenState();
}

class _ExploreMapScreenState extends State<ExploreMapScreen> {
  static const _fallback = LatLng(-6.175392, 106.827153); // Monas, Jakarta

  GoogleMapController? _controller;
  // Tenant yang berada di area peta yang sedang terlihat (pan-to-filter).
  // null = belum dihitung (peta belum idle) → tampilkan semua pinned dulu.
  List<TenantDirectoryItem>? _visible;

  // Posisi user (titik biru). Diisi dari param pemanggil bila ada, atau diambil
  // mandiri lewat Geolocator → map tak bergantung caller untuk menampilkan posisi.
  LatLng? _userLatLng;
  bool _locating = false;

  @override
  void initState() {
    super.initState();
    if (widget.userLat != null && widget.userLng != null) {
      _userLatLng = LatLng(widget.userLat!, widget.userLng!);
    }
    // Ambil/segarkan lokasi sendiri (silent) agar titik biru muncul walau
    // caller tak mengopernya. Tak memindah kamera (biar fit-to-tenants dulu).
    _ensureUserLocation();
  }

  /// Minta izin + ambil posisi user. [moveCamera] true → geser kamera ke user.
  Future<void> _ensureUserLocation({bool moveCamera = false}) async {
    if (_locating) return;
    _locating = true;
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        if (moveCamera && mounted) BkToast.error(context, 'Izin lokasi ditolak');
        return;
      }
      if (!await Geolocator.isLocationServiceEnabled()) {
        if (moveCamera && mounted) BkToast.error(context, 'Aktifkan layanan lokasi (GPS)');
        return;
      }
      final p = await Geolocator.getLastKnownPosition() ??
          await Geolocator.getCurrentPosition();
      if (!mounted) return;
      setState(() => _userLatLng = LatLng(p.latitude, p.longitude));
      if (moveCamera) {
        await _controller?.animateCamera(CameraUpdate.newLatLngZoom(_userLatLng!, 15));
      }
    } catch (_) {
      if (moveCamera && mounted) BkToast.error(context, 'Gagal mengambil lokasi');
    } finally {
      _locating = false;
    }
  }

  /// Recenter ke posisi user; bila belum ada, minta izin & ambil lalu geser.
  Future<void> _goToMe() async {
    final me = _userLatLng;
    if (me != null) {
      await _controller?.animateCamera(CameraUpdate.newLatLngZoom(me, 15));
    } else {
      await _ensureUserLocation(moveCamera: true);
    }
  }

  List<TenantDirectoryItem> get _pinned => widget.tenants
      .where((t) => t.latitude != null && t.longitude != null)
      .toList();

  /// Hitung ulang tenant di dalam viewport peta saat kamera berhenti bergerak.
  Future<void> _recomputeVisible() async {
    final c = _controller;
    if (c == null) return;
    try {
      final bounds = await c.getVisibleRegion();
      final inView = _pinned
          .where((t) => bounds.contains(LatLng(t.latitude!, t.longitude!)))
          .toList();
      if (mounted) setState(() => _visible = inView);
    } catch (_) {
      // Abaikan — pertahankan daftar terakhir bila getVisibleRegion gagal.
    }
  }

  LatLng get _initialTarget {
    if (_userLatLng != null) return _userLatLng!;
    final first = _pinned.isNotEmpty ? _pinned.first : null;
    if (first != null) return LatLng(first.latitude!, first.longitude!);
    return _fallback;
  }

  /// Bingkai kamera ke SEMUA tenant agar peta langsung menampilkan tempat yang
  /// ada — bukan nyangkut di lokasi awal (mis. GPS emulator jauh dari tenant).
  Future<void> _fitToTenants() async {
    final c = _controller;
    final ts = _pinned;
    if (c == null || ts.isEmpty) return;
    if (ts.length == 1) {
      await c.animateCamera(
        CameraUpdate.newLatLngZoom(LatLng(ts.first.latitude!, ts.first.longitude!), 15),
      );
      return;
    }
    var minLat = ts.first.latitude!, maxLat = ts.first.latitude!;
    var minLng = ts.first.longitude!, maxLng = ts.first.longitude!;
    for (final t in ts) {
      minLat = math.min(minLat, t.latitude!);
      maxLat = math.max(maxLat, t.latitude!);
      minLng = math.min(minLng, t.longitude!);
      maxLng = math.max(maxLng, t.longitude!);
    }
    final bounds = LatLngBounds(
      southwest: LatLng(minLat, minLng),
      northeast: LatLng(maxLat, maxLng),
    );
    try {
      await c.animateCamera(CameraUpdate.newLatLngBounds(bounds, 56));
    } catch (_) {}
  }

  Set<Marker> get _markers => _pinned
      .map((t) => Marker(
            markerId: MarkerId(t.id),
            position: LatLng(t.latitude!, t.longitude!),
            infoWindow: InfoWindow(
              title: t.name,
              snippet: t.businessCategory,
              onTap: () => _openProfile(t),
            ),
          ))
      .toSet();

  void _openProfile(TenantDirectoryItem t) => Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => TenantProfileScreen(slug: t.slug, fallbackName: t.name),
        ),
      );

  @override
  Widget build(BuildContext context) {
    // Sheet mengikuti area peta (Fase 2). Sebelum idle pertama: semua pinned.
    final list = _visible ?? _pinned;
    return Scaffold(
      backgroundColor: BK.bg,
      body: Stack(
        children: [
          GoogleMap(
            initialCameraPosition: CameraPosition(target: _initialTarget, zoom: 12),
            markers: _markers,
            myLocationEnabled: _userLatLng != null,
            myLocationButtonEnabled: false,
            zoomControlsEnabled: false,
            onMapCreated: (c) async {
              _controller = c;
              // Bingkai ke semua tenant dulu (biar tak kosong), lalu hitung visible
              // (onCameraIdle setelah animasi juga akan memicu ini).
              await _fitToTenants();
              _recomputeVisible();
            },
            onCameraIdle: _recomputeVisible,
            // Ruang bawah agar logo/atribusi Google tak ketutup sheet.
            padding: const EdgeInsets.only(bottom: 280),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _circleBtn(Icons.arrow_back_rounded, () => Navigator.of(context).maybePop()),
                  const Spacer(),
                  Column(children: [
                    _circleBtn(Icons.my_location_rounded, _goToMe),
                    const SizedBox(height: 10),
                    _circleBtn(Icons.center_focus_strong_rounded, _fitToTenants),
                  ]),
                ],
              ),
            ),
          ),
          DraggableScrollableSheet(
            initialChildSize: 0.42,
            minChildSize: 0.14,
            maxChildSize: 0.92,
            snap: true,
            snapSizes: const [0.14, 0.42, 0.92],
            builder: (ctx, scrollController) {
              return Container(
                decoration: const BoxDecoration(
                  color: BK.card,
                  borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
                  boxShadow: BK.elev2,
                ),
                child: Column(
                  children: [
                    const SizedBox(height: 8),
                    Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(
                        color: BK.line,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
                      child: Row(
                        children: [
                          Text('${list.length} tempat', style: BKText.h3),
                          const Spacer(),
                          const Icon(Icons.place_rounded, size: 16, color: BK.accent),
                          const SizedBox(width: 4),
                          Text('di peta', style: BKText.captionN.copyWith(color: BK.ink3)),
                        ],
                      ),
                    ),
                    Expanded(
                      child: list.isEmpty
                          ? Center(
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text('Tak ada tempat di area ini.\nGeser peta atau tampilkan semua.',
                                        textAlign: TextAlign.center,
                                        style: BKText.captionN.copyWith(color: BK.ink3)),
                                    const SizedBox(height: 14),
                                    OutlinedButton.icon(
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: BK.accent,
                                        side: const BorderSide(color: BK.accent),
                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                                      ),
                                      onPressed: _fitToTenants,
                                      icon: const Icon(Icons.center_focus_strong_rounded, size: 18),
                                      label: const Text('Tampilkan semua tempat'),
                                    ),
                                  ],
                                ),
                              ),
                            )
                          : ListView.separated(
                              controller: scrollController,
                              padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
                              itemCount: list.length,
                              separatorBuilder: (_, _) => const SizedBox(height: 10),
                              itemBuilder: (_, i) => widget.cardBuilder(list[i]),
                            ),
                    ),
                  ],
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _circleBtn(IconData icon, VoidCallback onTap) => Material(
        color: BK.card,
        shape: const CircleBorder(),
        elevation: 2,
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(9),
            child: Icon(icon, color: BK.ink),
          ),
        ),
      );
}
