import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';

import '../theme.dart';
import '../ui/toast.dart';

/// Hasil pemilihan lokasi dari [LocationPickerScreen].
class PickedLocation {
  final double latitude;
  final double longitude;
  final String address;
  const PickedLocation({required this.latitude, required this.longitude, required this.address});
}

/// Map picker ala Gojek: pin tetap di tengah layar, geser peta untuk memindah
/// titik. Sumber peta OpenStreetMap (flutter_map). Tombol "Lokasi saya" memakai
/// GPS (geolocator), pencarian & reverse-geocode alamat memakai Nominatim.
///
/// Mengembalikan [PickedLocation] via Navigator.pop bila owner menekan "Pakai
/// lokasi ini".
class LocationPickerScreen extends StatefulWidget {
  /// Titik awal (bila sudah pernah dipilih). Null → default ke pusat Jakarta.
  final double? initialLat;
  final double? initialLng;
  final String? initialAddress;
  const LocationPickerScreen({super.key, this.initialLat, this.initialLng, this.initialAddress});

  @override
  State<LocationPickerScreen> createState() => _LocationPickerScreenState();
}

class _LocationPickerScreenState extends State<LocationPickerScreen> {
  // Pusat kota Jakarta (Monas) sebagai fallback bila belum ada titik & GPS gagal.
  static const _fallback = LatLng(-6.175392, 106.827153);

  final _mapController = MapController();
  final _searchCtrl = TextEditingController();

  late LatLng _center;
  String _address = '';
  bool _resolving = false; // reverse-geocode sedang jalan
  bool _locating = false; // ambil GPS sedang jalan
  bool _searching = false;
  Timer? _debounce;
  List<_Suggestion> _suggestions = [];

  @override
  void initState() {
    super.initState();
    _center = (widget.initialLat != null && widget.initialLng != null)
        ? LatLng(widget.initialLat!, widget.initialLng!)
        : _fallback;
    _address = widget.initialAddress?.trim() ?? '';
    // Bila belum ada titik awal, coba langsung dari GPS (best-effort).
    if (widget.initialLat == null || widget.initialLng == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _useMyLocation(silent: true));
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtrl.dispose();
    _mapController.dispose();
    super.dispose();
  }

  // ── Reverse geocode: koordinat → alamat (Nominatim) ─────────────────────────
  Future<void> _resolveAddress(LatLng p) async {
    setState(() => _resolving = true);
    try {
      final uri = Uri.https('nominatim.openstreetmap.org', '/reverse', {
        'format': 'jsonv2',
        'lat': '${p.latitude}',
        'lon': '${p.longitude}',
        'accept-language': 'id',
      });
      final res = await http.get(uri, headers: const {'User-Agent': 'Bookinaja/1.0 (admin app)'});
      if (res.statusCode == 200) {
        final body = jsonDecode(res.body) as Map<String, dynamic>;
        final name = '${body['display_name'] ?? ''}'.trim();
        if (mounted && name.isNotEmpty) setState(() => _address = name);
      }
    } catch (_) {
      // Diabaikan — owner tetap bisa mengetik alamat manual di layar sebelumnya.
    } finally {
      if (mounted) setState(() => _resolving = false);
    }
  }

