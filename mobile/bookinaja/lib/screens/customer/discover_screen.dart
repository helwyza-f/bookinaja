import '../../widgets/floating_nav_host.dart';
import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:provider/provider.dart';
import '../../realtime/realtime_bus.dart';
import '../../realtime/realtime_event.dart';
import '../../theme.dart';
import '../../ui/bk_image.dart';
import '../../ui/responsive.dart';
import '../../ui/toast.dart';
import '../../models/discovery.dart';
import '../../state/discovery_controller.dart';
import '../../repositories/favorites_repository.dart';
import '../../repositories/reviews_repository.dart';
import '../../state/notifications_controller.dart';
import '../../state/my_bookings_controller.dart';
import 'customer_notifications_screen.dart';
import 'customer_auth_screen.dart';
import 'tenant_profile_screen.dart';
import 'tenant_map_screen.dart';
import 'explore_map_screen.dart';
import 'table_scan_screen.dart';
import '../../state/auth_controller.dart';
import '../../ui/mascot.dart';
import '../../ui/analytics.dart';

/// Tab **Jelajah** — satu feed gabungan tenant Booking & Makan, diurut terdekat
/// (Fase 1 rombak discovery ala app on-demand): location bar di atas, baris
/// ikon kategori sbg pintasan by-intent, lalu feed kartu horizontal dengan
/// badge jenis. Tanpa segmented Booking/Makan — jenis cukup dari badge kartu.
/// Lihat docs/kategori-bisnis-taxonomy.md.
class DiscoverScreen extends StatefulWidget {
  /// [isGuest] = dibuka dari Landing tanpa login (browse pra-login). Fitur yg
  /// butuh akun (favorit, lonceng, banner aktivitas) digate; feed & buka tenant
  /// tetap jalan. Auth muncul saat aksi (favorit / booking / order).
  const DiscoverScreen({super.key, this.isGuest = false});
  final bool isGuest;
  @override
  State<DiscoverScreen> createState() => _DiscoverScreenState();
}

class _DiscoverScreenState extends State<DiscoverScreen> {
  Set<String> _favIds = {};
  Map<String, ({double average, int count})> _ratings = {};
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
      if (c.state.data == null) c.load();
      // Aktivitas (authed) hanya untuk sesi login — guest tak punya akun.
      if (!widget.isGuest) {
        final mb = context.read<MyBookingsController>();
        if (mb.active.data == null) mb.loadActive();
      }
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
  /// memunculkan dialog izin — hanya pakai izin yang sudah diberikan, jadi tab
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

  // Tinggi hero: mengembang (pita aksen + sapaan + search) → menyusut jadi
  // baris lokasi + search bar biasa yang nge-pin di atas.
  // Tinggi mengembang dibuat lega → menyisakan ruang di pita aksen untuk
  // background image "Mau ke mana hari ini?" (rencana). Menyusut jadi bar +
  // search yang nge-pin.
  static const double _kHeroMax = 256;
  // Cukup tinggi agar saat collapse tetap ada jarak biru antara search & lip
  // sheet (search ~56..100, lip mulai di 116).
  static const double _kHeroMin = 140;

