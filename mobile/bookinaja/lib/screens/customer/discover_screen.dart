import '../../widgets/floating_nav_host.dart';
import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:provider/provider.dart';
import '../../realtime/realtime_bus.dart';
import '../../realtime/realtime_event.dart';
import '../../theme.dart';
import '../../utils/catalog_labels.dart';
import '../../ui/bk_image.dart';
import '../../ui/responsive.dart';
import '../../ui/toast.dart';
import '../../models/discovery.dart';
import '../../models/customer_booking.dart';
import '../../state/customer_shell_tab.dart';
import '../../state/discovery_controller.dart';
import '../../repositories/favorites_repository.dart';
import '../../repositories/reviews_repository.dart';
import '../../repositories/loyalty_repository.dart';
import 'customer_loyalty_screen.dart';
import '../../state/notifications_controller.dart';
import '../../state/my_bookings_controller.dart';
import 'customer_notifications_screen.dart';
import 'customer_auth_screen.dart';
import 'tenant_profile_screen.dart';
import 'table_scan_screen.dart';
import 'explore_map_screen.dart';
import '../../state/auth_controller.dart';
import '../../ui/mascot.dart';
import '../../ui/analytics.dart';

/// Tab **Jelajah** - satu feed gabungan tenant Booking & Makan, diurut terdekat
/// (Fase 1 rombak discovery ala app on-demand): location bar di atas, baris
/// ikon kategori sbg pintasan by-intent, lalu feed kartu horizontal dengan
/// badge jenis. Tanpa segmented Booking/Makan - jenis cukup dari badge kartu.
/// Lihat docs/kategori-bisnis-taxonomy.md.
class DiscoverScreen extends StatefulWidget {
  /// [isGuest] = dibuka dari Landing tanpa login (browse pra-login). Fitur yg
  /// butuh akun (favorit, lonceng, banner aktivitas) digate; feed & buka tenant
  /// tetap jalan. Auth muncul saat aksi (favorit / booking / order).
  ///
  /// [home] = Beranda curated (login): tanpa search/kategori/feed bisnis lain -
  /// isinya tempat langganan (kartu besar + loyalti), aktivitas, kartu loyalti.
  /// [placesOnly] = cuma daftar tempat langganan (sub-tab "Langganan").
  /// [embedded] = feed Jelajahi di dalam tab Tempat (tanpa baris sapaan).
  const DiscoverScreen({super.key, this.isGuest = false, this.home = false, this.placesOnly = false, this.embedded = false});
  final bool isGuest;
  final bool home;
  final bool placesOnly;
  final bool embedded;
  @override
  State<DiscoverScreen> createState() => _DiscoverScreenState();
}

class _DiscoverScreenState extends State<DiscoverScreen> {
  Set<String> _favIds = {};
  Map<String, ({double average, int count})> _ratings = {};
  List<LoyaltyCardView> _loyaltyCards = const []; // kartu loyalti (stempel+poin)
  // Tempat langganan: bisnis yg pernah dibooking/dipesan (termasuk unlisted).
  List<Map<String, dynamic>> _places = const [];
  bool _placesLoaded = false;
  bool _metaLoaded = false;
  String _category = ''; // '' = semua
  String _query = '';
  Position? _pos;
  bool _locating = false;
  StreamSubscription<RealtimeEvent>? _rtSub;
  Timer? _rtDebounce;

