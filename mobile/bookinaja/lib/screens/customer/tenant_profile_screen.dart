import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter/rendering.dart' show ScrollDirection;
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:geolocator/geolocator.dart';

import '../../config.dart';
import '../../models/discovery.dart';
import '../../models/fnb_item.dart';
import '../../repositories/discovery_repository.dart';
import '../../theme.dart';
import '../../ui/bk_image.dart';
import '../../ui/gallery_viewer.dart';
import '../../ui/skeletons.dart';
import '../../ui/toast.dart';
import 'resource_detail_screen.dart';
import 'tenant_resource_catalog_screen.dart';
import 'dinein_menu_screen.dart';
import '../../ui/mascot.dart';
import '../../ui/analytics.dart';
import '../../ui/active_pricing_banner.dart';
import 'review_widgets.dart';

/// Tenant detail sebagai landing mini: orientasi, trust, lalu pilih resource.
class TenantProfileScreen extends StatefulWidget {
  final String slug;
  final String fallbackName;

  const TenantProfileScreen({
    super.key,
    required this.slug,
    this.fallbackName = '',
  });

  @override
  State<TenantProfileScreen> createState() => _TenantProfileScreenState();
}

class _TenantProfileScreenState extends State<TenantProfileScreen> {
  late Future<TenantProfile> _future;
  final ScrollController _scrollController = ScrollController();
  final GlobalKey _aboutKey = GlobalKey();
  final GlobalKey _galleryKey = GlobalKey();
  final GlobalKey _catalogKey = GlobalKey();
  final GlobalKey _locationKey = GlobalKey();
  final GlobalKey _menuKey = GlobalKey();

  // Lokasi device → jarak "dari kamu" (Haversine), best-effort.
  Position? _pos;
  bool _locating = false;

  // Perilaku scroll: hero collapse → judul di bar; CTA sembunyi saat scroll turun.
  static const double _heroExpanded = 280;
  bool _collapsed = false;
  bool _ctaVisible = true;

  @override
  void initState() {
    super.initState();
    // Funnel TTFV: buka profil tenant (langkah setelah discover/link).
    AnalyticsService.instance.log('tenant_view', {'slug': widget.slug});
    _future = context.read<DiscoveryRepository>().tenantProfile(widget.slug);
    _ensurePosition();
    _scrollController.addListener(_onScroll);
  }

  void _onScroll() {
    if (!_scrollController.hasClients) return;
    final off = _scrollController.offset;
    // Judul muncul saat hero hampir sepenuhnya terlipat.
    final trigger = _heroExpanded - kToolbarHeight - MediaQuery.of(context).padding.top - 8;
    final collapsed = off >= trigger;
    // CTA: sembunyi saat scroll turun (baca konten), muncul saat scroll naik /
    // dekat atas.
    var cta = _ctaVisible;
    final dir = _scrollController.position.userScrollDirection;
    if (off <= 60) {
      cta = true;
    } else if (dir == ScrollDirection.reverse) {
      cta = false;
    } else if (dir == ScrollDirection.forward) {
      cta = true;
    }
    if (collapsed != _collapsed || cta != _ctaVisible) {
      setState(() {
        _collapsed = collapsed;
        _ctaVisible = cta;
      });
    }
  }