  // ── GPS: pindah ke lokasi saya sekarang ─────────────────────────────────────
  Future<void> _useMyLocation({bool silent = false}) async {
    setState(() => _locating = true);
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        if (!silent && mounted) {
          BkToast.error(context, 'Izin lokasi ditolak', subtitle: 'Aktifkan izin lokasi atau pilih titik manual di peta.');
        }
        return;
      }
      final serviceOn = await Geolocator.isLocationServiceEnabled();
      if (!serviceOn) {
        if (!silent && mounted) BkToast.error(context, 'GPS mati', subtitle: 'Nyalakan lokasi perangkat lalu coba lagi.');
        return;
      }
      // Fix cepat: pindah ke posisi terakhir yang diketahui dulu (instan) supaya
      // pin langsung dekat lokasi, lalu perhalus dengan posisi terkini.
      final last = await Geolocator.getLastKnownPosition();
      if (last != null && mounted) {
        final lp = LatLng(last.latitude, last.longitude);
        setState(() => _center = lp);
        _mapController.move(lp, 17);
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 12)),
      );
      final p = LatLng(pos.latitude, pos.longitude);
      if (!mounted) return;
      setState(() => _center = p);
      _mapController.move(p, 17);
      _resolveAddress(p);
    } catch (_) {
      if (!silent && mounted) BkToast.error(context, 'Gagal ambil lokasi', subtitle: 'Coba lagi atau geser peta manual.');
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  // ── Pencarian alamat → daftar saran (Nominatim) ─────────────────────────────
  void _onSearchChanged(String q) {
    _debounce?.cancel();
    final query = q.trim();
    if (query.length < 3) {
      setState(() => _suggestions = []);
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 500), () => _search(query));
  }

  Future<void> _search(String query) async {
    setState(() => _searching = true);
    try {
      final uri = Uri.https('nominatim.openstreetmap.org', '/search', {
        'format': 'jsonv2',
        'q': query,
        'countrycodes': 'id',
        'accept-language': 'id',
        'limit': '6',
      });
      final res = await http.get(uri, headers: const {'User-Agent': 'Bookinaja/1.0 (admin app)'});
      if (res.statusCode == 200) {
        final list = jsonDecode(res.body) as List;
        final items = list.whereType<Map>().map((e) {
          return _Suggestion(
            label: '${e['display_name'] ?? ''}',
            lat: double.tryParse('${e['lat']}') ?? 0,
            lng: double.tryParse('${e['lon']}') ?? 0,
          );
        }).where((s) => s.lat != 0 && s.lng != 0).toList();
        if (mounted) setState(() => _suggestions = items);
      }
    } catch (_) {
      // Diabaikan.
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  void _pickSuggestion(_Suggestion s) {
    FocusScope.of(context).unfocus();
    final p = LatLng(s.lat, s.lng);
    setState(() {
      _center = p;
      _address = s.label;
      _suggestions = [];
      _searchCtrl.text = '';
    });
    _mapController.move(p, 17);
  }

  void _confirm() {
    Navigator.of(context).pop(PickedLocation(
      latitude: _center.latitude,
      longitude: _center.longitude,
      address: _address.trim(),
    ));
  }

  @override
  Widget build(BuildContext context) {
    // Fullscreen: peta mengisi seluruh layar (termasuk di belakang status bar);
    // kontrol mengambang di atasnya.
    return Scaffold(
      backgroundColor: BK.bg,
      body: Stack(children: [
        // Peta OSM — memenuhi layar.
        Positioned.fill(
          child: FlutterMap(
            mapController: _mapController,
            options: MapOptions(
              initialCenter: _center,
              initialZoom: (widget.initialLat != null) ? 17 : 13,
              minZoom: 4,
              maxZoom: 19,
              onPositionChanged: (pos, _) {
                // Pin tetap di tengah → titik = center peta saat ini.
                _center = pos.center;
              },
              onMapEvent: (evt) {
                // Saat gestur selesai, reverse-geocode titik tengah baru.
                if (evt is MapEventMoveEnd || evt is MapEventFlingAnimationEnd) {
                  _resolveAddress(_center);
                }
              },
            ),
            children: [
              TileLayer(
                urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                userAgentPackageName: 'com.bookinaja.app',
                maxZoom: 19,
              ),
              const _OsmAttribution(),
            ],
          ),
        ),
        // Pin tetap di tengah (offset ke atas separuh tinggi ikon).
        IgnorePointer(
          child: Center(
            child: Transform.translate(
              offset: const Offset(0, -18),
              child: const Icon(Icons.location_on, size: 46, color: BK.accent, shadows: [
                Shadow(color: Color(0x40000000), blurRadius: 6, offset: Offset(0, 2)),
              ]),
            ),
          ),
        ),
        // Overlay atas: tombol tutup (X) + kolom pencarian mengambang.
        SafeArea(
          bottom: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              _circleButton(icon: Icons.close_rounded, onTap: () => Navigator.of(context).maybePop()),
              const SizedBox(width: 10),
              Expanded(child: _searchBox()),
            ]),
          ),
        ),
        // Tombol "Lokasi saya" — di atas panel bawah.
        Positioned(
          right: 16,
          bottom: 172,
          child: FloatingActionButton.small(
            heroTag: 'myloc',
            backgroundColor: BK.card,
            foregroundColor: BK.accent,
            elevation: 3,
            onPressed: _locating ? null : () => _useMyLocation(),
            child: _locating
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.my_location_rounded),
          ),
        ),
        // Panel bawah: alamat terpilih + konfirmasi.
        Positioned(left: 0, right: 0, bottom: 0, child: _bottomPanel()),
      ]),
    );
  }

  /// Tombol bulat mengambang (untuk aksi tutup) dengan bayangan lembut.
  Widget _circleButton({required IconData icon, required VoidCallback onTap}) {
    return Material(
      color: BK.card,
      shape: const CircleBorder(),
      elevation: 3,
      shadowColor: const Color(0x33000000),
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: onTap,
        child: SizedBox(
          width: 48,
          height: 48,
          child: Icon(icon, size: 22, color: BK.ink),
        ),
      ),
    );
  }

  Widget _searchBox() {
    return Column(children: [
      Container(
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(12),
          boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .08), blurRadius: 10, offset: const Offset(0, 3))],
        ),
        child: TextField(
          controller: _searchCtrl,
          onChanged: _onSearchChanged,
          textInputAction: TextInputAction.search,
          style: const TextStyle(fontSize: 14, color: BK.ink),
          decoration: InputDecoration(
            hintText: 'Cari alamat / tempat…',
            hintStyle: const TextStyle(color: BK.ink3, fontSize: 14),
            prefixIcon: const Icon(Icons.search_rounded, size: 20, color: BK.ink3),
            suffixIcon: _searching
                ? const Padding(padding: EdgeInsets.all(12), child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)))
                : null,
            border: InputBorder.none,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
          ),
        ),
      ),
      if (_suggestions.isNotEmpty)
        Container(
          margin: const EdgeInsets.only(top: 6),
          constraints: const BoxConstraints(maxHeight: 240),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(12),
            boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .08), blurRadius: 10, offset: const Offset(0, 3))],
          ),
          child: ListView.separated(
            shrinkWrap: true,
            padding: const EdgeInsets.symmetric(vertical: 4),
            itemCount: _suggestions.length,
            separatorBuilder: (_, _) => const Divider(height: 1, color: BK.line),
            itemBuilder: (_, i) {
              final s = _suggestions[i];
              return ListTile(
                dense: true,
                leading: const Icon(Icons.place_outlined, size: 18, color: BK.ink3),
                title: Text(s.label, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, color: BK.ink)),
                onTap: () => _pickSuggestion(s),
              );
            },
          ),
        ),
    ]);
  }

  Widget _bottomPanel() {
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
        boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .12), blurRadius: 16, offset: const Offset(0, -4))],
      ),
      child: SafeArea(
        top: false,
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('TITIK LOKASI', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, letterSpacing: 1, color: BK.ink3)),
          const SizedBox(height: 6),
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.location_on_rounded, size: 18, color: BK.accent),
            const SizedBox(width: 8),
            Expanded(
              child: _resolving
                  ? const Text('Mencari alamat…', style: TextStyle(fontSize: 13, color: BK.ink3))
                  : Text(
                      _address.isEmpty ? 'Geser peta untuk memilih titik' : _address,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 13, height: 1.35, color: _address.isEmpty ? BK.ink3 : BK.ink),
                    ),
            ),
          ]),
          const SizedBox(height: 6),
          Text('${_center.latitude.toStringAsFixed(6)}, ${_center.longitude.toStringAsFixed(6)}',
              style: const TextStyle(fontSize: 11, color: BK.ink3)),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: BK.accent,
                padding: const EdgeInsets.symmetric(vertical: 15),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
              ),
              onPressed: _resolving ? null : _confirm,
              child: const Text('Pakai lokasi ini', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
            ),
          ),
        ]),
      ),
    );
  }
}

class _Suggestion {
  final String label;
  final double lat;
  final double lng;
  const _Suggestion({required this.label, required this.lat, required this.lng});
}

/// Atribusi wajib OpenStreetMap (syarat pemakaian tile).
class _OsmAttribution extends StatelessWidget {
  const _OsmAttribution();
  @override
  Widget build(BuildContext context) {
    return const Align(
      alignment: Alignment.bottomLeft,
      child: Padding(
        padding: EdgeInsets.only(left: 4, bottom: 4),
        child: DecoratedBox(
          decoration: BoxDecoration(color: Color(0xCCFFFFFF)),
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 5, vertical: 2),
            child: Text('© OpenStreetMap', style: TextStyle(fontSize: 9, color: Color(0xFF444444))),
          ),
        ),
      ),
    );
  }
}
