import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:http/http.dart' as http;

import '../config.dart';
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
/// titik. Peta = Google Maps SDK. Tombol "Lokasi saya" memakai GPS (geolocator),
/// pencarian alamat memakai Places Autocomplete (New), reverse-geocode memakai
/// Geocoding API.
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

  GoogleMapController? _mapController;
  final _searchCtrl = TextEditingController();

  late LatLng _center;
  String _address = '';
  bool _resolving = false; // reverse-geocode sedang jalan
  bool _locating = false; // ambil GPS sedang jalan
  bool _searching = false;
  bool _myLocationEnabled = false;
  MapType _mapType = MapType.normal;
  Timer? _debounce;
  Timer? _geocodeDebounce;
  LatLng? _lastGeocoded; // titik terakhir yang sudah dialamatkan (hemat call)
  List<_Suggestion> _suggestions = [];
  String _sessionToken = _newToken();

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
    _geocodeDebounce?.cancel();
    _searchCtrl.dispose();
    _mapController?.dispose();
    super.dispose();
  }

  /// Rapikan alamat: buang prefix Plus Code (mis. "4327+M6W, ") yang teknis dan
  /// tak berguna bagi pelanggan — sisakan alamat jalan/area yang bisa dibaca.
  static String _cleanAddress(String raw) {
    final s = raw.trim().replaceFirst(RegExp(r'^[A-Z0-9]{4,6}\+[A-Z0-9]{2,3},?\s*'), '');
    return s.trim();
  }

  static String _newToken() {
    final r = Random();
    return List.generate(16, (_) => r.nextInt(16).toRadixString(16)).join();
  }

  /// Jadwalkan reverse-geocode setelah peta diam — HEMAT BIAYA:
  /// (1) debounce 700ms agar geseran beruntun jadi satu panggilan,
  /// (2) lewati bila titik bergerak < 20 m dari titik terakhir yang dialamatkan.
  void _scheduleGeocode() {
    _geocodeDebounce?.cancel();
    _geocodeDebounce = Timer(const Duration(milliseconds: 700), () {
      final last = _lastGeocoded;
      if (last != null) {
        final meters = Geolocator.distanceBetween(
            last.latitude, last.longitude, _center.latitude, _center.longitude);
        if (meters < 20) return; // geseran kecil → tak perlu panggil Geocoding
      }
      _resolveAddress(_center);
    });
  }

  // ── Reverse geocode: koordinat → alamat (Geocoding API) ─────────────────────
  Future<void> _resolveAddress(LatLng p) async {
    if (!AppConfig.mapsEnabled) return;
    _lastGeocoded = p; // tandai lebih dulu agar idle beruntun tak menembak ulang
    setState(() => _resolving = true);
    try {
      final uri = Uri.https('maps.googleapis.com', '/maps/api/geocode/json', {
        'latlng': '${p.latitude},${p.longitude}',
        'language': 'id',
        'region': 'id',
        'key': AppConfig.mapsApiKey,
      });
      final res = await http.get(uri);
      if (res.statusCode == 200) {
        final body = jsonDecode(res.body) as Map<String, dynamic>;
        final results = (body['results'] as List?) ?? const [];
        if (results.isNotEmpty) {
          final name = _cleanAddress('${(results.first as Map)['formatted_address'] ?? ''}');
          if (mounted && name.isNotEmpty) setState(() => _address = name);
        }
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
      if (mounted) setState(() => _myLocationEnabled = true);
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
        await _moveCamera(lp, 17);
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 12)),
      );
      final p = LatLng(pos.latitude, pos.longitude);
      if (!mounted) return;
      setState(() => _center = p);
      await _moveCamera(p, 17);
      _resolveAddress(p);
    } catch (_) {
      if (!silent && mounted) BkToast.error(context, 'Gagal ambil lokasi', subtitle: 'Coba lagi atau geser peta manual.');
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<void> _moveCamera(LatLng p, double zoom) async {
    await _mapController?.animateCamera(CameraUpdate.newLatLngZoom(p, zoom));
  }

  // ── Pencarian alamat → daftar saran (Places Autocomplete New) ───────────────
  void _onSearchChanged(String q) {
    _debounce?.cancel();
    final query = q.trim();
    if (query.length < 3) {
      setState(() => _suggestions = []);
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 400), () => _search(query));
  }

  Future<void> _search(String query) async {
    if (!AppConfig.mapsEnabled) return;
    setState(() => _searching = true);
    try {
      final uri = Uri.https('places.googleapis.com', '/v1/places:autocomplete');
      final res = await http.post(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': AppConfig.mapsApiKey,
        },
        body: jsonEncode({
          'input': query,
          'includedRegionCodes': ['id'],
          'languageCode': 'id',
          'sessionToken': _sessionToken,
        }),
      );
      if (res.statusCode == 200) {
        final body = jsonDecode(res.body) as Map<String, dynamic>;
        final list = (body['suggestions'] as List?) ?? const [];
        final items = <_Suggestion>[];
        for (final s in list.whereType<Map>()) {
          final pred = s['placePrediction'] as Map?;
          if (pred == null) continue;
          final placeId = '${pred['placeId'] ?? ''}';
          final full = ((pred['text'] as Map?)?['text'] ?? '').toString();
          final sf = pred['structuredFormat'] as Map?;
          final main = ((sf?['mainText'] as Map?)?['text'] ?? '').toString();
          final secondary = ((sf?['secondaryText'] as Map?)?['text'] ?? '').toString();
          if (placeId.isEmpty) continue;
          items.add(_Suggestion(
            placeId: placeId,
            primary: main.isNotEmpty ? main : full,
            secondary: secondary,
          ));
        }
        if (mounted) setState(() => _suggestions = items);
      }
    } catch (_) {
      // Diabaikan.
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  // Ambil koordinat + alamat lengkap dari placeId (Place Details New).
  Future<void> _pickSuggestion(_Suggestion s) async {
    FocusScope.of(context).unfocus();
    setState(() {
      _suggestions = [];
      _searchCtrl.text = '';
      _searching = true;
    });
    try {
      final uri = Uri.https('places.googleapis.com', '/v1/places/${s.placeId}');
      final res = await http.get(uri, headers: {
        'X-Goog-Api-Key': AppConfig.mapsApiKey,
        'X-Goog-FieldMask': 'location,formattedAddress',
      });
      if (res.statusCode == 200) {
        final body = jsonDecode(res.body) as Map<String, dynamic>;
        final loc = body['location'] as Map?;
        final lat = (loc?['latitude'] as num?)?.toDouble();
        final lng = (loc?['longitude'] as num?)?.toDouble();
        final addr = _cleanAddress('${body['formattedAddress'] ?? s.label}');
        if (lat != null && lng != null && mounted) {
          final p = LatLng(lat, lng);
          _lastGeocoded = p; // sudah punya formattedAddress → jangan geocode ulang
          setState(() {
            _center = p;
            _address = addr;
          });
          await _moveCamera(p, 17);
        }
      }
    } catch (_) {
      // Diabaikan.
    } finally {
      // Sesi autocomplete selesai → token baru untuk pencarian berikutnya.
      _sessionToken = _newToken();
      if (mounted) setState(() => _searching = false);
    }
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
        // Peta Google — memenuhi layar.
        Positioned.fill(
          child: GoogleMap(
            initialCameraPosition: CameraPosition(
              target: _center,
              zoom: (widget.initialLat != null) ? 17 : 13,
            ),
            onMapCreated: (c) => _mapController = c,
            mapType: _mapType,
            myLocationEnabled: _myLocationEnabled,
            myLocationButtonEnabled: false,
            zoomControlsEnabled: false,
            mapToolbarEnabled: false,
            // Pin tetap di tengah → titik = target kamera saat bergerak.
            onCameraMove: (pos) => _center = pos.target,
            onCameraIdle: _scheduleGeocode,
          ),
        ),
        // Titik-dasar presisi di tengah persis (titik = ini).
        const IgnorePointer(
          child: Center(
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: BK.accent,
                shape: BoxShape.circle,
                border: Border.fromBorderSide(BorderSide(color: Colors.white, width: 2)),
                boxShadow: [BoxShadow(color: Color(0x33000000), blurRadius: 3, offset: Offset(0, 1))],
              ),
              child: SizedBox(width: 12, height: 12),
            ),
          ),
        ),
        // Pin melayang tepat di atas titik-dasar (ujung menunjuk ke titik).
        IgnorePointer(
          child: Center(
            child: Transform.translate(
              offset: const Offset(0, -29),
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
        // Kontrol mengambang — di atas panel bawah supaya tak tertutup.
        Positioned(
          right: 16,
          bottom: 210,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            // Ganti jenis peta: normal ⇄ satelit (hybrid = satelit + label).
            FloatingActionButton.small(
              heroTag: 'layer',
              backgroundColor: BK.card,
              foregroundColor: BK.accent,
              elevation: 3,
              onPressed: () => setState(() {
                _mapType = _mapType == MapType.normal ? MapType.hybrid : MapType.normal;
              }),
              child: Icon(_mapType == MapType.normal ? Icons.layers_rounded : Icons.map_rounded),
            ),
            const SizedBox(height: 10),
            FloatingActionButton.small(
              heroTag: 'myloc',
              backgroundColor: BK.card,
              foregroundColor: BK.accent,
              elevation: 3,
              onPressed: _locating ? null : () => _useMyLocation(),
              child: _locating
                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.my_location_rounded),
            ),
          ]),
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
          constraints: const BoxConstraints(maxHeight: 260),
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
                title: Text(s.primary, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: BK.ink)),
                subtitle: s.secondary.isEmpty
                    ? null
                    : Text(s.secondary, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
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
  final String placeId;
  final String primary;
  final String secondary;
  const _Suggestion({required this.placeId, required this.primary, this.secondary = ''});
  String get label => secondary.isEmpty ? primary : '$primary, $secondary';
}