  Future<void> _ensurePosition() async {
    if (_pos != null || _locating) return;
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) return; // tak memaksa izin
      if (perm == LocationPermission.deniedForever) return;
      if (!await Geolocator.isLocationServiceEnabled()) return;
      if (mounted) setState(() => _locating = true);
      final p = await Geolocator.getLastKnownPosition() ??
          await Geolocator.getCurrentPosition(
            locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium, timeLimit: Duration(seconds: 10)),
          );
      if (mounted) setState(() => _pos = p);
    } catch (_) {
    } finally {
      if (mounted && _locating) setState(() => _locating = false);
    }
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

  /// Label jarak ringkas: "1,2 km" / "850 m" / "12 km". Null bila tak diketahui.
  String? _distanceLabel(TenantProfile p) {
    final km = _distanceKm(p.latitude, p.longitude);
    if (km == null) return null;
    // Jarak konyol (>1000 km) = GPS belum akurat / emulator → sembunyikan.
    if (km > 1000) return null;
    if (km < 1) return '${(km * 1000).round()} m';
    if (km < 10) return '${km.toStringAsFixed(1).replaceAll('.', ',')} km';
    return '${km.round()} km';
  }

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  void _reload() => setState(() {
    _future = context.read<DiscoveryRepository>().tenantProfile(widget.slug);
  });

  /// Bagikan tenant: salin tautan publik ke clipboard (tanpa plugin share).
  /// Pola URL = subdomain tenant (`slug.bookinaja.com`) — sama dengan landing
  /// yang di-resolve proxy. Apex path (`bookinaja.com/slug`) TIDAK di-route ke
  /// halaman tenant, jadi jangan dipakai.
  Future<void> _shareTenant(TenantProfile p) async {
    final link = 'https://${p.slug}.${AppConfig.linkHost}';
    await Clipboard.setData(ClipboardData(text: link));
    if (mounted) {
      BkToast.success(context, 'Tautan disalin', subtitle: link);
    }
  }

  Future<void> _jumpTo(GlobalKey key) async {
    final ctx = key.currentContext;
    if (ctx == null) return;
    await Scrollable.ensureVisible(
      ctx,
      alignment: 0.05,
      duration: const Duration(milliseconds: 420),
      curve: Curves.easeOutCubic,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      body: FutureBuilder<TenantProfile>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const BKDetailSkeleton();
          }

          if (snap.hasError) {
            return SafeArea(
              child: StateView(
                mascot: MascotPose.error,
                icon: Icons.wifi_off_rounded,
                color: BK.crit,
                title: 'Gagal memuat profil',
                hint: '${snap.error}',
                action: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent),
                  onPressed: _reload,
                  child: const Text('Coba lagi'),
                ),
              ),
            );
          }

          final p = snap.data!;
          final metrics = _tenantMetrics(p);
          final featured = _featuredResources(p);
          final remaining = _remainingResources(p, featured);
          final galleryImages = _galleryImages(p);

          return Scaffold(
            backgroundColor: BK.bg,
            body: Stack(
              children: [
                CustomScrollView(
                  controller: _scrollController,
                  slivers: [
                    SliverAppBar(
                      expandedHeight: _heroExpanded,
                      pinned: true,
                      backgroundColor: BK.ink,
                      foregroundColor: Colors.white,
                      titleSpacing: 0,
                      // Nama tenant muncul di bar hanya saat hero terlipat.
                      title: AnimatedOpacity(
                        opacity: _collapsed ? 1 : 0,
                        duration: const Duration(milliseconds: 180),
                        child: Text(
                          p.name.isEmpty ? widget.fallbackName : p.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.t17.copyWith(color: Colors.white),
                        ),
                      ),
                      leading: Container(
                        margin: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: Colors.black.withValues(alpha: 0.30),
                          shape: BoxShape.circle,
                        ),
                        child: IconButton(
                          icon: const Icon(Icons.arrow_back_rounded),
                          onPressed: () => Navigator.of(context).pop(),
                        ),
                      ),
                      actions: [
                        Container(
                          margin: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.30),
                            shape: BoxShape.circle,
                          ),
                          child: FavoriteHeart(tenantId: p.id),
                        ),
                        Container(
                          margin: const EdgeInsets.fromLTRB(0, 8, 8, 8),
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.30),
                            shape: BoxShape.circle,
                          ),
                          child: IconButton(
                            icon: const Icon(Icons.share_outlined),
                            tooltip: 'Bagikan',
                            onPressed: () => _shareTenant(p),
                          ),
                        ),
                      ],
                      flexibleSpace: FlexibleSpaceBar(
                        title: const SizedBox.shrink(),
                        background: Stack(
                          fit: StackFit.expand,
                          children: [
                            _heroBackground(p),
                            const DecoratedBox(
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  begin: Alignment.topCenter,
                                  end: Alignment.bottomCenter,
                                  colors: [
                                    Color(0x12000000), // design-ok: scrim/overlay ber-alpha
                                    Color(0x22000000), // design-ok: scrim/overlay ber-alpha
                                    Color(0xCC000000), // design-ok: scrim/overlay ber-alpha
                                  ],
                                ),
                              ),
                            ),
                            Positioned(
                              left: 16,
                              right: 16,
                              bottom: 18,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  // Slogan (eyebrow) — label kecil paling atas,
                                  // selaras urutan hero web. Sembunyikan bila sama
                                  // dengan tagline (hindari duplikasi).
                                  if (p.slogan.trim().isNotEmpty &&
                                      p.slogan.trim().toLowerCase() != p.tagline.trim().toLowerCase()) ...[
                                    Text(
                                      p.slogan.toUpperCase(),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: Colors.white70, letterSpacing: 1.4),
                                    ),
                                    const SizedBox(height: 10),
                                  ],
                                  Row(
                                    children: [
                                      if (p.businessCategory.isNotEmpty)
                                        Pill.acc(_titleCase(p.businessCategory)),
                                      if (p.businessCategory.isNotEmpty)
                                        const SizedBox(width: 8),
                                      if (_openStatus(p) != null)
                                        (_openStatus(p) == 'Buka'
                                            ? Pill.live('Buka')
                                            : Pill.mut('Tutup')),
                                    ],
                                  ),
                                  const SizedBox(height: 12),
                                  Text(
                                    p.name.isEmpty
                                        ? widget.fallbackName
                                        : p.name,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 32,
                                      height: 0.98,
                                      fontWeight: FontWeight.w900,
                                      letterSpacing: -0.6,
                                    ),
                                  ),
                                  const SizedBox(height: 10),
                                  Text(
                                    p.tagline.isNotEmpty
                                        ? p.tagline
                                        : _defaultTagline(p),
                                    maxLines: 3,
                                    overflow: TextOverflow.ellipsis,
                                    style: BKText.bodyN.copyWith(color: Colors.white70, height: 1.45),
                                  ),
                                  const SizedBox(height: 14),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: [
                                      // Jarak "dari kamu" — diutamakan & disorot.
                                      if (_distanceLabel(p) != null)
                                        _heroChip('📍 ${_distanceLabel(p)} dari kamu', highlight: true),
                                      if (metrics.openText.isNotEmpty)
                                        _heroChip(metrics.openText),
                                      // Hitungan sadar-mode: menu untuk F&B, unit untuk booking.
                                      if (_countChipLabel(p) != null)
                                        _heroChip(_countChipLabel(p)!),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    SliverToBoxAdapter(
                      // Cap lebar konten & pusatkan di tablet (hero tetap full-bleed).
                      child: Center(
                        child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 720),
                        child: Padding(
                        padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // Quick-facts (ikut mock konten): jam · mulai · pilihan · rating.
                            _quickFacts(p, metrics),
                            // Tenant "kasir langsung" (tak pesan online / booking):
                            // banner preventif agar user tak mencari tombol booking
                            // yang memang sengaja tak ada.
                            // Urutan section sadar-mode & konsisten di semua mode:
                            //   [banner] → PENAWARAN UTAMA → penawaran sekunder →
                            //   Tentang → Galeri → Ulasan → Lokasi.
                            // Penawaran utama = aksi inti tenant: booking_only &
                            // booking_pos pimpin dgn "Pilihan unit", pos_only dgn
                            // "Menu". Hybrid tampilkan unit dulu (model utama) lalu
                            // menu (add-on). Blok pendukung urutannya sama di semua
                            // mode agar UX seragam.
                            if (_infoOnly(p)) ...[
                              const SizedBox(height: 16),
                              _kasirLangsungBanner(),
                            ],
                            // Banner aturan harga aktif (happy hour/jam sibuk) —
                            // sadar mode: berlaku ke booking maupun menu, jadi
                            // dipasang di level landing tenant ini.
                            if (p.id.isNotEmpty) ...[
                              const SizedBox(height: 16),
                              ActivePricingBanner(tenantId: p.id, margin: EdgeInsets.zero),
                            ],
                            // --- Penawaran utama: Pilihan unit (booking/hybrid) ---
                            // Section Resource hanya untuk bisnis booking; tenant
                            // Makan-saja / pos_only tak menampilkan katalog unit —
                            // sadar-mode: pos_only sembunyikan walau resource lama
                            // masih tersimpan (mode di-switch balik dari booking_pos).
                            if (p.appMode != 'pos_only' && (p.offersBooking || p.resources.isNotEmpty)) ...[
                            const SizedBox(height: 16),
                            _section(
                              key: _catalogKey,
                              title: 'Pilihan unit',
                              trailing: p.resources.length > 1
                                  ? GestureDetector(
                                      onTap: () => Navigator.of(context).push(
                                        MaterialPageRoute(builder: (_) => TenantResourceCatalogScreen(tenant: p)),
                                      ),
                                      child: Text('Lihat semua (${p.resources.length})',
                                          style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
                                    )
                                  : null,
                              child: featured.isEmpty
                                  ? BKCard(
                                      child: Text(
                                        'Belum ada unit.',
                                        style: BKText.bodyN.copyWith(color: BK.ink3),
                                      ),
                                    )
                                  : Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        SizedBox(
                                          height: 256,
                                          child: ListView.separated(
                                            scrollDirection: Axis.horizontal,
                                            itemCount: featured.length,
                                            separatorBuilder: (_, _) =>
                                                const SizedBox(width: 12),
                                            itemBuilder: (_, i) =>
                                                _featuredResourceCard(
                                                  p,
                                                  featured[i],
                                                ),
                                          ),
                                        ),
                                        if (remaining.isNotEmpty) ...[
                                          const SizedBox(height: 14),
                                          ...remaining.map(
                                            (r) => Padding(
                                              padding: const EdgeInsets.only(
                                                bottom: 12,
                                              ),
                                              child: _resourceListCard(p, r),
                                            ),
                                          ),
                                        ],
                                      ],
                                    ),
                            ),
                            ],
                            // --- Menu (pos_only: utama; hybrid: sekunder) ---
                            // offersDinein=true → bisa pesan; etalase (fnb OFF) →
                            // katalog read-only + notice jujur. CTA pesan ada di
                            // sticky bar bawah, bukan inline.
                            if (p.appMode != 'booking_only') ...[
                              if (!p.offersDinein && p.menuPreview.isNotEmpty) ...[
                                const SizedBox(height: 16),
                                _catalogNotice(),
                              ],
                              ..._menuSectionWidgets(p),
                            ],
                            // --- Pendukung (urutan sama di semua mode) ---
                            if (p.aboutUs.isNotEmpty) ...[
                              const SizedBox(height: 16),
                              _section(
                                key: _aboutKey,
                                title: 'Tentang',
                                child: BKCard(
                                  child: Text(
                                    p.aboutUs,
                                    maxLines: 4,
                                    overflow: TextOverflow.ellipsis,
                                    style: BKText.bodyN.copyWith(height: 1.7),
                                  ),
                                ),
                              ),
                            ],
                            if (galleryImages.isNotEmpty) ...[
                              const SizedBox(height: 16),
                              _section(
                                key: _galleryKey,
                                title: 'Galeri',
                                child: SizedBox(
                                  height: 124,
                                  child: ListView.separated(
                                    scrollDirection: Axis.horizontal,
                                    itemCount: galleryImages.length.clamp(0, 6),
                                    separatorBuilder: (_, _) =>
                                        const SizedBox(width: 10),
                                    itemBuilder: (_, i) =>
                                        _galleryTile(galleryImages, i),
                                  ),
                                ),
                              ),
                            ],
                            const SizedBox(height: 16),
                            TenantReviewsSection(tenantId: p.id, tenantName: p.name, initial: p.reviews),
                            const SizedBox(height: 16),
                            _section(
                              key: _locationKey,
                              title: 'Lokasi',
                              child: _locationSection(p),
                            ),
                            const SizedBox(height: 120),
                          ],
                        ),
                        ),
                        ),
                      ),
                    ),
                  ],
                ),
                // CTA sticky — auto-hide saat scroll turun, muncul saat scroll
                // naik / dekat atas.
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: 0,
                  child: AnimatedSlide(
                    offset: _ctaVisible ? Offset.zero : const Offset(0, 1.4),
                    duration: const Duration(milliseconds: 220),
                    curve: Curves.easeOut,
                    child: _actionBar(p),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  /// Tenant "kasir langsung": tak menerima pesanan online & tak bisa dibooking —
  /// app hanya discovery + info, transaksi di kasir fisik.
  bool _infoOnly(TenantProfile p) {
    // Punya menu (etalase katalog) sudah cukup jadi bahan eksplorasi → bukan
    // "info-only". Banner kasir-langsung hanya untuk tenant tanpa menu & booking.
    final hasMenu = p.menuPreview.isNotEmpty || p.menuTotal > 0;
    final offersMakan = p.offersDinein || (hasMenu && p.appMode != 'booking_only');
    final offersBooking = p.appMode != 'pos_only' && (p.offersBooking || p.resources.isNotEmpty);
    return !offersMakan && !offersBooking;
  }

  /// Banner preventif untuk tenant kasir-langsung — set ekspektasi bahwa tombol
  /// booking memang sengaja tak ada.
  Widget _kasirLangsungBanner() {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: BK.accent.withValues(alpha: 0.07),
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.accent.withValues(alpha: 0.25)),
      ),
      child: Row(children: [
        const Icon(Icons.storefront_rounded, size: 18, color: BK.accent),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            'Tidak perlu booking — pesan & bayar langsung di kasir saat datang.',
            style: BKText.bodySm.copyWith(color: BK.ink2, fontWeight: FontWeight.w600, height: 1.4),
          ),
        ),
      ]),
    );
  }

  /// Bottom bar aksi — mode-aware, dengan SATU aksi utama yang jelas (bukan
  /// sekadar scroll). Booking → "Pilih unit untuk booking" (loncat ke katalog,
  /// tempat user memilih unit lalu memesan). Makan → "Lihat menu & pesan" (buka
  /// self-order). Hybrid → keduanya: Menu (sekunder) + Booking (utama).
  /// Kasir-langsung → "Buka lokasi".
  // Label tombol anti-wrap: utuh & menyusut bila sempit (mis. "Pilih unit untuk
  // booking" di tombol pill), tak wrap/terpotong bentuk rounded.
  static Widget _btnLabel(String label) => FittedBox(
        fit: BoxFit.scaleDown,
        child: Text(label, maxLines: 1, softWrap: false, style: const TextStyle(fontWeight: FontWeight.w800)),
      );

  Widget _actionBar(TenantProfile p) {
    final offersMakan = p.offersDinein;
    // Sadar-mode: pos_only tak menawarkan booking walau resource lama tersimpan.
    final offersBooking = p.appMode != 'pos_only' && (p.offersBooking || p.resources.isNotEmpty);
    // Tenant "kasir langsung" (tak pesan online, tak booking) → CTA arah ke
    // lokasi: transaksi terjadi di kasir fisik, app berperan discovery + info.
    if (!offersMakan && !offersBooking) {
      final mapsUri = _mapsExternalUri(p);
      if (mapsUri == null) return const SizedBox.shrink();
      return SafeArea(
        top: false,
        child: Container(
          decoration: BoxDecoration(
            color: BK.bg.withValues(alpha: 0.96),
            border: const Border(top: BorderSide(color: BK.line)),
          ),
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.accent,
                side: const BorderSide(color: BK.accent),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
              ),
              onPressed: () => _launchExternalUrl(mapsUri),
              icon: const Icon(Icons.place_rounded, size: 18),
              label: _btnLabel('Buka lokasi'),
            ),
          ),
        ),
      );
    }

    void openMenu() => Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => DineInMenuScreen.forTenant(tenantId: p.id, tenantName: p.name),
          ),
        );

    final bookingBtn = FilledButton.icon(
      style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14)),
      onPressed: () => _jumpTo(_catalogKey),
      icon: const Icon(Icons.event_available_rounded, size: 18),
      label: _btnLabel('Pilih unit untuk booking'),
    );
    final menuBtnPrimary = FilledButton.icon(
      style: FilledButton.styleFrom(backgroundColor: BK.makan, padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14)),
      onPressed: openMenu,
      icon: const Icon(Icons.restaurant_menu_rounded, size: 18),
      label: _btnLabel('Lihat menu & pesan'),
    );
    final menuBtnSecondary = OutlinedButton.icon(
      style: OutlinedButton.styleFrom(
        foregroundColor: BK.makan,
        side: BorderSide(color: BK.makan.withValues(alpha: 0.5)),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      ),
      onPressed: openMenu,
      icon: const Icon(Icons.restaurant_menu_rounded, size: 18),
      label: _btnLabel('Menu'),
    );

    late final Widget row;
    if (offersBooking && offersMakan) {
      row = Row(children: [
        Expanded(child: menuBtnSecondary),
        const SizedBox(width: 10),
        Expanded(flex: 2, child: bookingBtn),
      ]);
    } else if (offersMakan) {
      row = SizedBox(width: double.infinity, child: menuBtnPrimary);
    } else {
      row = SizedBox(width: double.infinity, child: bookingBtn);
    }

    return Container(
      // Opak penuh + shadow atas → bar aksi jelas terpisah, konten tak tembus.
      decoration: BoxDecoration(
        color: BK.bg,
        border: const Border(top: BorderSide(color: BK.line)),
        boxShadow: [BoxShadow(color: BK.ink.withValues(alpha: 0.06), blurRadius: 12, offset: const Offset(0, -3))],
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          // Pusatkan aksi di 720 (bar tetap full-width) — selaras konten.
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 720 - 32),
              child: row,
            ),
          ),
        ),
      ),
    );
  }

  Widget _heroBackground(TenantProfile p) {
    final image = p.bannerUrl.isNotEmpty ? p.bannerUrl : p.logoUrl;
    if (image.isEmpty) {
      return Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF10192F), Color(0xFF1C2450), Color(0xFF0D1526)], // design-ok: aksen varian one-off
          ),
        ),
      );
    }

    return Stack(
      fit: StackFit.expand,
      children: [
        BkImage(
          image,
          cdnWidth: 480,
          error: Container(
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [Color(0xFF10192F), Color(0xFF1C2450), Color(0xFF0D1526)], // design-ok: aksen varian one-off
              ),
            ),
          ),
        ),
        Positioned(
          right: -40,
          top: 36,
          child: _glowBlob(color: BK.accent.withValues(alpha: 0.18), size: 160),
        ),
        Positioned(
          left: -20,
          bottom: 88,
          child: _glowBlob(
            color: Colors.white.withValues(alpha: 0.08),
            size: 120,
          ),
        ),
      ],
    );
  }

  Widget _glowBlob({required Color color, required double size}) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      color: color,
      boxShadow: [BoxShadow(color: color, blurRadius: 60, spreadRadius: 20)],
    ),
  );

  /// Grid quick-facts (ikut mock): jam buka · mulai · pilihan/menu · rating.
  /// Ikon netral + angka besar + label abu, tanpa garis pemisah (bersih & lega).
  Widget _quickFacts(TenantProfile p, _TenantMetrics metrics) {
    final rv = p.reviews;
    final rating = (rv != null && rv.count > 0) ? rv.average : null;
    final openShort = p.is24h
        ? '24 jam'
        : (metrics.openText.isEmpty ? '—' : metrics.openText.replaceAll(':00', ''));
    final facts = <(IconData, String, String)>[
      (Icons.schedule_rounded, openShort, 'Jam buka'),
      (Icons.payments_outlined, metrics.startingPriceLabel, 'Mulai'),
      if (p.appMode == 'pos_only')
        (Icons.restaurant_menu_rounded, '${p.menuTotal}', 'Menu')
      else
        (Icons.grid_view_rounded, '${p.resources.length}', 'Pilihan'),
      (Icons.star_rounded, rating != null ? rating.toStringAsFixed(1) : '—', 'Rating'),
    ];
    return Container(
      margin: const EdgeInsets.only(top: 16),
      padding: const EdgeInsets.symmetric(vertical: 18),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      child: Row(
        children: [
          for (final f in facts)
            Expanded(
              child: Column(children: [
                Icon(f.$1, size: 19, color: BK.ink2),
                const SizedBox(height: 8),
                FittedBox(fit: BoxFit.scaleDown, child: Text(f.$2, maxLines: 1, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, height: 1))),
                const SizedBox(height: 3),
                Text(f.$3, style: BKText.hintN),
              ]),
            ),
        ],
      ),
    );
  }

  Widget _section({
    required GlobalKey key,
    required String title,
    required Widget child,
    Widget? trailing,
  }) {
    return SizedBox(
      key: key,
      width: double.infinity,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title.toUpperCase(),
                  style: BKText.micro.copyWith(letterSpacing: 0.8),
                ),
              ),
              ?trailing,
            ],
          ),
          const SizedBox(height: 8),
          child,
        ],
      ),
    );
  }

  /// Notice etalase (katalog-saja): tenant belum menerima pesanan online.
  Widget _catalogNotice() => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: BK.pendSoft,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: BK.pend.withValues(alpha: 0.30)),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.info_outline_rounded, size: 16, color: BK.pend),
          SizedBox(width: 9),
          Expanded(
            child: Text(
              'Belum terima pesanan online — jelajahi menu di sini, pesan langsung di tempat.',
              style: BKText.hintN.copyWith(color: BK.ink2, height: 1.45),
            ),
          ),
        ]),
      );

  /// Preview menu inline (F&B). orderable → tombol Tambah + "Lihat semua" masuk
  /// ke self-order; read-only (etalase) → tampil harga saja tanpa jalur order.
  List<Widget> _menuSectionWidgets(TenantProfile p) {
    final menu = p.menuPreview;
    if (menu.isEmpty) return const [];
    final orderable = p.offersDinein;
    final total = p.menuTotal > 0 ? p.menuTotal : menu.length;
    final preview = menu.take(orderable ? 4 : 6).toList();
    return [
      const SizedBox(height: 16),
      _section(
        key: _menuKey,
        title: 'Menu',
        trailing: GestureDetector(
          onTap: () => _openMenu(p, readOnly: !orderable),
          child: Text('Lihat semua ($total)',
              style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.makan)),
        ),
        child: Column(children: [
          for (var i = 0; i < preview.length; i++) ...[
            if (i > 0) const SizedBox(height: 9),
            _menuRow(p, preview[i], orderable),
          ],
        ]),
      ),
    ];
  }

  void _openMenu(TenantProfile p, {bool readOnly = false}) =>
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => DineInMenuScreen.forTenant(
            tenantId: p.id,
            tenantName: p.name,
            readOnly: readOnly,
          ),
        ),
      );

  Widget _menuRow(TenantProfile p, FnbItem item, bool orderable) {
    final row = Container(
      padding: const EdgeInsets.all(9),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      child: Row(children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(BK.rSm),
          child: (item.imageUrl != null && item.imageUrl!.isNotEmpty)
              ? BkImage(item.imageUrl!, cdnWidth: 140, width: 52, height: 52, fit: BoxFit.cover,
                  error: _menuThumbFallback(item))
              : _menuThumbFallback(item),
        ),
        const SizedBox(width: 11),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(item.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                style: BKText.bodyMd),
            if (item.description.isNotEmpty) ...[
              const SizedBox(height: 1),
              Text(item.description, maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 10.5, color: BK.ink3)),
            ],
          ]),
        ),
        const SizedBox(width: 8),
        // Tombol "+ Tambah" dihapus: mengetuk baris/menu langsung membuka layar
        // menu lengkap (self-order), jadi Tambah di sini mubazir. Cukup harga.
        Text('Rp${rupiah(item.price)}',
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: orderable ? BK.makan : BK.ink3)),
      ]),
    );
    // Orderable → baris membuka self-order; etalase → membuka menu jelajah
    // (read-only, bisa cari & lihat semua item + detail).
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () => _openMenu(p, readOnly: !orderable),
      child: row,
    );
  }

  Widget _menuThumbFallback(FnbItem item) => Container(
        width: 52,
        height: 52,
        color: BK.makanSoft,
        alignment: Alignment.center,
        child: Text(
          (item.name.isNotEmpty ? item.name[0] : '?').toUpperCase(),
          style: BKText.h2.copyWith(color: BK.makan),
        ),
      );

  Widget _heroChip(String text, {bool highlight = false}) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
    decoration: BoxDecoration(
      color: highlight ? Colors.white.withValues(alpha: 0.92) : Colors.white.withValues(alpha: 0.10),
      borderRadius: BorderRadius.circular(BK.rPill),
      border: Border.all(color: Colors.white.withValues(alpha: 0.14)),
    ),
    child: Text(
      text,
      style: BKText.caption.copyWith(fontWeight: FontWeight.w700, color: highlight ? BK.ink : Colors.white),
    ),
  );

  /// Tagline default sadar-mode (dipakai bila tenant belum isi tagline).
  String _defaultTagline(TenantProfile p) {
    if (p.appMode == 'pos_only') return 'Lihat menu & pesan sendiri.';
    if (p.appMode == 'booking_pos') return 'Booking unit atau pesan menu — semua di sini.';
    return 'Pilih unit yang pas untukmu.';
  }

  /// Chip hitungan sadar-mode: "N menu" untuk F&B, "N {unit}" untuk booking.
  String? _countChipLabel(TenantProfile p) {
    if (p.appMode == 'pos_only') {
      final n = p.menuTotal;
      return n > 0 ? '$n menu' : null;
    }
    final n = p.resources.length;
    if (n <= 0) return null;
    return '$n ${_unitNoun(p.businessCategory)}';
  }

  /// Kapitalisasi tiap kata (mis. "cafe" → "Cafe", "sport center" → "Sport Center").
  String _titleCase(String s) => s
      .split(RegExp(r'\s+'))
      .where((w) => w.isNotEmpty)
      .map((w) => w[0].toUpperCase() + w.substring(1))
      .join(' ');

  /// Istilah unit sesuai kategori bisnis (fallback "unit").
  String _unitNoun(String category) {
    final c = category.toLowerCase();
    if (c.contains('futsal') || c.contains('lapangan') || c.contains('sport') || c.contains('mini soccer')) return 'lapangan';
    if (c.contains('badminton')) return 'lapangan';
    if (c.contains('gaming') || c.contains('ps') || c.contains('playstation') || c.contains('console')) return 'unit main';
    if (c.contains('studio') || c.contains('ruang') || c.contains('space') || c.contains('meeting')) return 'ruangan';
    if (c.contains('salon') || c.contains('spa') || c.contains('barber')) return 'layanan';
    return 'unit';
  }

  Widget _galleryTile(List<String> all, int index) {
    final url = all[index];
    return ClipRRect(
    borderRadius: BorderRadius.circular(BK.r16),
    child: Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: () => GalleryViewer.open(context, all, index: index),
        child: SizedBox(
          width: 160,
          child: AspectRatio(
            aspectRatio: 4 / 3,
            child: Stack(
              fit: StackFit.expand,
              children: [
                BkImage(url, cdnWidth: 160, error: Container(color: BK.card2)),
                const DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [Color(0x00000000), Color(0x55000000)], // design-ok: scrim/overlay ber-alpha
                    ),
                  ),
                ),
                const Positioned(
                  right: 8,
                  bottom: 8,
                  child: Icon(
                    Icons.zoom_in_rounded,
                    size: 18,
                    color: Colors.white,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
  }

  List<String> _galleryImages(TenantProfile p) {
    final images = <String>[
      ...p.gallery,
      ...p.resources.expand(
        (r) => [if (r.imageUrl.trim().isNotEmpty) r.imageUrl, ...r.gallery],
      ),
    ].map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
    return images.toSet().toList();
  }

  Widget _locationSection(TenantProfile p) {
    final lat = p.latitude, lng = p.longitude;
    final hasCoord = lat != null && lng != null;
    final mapsUri = _mapsExternalUri(p);
    final whatsappUri = _whatsappUri(
      p,
      message:
          'Halo, saya ingin tanya jadwal dan booking di ${p.name.isNotEmpty ? p.name : widget.fallbackName}.',
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        BKCard(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: const Icon(
                  Icons.place_outlined,
                  color: BK.accent,
                  size: 20,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      p.address.isNotEmpty
                          ? p.address
                          : 'Alamat tenant belum diisi.',
                      style: BKText.bodyN.copyWith(height: 1.5),
                    ),
                    if (_distanceLabel(p) != null) ...[
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                        decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rPill)),
                        child: Text('📍 ${_distanceLabel(p)} dari kamu',
                            style: BKText.hint.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        if (hasCoord)
          _MapPreviewCard(
            lat: lat,
            lng: lng,
            onOpenMaps: mapsUri == null
                ? null
                : () => _launchExternalUrl(mapsUri),
          )
        else
          _MapFallbackCard(
            address: p.address,
            onOpenMaps: mapsUri == null ? null : () => _launchExternalUrl(mapsUri),
          ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: BK.ink,
                  side: const BorderSide(color: BK.line),
                  padding: const EdgeInsets.symmetric(vertical: 13),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                ),
                onPressed: mapsUri == null ? null : () => _launchExternalUrl(mapsUri),
                icon: const Icon(Icons.navigation_outlined, size: 18),
                label: const Text('Rute', style: TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF1DBF73), // design-ok: aksen varian one-off
                  padding: const EdgeInsets.symmetric(vertical: 13),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                ),
                onPressed: whatsappUri == null
                    ? null
                    : () => _launchExternalUrl(whatsappUri),
                icon: const Icon(Icons.chat_rounded, size: 18),
                label: const Text('WhatsApp', style: TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _featuredResourceCard(TenantProfile tenant, TenantResource r) {
    final start = r.startingPrice;
    final sub = r.category.isNotEmpty
        ? r.category
        : (r.description.isNotEmpty ? r.description : null);
    final bookableCount = r.bookableCount;
    final statusText = _resourceStatusText(r);
    final statusColor = bookableCount > 0
        ? BK.live
        : (r.packages.isNotEmpty ? BK.pend : BK.ink3);

    return SizedBox(
      width: 238,
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => ResourceDetailScreen(
              tenant: tenant,
              resourceId: r.id,
              preview: r,
            ),
          ),
        ),
        child: BKCard(
          padding: EdgeInsets.zero,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ClipRRect(
                borderRadius: const BorderRadius.vertical(
                  top: Radius.circular(BK.radius),
                ),
                child: AspectRatio(
                  aspectRatio: 16 / 9,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      BkImage(r.imageUrl, cdnWidth: 400, error: _resourceFallback(r)),
                      const DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            colors: [Color(0x00000000), BK.scrimStrong], // design-ok: scrim/overlay ber-alpha
                          ),
                        ),
                      ),
                      Positioned(
                        left: 10,
                        top: 10,
                        child: Pill(
                          statusText,
                          fg: statusColor,
                          bg: statusColor == BK.live
                              ? BK.liveSoft
                              : statusColor == BK.pend
                              ? BK.pendSoft
                              : BK.card2,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      r.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, height: 1.15),
                    ),
                    if (sub != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        sub,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: BKText.hintN.copyWith(height: 1.2),
                      ),
                    ],
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            start != null ? 'Rp${rupiah(start)}' : 'Lihat detail',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.ink),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                          decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rPill)),
                          child: Text('Pilih', style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _resourceListCard(TenantProfile tenant, TenantResource r) {
    final start = r.startingPrice;
    final bookableCount = r.bookableCount;
    final statusText = _resourceStatusText(r);
    final statusColor = bookableCount > 0
        ? BK.live
        : (r.packages.isNotEmpty ? BK.pend : BK.ink3);

    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => ResourceDetailScreen(
            tenant: tenant,
            resourceId: r.id,
            preview: r,
          ),
        ),
      ),
      child: BKCard(
        child: Row(
          children: [
            Container(
              width: 76,
              height: 76,
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.radius),
              ),
              clipBehavior: Clip.antiAlias,
              child: BkImage(r.imageUrl, cdnWidth: 96, error: _resourceFallback(r)),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          r.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: statusColor == BK.live
                              ? BK.liveSoft
                              : statusColor == BK.pend
                              ? BK.pendSoft
                              : BK.card2,
                          borderRadius: BorderRadius.circular(BK.rPill),
                        ),
                        child: Text(
                          statusText,
                          style: BKText.micro.copyWith(color: statusColor),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    r.category.isNotEmpty
                        ? r.category
                        : (r.description.isNotEmpty
                              ? r.description
                              : 'Lihat detail'),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.hintN.copyWith(height: 1.2),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          start != null ? 'Rp${rupiah(start)}' : 'Lihat detail',
                          style: const TextStyle(
                            fontSize: 13.2,
                            fontWeight: FontWeight.w800,
                            color: BK.accent,
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      const Icon(
                        Icons.chevron_right_rounded,
                        size: 20,
                        color: BK.ink3,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _resourceFallback(TenantResource r) => Container(
    decoration: const BoxDecoration(
      gradient: LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [BK.accentSoft, BK.card2],
      ),
    ),
    alignment: Alignment.center,
    child: Text(
      r.name.trim().isNotEmpty ? r.name.trim()[0].toUpperCase() : '?',
      style: const TextStyle(
        fontSize: 26,
        fontWeight: FontWeight.w900,
        color: BK.accent,
      ),
    ),
  );

  List<TenantResource> _featuredResources(TenantProfile p) {
    final resources = [...p.resources];
    resources.sort((a, b) {
      final aBookable = a.bookableCount;
      final bBookable = b.bookableCount;
      if (aBookable != bBookable) return bBookable.compareTo(aBookable);
      final aPrice = a.startingPrice ?? 1 << 30;
      final bPrice = b.startingPrice ?? 1 << 30;
      return aPrice.compareTo(bPrice);
    });
    return resources
        .take(math.min(3, resources.length))
        .toList(growable: false);
  }

  List<TenantResource> _remainingResources(
    TenantProfile p,
    List<TenantResource> featured,
  ) {
    final featuredIds = featured.map((e) => e.id).toSet();
    return p.resources
        .where((r) => !featuredIds.contains(r.id))
        .toList(growable: false);
  }

  String _resourceStatusText(TenantResource r) {
    if (!r.hasAnyPackage) return 'Belum ada paket';
    if (r.hasBookable) return 'Siap booking';
    return 'Lihat detail';
  }

  _TenantMetrics _tenantMetrics(TenantProfile p) {
    final resourceCount = p.resources.length;
    final bookableCount = p.resources
        .where((r) => r.hasBookable)
        .length;
    final prices =
        p.resources
            .map((r) => r.startingPrice)
            .whereType<int>()
            .where((v) => v > 0)
            .toList()
          ..sort();

    return _TenantMetrics(
      resourceCount: resourceCount,
      bookableCount: bookableCount,
      startingPriceLabel: prices.isEmpty
          ? 'Harga di detail'
          : 'Rp${rupiah(prices.first)}',
      openText: p.openTime.isNotEmpty && p.closeTime.isNotEmpty
          ? '${p.openTime}–${p.closeTime}'
          : '',
      addressShort: _shortAddress(p.address),
    );
  }

  String _shortAddress(String value) {
    final clean = value.trim();
    if (clean.isEmpty) return '';
    final parts = clean.split(',');
    return parts.first.trim();
  }

  String? _openStatus(TenantProfile p) {
    if (p.openTime.isEmpty || p.closeTime.isEmpty) return null;
    final open = _clockToMinutes(p.openTime, 8 * 60);
    final close = _clockToMinutes(p.closeTime, 22 * 60);
    final now = DateTime.now();
    final nowMin = now.hour * 60 + now.minute;
    final isOpen = close <= open
        ? nowMin >= open || nowMin < close
        : nowMin >= open && nowMin < close;
    return isOpen ? 'Buka' : 'Tutup';
  }

  int _clockToMinutes(String value, int fallback) {
    final parts = value.split(':');
    if (parts.length < 2) return fallback;
    final hour = int.tryParse(parts[0]) ?? 0;
    final minute = int.tryParse(parts[1]) ?? 0;
    return hour * 60 + minute;
  }

  String _resolveMapEmbedSrc(String? value) {
    final raw = (value ?? '').trim();
    if (raw.isEmpty) return '';
    if (raw.toLowerCase().contains('<iframe')) {
      final lower = raw.toLowerCase();
      final srcIndex = lower.indexOf('src=');
      if (srcIndex < 0) return '';
      final after = raw.substring(srcIndex + 4).trimLeft();
      if (after.isEmpty) return '';
      final quote = after[0];
      if (quote != '\'' && quote != '"') return '';
      final end = after.indexOf(quote, 1);
      if (end <= 1) return '';
      return after.substring(1, end).trim();
    }
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    return '';
  }

  Uri? _mapsExternalUri(TenantProfile p) {
    // Prioritas koordinat → buka Google Maps langsung ke titik.
    final lat = p.latitude, lng = p.longitude;
    if (lat != null && lng != null) {
      return Uri.parse('https://www.google.com/maps/search/?api=1&query=$lat,$lng');
    }
    final raw = _resolveMapEmbedSrc(p.mapIframeUrl);
    if (raw.isNotEmpty) {
      final uri = Uri.tryParse(raw);
      if (uri != null) return uri;
    }
    final query = p.address.trim();
    if (query.isEmpty) return null;
    return Uri.parse(
      'https://www.google.com/maps/search/?api=1&query=${Uri.encodeComponent(query)}',
    );
  }

  Uri? _whatsappUri(TenantProfile p, {String? message}) {
    final digits = p.whatsappNumber.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) return null;
    final text = Uri.encodeComponent(
      message ??
          'Halo, saya ingin tanya jadwal dan booking di ${p.name.isNotEmpty ? p.name : widget.fallbackName}.',
    );
    return Uri.parse('https://wa.me/$digits?text=$text');
  }

  Future<void> _launchExternalUrl(Uri uri) async {
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && mounted) {
      BkToast.error(context, 'Gagal membuka tautan');
    }
  }

}

class _TenantMetrics {
  final int resourceCount;
  final int bookableCount;
  final String startingPriceLabel;
  final String openText;
  final String addressShort;

  const _TenantMetrics({
    required this.resourceCount,
    required this.bookableCount,
    required this.startingPriceLabel,
    required this.openText,
    required this.addressShort,
  });
}

class _MapPreviewCard extends StatelessWidget {
  final double lat;
  final double lng;
  final VoidCallback? onOpenMaps;

  const _MapPreviewCard({
    required this.lat,
    required this.lng,
    this.onOpenMaps,
  });

  @override
  Widget build(BuildContext context) {
    // Preview peta = Google STATIC MAPS (gambar tunggal, bukan platform-view
    // GoogleMap yang berat & bikin lag/"grid kosong"). Ringan, render instan,
    // pakai key HTTP yang sama dgn Places/Geocoding. Ketuk → Maps eksternal.
    final key = AppConfig.mapsApiKey;
    final marker = Uri.encodeComponent('color:0xF04438|$lat,$lng');
    final url = 'https://maps.googleapis.com/maps/api/staticmap'
        '?center=$lat,$lng&zoom=16&size=640x256&scale=2&markers=$marker&key=$key';
    return ClipRRect(
      borderRadius: BorderRadius.circular(BK.radius),
      child: GestureDetector(
        onTap: onOpenMaps,
        child: SizedBox(
          height: 168,
          width: double.infinity,
          child: Stack(
            fit: StackFit.expand,
            children: [
              Image.network(
                url,
                fit: BoxFit.cover,
                gaplessPlayback: true,
                loadingBuilder: (ctx, child, prog) =>
                    prog == null ? child : const ColoredBox(color: BK.card2),
                // Gagal (mis. Maps Static API belum diaktifkan untuk key) →
                // kartu netral tetap bisa "Buka di Maps".
                errorBuilder: (_, _, _) => Container(
                  color: BK.card2,
                  alignment: Alignment.center,
                  child: const Icon(Icons.map_outlined, size: 30, color: BK.ink3),
                ),
              ),
              Positioned(
                left: 12,
                bottom: 10,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.95), borderRadius: BorderRadius.circular(BK.rPill)),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Icon(Icons.open_in_new_rounded, size: 15, color: BK.ink),
                    SizedBox(width: 5),
                    Text('Buka di Maps', style: BKText.hint.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
                  ]),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MapFallbackCard extends StatelessWidget {
  final String address;
  final VoidCallback? onOpenMaps;

  const _MapFallbackCard({
    required this.address,
    this.onOpenMaps,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: BK.accentSoft,
              borderRadius: BorderRadius.circular(BK.r14),
            ),
            child: const Icon(
              Icons.map_outlined,
              color: BK.accent,
              size: 22,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Peta belum tersedia',
                  style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 6),
                Text(
                  address.isNotEmpty
                      ? address
                      : 'Alamat belum diisi.',
                  style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.45),
                ),
                const SizedBox(height: 10),
                TextButton.icon(
                  onPressed: onOpenMaps,
                  icon: const Icon(Icons.open_in_new_rounded, size: 16),
                  label: const Text('Buka Maps'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
