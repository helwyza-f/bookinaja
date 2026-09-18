import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../models/discovery.dart';
import '../../theme.dart';
import '../../ui/bk_image.dart';
import 'tenant_profile_screen.dart';

/// Peta bisnis terdaftar (fitur sekunder Jelajah). Pin per tenant yang punya
/// koordinat; ketuk pin → kartu ringkas + buka profil. Sengaja bukan fitur
/// utama: saat masih sepi, feed tetap sorotan.
class TenantMapScreen extends StatefulWidget {
  const TenantMapScreen({super.key, required this.tenants, this.userLat, this.userLng});
  final List<TenantDirectoryItem> tenants;
  final double? userLat;
  final double? userLng;

  @override
  State<TenantMapScreen> createState() => _TenantMapScreenState();
}

class _TenantMapScreenState extends State<TenantMapScreen> {
  static const _fallback = LatLng(-6.175392, 106.827153); // Monas, Jakarta
  TenantDirectoryItem? _selected;

  List<TenantDirectoryItem> get _pinned =>
      widget.tenants.where((t) => t.latitude != null && t.longitude != null).toList();

  LatLng get _initialTarget {
    if (widget.userLat != null && widget.userLng != null) {
      return LatLng(widget.userLat!, widget.userLng!);
    }
    final first = _pinned.isNotEmpty ? _pinned.first : null;
    if (first != null) return LatLng(first.latitude!, first.longitude!);
    return _fallback;
  }

  Set<Marker> get _markers => _pinned
      .map((t) => Marker(
            markerId: MarkerId(t.id),
            position: LatLng(t.latitude!, t.longitude!),
            infoWindow: InfoWindow(title: t.name),
            onTap: () => setState(() => _selected = t),
          ))
      .toSet();

  @override
  Widget build(BuildContext context) {
    final pinned = _pinned;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('Peta bisnis', style: BKText.h3),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded, color: BK.ink),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      body: pinned.isEmpty
          ? _empty()
          : Stack(
              children: [
                GoogleMap(
                  initialCameraPosition: CameraPosition(target: _initialTarget, zoom: 12),
                  markers: _markers,
                  myLocationEnabled: widget.userLat != null,
                  myLocationButtonEnabled: true,
                  zoomControlsEnabled: false,
                  onTap: (_) => setState(() => _selected = null),
                ),
                if (_selected != null)
                  Positioned(
                    left: 12,
                    right: 12,
                    bottom: 16,
                    child: _tenantCard(_selected!),
                  ),
              ],
            ),
    );
  }

  Widget _empty() => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.map_outlined, size: 44, color: BK.ink3),
              const SizedBox(height: 12),
              Text('Belum ada bisnis dengan lokasi',
                  textAlign: TextAlign.center,
                  style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              Text('Bisnis terdaftar akan muncul di peta setelah mengisi lokasinya.',
                  textAlign: TextAlign.center, style: BKText.captionN.copyWith(color: BK.ink3)),
            ],
          ),
        ),
      );

  Widget _tenantCard(TenantDirectoryItem t) {
    final (label, color) = t.isMakanOnly
        ? ('Makan', BK.makan)
        : t.isHybrid
            ? ('Booking · Makan', BK.accent)
            : ('Booking', BK.accent);
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => TenantProfileScreen(slug: t.slug, fallbackName: t.name)),
        ),
        child: Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: BK.line),
            boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.08), blurRadius: 16, offset: const Offset(0, 4))],
          ),
          child: Row(
            children: [
              Container(
                width: 52,
                height: 52,
                padding: const EdgeInsets.all(6),
                decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(BK.r8),
                  child: BkImage(t.thumbImage, cdnWidth: 160, fit: BoxFit.contain),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(t.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.rPill)),
                      child: Text(label, style: BKText.micro.copyWith(color: color, fontWeight: FontWeight.w800)),
                    ),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right_rounded, color: BK.ink3),
            ],
          ),
        ),
      ),
    );
  }
}