  @override
  Widget build(BuildContext context) {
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
            SizedBox(height: _kHeroMax, child: _heroBox(0)),
            const Expanded(child: LoadingList()),
          ]),
          error: (e) => Column(children: [
            SizedBox(height: _kHeroMax, child: _heroBox(0)),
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
                await c.load();
              },
              child: _feedScroll(context.isTablet, list, categories, all, filtered),
            );
          },
        ),
      ),
    );
  }

  /// Feed: satu CustomScrollView di atas sheet putih — hero collapsing (pinned)
  /// + kategori + daftar kartu. HP: satu kolom. Tablet: grid multi-kolom.
  /// Search ikut menggulung lalu nge-pin di atas pita aksen.
  Widget _feedScroll(
    bool tablet,
    List<TenantDirectoryItem> list,
    List<String> categories,
    List<TenantDirectoryItem> all,
    List<TenantDirectoryItem> filtered,
  ) {
    final browsing = _query.isEmpty && _category.isEmpty;
    final bottomPad = FloatingNavScope.reserveOf(context);
    // Konten duduk di atas sheet putih (seperti referensi); hero menutupinya di
    // atas dengan sudut membulat via `_heroBox`.
    return ColoredBox(
      color: BK.card,
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          SliverPersistentHeader(
            pinned: true,
            delegate: _HeroHeaderDelegate(
              maxExtent: _kHeroMax,
              minExtent: _kHeroMin,
              builder: (t) => _heroBox(t),
            ),
          ),
          // Filter kategori — sticky (ikut nge-pin di bawah hero).
          if (categories.isNotEmpty)
            SliverPersistentHeader(
              pinned: true,
              delegate: _PinnedBar(
                height: 90,
                child: ColoredBox(
                  color: BK.card,
                  child: Padding(
                    padding: const EdgeInsets.only(top: 6, bottom: 2),
                    child: _categoryRow(categories),
                  ),
                ),
              ),
            ),
          if (list.isEmpty)
            SliverFillRemaining(hasScrollBody: false, child: _emptyBody(all))
          else ...[
            // Judul seksi — sticky juga; hanya saat browse (tanpa filter aktif).
            if (browsing)
              SliverPersistentHeader(
                pinned: true,
                delegate: _PinnedBar(
                  height: 44,
                  child: ColoredBox(
                    color: BK.card,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text('Populer di sekitarmu', style: BKText.h3),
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
                    ),
                  ),
                ),
              ),
            SliverPadding(
              padding: EdgeInsets.fromLTRB(16, 8, 16, bottomPad),
              sliver: tablet
                  ? SliverGrid(
                      gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                        maxCrossAxisExtent: 460,
                        mainAxisExtent: 310,
                        crossAxisSpacing: 12,
                        mainAxisSpacing: 12,
                      ),
                      delegate: SliverChildBuilderDelegate(
                        (_, i) => _cardFor(list[i]),
                        childCount: list.length,
                      ),
                    )
                  : SliverList.separated(
                      itemCount: list.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 10),
                      itemBuilder: (_, i) => _cardFor(list[i]),
                    ),
            ),
          ],
        ],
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

  /// Visual hero pada progres collapse [t] (0 = mengembang, 1 = menyusut penuh).
  /// Pita aksen tetap (brand), sapaan + sheet putih memudar saat menyusut, dan
  /// search bar (straddle di tepi sheet putih) naik lalu nge-pin jadi bar biasa.
  Widget _heroBox(double t) {
    // Sheet putih yang "mengintip" naik ke pita aksen; sudut atas membulat halus
    // (referensi). Search duduk pas di tepi atas sheet → tak ada strip biru di
    // bawahnya. Konten setelah header lanjut putih mulus.
    // Lip sheet putih (rounded top) mulai BERSIH di bawah search, full-width —
    // search sepenuhnya di area biru agar tak ada cuil biru di sisi search.
    const sheetPeek = 24.0;
    // Sapaan memudar cepat agar tak jadi "teks hantu" saat search naik menimpanya.
    final greetOpacity = (1 - t * 2.5).clamp(0.0, 1.0);
    // Search di-anchor dari ATAS (di bawah baris lokasi), turun saat mengembang
    // (ada ruang sapaan) → naik mendekat saat menyusut, tanpa pernah menutup
    // baris lokasi. 136 (mengembang) → 56 (menyusut, tepat di bawah lokasi).
    final searchTop = 178 - 122 * t;
    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          colors: BK.accentGradient,
          begin: Alignment.bottomLeft,
          end: Alignment.topRight,
        ),
      ),
      child: ClipRect(
        child: Stack(
          children: [
            // TODO(hero-image): taruh Image.network background di sini
            // (Positioned.fill) + scrim gelap tipis agar teks putih tetap kebaca.
            // Sheet putih rounded yang menutup naik ke pita aksen.
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              height: sheetPeek,
              // Solid (tak ikut memudar) → sheet tak terlihat "hilang" saat scroll.
              child: const DecoratedBox(
                decoration: BoxDecoration(
                  color: BK.card,
                  borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
                ),
              ),
            ),
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              child: _locationBar(context, fg: Colors.white, fg2: Colors.white70, t: 0),
            ),
            // Sapaan (kiri) + maskot (kanan) mengisi pita aksen; dua-duanya
            // memudar saat header menyusut.
            Positioned(
              top: 86,
              left: 20,
              right: 128,
              child: Opacity(
                opacity: greetOpacity,
                child: const Text(
                  'Mau ke mana\nhari ini?',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: Colors.white, fontSize: 27, fontWeight: FontWeight.w800, height: 1.12),
                ),
              ),
            ),
            Positioned(
              top: 60,
              right: 12,
              child: Opacity(
                opacity: greetOpacity,
                child: const Mascot(pose: MascotPose.explore, size: 116),
              ),
            ),
            // Search sepenuhnya di pita aksen; ada jarak biru tipis ke sheet
            // putih di bawahnya → sudut membulat sheet full-width & bersih.
            Positioned(
              left: 16,
              right: 16,
              top: searchTop,
              child: _heroSearchField(),
            ),
          ],
        ),
      ),
    );
  }

  /// Search bar pil putih + shadow — terbaca baik di atas pita aksen maupun bg.
  Widget _heroSearchField() => SizedBox(
        height: 44,
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.rPill),
            boxShadow: BK.elev1,
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(BK.rPill),
            child: TextField(
              onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
              style: BKText.bodyN,
              decoration: InputDecoration(
                hintText: 'Cari tempat / kategori…',
                hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
                prefixIcon: const Icon(Icons.search, size: 19, color: BK.ink3),
                isDense: true,
                contentPadding: const EdgeInsets.symmetric(vertical: 0),
                filled: true,
                fillColor: BK.card,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rPill), borderSide: BorderSide.none),
                enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rPill), borderSide: BorderSide.none),
                focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rPill), borderSide: const BorderSide(color: BK.accent)),
              ),
            ),
          ),
        ),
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
  /// B2B2C — buka lewat QR/link dari tempatnya.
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

  /// Location bar di atas — menggabungkan identitas lokasi + sort terdekat.
  /// Tap → minta izin lokasi (aksi eksplisit user). Guest: tombol "Masuk"
  /// menggantikan lonceng. Kembali (guest dari landing) tetap tersedia.
  void _openMap(BuildContext context) {
    final items = context.read<DiscoveryController>().state.data ?? const <TenantDirectoryItem>[];
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => TenantMapScreen(
        tenants: items,
        userLat: _pos?.latitude,
        userLng: _pos?.longitude,
      ),
    ));
  }

  /// "Lihat semua" → Jelajah peta: peta interaktif + sheet berisi kartu tenant
  /// (kartu sama seperti feed via `_cardFor`).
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

  /// [fg] = warna teks/ikon utama, [fg2] = ikon sekunder, [t] = progres collapse
  /// (menentukan gaya tombol Masuk: putih-di-aksen saat mengembang → aksen biasa
  /// saat menyusut).
  Widget _locationBar(BuildContext context, {required Color fg, required Color fg2, required double t}) {
    final on = _pos != null;
    final onAccent = t < 0.5; // masih di atas pita aksen
    final label = _locating
        ? 'Mencari lokasi…'
        // Ringkas agar muat di header (ada ikon peta/QR + tombol Masuk).
        : on
            ? 'Sekitar kamu'
            : 'Aktifkan lokasi';
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 10, 8, 8),
      child: Row(
        children: [
          if (widget.isGuest && Navigator.of(context).canPop())
            IconButton(
              visualDensity: VisualDensity.compact,
              icon: Icon(Icons.arrow_back_rounded, color: fg),
              onPressed: () => Navigator.of(context).maybePop(),
            ),
          Expanded(
            child: InkWell(
              borderRadius: BorderRadius.circular(BK.rPill),
              onTap: _locating ? null : () => _ensurePosition(ask: true),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                child: Row(
                  children: [
                    if (_locating)
                      SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: fg))
                    else
                      Icon(on ? Icons.location_on_rounded : Icons.near_me_outlined, size: 18, color: fg),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800, color: fg)),
                    ),
                    const SizedBox(width: 2),
                    Icon(Icons.keyboard_arrow_down_rounded, size: 18, color: fg2),
                  ],
                ),
              ),
            ),
          ),
          // Scan QR meja — supaya customer Android tak bergantung kamera bawaan OS
          // (banyak yg tak bisa baca QR). Buka app → scan → konteks meja masuk.
          IconButton(
            visualDensity: VisualDensity.compact,
            tooltip: 'Scan meja',
            icon: Icon(Icons.qr_code_scanner_rounded, color: fg2),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const TableScanScreen()),
            ),
          ),
          // Fitur sekunder: lihat bisnis terdaftar di peta. Sengaja ikon kecil di
          // header (bukan fitur utama) — feed tetap jadi sorotan.
          IconButton(
            visualDensity: VisualDensity.compact,
            tooltip: 'Lihat di peta',
            icon: Icon(Icons.map_outlined, color: fg2),
            onPressed: () => _openMap(context),
          ),
          if (widget.isGuest)
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: onAccent ? Colors.white : BK.accent,
                foregroundColor: onAccent ? BK.accent : Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                minimumSize: const Size(0, 0),
              ),
              onPressed: _promptGuestLogin,
              child: const Text('Masuk', style: TextStyle(fontWeight: FontWeight.w800)),
            )
          else
            _NotificationBell(
              unread: context.watch<NotificationsController>().unread,
              color: fg2,
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const CustomerNotificationsScreen()),
              ),
            ),
        ],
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

  /// Baris pintasan kategori — ikon bulat by-intent (Gaming, Olahraga, Cafe…),
  /// menggantikan chip teks. "Semua" di depan mereset filter. Ikon & warna
  /// diturunkan dari kategori kanonik (booking=biru, makan=oranye).
  Widget _categoryRow(List<String> categories) {
    return SizedBox(
      height: 82,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        children: [
          _catBubble(
            key: '',
            label: 'Semua',
            icon: Icons.apps_rounded,
            makan: false,
            active: _category.isEmpty,
            onTap: () => setState(() => _category = ''),
          ),
          for (final cat in categories)
            _catBubble(
              key: cat,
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

  Widget _catBubble({
    required String key,
    required String label,
    required IconData icon,
    required bool makan,
    required bool active,
    required VoidCallback onTap,
  }) {
    final color = makan ? BK.makan : BK.accent;
    return GestureDetector(
      onTap: onTap,
      behavior: HitTestBehavior.opaque,
      child: SizedBox(
        width: 66,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 48,
              height: 48,
              decoration: BoxDecoration(
                // Inaktif putih agar shadow terbaca (bukan tint di atas bg abu);
                // aktif terisi warna. Shadow lembut bikin bubble tampak timbul.
                color: active ? color : BK.card,
                shape: BoxShape.circle,
                border: Border.all(color: active ? color : BK.line, width: 1.5),
                boxShadow: BK.elev1,
              ),
              child: Icon(icon, size: 22, color: active ? Colors.white : color),
            ),
            const SizedBox(height: 6),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: TextAlign.center,
              style: BKText.caption.copyWith(
                fontWeight: active ? FontWeight.w800 : FontWeight.w600,
                color: active ? color : BK.ink2,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Kategori F&B kanonik → diwarnai oranye "Makan"; sisanya biru "Booking".
bool _catIsMakan(String key) => const {
      'cafe',
      'restaurant',
      'rumah_makan',
      'fast_food',
      'bakery',
      'kedai_minuman',
    }.contains(key);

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
    default:
      return Icons.storefront_rounded;
  }
}

/// Label pendek untuk pintasan (chip icon row) — beda dari label kanonik panjang.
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

/// Lonceng notifikasi di header — badge unread. Entry utama ke pusat notifikasi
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

/// Delegate hero collapsing: menyerahkan progres collapse [t] (0..1) ke [builder]
/// agar visual bisa ber-interpolasi (pita aksen → bg, sapaan memudar, search
/// bergerak naik lalu nge-pin).
class _HeroHeaderDelegate extends SliverPersistentHeaderDelegate {
  @override
  final double maxExtent;
  @override
  final double minExtent;
  final Widget Function(double t) builder;
  const _HeroHeaderDelegate({required this.maxExtent, required this.minExtent, required this.builder});

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlapsContent) {
    final range = (maxExtent - minExtent);
    final t = range <= 0 ? 0.0 : (shrinkOffset / range).clamp(0.0, 1.0);
    return SizedBox.expand(child: builder(t));
  }

  @override
  bool shouldRebuild(_HeroHeaderDelegate old) =>
      old.maxExtent != maxExtent || old.minExtent != minExtent || old.builder != builder;
}

/// Bar sticky tinggi tetap (filter kategori / judul seksi) — nge-pin di bawah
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
/// jenis + rating + jarak + status buka. Padat, cepat dipindai — pengganti kartu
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
              padding: const EdgeInsets.fromLTRB(12, 11, 12, 13),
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
                  if (t.city.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        const Icon(Icons.place_outlined, size: 13, color: BK.ink3),
                        const SizedBox(width: 3),
                        Expanded(
                          child: Text(
                            t.province.isNotEmpty ? '${t.city}, ${t.province}' : t.city,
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