  @override
  void initState() {
    super.initState();
    // Funnel TTFV: masuk Discover (entry browse). Guest vs authed dipisah.
    AnalyticsService.instance.log('discover_view', {'guest': widget.isGuest});
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final c = context.read<DiscoveryController>();
      if (widget.home) {
        // Beranda curated: data personal saja (tanpa feed directory).
        if (!widget.placesOnly) {
          final mb = context.read<MyBookingsController>();
          if (mb.active.data == null) mb.loadActive();
        }
        _loadLoyalty();
        _loadPlaces();
        return;
      }
      if (c.state.data == null) c.load();
      _ensurePosition();
    });
    // Segarkan banner aktivitas saat status berubah live (Discover tetap mounted
    // di IndexedStack, jadi ini menjaga banner akurat lintas-tab).
    _rtSub = RealtimeBus.instance.events.listen((e) {
      if (widget.isGuest) return;
      final t = e.type.toLowerCase();
      if (!(t.startsWith('order.') || t.startsWith('booking.') || t.startsWith('payment.'))) return;
      _rtDebounce?.cancel();
      _rtDebounce = Timer(const Duration(milliseconds: 400), () {
        if (mounted) context.read<MyBookingsController>().silentReload();
      });
    });
  }

  @override
  void dispose() {
    _rtSub?.cancel();
    _rtDebounce?.cancel();
    super.dispose();
  }

  /// Ambil posisi untuk urutkan terdekat. [ask]=false (saat buka tab) TIDAK
  /// memunculkan dialog izin - hanya pakai izin yang sudah diberikan, jadi tab
  /// tak terasa "menyergap" izin. [ask]=true (tap location bar) baru minta izin
  /// secara eksplisit atas aksi user.
  Future<void> _ensurePosition({bool ask = false}) async {
    if (_pos != null || _locating) return;
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        if (!ask) return; // jangan minta izin tanpa aksi user
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) return;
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
    // Koordinat 0,0 = belum di-set (bukan lokasi nyata) → jangan tampilkan jarak
    // raksasa yang menyesatkan.
    if (lat.abs() < 0.0001 && lng.abs() < 0.0001) return null;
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
      // Favorit butuh akun → guest lewati (rating publik, tetap dimuat).
      final favs = widget.isGuest ? <String>{} : await favRepo.ids();
      final ratings = await reviewRepo.aggregates(ids);
      if (!mounted) return;
      setState(() {
        _favIds = favs;
        _ratings = ratings;
      });
    } catch (_) {}
  }

  /// Pra-login → buka auth; jika sukses, tutup Discover-guest agar mendarat di
  /// shell customer asli (yang sudah dirender ulang oleh AuthGate di bawah).
  Future<void> _promptGuestLogin() async {
    await Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const CustomerAuthScreen()),
    );
    if (!mounted) return;
    if (context.read<AuthController>().isCustomer) {
      Navigator.of(context).maybePop();
    }
  }

  Future<void> _toggleFav(String tenantId) async {
    // Guest: favorit butuh akun → arahkan login (aksi = titik commit).
    if (widget.isGuest) {
      _promptGuestLogin();
      return;
    }
    final repo = context.read<FavoritesRepository>();
    final wasFav = _favIds.contains(tenantId);
    setState(() {
      _favIds = {..._favIds};
      wasFav ? _favIds.remove(tenantId) : _favIds.add(tenantId);
    });
    try {
      wasFav ? await repo.remove(tenantId) : await repo.add(tenantId);
      if (mounted) {
        wasFav
            ? BkToast.info(context, 'Dihapus dari favorit')
            : BkToast.success(context, 'Ditambahkan ke favorit');
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _favIds = {..._favIds};
          wasFav ? _favIds.add(tenantId) : _favIds.remove(tenantId);
        });
        BkToast.error(context, 'Gagal memperbarui favorit', subtitle: 'Coba lagi.');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (widget.home) return _homeBody(context);
    final c = context.watch<DiscoveryController>();
    final all = c.state.data ?? const <TenantDirectoryItem>[];
    // Kategori dari seluruh tenant (bukan hasil filter) agar chip stabil walau
    // pencarian sedang menyaring feed.
    final categories = _categories(all);
    return Scaffold(
      backgroundColor: BK.bg,
      body: SafeArea(
        bottom: false,
        child: c.state.when(
          loading: () => Column(children: [
            _topBar(context),
            const Expanded(child: LoadingList()),
          ]),
          error: (e) => Column(children: [
            _topBar(context),
            Expanded(
              child: StateView(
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
            ),
          ]),
          data: (_) {
            _loadMeta(all);
            final filtered = _query.isEmpty
                ? all
                : all.where((t) {
                    if (t.name.toLowerCase().contains(_query)) return true;
                    if (t.businessCategory.toLowerCase().contains(_query)) return true;
                    return t.tags.any((tag) => tag.toLowerCase().contains(_query));
                  }).toList();
            final list = _pageList(filtered);
            return RefreshIndicator(
              color: BK.accent,
              onRefresh: () async {
                _metaLoaded = false;
                if (!widget.isGuest) _loadLoyalty();
                await c.load();
              },
              child: _feedScroll(context.isTablet, list, categories, all, filtered),
            );
          },
        ),
      ),
    );
  }

  /// Feed v2 (arah premium): header bersih (avatar+sapaan+search, ikut scroll)
  /// + kategori sticky + blok konteks (kartu aktivitas, banner scan, judul
  /// seksi) + daftar kartu tenant. Latar terang, kartu putih - tanpa hero band.
  Widget _feedScroll(
    bool tablet,
    List<TenantDirectoryItem> list,
    List<String> categories,
    List<TenantDirectoryItem> all,
    List<TenantDirectoryItem> filtered,
  ) {
    final browsing = _query.isEmpty && _category.isEmpty;
    final bottomPad = FloatingNavScope.reserveOf(context);
    return CustomScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverToBoxAdapter(child: _topBar(context)),
        // Filter kategori - sticky (nge-pin di bawah header saat scroll).
        if (categories.isNotEmpty)
          SliverPersistentHeader(
            pinned: true,
            delegate: _PinnedBar(
              height: 56,
              child: ColoredBox(
                color: BK.bg,
                child: Padding(
                  padding: const EdgeInsets.only(top: 10, bottom: 8),
                  child: _categoryRow(categories),
                ),
              ),
            ),
          ),
        // Blok konteks personal: kartu aktivitas + banner scan + judul seksi.
        if (browsing) SliverToBoxAdapter(child: _contextBlock(context)),
        if (list.isEmpty)
          SliverFillRemaining(hasScrollBody: false, child: _emptyBody(all))
        else
          SliverPadding(
            padding: EdgeInsets.fromLTRB(16, browsing ? 2 : 14, 16, bottomPad),
            sliver: tablet
                ? SliverGrid(
                    gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                      maxCrossAxisExtent: 460,
                      // Tinggi tile cukup utk kasus tertinggi (hero + nama +
                      // subline + lokasi + harga + chip kapabilitas). Kartu
                      // di-Align ke atas agar border memeluk konten & sisa
                      // ruang jadi gap grid, bukan ruang kosong di dalam kartu.
                      mainAxisExtent: 348,
                      crossAxisSpacing: 14,
                      mainAxisSpacing: 14,
                    ),
                    delegate: SliverChildBuilderDelegate(
                      (_, i) => Align(
                        alignment: Alignment.topCenter,
                        child: _cardFor(list[i]),
                      ),
                      childCount: list.length,
                    ),
                  )
                : SliverList.separated(
                    itemCount: list.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 14),
                    itemBuilder: (_, i) => _cardFor(list[i]),
                  ),
          ),
      ],
    );
  }

  /// Sapaan berdasarkan waktu (pagi/siang/sore/malam).
  String _greetingText() {
    final h = DateTime.now().hour;
    if (h < 11) return 'Selamat pagi,';
    if (h < 15) return 'Selamat siang,';
    if (h < 19) return 'Selamat sore,';
    return 'Selamat malam,';
  }

  /// Header v2: avatar/inisial + sapaan + (bell authed / Masuk guest), lalu
  /// search pill + tombol peta gelap, lalu baris lokasi yang bisa ditap.
  Widget _topBar(BuildContext context) {
    final auth = context.watch<AuthController>();
    final name = widget.isGuest ? '' : (auth.customer?.name ?? '').trim();
    final initial = name.isNotEmpty ? name[0].toUpperCase() : 'B';
    final on = _pos != null;
    final locLabel = _locating
        ? 'Mencari lokasi…'
        : (on ? 'Sekitar kamu' : 'Aktifkan lokasi terdekat');
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!widget.embedded)
          Row(
            children: [
              if (widget.isGuest && Navigator.of(context).canPop())
                Padding(
                  padding: const EdgeInsets.only(right: 4),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(BK.rPill),
                    onTap: () => Navigator.of(context).maybePop(),
                    child: const Padding(
                      padding: EdgeInsets.all(6),
                      child: Icon(Icons.arrow_back_rounded, color: BK.ink),
                    ),
                  ),
                ),
              Container(
                width: 46,
                height: 46,
                decoration: const BoxDecoration(
                  gradient: LinearGradient(colors: BK.accentGradient, begin: Alignment.topLeft, end: Alignment.bottomRight),
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: widget.isGuest
                    ? const Icon(Icons.explore_rounded, color: Colors.white, size: 22)
                    : Text(initial, style: BKText.h3.copyWith(color: Colors.white)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_greetingText(), style: BKText.bodySm.copyWith(color: BK.ink3, fontWeight: FontWeight.w500)),
                    Text(
                      widget.isGuest ? 'Jelajah tempat' : (name.isEmpty ? 'Kamu' : name),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.h3.copyWith(fontWeight: FontWeight.w800),
                    ),
                  ],
                ),
              ),
              if (widget.home) ...[
                Container(
                  decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.r14), boxShadow: BK.elev1),
                  child: IconButton(
                    tooltip: 'Scan QR meja',
                    onPressed: _openTableScan,
                    icon: const Icon(Icons.qr_code_scanner_rounded, color: BK.accent, size: 22),
                  ),
                ),
                const SizedBox(width: 8),
              ],
              if (widget.isGuest)
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: BK.accent,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
                    minimumSize: const Size(0, 0),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                  ),
                  onPressed: _promptGuestLogin,
                  child: const Text('Masuk', style: TextStyle(fontWeight: FontWeight.w800)),
                )
              else
                Container(
                  decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.r14), boxShadow: BK.elev1),
                  child: _NotificationBell(
                    unread: context.watch<NotificationsController>().unread,
                    color: BK.ink2,
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(builder: (_) => const CustomerNotificationsScreen()),
                    ),
                  ),
                ),
            ],
          ),
          if (!widget.home) ...[
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(child: _searchFieldV2()),
              const SizedBox(width: 10),
              // Scan QR meja - aksi sekunder (situasional, tak semua konteks),
              // jadi gaya ringan (card + aksen), bukan FAB dominan.
              InkWell(
                borderRadius: BorderRadius.circular(BK.r16),
                onTap: _openTableScan,
                child: Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(
                    color: BK.card,
                    borderRadius: BorderRadius.circular(BK.r16),
                    border: Border.all(color: BK.line),
                  ),
                  child: const Icon(Icons.qr_code_scanner_rounded, color: BK.accent, size: 20),
                ),
              ),
              const SizedBox(width: 10),
              InkWell(
                borderRadius: BorderRadius.circular(BK.r16),
                onTap: _openExploreMap,
                child: Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(color: BK.ink, borderRadius: BorderRadius.circular(BK.r16)),
                  child: const Icon(Icons.map_outlined, color: Colors.white, size: 20),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          InkWell(
            borderRadius: BorderRadius.circular(BK.rPill),
            onTap: _locating ? null : () => _ensurePosition(ask: true),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 2),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (_locating)
                    const SizedBox(width: 13, height: 13, child: CircularProgressIndicator(strokeWidth: 2, color: BK.accent))
                  else
                    Icon(on ? Icons.location_on_rounded : Icons.near_me_outlined, size: 15, color: BK.accent),
                  const SizedBox(width: 5),
                  Flexible(
                    child: Text(locLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
                  ),
                  const Icon(Icons.keyboard_arrow_down_rounded, size: 16, color: BK.ink3),
                ],
              ),
            ),
          ),
          ],
        ],
      ),
    );
  }

  /// Search pill v2 - putih, rounded, shadow lembut.
  Widget _searchFieldV2() => SizedBox(
        height: 48,
        child: DecoratedBox(
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(BK.r16), boxShadow: BK.elev1),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(BK.r16),
            child: TextField(
              onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
              style: BKText.bodyN,
              decoration: InputDecoration(
                hintText: 'Cari tempat, menu, layanan…',
                hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
                prefixIcon: const Icon(Icons.search, size: 20, color: BK.ink3),
                isDense: true,
                filled: true,
                fillColor: BK.card,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r16), borderSide: BorderSide.none),
                enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r16), borderSide: BorderSide.none),
                focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r16), borderSide: const BorderSide(color: BK.accent)),
              ),
            ),
          ),
        ),
      );

  /// Blok konteks (browse): aktivitas aktif (1=kartu penuh, >1=carousel),
  /// strip kartu stempel, lalu judul seksi. Koleksi digulung horizontal →
  /// tinggi home tetap walau aktivitas/stempel banyak.
  Widget _contextBlock(BuildContext context) {
    final children = <Widget>[];
    children.add(Padding(
      padding: const EdgeInsets.fromLTRB(20, 22, 20, 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Text('Populer di sekitarmu', style: BKText.h3.copyWith(fontWeight: FontWeight.w800)),
          ),
          GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: _openExploreMap,
            child: Row(children: [
              Text('Lihat semua', style: BKText.bodySm.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
              const Icon(Icons.chevron_right_rounded, size: 18, color: BK.accent),
            ]),
          ),
        ],
      ),
    ));
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: children);
  }

  /// Muat kartu loyalti (modul terpadu: stempel + poin) milik customer, diurut
  /// paling relevan: siap-tukar dulu, lalu stempel paling dekat hadiah.
  Future<void> _loadPlaces() async {
    final repo = context.read<FavoritesRepository>();
    try {
      final items = await repo.myPlaces();
      if (mounted) setState(() { _places = items; _placesLoaded = true; });
    } catch (_) {
      if (mounted) setState(() => _placesLoaded = true);
    }
    try {
      final ids = await repo.ids();
      if (mounted) setState(() => _favIds = ids);
    } catch (_) {}
  }

  static Color _brandOf(dynamic v) {
    final h = '${v ?? ''}'.replaceAll('#', '');
    if (h.length == 6) {
      final n = int.tryParse(h, radix: 16);
      if (n != null) return Color(0xFF000000 | n); // design-ok: warna brand tenant dinamis
    }
    return BK.accent;
  }

  /// Kartu tempat langganan bergaya landing bisnis: banner penuh + warna brand
  /// + logo, loyalti menyatu di kartu, CTA "Booking lagi".
  Widget _placeCard(Map<String, dynamic> p) {
    final id = '${p['tenant_id'] ?? ''}';
    final slug = '${p['slug'] ?? ''}';
    final name = '${p['name'] ?? ''}';
    final logo = '${p['logo_url'] ?? ''}';
    final banner = '${p['banner_url'] ?? ''}';
    final tagline = '${p['tagline'] ?? ''}';
    final city = '${p['city'] ?? ''}';
    final visits = (p['visits'] is num) ? (p['visits'] as num).toInt() : 0;
    final brand = _brandOf(p['brand_color']);
    LoyaltyCardView? l;
    for (final c in _loyaltyCards) {
      if (c.tenantId == id) { l = c; break; }
    }
    void open() => Navigator.of(context).push(MaterialPageRoute(
          builder: (_) => TenantProfileScreen(slug: slug, fallbackName: name),
        ));
    const white = Colors.white;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(24),
        child: Stack(children: [
          Positioned.fill(child: ColoredBox(color: brand)),
          if (banner.isNotEmpty) Positioned.fill(child: BkImage(banner, fit: BoxFit.cover)),
          Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [brand.withValues(alpha: 0.2), brand.withValues(alpha: 0.8), brand],
                  stops: const [0, 0.55, 1],
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(18),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: open,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Container(
                      width: 54,
                      height: 54,
                      decoration: BoxDecoration(color: white, borderRadius: BorderRadius.circular(BK.r16)),
                      clipBehavior: Clip.antiAlias,
                      alignment: Alignment.center,
                      padding: const EdgeInsets.all(4),
                      child: logo.isNotEmpty
                          ? BkImage(logo, fit: BoxFit.contain)
                          : Text(name.isNotEmpty ? name[0].toUpperCase() : '?',
                              style: BKText.h3.copyWith(color: brand, fontWeight: FontWeight.w900)),
                    ),
                    const Spacer(),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                      decoration: BoxDecoration(color: BK.ink.withValues(alpha: 0.3), borderRadius: BorderRadius.circular(BK.rPill)),
                      child: Text(visits > 1 ? '${visits}x ke sini' : 'Pernah ke sini',
                          style: BKText.captionN.copyWith(color: white, fontWeight: FontWeight.w700)),
                    ),
                  ]),
                  const SizedBox(height: 56),
                  if (tagline.isNotEmpty)
                    Text(tagline.toUpperCase(),
                        maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: BKText.captionN.copyWith(color: white.withValues(alpha: 0.85), fontWeight: FontWeight.w800, letterSpacing: 2)),
                  Text(name,
                      maxLines: 2, overflow: TextOverflow.ellipsis,
                      style: BKText.h2.copyWith(color: white, fontWeight: FontWeight.w900, height: 1.1)),
                  if (city.isNotEmpty)
                    Text(city, style: BKText.bodySm.copyWith(color: white.withValues(alpha: 0.85))),
                ]),
              ),
              if (l != null) ...[const SizedBox(height: 14), _placeLoyalty(l)],
              const SizedBox(height: 12),
              SizedBox(
                height: 44,
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: white,
                    foregroundColor: brand,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
                  ),
                  onPressed: open,
                  child: const Text('Booking lagi', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _placeLoyalty(LoyaltyCardView c) {
    const white = Colors.white;
    final isPoints = c.kind == 'points';
    final target = c.progressTarget ?? 0;
    final current = c.progressCurrent ?? 0;
    final rem = (target - current).clamp(0, target).toInt();
    final value = isPoints ? '${c.primaryValue} poin' : '${current.toInt()}/${target.toInt()} stempel';
    final sub = c.rewardReady
        ? 'Hadiah siap ditukar 🎁'
        : isPoints
            ? 'Kumpulkan poin tiap transaksi'
            : (rem <= 0 ? 'Siap ditukar! 🎉' : '$rem lagi dapat hadiah');
    return InkWell(
      borderRadius: BorderRadius.circular(BK.r16),
      onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerLoyaltyScreen())),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: white.withValues(alpha: 0.15),
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(color: white.withValues(alpha: 0.25)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            const Icon(Icons.loyalty_rounded, size: 16, color: white),
            const SizedBox(width: 6),
            Text('Kartu loyalti', style: BKText.captionN.copyWith(color: white, fontWeight: FontWeight.w700)),
            const Spacer(),
            Text(value, style: BKText.captionN.copyWith(color: white, fontWeight: FontWeight.w900)),
          ]),
          if (!isPoints && target > 0) ...[
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(BK.rPill),
              child: LinearProgressIndicator(
                value: c.rewardReady ? 1.0 : (current / target).clamp(0.0, 1.0),
                minHeight: 5,
                backgroundColor: white.withValues(alpha: 0.25),
                valueColor: const AlwaysStoppedAnimation(white),
              ),
            ),
          ],
          const SizedBox(height: 6),
          Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis,
              style: BKText.captionN.copyWith(color: white, fontWeight: FontWeight.w700)),
        ]),
      ),
    );
  }

  Future<void> _refreshHome() async {
    await Future.wait([_loadPlaces(), _loadLoyalty()]);
    if (!widget.placesOnly && mounted) await context.read<MyBookingsController>().silentReload();
  }

  /// Beranda curated / sub-tab Langganan.
  Widget _homeBody(BuildContext context) {
    final bottomPad = FloatingNavScope.reserveOf(context);
    final children = <Widget>[];
    if (!widget.placesOnly) {
      children.add(_topBar(context));
      final active = [...(context.watch<MyBookingsController>().active.data ?? const <CustomerBookingItem>[])];
      if (active.isNotEmpty) {
        active.sort((a, b) {
          final pa = a.needsAction ? 0 : 1, pb = b.needsAction ? 0 : 1;
          if (pa != pb) return pa - pb;
          final da = a.date, db = b.date;
          if (da == null && db == null) return 0;
          if (da == null) return 1;
          if (db == null) return -1;
          return da.compareTo(db);
        });
        children.add(_activitySection(context, active));
      }
    }
    if (!_placesLoaded) {
      children.add(const Padding(padding: EdgeInsets.only(top: 40), child: Center(child: CircularProgressIndicator())));
    } else if (_places.isEmpty) {
      children.add(Padding(
        padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
        child: Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
          child: Column(children: [
            Text('Belum ada tempat langganan', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
            const SizedBox(height: 6),
            Text('Bisnis yang kamu booking atau pesan akan muncul di sini, lengkap dengan kartu loyaltinya.',
                textAlign: TextAlign.center, style: BKText.bodySm.copyWith(color: BK.ink3)),
            const SizedBox(height: 14),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: () {
                CustomerShellTab.placesTab.value = 2;
                CustomerShellTab.go(CustomerShellTab.favorites);
              },
              child: const Text('Cari tempat'),
            ),
          ]),
        ),
      ));
    } else {
      if (!widget.placesOnly) {
        children.add(Padding(
          padding: const EdgeInsets.fromLTRB(20, 22, 20, 12),
          child: Text('Tempat langgananmu', style: BKText.h3.copyWith(fontWeight: FontWeight.w800)),
        ));
      } else {
        children.add(const SizedBox(height: 14));
      }
      children.add(Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Column(children: [for (final p in _places) _placeCard(p)]),
      ));
    }
    // Kartu loyalti dari bisnis yg tak ada di daftar langganan.
    if (!widget.placesOnly) {
      final ids = _places.map((p) => '${p['tenant_id']}').toSet();
      final others = _loyaltyCards.where((c) => !ids.contains(c.tenantId)).toList();
      if (others.isNotEmpty) {
        final saved = _loyaltyCards;
        _loyaltyCards = others;
        children.add(_loyaltyStrip(context));
        _loyaltyCards = saved;
      }
    }
    children.add(SizedBox(height: bottomPad + 16));
    final list = RefreshIndicator(
      onRefresh: _refreshHome,
      child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: EdgeInsets.zero, children: children),
    );
    if (widget.placesOnly) return list;
    return Scaffold(backgroundColor: BK.bg, body: SafeArea(bottom: false, child: list));
  }

  Future<void> _loadLoyalty() async {
    try {
      final cards = await context.read<LoyaltyRepository>().cards();
      if (!mounted) return;
      int rank(LoyaltyCardView c) => c.rewardReady ? 0 : 1;
      double remaining(LoyaltyCardView c) {
        if (c.kind == 'stamp' && c.progressTarget != null && c.progressCurrent != null) {
          return (c.progressTarget! - c.progressCurrent!).clamp(0, c.progressTarget!);
        }
        return 1e9; // non-stempel: setelah stempel
      }
      cards.sort((a, b) {
        final ra = rank(a), rb = rank(b);
        if (ra != rb) return ra - rb;
        return remaining(a).compareTo(remaining(b));
      });
      setState(() => _loyaltyCards = cards);
    } catch (_) {}
  }

  /// Aktivitas: 1 → kartu penuh; >1 → carousel horizontal (kartu berikutnya
  /// "ngintip") sehingga tinggi home tetap walau aktivitas banyak.
  Widget _activitySection(BuildContext context, List<CustomerBookingItem> active) {
    if (active.length == 1) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 18, 16, 0),
        child: _activityCardBody(context, active.first),
      );
    }
    final w = MediaQuery.of(context).size.width;
    final cardW = (w - 52).clamp(240.0, 360.0);
    return Padding(
      padding: const EdgeInsets.only(top: 18),
      child: SizedBox(
        height: 108,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
          physics: const BouncingScrollPhysics(),
          itemCount: active.length,
          separatorBuilder: (_, _) => const SizedBox(width: 12),
          itemBuilder: (_, i) => SizedBox(width: cardW, child: _activityCardBody(context, active[i])),
        ),
      ),
    );
  }

  /// Seksi loyalti ringkas - hanya SATU kartu paling relevan (siap-tukar/paling
  /// dekat hadiah) + chip "+N kartu lain". Seluruh seksi → layar Kartu Loyalti.
  /// Ringkas & skalabel: tak menumpuk semua kartu di home.
  Widget _loyaltyStrip(BuildContext context) {
    final top = _loyaltyCards.first;
    final more = _loyaltyCards.length - 1;
    void openAll() => Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => const CustomerLoyaltyScreen()),
        );
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
            child: Row(
              children: [
                Expanded(child: Text('Kartu Loyalti', style: BKText.h3.copyWith(fontWeight: FontWeight.w800))),
                GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: openAll,
                  child: Row(children: [
                    Text('Lihat semua', style: BKText.bodySm.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
                    const Icon(Icons.chevron_right_rounded, size: 18, color: BK.accent),
                  ]),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: _loyaltyCardFull(context, top, more, openAll),
          ),
        ],
      ),
    );
  }

  /// Kartu loyalti ringkas (satu, full-width) - kind-aware (stempel: progress &
  /// sisa hadiah; poin: saldo poin). Footer: chip "+N kartu lain" bila ada.
  Widget _loyaltyCardFull(
      BuildContext context, LoyaltyCardView c, int more, VoidCallback openAll) {
    final isPoints = c.kind == 'points';
    final target = c.progressTarget ?? 0;
    final current = c.progressCurrent ?? 0;
    final rem = (target - current).clamp(0, target).toInt();
    final pct = target > 0 ? (current / target).clamp(0.0, 1.0) : 0.0;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: openAll,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), boxShadow: BK.elev1),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(children: [
              Container(
                width: 36, height: 36,
                decoration: BoxDecoration(color: BK.goldSoft, borderRadius: BorderRadius.circular(BK.rSm)),
                child: const Icon(Icons.loyalty_rounded, size: 19, color: BK.gold),
              ),
              const SizedBox(width: 11),
              Expanded(
                child: Text(c.tenantName.isNotEmpty ? c.tenantName : 'Kartu Loyalti',
                    maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
              ),
              // Ringkasan angka kanan: poin → "N poin"; stempel → "x/target".
              Text(
                isPoints
                    ? '${c.primaryValue} poin'
                    : '${current.toInt()}/${target.toInt()}',
                style: BKText.bodySm.copyWith(color: BK.ink2, fontWeight: FontWeight.w700),
              ),
            ]),
            if (!isPoints) ...[
              const SizedBox(height: 12),
              ClipRRect(
                borderRadius: BorderRadius.circular(BK.rPill),
                child: LinearProgressIndicator(
                  value: c.rewardReady ? 1.0 : pct,
                  minHeight: 6,
                  backgroundColor: BK.card2,
                  valueColor: const AlwaysStoppedAnimation(BK.gold),
                ),
              ),
            ],
            const SizedBox(height: 8),
            Text(
              isPoints
                  ? (c.pointsValueRp > 0
                      ? '≈ Rp${rupiah(c.pointsValueRp)} buat diskon'
                      : 'Belanja untuk kumpulkan poin')
                  : (c.rewardReady ? 'Siap ditukar! 🎉' : (rem > 0 ? '$rem lagi gratis' : 'Kumpulkan stempel')),
              maxLines: 1, overflow: TextOverflow.ellipsis,
              style: BKText.caption.copyWith(color: BK.gold, fontWeight: FontWeight.w800),
            ),
            if (more > 0) ...[
              const SizedBox(height: 11),
              const Divider(height: 1, color: BK.line),
              const SizedBox(height: 10),
              Row(children: [
                Icon(Icons.style_rounded, size: 15, color: BK.ink3),
                const SizedBox(width: 6),
                Text('+$more kartu lain',
                    style: BKText.caption.copyWith(color: BK.ink2, fontWeight: FontWeight.w700)),
                const Spacer(),
                Text('Lihat semua', style: BKText.caption.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
                const Icon(Icons.chevron_right_rounded, size: 15, color: BK.accent),
              ]),
            ],
          ],
        ),
      ),
    );
  }

  /// Isi kartu aktivitas (tanpa margin luar) - dipakai single & carousel. Tap →
  /// pindah ke tab Aktivitas (detail penuh di sana).
  Widget _activityCardBody(BuildContext context, CustomerBookingItem b) {
    final t = b.date;
    final timeStr = t != null
        ? '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}'
        : '-';
    final eyebrow = b.isOrder ? 'PESANAN AKTIF' : 'BOOKING AKTIF';
    final title = b.tenantName.isNotEmpty ? b.tenantName : 'Aktivitasmu';
    final subParts = <String>[];
    if (b.tableLabel.isNotEmpty) subParts.add(b.tableLabel);
    if (b.resource.isNotEmpty) subParts.add(b.resource);
    subParts.add(b.isOrder ? b.fulfillmentLabel : 'Reservasi');
    return InkWell(
        borderRadius: BorderRadius.circular(BK.r22),
        onTap: () => CustomerShellTab.go(CustomerShellTab.bookings),
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            gradient: const LinearGradient(colors: [BK.heroTop, BK.heroBottom], begin: Alignment.centerLeft, end: Alignment.centerRight),
            borderRadius: BorderRadius.circular(BK.r22),
            boxShadow: [BoxShadow(color: BK.heroTop.withValues(alpha: .3), blurRadius: 24, offset: const Offset(0, 12))],
          ),
          child: Row(
            children: [
              // Jam besar + label (gaya boarding-pass) - dipisah garis tipis.
              if (t != null) ...[
                Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(timeStr, style: BKText.h2.copyWith(color: Colors.white, height: 1)),
                    const SizedBox(height: 3),
                    Text('Hari ini',
                        style: BKText.micro.copyWith(color: Colors.white70, fontWeight: FontWeight.w600, letterSpacing: .3)),
                  ],
                ),
                const SizedBox(width: 14),
                Container(width: 1, height: 40, color: Colors.white.withValues(alpha: .18)),
                const SizedBox(width: 14),
              ] else ...[
                Container(
                  width: 44, height: 44,
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: .14), borderRadius: BorderRadius.circular(BK.r14)),
                  child: const Icon(Icons.event_available_rounded, color: Colors.white, size: 22),
                ),
                const SizedBox(width: 14),
              ],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(children: [
                      Container(width: 7, height: 7, decoration: const BoxDecoration(color: BK.live, shape: BoxShape.circle)),
                      const SizedBox(width: 6),
                      Text(eyebrow, style: BKText.micro.copyWith(color: BK.liveSoft, fontWeight: FontWeight.w800, letterSpacing: .4)),
                    ]),
                    const SizedBox(height: 4),
                    Text(title, maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: BKText.h3.copyWith(color: Colors.white)),
                    const SizedBox(height: 2),
                    Text(subParts.join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: BKText.bodySm.copyWith(color: Colors.white.withValues(alpha: .78))),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Container(
                width: 34, height: 34,
                decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                child: const Icon(Icons.chevron_right_rounded, color: BK.accentDeep, size: 22),
              ),
            ],
          ),
        ),
      );
  }

  Widget _cardFor(TenantDirectoryItem t) => _TenantCard(
        t,
        isFavorite: _favIds.contains(t.id),
        rating: _ratings[t.id],
        distanceKm: _distanceKm(t.latitude, t.longitude),
        onToggleFav: () => _toggleFav(t.id),
      );

  /// Versi empty non-scroll untuk dipasang di SliverFillRemaining (scroll sudah
  /// dikelola CustomScrollView di luar).
  Widget _emptyBody(List<TenantDirectoryItem> all) {
    if (all.isEmpty) return _firstRunEmpty(context);
    if (_query.isNotEmpty || _category.isNotEmpty) {
      return const Padding(
        padding: EdgeInsets.only(top: 40),
        child: StateView(
          mascot: MascotPose.noResult,
          icon: Icons.search_off,
          color: BK.ink3,
          title: 'Tidak ketemu',
          hint: 'Coba kata kunci / kategori lain.',
        ),
      );
    }
    return _firstRunEmpty(context);
  }

  /// Daftar tenant terfilter kategori + diurut terdekat bila ada posisi.
  List<TenantDirectoryItem> _pageList(List<TenantDirectoryItem> filtered) {
    var list = _category.isEmpty
        ? filtered
        : filtered.where((t) => t.businessCategory == _category).toList();
    if (_pos != null) {
      list = [...list]..sort((a, b) {
          final da = _distanceKm(a.latitude, a.longitude) ?? double.infinity;
          final db = _distanceKm(b.latitude, b.longitude) ?? double.infinity;
          return da.compareTo(db);
        });
    }
    return list;
  }

  /// First-run jujur saat direktori benar-benar kosong: bukan menyalahkan user
  /// ("coba kata kunci lain"), tapi menjelaskan & mengarahkan ke jalur utama
  /// B2B2C - buka lewat QR/link dari tempatnya.
  Widget _firstRunEmpty(BuildContext context) {
    return StateView(
      mascot: MascotPose.happy,
      icon: Icons.qr_code_scanner_rounded,
      color: BK.accent,
      title: 'Belum ada tempat di sekitarmu',
      hint: 'Kamu bisa langsung pesan/booking dengan membuka QR atau link '
          'yang dibagikan tempatnya. Daftar tempat di sini akan bertambah '
          'seiring makin banyak yang bergabung.',
      action: OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
          foregroundColor: BK.accent,
          side: const BorderSide(color: BK.accent),
        ),
        onPressed: () => context.read<DiscoveryController>().load(),
        icon: const Icon(Icons.refresh_rounded, size: 18),
        label: const Text('Muat ulang'),
      ),
    );
  }

  /// Satu pintu peta: tombol peta header & "Lihat semua" → Jelajah peta yang
  /// sama (peta interaktif + sheet kartu tenant via `_cardFor`).
  void _openExploreMap() {
    final items = context.read<DiscoveryController>().state.data ?? const <TenantDirectoryItem>[];
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => ExploreMapScreen(
        tenants: items,
        cardBuilder: _cardFor,
        userLat: _pos?.latitude,
        userLng: _pos?.longitude,
      ),
    ));
  }

  /// Buka pemindai QR meja (aksi sekunder). TableScanScreen menangani navigasi
  /// ke menu dine-in sendiri setelah QR terbaca.
  void _openTableScan() {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const TableScanScreen()),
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

  /// Baris pintasan kategori - pill inline (ikon + label sejajar), konsisten
  /// dengan sisi web. "Semua" di depan mereset filter. Ikon & warna diturunkan
  /// dari kategori kanonik (booking=biru, makan=oranye).
  Widget _categoryRow(List<String> categories) {
    return SizedBox(
      height: 38,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        children: [
          _catPill(
            label: 'Semua',
            icon: Icons.apps_rounded,
            makan: false,
            active: _category.isEmpty,
            onTap: () => setState(() => _category = ''),
          ),
          for (final cat in categories)
            _catPill(
              label: _catShortLabel(cat),
              icon: _catIcon(cat),
              makan: _catIsMakan(cat),
              active: _category == cat,
              onTap: () => setState(() => _category = _category == cat ? '' : cat),
            ),
        ],
      ),
    );
  }

  // Chip filter rounded-rect (sudut rSm/12) - ramping & flat, bukan kapsul
  // bulat. Inaktif: putih + garis tipis, ikon beraksen, teks ink2. Aktif:
  // terisi aksen penuh, ikon+teks putih, bayangan aksen lembut.
  Widget _catPill({
    required String label,
    required IconData icon,
    required bool makan,
    required bool active,
    required VoidCallback onTap,
  }) {
    final color = makan ? BK.makan : BK.accent;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(BK.rSm),
          boxShadow: active
              ? [BoxShadow(color: color.withValues(alpha: 0.28), blurRadius: 12, offset: const Offset(0, 4))]
              : null,
        ),
        child: Material(
          color: active ? color : BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          child: InkWell(
            borderRadius: BorderRadius.circular(BK.rSm),
            onTap: onTap,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(BK.rSm),
                border: active ? null : Border.all(color: BK.line),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, size: 16, color: active ? Colors.white : color),
                  const SizedBox(width: 6),
                  Text(
                    label,
                    style: BKText.bodySm.copyWith(
                      fontWeight: active ? FontWeight.w700 : FontWeight.w600,
                      color: active ? Colors.white : BK.ink2,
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
}

/// Kategori F&B kanonik → diwarnai oranye "Makan"; sisanya biru "Booking".
// Satu sumber kebenaran set F&B: utils/catalog_labels.dart (isMakanCategory).
bool _catIsMakan(String key) => isMakanCategory(key);

/// Ikon Material per kategori kanonik (sinkron dgn taxonomy backend).
IconData _catIcon(String key) {
  switch (key) {
    case 'gaming_hub':
      return Icons.sports_esports_rounded;
    case 'sport_center':
      return Icons.sports_soccer_rounded;
    case 'creative_space':
      return Icons.palette_rounded;
    case 'social_space':
      return Icons.weekend_rounded;
    case 'cafe':
      return Icons.local_cafe_rounded;
    case 'restaurant':
      return Icons.restaurant_rounded;
    case 'rumah_makan':
      return Icons.rice_bowl_rounded;
    case 'fast_food':
      return Icons.lunch_dining_rounded;
    case 'bakery':
      return Icons.bakery_dining_rounded;
    case 'kedai_minuman':
      return Icons.local_drink_rounded;
    case 'catering':
      return Icons.set_meal_rounded;
    case 'warung_kopi':
      return Icons.emoji_food_beverage_rounded;
    case 'food_truck':
      return Icons.local_shipping_rounded;
    default:
      return Icons.storefront_rounded;
  }
}

/// Label pendek untuk pintasan (chip icon row) - beda dari label kanonik panjang.
String _catShortLabel(String key) {
  switch (key) {
    case 'gaming_hub':
      return 'Gaming';
    case 'sport_center':
      return 'Olahraga';
    case 'creative_space':
      return 'Studio';
    case 'social_space':
      return 'Sosial';
    case 'cafe':
      return 'Cafe';
    case 'restaurant':
      return 'Resto';
    case 'rumah_makan':
      return 'Warung';
    case 'fast_food':
      return 'Cepat Saji';
    case 'bakery':
      return 'Bakery';
    case 'kedai_minuman':
      return 'Minuman';
    case 'catering':
      return 'Katering';
    case 'warung_kopi':
      return 'Warkop';
    case 'food_truck':
      return 'Food Truck';
    default:
      return key
          .replaceAll('_', ' ')
          .split(' ')
          .map((w) => w.isEmpty ? w : '${w[0].toUpperCase()}${w.substring(1)}')
          .join(' ');
  }
}

/// Status buka/tutup dari jam operasional "HH:MM". null bila jam tak lengkap.
/// Mendukung jam tutup lewat tengah malam (close <= open).
bool? _isOpenNow(String openTime, String closeTime) {
  int? toMin(String v) {
    final p = v.split(':');
    if (p.length < 2) return null;
    final h = int.tryParse(p[0]), m = int.tryParse(p[1]);
    if (h == null || m == null) return null;
    return h * 60 + m;
  }
  final open = toMin(openTime), close = toMin(closeTime);
  if (open == null || close == null) return null;
  final now = DateTime.now();
  final cur = now.hour * 60 + now.minute;
  return close <= open ? (cur >= open || cur < close) : (cur >= open && cur < close);
}

/// Lonceng notifikasi di header - badge unread. Entry utama ke pusat notifikasi
/// dari home, menggantikan badge di tab Profil yang sulit ditemukan.
class _NotificationBell extends StatelessWidget {
  final int unread;
  final VoidCallback onTap;
  final Color color;
  const _NotificationBell({required this.unread, required this.onTap, this.color = BK.ink2});

  @override
  Widget build(BuildContext context) {
    return IconButton(
      onPressed: onTap,
      tooltip: 'Notifikasi',
      icon: unread > 0
          ? Badge(
              label: Text(unread > 9 ? '9+' : '$unread'),
              child: Icon(Icons.notifications_none_rounded, color: color),
            )
          : Icon(Icons.notifications_none_rounded, color: color),
    );
  }
}

/// Bar sticky tinggi tetap (filter kategori / judul seksi) - nge-pin di bawah
/// hero sehingga hanya daftar kartu yang menggulung.
class _PinnedBar extends SliverPersistentHeaderDelegate {
  final double height;
  final Widget child;
  const _PinnedBar({required this.height, required this.child});

  @override
  double get maxExtent => height;
  @override
  double get minExtent => height;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlapsContent) =>
      SizedBox.expand(child: child);

  @override
  bool shouldRebuild(_PinnedBar old) => old.height != height || old.child != child;
}

/// Kartu tenant horizontal (Fase 1 rombak): thumbnail kiri + info kanan, badge
/// jenis + rating + jarak + status buka. Padat, cepat dipindai - pengganti kartu
/// gambar-atas 16:9.
class _TenantCard extends StatelessWidget {
  final TenantDirectoryItem t;
  final bool isFavorite;
  final ({double average, int count})? rating;
  final double? distanceKm;
  final VoidCallback onToggleFav;
  const _TenantCard(this.t, {required this.isFavorite, required this.rating, this.distanceKm, required this.onToggleFav});

  /// (label, warna, latar) badge jenis: Booking / Makan / keduanya.
  (String, Color) get _typeBadge => t.isMakanOnly
      ? ('Makan', BK.makan)
      : t.isHybrid
          ? ('Booking · Makan', BK.accent)
          : ('Booking', BK.accent);

  @override
  Widget build(BuildContext context) {
    final hasRating = rating != null && rating!.count > 0;
    final (badgeLabel, badgeColor) = _typeBadge;
    final open = _isOpenNow(t.openTime, t.closeTime);
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => TenantProfileScreen(slug: t.slug, fallbackName: t.name)),
      ),
      // Kartu hero: foto besar full-bleed di atas + info di bawah. `clipBehavior`
      // memastikan sudut foto ikut membulat mengikuti kartu.
      child: Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.line),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _heroArea(badgeLabel, badgeColor),
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 13, 14, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(t.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.h3),
                      ),
                      if (hasRating) ...[
                        const SizedBox(width: 8),
                        const Icon(Icons.star_rounded, size: 15, color: BK.pend),
                        const SizedBox(width: 2),
                        Text(rating!.average.toStringAsFixed(1),
                            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800)),
                        Text(' (${rating!.count})', style: BKText.hintN),
                      ],
                    ],
                  ),
                  const SizedBox(height: 3),
                  _subLine(open),
                  if (t.locationLabel.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        const Icon(Icons.place_outlined, size: 13, color: BK.ink3),
                        const SizedBox(width: 3),
                        Expanded(
                          child: Text(
                            t.locationLabel,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: BKText.captionN,
                          ),
                        ),
                      ],
                    ),
                  ],
                  if (t.startingPrice > 0) ...[
                    const SizedBox(height: 7),
                    Text.rich(TextSpan(children: [
                      const TextSpan(text: 'mulai ', style: BKText.hintN),
                      TextSpan(text: 'Rp${rupiah(t.startingPrice)}',
                          style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800)),
                    ])),
                  ],
                  ..._capabilityChips(),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Area foto hero (tinggi tetap) + overlay: badge jenis (kiri-atas), favorit
  /// (kanan-atas), promo (kiri-bawah). Bila tenant belum punya foto layak
  /// (`hasHeroPhoto` false), tampilkan fallback logo-di-tengah agar tak crop.
  Widget _heroArea(String badgeLabel, Color badgeColor) {
    return SizedBox(
      height: 190,
      width: double.infinity,
      child: Stack(
        fit: StackFit.expand,
        children: [
          if (t.hasHeroPhoto)
            BkImage(t.heroImage, cdnWidth: 640, fit: BoxFit.cover, error: _imgFallback())
          else
            _imgFallback(),
          // Badge jenis di atas scrim gelap → kebaca di foto terang/gelap.
          Positioned(
            top: 10,
            left: 10,
            child: _overlayBadge(badgeLabel, badgeColor),
          ),
          Positioned(
            top: 8,
            right: 8,
            child: GestureDetector(
              onTap: onToggleFav,
              behavior: HitTestBehavior.opaque,
              child: Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(
                  color: Colors.black.withValues(alpha: 0.32),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  isFavorite ? Icons.favorite : Icons.favorite_border,
                  size: 18,
                  color: isFavorite ? BK.crit : Colors.white,
                ),
              ),
            ),
          ),
          if (t.promoLabel.isNotEmpty)
            Positioned(
              bottom: 10,
              left: 10,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.black.withValues(alpha: 0.55),
                  borderRadius: BorderRadius.circular(BK.rPill),
                ),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.local_fire_department_rounded, size: 12, color: Colors.white),
                  const SizedBox(width: 4),
                  Text(t.promoLabel,
                      style: BKText.micro.copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
                ]),
              ),
            ),
        ],
      ),
    );
  }

  /// Badge jenis di atas foto: teks putih pada scrim gelap (bukan tint lembut)
  /// agar kontras di foto apa pun.
  Widget _overlayBadge(String label, Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
        decoration: BoxDecoration(
          color: Colors.black.withValues(alpha: 0.55),
          borderRadius: BorderRadius.circular(BK.rPill),
        ),
        child: Text(label, style: BKText.micro.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
      );

  /// Chip kapabilitas - apa yang bisa dilakukan customer di tempat ini
  /// (Booking / Pesan di meja / Pesan online), diturunkan dari field asli
  /// direktori. Biru = booking, oranye = makan (F&B).
  List<Widget> _capabilityChips() {
    final chips = <Widget>[];
    if (t.offersBooking) chips.add(_chip('Booking', BK.accent, BK.accentSoft));
    if (t.offersDinein) {
      chips.add(_chip('Pesan di meja', BK.friction, BK.friction.withValues(alpha: 0.14)));
    } else if (t.offersCatalog) {
      chips.add(_chip('Pesan online', BK.friction, BK.friction.withValues(alpha: 0.14)));
    }
    if (chips.isEmpty) return const [];
    return [
      const SizedBox(height: 10),
      Wrap(spacing: 6, runSpacing: 6, children: chips),
    ];
  }

  Widget _chip(String label, Color fg, Color bg) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(BK.r8)),
        child: Text(label,
            style: BKText.micro.copyWith(color: fg, fontWeight: FontWeight.w700)),
      );

  /// Baris sekunder tenang: kategori · jarak · status buka. Satu Text yang
  /// meng-ellipsis → aman dari overflow di kartu sempit.
  Widget _subLine(bool? open) {
    final spans = <InlineSpan>[];
    void sep() {
      if (spans.isNotEmpty) spans.add(const TextSpan(text: '  ·  '));
    }
    if (t.businessCategory.isNotEmpty) {
      spans.add(TextSpan(text: _catShortLabel(t.businessCategory)));
    }
    // Jarak konyol (>1000 km) = GPS belum akurat / emulator → sembunyikan.
    if (distanceKm != null && distanceKm! <= 1000) {
      sep();
      spans.add(TextSpan(text: '${distanceKm!.toStringAsFixed(1)} km'));
    }
    if (open != null) {
      sep();
      spans.add(TextSpan(
        text: open ? 'Buka' : 'Tutup',
        style: TextStyle(color: open ? BK.live : BK.ink3, fontWeight: FontWeight.w700),
      ));
    }
    if (spans.isEmpty) return const SizedBox.shrink();
    return Text.rich(TextSpan(style: BKText.captionN, children: spans),
        maxLines: 1, overflow: TextOverflow.ellipsis);
  }

  /// Fallback area foto: kalau ada logo, tampilkan di tengah (contain, tak
  /// ter-crop); kalau tidak, inisial nama pada latar lembut.
  Widget _imgFallback() => Container(
        color: BK.card2,
        alignment: Alignment.center,
        child: t.logoUrl.isNotEmpty
            ? Padding(
                padding: const EdgeInsets.all(28),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(BK.r14),
                  child: BkImage(t.logoUrl, cdnWidth: 200, fit: BoxFit.contain, error: _initial()),
                ),
              )
            : _initial(),
      );

  Widget _initial() => Center(
        child: Text(
          t.name.trim().isNotEmpty ? t.name.trim()[0].toUpperCase() : '?',
          style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, color: BK.ink3),
        ),
      );
}
