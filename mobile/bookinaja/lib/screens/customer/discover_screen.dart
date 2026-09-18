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
import 'customer_order_detail_screen.dart';
import 'customer_booking_detail_screen.dart';
import 'tenant_profile_screen.dart';
import 'tenant_map_screen.dart';
import 'table_scan_screen.dart';
import '../../state/auth_controller.dart';
import '../../models/customer_booking.dart';
import '../../ui/mascot.dart';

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

  @override
  Widget build(BuildContext context) {
    final c = context.watch<DiscoveryController>();
    return Scaffold(
      backgroundColor: BK.bg,
      body: SafeArea(
        child: Column(
          children: [
            _locationBar(context),
            // Konteks personal (sesi login): kartu "Lanjutkan" untuk aktivitas
            // berjalan. Guest tak punya ini.
            if (!widget.isGuest) _personalStrip(context),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 2, 16, 10),
              child: SizedBox(
                height: 42,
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
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rPill), borderSide: const BorderSide(color: BK.line)),
                    enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rPill), borderSide: const BorderSide(color: BK.line)),
                    focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rPill), borderSide: const BorderSide(color: BK.accent)),
                  ),
                ),
              ),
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
                    style: FilledButton.styleFrom(backgroundColor: BK.accent),
                    onPressed: c.load,
                    child: const Text('Coba lagi'),
                  ),
                ),
                data: (_) {
                  final all = c.state.data ?? const [];
                  _loadMeta(all);
                  final filtered = _query.isEmpty
                      ? all
                      : all.where((t) {
                          if (t.name.toLowerCase().contains(_query)) return true;
                          if (t.businessCategory.toLowerCase().contains(_query)) return true;
                          return t.tags.any((tag) => tag.toLowerCase().contains(_query));
                        }).toList();
                  final categories = _categories(filtered);
                  final list = _pageList(filtered);
                  return Column(
                    children: [
                      if (categories.isNotEmpty) _categoryRow(categories),
                      const SizedBox(height: 4),
                      Expanded(
                        child: list.isEmpty
                            ? _emptyState(all, filtered)
                            : RefreshIndicator(
                                color: BK.accent,
                                onRefresh: () async {
                                  _metaLoaded = false;
                                  await c.load();
                                },
                                child: _composedList(list),
                              ),
                      ),
                    ],
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Empty state kontekstual: benar-benar kosong (first-run) vs hasil filter nihil.
  Widget _emptyState(List<TenantDirectoryItem> all, List<TenantDirectoryItem> filtered) {
    if (all.isEmpty) return _firstRunEmpty(context);
    final searching = _query.isNotEmpty || _category.isNotEmpty;
    if (searching) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        children: const [
          SizedBox(height: 80),
          StateView(mascot: MascotPose.noResult, icon: Icons.search_off, color: BK.ink3, title: 'Tidak ketemu', hint: 'Coba kata kunci / kategori lain.'),
        ],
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

  Widget _locationBar(BuildContext context) {
    final on = _pos != null;
    final label = _locating
        ? 'Mencari lokasi…'
        : on
            ? 'Sekitar kamu'
            : 'Aktifkan lokasi terdekat';
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 10, 8, 8),
      child: Row(
        children: [
          if (widget.isGuest && Navigator.of(context).canPop())
            IconButton(
              visualDensity: VisualDensity.compact,
              icon: const Icon(Icons.arrow_back_rounded, color: BK.ink),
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
                      const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: BK.accent))
                    else
                      Icon(on ? Icons.location_on_rounded : Icons.near_me_outlined, size: 18, color: BK.accent),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                    ),
                    const SizedBox(width: 2),
                    const Icon(Icons.keyboard_arrow_down_rounded, size: 18, color: BK.ink3),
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
            icon: const Icon(Icons.qr_code_scanner_rounded, color: BK.ink2),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const TableScanScreen()),
            ),
          ),
          // Fitur sekunder: lihat bisnis terdaftar di peta. Sengaja ikon kecil di
          // header (bukan fitur utama) — feed tetap jadi sorotan.
          IconButton(
            visualDensity: VisualDensity.compact,
            tooltip: 'Lihat di peta',
            icon: const Icon(Icons.map_outlined, color: BK.ink2),
            onPressed: () => _openMap(context),
          ),
          if (widget.isGuest)
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: BK.accent,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                minimumSize: const Size(0, 0),
              ),
              onPressed: _promptGuestLogin,
              child: const Text('Masuk', style: TextStyle(fontWeight: FontWeight.w800)),
            )
          else
            _NotificationBell(
              unread: context.watch<NotificationsController>().unread,
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const CustomerNotificationsScreen()),
              ),
            ),
        ],
      ),
    );
  }

  /// Strip personal: HANYA tampil untuk aktivitas yang "perlu tindakan" (mis.
  /// pembayaran ditolak / DP belum dibayar) — sengaja tak menampilkan kartu
  /// "Lanjutkan" biasa agar feed Jelajah bersih. Aktivitas berjalan bisa dilihat
  /// di tab Aktivitas.
  Widget _personalStrip(BuildContext context) {
    final items = context.watch<MyBookingsController>().active.data ?? const <CustomerBookingItem>[];
    CustomerBookingItem? cont;
    for (final e in items) {
      if (e.needsAction) {
        cont = e;
        break;
      }
    }
    if (cont == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
      child: _continueCard(context, cont),
    );
  }

  Widget _continueCard(BuildContext context, CustomerBookingItem b) {
    final needs = b.needsAction;
    final accent = needs ? BK.crit : BK.accent;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () {
        final page = b.isOrder
            ? CustomerOrderDetailScreen(orderId: b.id)
            : CustomerBookingDetailScreen(bookingId: b.id);
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
      },
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: accent.withValues(alpha: 0.06),
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: accent.withValues(alpha: 0.4)),
        ),
        child: Row(children: [
          Icon(b.isOrder ? Icons.receipt_long_rounded : Icons.event_rounded, size: 20, color: accent),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(needs ? 'Perlu tindakan' : 'Lanjutkan',
                  style: BKText.captionN.copyWith(color: accent, fontWeight: FontWeight.w800)),
              const SizedBox(height: 2),
              Text(
                b.tenantName.isNotEmpty
                    ? b.tenantName
                    : (b.resource.isNotEmpty ? b.resource : 'Aktivitas berjalan'),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyStrong,
              ),
            ]),
          ),
          const Icon(Icons.chevron_right_rounded, color: BK.ink3),
        ]),
      ),
    );
  }

  Widget _composedList(List<TenantDirectoryItem> list) {
    Widget cardFor(TenantDirectoryItem t) => _TenantCard(
          t,
          isFavorite: _favIds.contains(t.id),
          rating: _ratings[t.id],
          distanceKm: _distanceKm(t.latitude, t.longitude),
          onToggleFav: () => _toggleFav(t.id),
        );

    // HP: satu kolom penuh (ListView). Tablet/landscape: kartu di-cap lebarnya
    // lalu di-Wrap rata-kiri (landing customer bisa buka Jelajah di tablet).
    const pad = 16.0;
    if (!context.isTablet) {
      return ListView.separated(
        padding: const EdgeInsets.fromLTRB(pad, 8, pad, kFloatingNavReserve),
        physics: const AlwaysScrollableScrollPhysics(),
        itemCount: list.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (_, i) => cardFor(list[i]),
      );
    }

    return LayoutBuilder(
      builder: (context, cons) {
        const gap = 12.0;
        const target = 420.0;
        final avail = cons.maxWidth - pad * 2;
        final maxCols = context.ff == FormFactor.desktop ? 3 : 2;
        final cols = (avail / target).floor().clamp(1, maxCols);
        final cardW = (avail - gap * (cols - 1)) / cols;
        return SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(pad, 8, pad, kFloatingNavReserve),
          physics: const AlwaysScrollableScrollPhysics(),
          child: Wrap(
            spacing: gap,
            runSpacing: gap,
            children: [
              for (final t in list) SizedBox(width: cardW, child: cardFor(t)),
            ],
          ),
        );
      },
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
                color: active ? color : color.withValues(alpha: 0.10),
                shape: BoxShape.circle,
                border: Border.all(color: active ? color : Colors.transparent, width: 1.5),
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
  const _NotificationBell({required this.unread, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return IconButton(
      onPressed: onTap,
      tooltip: 'Notifikasi',
      icon: unread > 0
          ? Badge(
              label: Text(unread > 9 ? '9+' : '$unread'),
              child: const Icon(Icons.notifications_none_rounded, color: BK.ink2),
            )
          : const Icon(Icons.notifications_none_rounded, color: BK.ink2),
    );
  }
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
      child: BKCard(
        padding: const EdgeInsets.all(10),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Thumbnail persegi — gambar di-`contain` di latar lembut agar
            // tampil UTUH (logo/banner tak ke-crop), seperti tile logo.
            Container(
              width: 68,
              height: 68,
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: BK.card2,
                borderRadius: BorderRadius.circular(BK.r10),
              ),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(BK.r8),
                child: BkImage(t.thumbImage, cdnWidth: 200, fit: BoxFit.contain, error: _imgFallback()),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(t.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.h3),
                      ),
                      // Favorit sbg ikon trailing ringkas.
                      GestureDetector(
                        onTap: onToggleFav,
                        behavior: HitTestBehavior.opaque,
                        child: Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: Icon(
                            isFavorite ? Icons.favorite : Icons.favorite_border,
                            size: 19,
                            color: isFavorite ? BK.crit : BK.ink3,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  _subLine(open),
                  const SizedBox(height: 8),
                  // Baris jenis + rating (rating didorong ke kanan). Harga & promo
                  // di baris sendiri agar tak overflow di kartu sempit.
                  Row(
                    children: [
                      _badge(badgeLabel, badgeColor),
                      const Spacer(),
                      if (hasRating) ...[
                        const Icon(Icons.star_rounded, size: 14, color: BK.pend),
                        const SizedBox(width: 2),
                        Text(rating!.average.toStringAsFixed(1),
                            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800)),
                        Text(' (${rating!.count})', style: BKText.hintN),
                      ],
                    ],
                  ),
                  if (t.startingPrice > 0) ...[
                    const SizedBox(height: 6),
                    Text.rich(TextSpan(children: [
                      const TextSpan(text: 'mulai ', style: BKText.hintN),
                      TextSpan(text: 'Rp${rupiah(t.startingPrice)}',
                          style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800)),
                    ])),
                  ],
                  // Promo/label auto (mis. "Baru di Bookinaja") sebagai teks halus
                  // sekunder — bukan pill merah — agar kartu tetap bersih.
                  if (t.promoLabel.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Row(children: [
                      const Icon(Icons.local_offer_rounded, size: 11, color: BK.ink3),
                      const SizedBox(width: 5),
                      Flexible(
                        child: Text(t.promoLabel,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: BKText.hintN.copyWith(color: BK.ink3)),
                      ),
                    ]),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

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

  Widget _badge(String label, Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.rPill)),
        child: Text(label, style: BKText.micro.copyWith(color: color, fontWeight: FontWeight.w800)),
      );

  Widget _imgFallback() => Container(
        color: BK.card2,
        alignment: Alignment.center,
        child: Text(
          t.name.trim().isNotEmpty ? t.name.trim()[0].toUpperCase() : '?',
          style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900, color: BK.ink3),
        ),
      );
}
