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
import '../../state/auth_controller.dart';
import '../../models/customer_booking.dart';
import '../../ui/mascot.dart';

/// Tab **Jelajah** — satu feed gabungan tenant Booking & Makan. Filter jenis
/// (Semua/Booking/Makan) + kategori. Diurut terdekat bila posisi device
/// tersedia. Lihat docs/kategori-bisnis-taxonomy.md.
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
  String _type = ''; // '' = semua | 'booking' | 'makan'
  Position? _pos;
  bool _locating = false;
  StreamSubscription<RealtimeEvent>? _rtSub;
  Timer? _rtDebounce;
  // Feed ikut meluncur antar-tab (Semua/Booking/Makan) selaras pill segmented.
  final PageController _pageCtrl = PageController();

  int _typeIndex(String t) => t == '' ? 0 : (t == 'booking' ? 1 : 2);
  String _typeForIndex(int i) => i == 0 ? '' : (i == 1 ? 'booking' : 'makan');

  /// Ganti jenis via tap segmen → pill & feed meluncur bareng. Reset kategori
  /// (kategori berbeda per jenis).
  void _goType(String value) {
    if (_type == value) return;
    setState(() {
      _type = value;
      _category = '';
    });
    _pageCtrl.animateToPage(_typeIndex(value),
        duration: const Duration(milliseconds: 280), curve: Curves.easeOutCubic);
  }

  /// Geser feed manual → selaraskan pill & reset kategori saat halaman menetap.
  void _onPageChanged(int i) {
    final v = _typeForIndex(i);
    if (v == _type) return;
    setState(() {
      _type = v;
      _category = '';
    });
  }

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
    _pageCtrl.dispose();
    super.dispose();
  }

  /// Ambil posisi untuk urutkan terdekat. [ask]=false (saat buka tab) TIDAK
  /// memunculkan dialog izin — hanya pakai izin yang sudah diberikan, jadi tab
  /// tak terasa "menyergap" izin. [ask]=true (tap tombol "Terdekat") baru minta
  /// izin secara eksplisit atas aksi user.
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
            // Header ramping: judul + lonceng. Sort dipindah ke filter strip
            // (eksplisit), search jadi pill tipis di bawah.
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 8, 4),
              child: Row(
                children: [
                  if (widget.isGuest && Navigator.of(context).canPop())
                    Padding(
                      padding: const EdgeInsets.only(right: 4),
                      child: IconButton(
                        visualDensity: VisualDensity.compact,
                        icon: const Icon(Icons.arrow_back_rounded, color: BK.ink),
                        onPressed: () => Navigator.of(context).maybePop(),
                      ),
                    ),
                  Expanded(
                    child: Text('Jelajah', style: BKText.t20.copyWith(fontWeight: FontWeight.w900)),
                  ),
                  if (widget.isGuest)
                    // Pra-login: lonceng diganti ajakan masuk (ringan, non-blok).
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
            ),
            // Konteks personal (sesi login): sapaan + kartu "Lanjutkan" untuk
            // aktivitas berjalan. Guest tak punya ini.
            if (!widget.isGuest) _personalStrip(context),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 2, 16, 8),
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
                  // Kategori mengikuti jenis aktif (chip bar tetap di atas, di luar
                  // PageView).
                  final categories = _categories(_byType(filtered, _type));
                  return Column(
                    children: [
                      _typeBar(),
                      const SizedBox(height: 10),
                      _filterStrip(categories),
                      const SizedBox(height: 4),
                      // Feed per jenis dalam PageView → geser kiri/kanan antar-tab,
                      // selaras dengan pill (dua arah: tap & swipe).
                      Expanded(
                        child: PageView.builder(
                          controller: _pageCtrl,
                          onPageChanged: _onPageChanged,
                          itemCount: 3,
                          itemBuilder: (context, i) {
                            final type = _typeForIndex(i);
                            final list = _pageList(filtered, type);
                            if (list.isEmpty) {
                              final searching = _query.isNotEmpty || _category.isNotEmpty;
                              // Benar-benar belum ada tenant (tahap awal / luar
                              // jangkauan) → first-run jujur + ajakan, BUKAN
                              // "coba kata kunci lain" yg menyalahkan user.
                              if (all.isEmpty) {
                                return _firstRunEmpty(context);
                              }
                              if (searching) {
                                return const StateView(mascot: MascotPose.noResult, icon: Icons.search_off, color: BK.ink3, title: 'Tidak ketemu', hint: 'Coba kata kunci / kategori lain.');
                              }
                              // Ada tenant, tapi belum ada untuk jenis ini.
                              return StateView(
                                mascot: MascotPose.happy,
                                icon: type == 'makan' ? Icons.ramen_dining_outlined : Icons.event_available_outlined,
                                color: BK.ink3,
                                title: 'Belum ada di sini',
                                hint: type == 'makan'
                                    ? 'Belum ada tempat makan di sekitarmu. Coba tab lain atau perluas area.'
                                    : 'Belum ada tempat booking di sekitarmu. Coba tab lain atau perluas area.',
                              );
                            }
                            return RefreshIndicator(
                              color: BK.accent,
                              onRefresh: () async {
                                _metaLoaded = false;
                                await c.load();
                              },
                              child: _composedList(list, type),
                            );
                          },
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

  /// Daftar Discover: saat tak difilter, tampilkan rail Promo & Favorit di atas,
  /// lalu daftar utama berjudul (Terdekat/Semua tempat). Saat difilter, daftar
  /// datar biasa agar hasil pencarian jelas.
  /// Set tenant untuk satu jenis (sebelum filter kategori) — dasar daftar
  /// kategori & feed per halaman PageView.
  List<TenantDirectoryItem> _byType(List<TenantDirectoryItem> filtered, String type) =>
      type.isEmpty ? filtered : filtered.where((t) => type == 'makan' ? t.offersDinein : t.offersBooking).toList();

  /// Daftar feed untuk satu halaman (jenis). Kategori hanya diterapkan pada
  /// jenis yang sedang aktif (halaman tetangga tampil tanpa kategori karena
  /// pindah jenis mereset kategori). Diurut terdekat bila ada posisi.
  List<TenantDirectoryItem> _pageList(List<TenantDirectoryItem> filtered, String type) {
    final byType = _byType(filtered, type);
    final cat = type == _type ? _category : '';
    var list = cat.isEmpty ? byType : byType.where((t) => t.businessCategory == cat).toList();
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

  /// Kartu "Lanjutkan" (aktivitas berjalan / perlu tindakan). Tanpa sapaan
  /// nama. Kosong bila tak ada aktivitas → tak makan ruang.
  Widget _personalStrip(BuildContext context) {
    final items = context.watch<MyBookingsController>().active.data ?? const <CustomerBookingItem>[];
    CustomerBookingItem? cont;
    for (final e in items) {
      if (e.needsAction) {
        cont = e;
        break;
      }
    }
    cont ??= items.isNotEmpty ? items.first : null;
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

  Widget _composedList(List<TenantDirectoryItem> list, String type) {
    // Satu daftar datar (tanpa rail Promo/Favorit terpisah) — jumlah tenant
    // masih sedikit, jadi section rail malah menduplikasi kartu yang sama. Info
    // promo & status favorit tetap tampil sebagai badge di tiap kartu.
    Widget cardFor(TenantDirectoryItem t) => _TenantCard(
          t,
          isFavorite: _favIds.contains(t.id),
          rating: _ratings[t.id],
          distanceKm: _distanceKm(t.latitude, t.longitude),
          onToggleFav: () => _toggleFav(t.id),
        );

    // HP: satu kolom penuh (ListView). Tablet/landscape: kartu di-cap lebarnya
    // (~360) lalu di-Wrap rata-kiri — penting karena landing customer kini
    // langsung buka Jelajah, termasuk di tablet landscape milik tenant. Dengan
    // lebar tetap, 1 kartu pun tak melar jadi banner raksasa; makin banyak kartu
    // makin banyak kolom otomatis.
    const pad = 16.0;
    if (!context.isTablet) {
      return ListView.separated(
        padding: const EdgeInsets.fromLTRB(pad, 10, pad, kFloatingNavReserve),
        physics: const AlwaysScrollableScrollPhysics(),
        itemCount: list.length,
        separatorBuilder: (_, _) => const SizedBox(height: 12),
        itemBuilder: (_, i) => cardFor(list[i]),
      );
    }

    return LayoutBuilder(
      builder: (context, cons) {
        const gap = 14.0;
        const target = 360.0;
        final avail = cons.maxWidth - pad * 2;
        // Jumlah kolom dari lebar tersedia; batasi 2 (portrait) / 3 (desktop).
        final maxCols = context.ff == FormFactor.desktop ? 3 : 2;
        final cols = (avail / target).floor().clamp(1, maxCols);
        final cardW = (avail - gap * (cols - 1)) / cols;
        return SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(pad, 10, pad, kFloatingNavReserve),
          physics: const AlwaysScrollableScrollPhysics(),
          child: Wrap(
            spacing: gap,
            runSpacing: gap,
            children: [
              for (final t in list)
                SizedBox(width: cardW, child: cardFor(t)),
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

  /// Aksen mengikuti tab aktif — oranye saat Makan, biru selain itu. Dipakai
  /// hanya untuk chip terpilih & sort (bukan mewarnai isi kartu → list tenang).
  Color get _modeAccent => _type == 'makan' ? BK.makan : BK.accent;

  /// Satu baris filter horizontal: toggle "Terdekat" (sort eksplisit) + chip
  /// kategori. Menggantikan ikon sort tersembunyi + baris kategori terpisah —
  /// tak lagi ada "sandwich" dua baris kontrol.
  Widget _filterStrip(List<String> categories) => SizedBox(
        height: 34,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          children: [
            _sortChip(),
            if (categories.isNotEmpty)
              Container(width: 1, height: 20, margin: const EdgeInsets.only(right: 8), color: BK.line),
            if (categories.isNotEmpty)
              _catChip('Semua', _category.isEmpty, () => setState(() => _category = '')),
            for (final cat in categories)
              _catChip(_prettyCat(cat), _category == cat, () => setState(() => _category = cat)),
          ],
        ),
      );

  /// Toggle urutkan terdekat — eksplisit (ikon + label), minta izin lokasi saat
  /// ditekan. Aktif = terisi aksen; loading = spinner kecil.
  Widget _sortChip() {
    final on = _pos != null;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: GestureDetector(
        onTap: _locating ? null : () => _ensurePosition(ask: true),
        child: Container(
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          decoration: BoxDecoration(
            color: on ? _modeAccent : Colors.transparent,
            borderRadius: BorderRadius.circular(BK.rPill),
            border: Border.all(color: on ? _modeAccent : BK.line),
          ),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            if (_locating)
              const SizedBox(width: 13, height: 13, child: CircularProgressIndicator(strokeWidth: 2, color: BK.accent))
            else
              Icon(Icons.near_me_rounded, size: 14, color: on ? Colors.white : BK.ink2),
            const SizedBox(width: 5),
            Text('Terdekat',
                style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: on ? Colors.white : BK.ink2)),
          ]),
        ),
      ),
    );
  }

  Widget _catChip(String label, bool active, VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(right: 8),
        child: GestureDetector(
          onTap: onTap,
          child: Container(
            alignment: Alignment.center,
            padding: const EdgeInsets.symmetric(horizontal: 13),
            decoration: BoxDecoration(
              color: active ? _modeAccent : Colors.transparent,
              borderRadius: BorderRadius.circular(BK.rPill),
              border: Border.all(color: active ? _modeAccent : BK.line),
            ),
            child: Text(label,
                style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: active ? Colors.white : BK.ink2)),
          ),
        ),
      );

  /// Filter jenis (Semua/Booking/Makan) sebagai segmented control — satu unit
  /// rapi, bukan tiga chip terpisah. Ganti jenis mereset kategori.
  Widget _typeBar() => Padding(
        padding: const EdgeInsets.fromLTRB(16, 2, 16, 0),
        child: Container(
          height: 38,
          padding: const EdgeInsets.all(3),
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
          // Pill aktif MELUNCUR ke segmen yang ditekan (bukan crossfade warna).
          child: LayoutBuilder(builder: (context, c) {
            final idx = _type == '' ? 0 : (_type == 'booking' ? 1 : 2);
            final segW = c.maxWidth / 3;
            return Stack(children: [
              AnimatedAlign(
                duration: const Duration(milliseconds: 240),
                curve: Curves.easeOutCubic,
                alignment: Alignment(idx == 0 ? -1.0 : (idx == 1 ? 0.0 : 1.0), 0),
                child: Container(
                  width: segW,
                  height: double.infinity,
                  decoration: BoxDecoration(
                    color: BK.card,
                    borderRadius: BorderRadius.circular(BK.r8),
                    boxShadow: BK.elev1,
                  ),
                ),
              ),
              Row(children: [
                _seg('Semua', ''),
                _seg('Booking', 'booking'),
                _seg('Makan', 'makan'),
              ]),
            ]);
          }),
        ),
      );

  Widget _seg(String label, String value) {
    final active = _type == value;
    final color = value == 'makan' ? BK.makan : BK.accent;
    return Expanded(
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => _goType(value), // pill & feed meluncur bareng
        child: Center(
          child: AnimatedDefaultTextStyle(
            duration: const Duration(milliseconds: 200),
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: active ? color : BK.ink3),
            child: Text(label),
          ),
        ),
      ),
    );
  }

  /// Kategori mentah (mis. "gaming_hub") → tampil manusiawi ("Gaming Hub").
  String _prettyCat(String c) => c
      .replaceAll('_', ' ')
      .split(' ')
      .map((w) => w.isEmpty ? w : '${w[0].toUpperCase()}${w.substring(1)}')
      .join(' ');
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

class _TenantCard extends StatelessWidget {
  final TenantDirectoryItem t;
  final bool isFavorite;
  final ({double average, int count})? rating;
  final double? distanceKm;
  final VoidCallback onToggleFav;
  const _TenantCard(this.t, {required this.isFavorite, required this.rating, this.distanceKm, required this.onToggleFav});

  /// Badge jenis bisnis di kartu: Booking / Makan / keduanya.
  Widget _typeBadge() {
    final (label, color) = t.isMakanOnly
        ? ('Makan', BK.makan)
        : t.isHybrid
            ? ('Booking · Makan', BK.accent)
            : ('Booking', BK.accent);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(BK.r20)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(t.isMakanOnly ? Icons.restaurant_rounded : Icons.event_available_rounded, size: 11, color: Colors.white),
        const SizedBox(width: 4),
        Text(label, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Colors.white)),
      ]),
    );
  }

  /// Baris meta sekunder yang tenang: kategori · jarak · buka/tutup. Kategori
  /// menyusut (ellipsis) bila panjang; status buka diberi warna, sisanya ink3.
  Widget _metaLine() {
    final open = _isOpenNow(t.openTime, t.closeTime);
    final parts = <Widget>[];
    void sep() {
      if (parts.isNotEmpty) parts.add(const Text('  ·  ', style: BKText.captionN));
    }
    if (t.businessCategory.isNotEmpty) {
      parts.add(Flexible(
        child: Text(_pretty(t.businessCategory),
            maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.captionN),
      ));
    }
    if (distanceKm != null) {
      sep();
      parts.add(Text('${distanceKm!.toStringAsFixed(1)} km', style: BKText.captionN));
    }
    if (open != null) {
      sep();
      parts.add(Text(open ? 'Buka' : 'Tutup',
          style: BKText.caption.copyWith(fontWeight: FontWeight.w700, color: open ? BK.live : BK.ink3)));
    }
    return Row(children: parts);
  }

  static String _pretty(String c) => c
      .replaceAll('_', ' ')
      .split(' ')
      .map((w) => w.isEmpty ? w : '${w[0].toUpperCase()}${w.substring(1)}')
      .join(' ');

  @override
  Widget build(BuildContext context) {
    final hasRating = rating != null && rating!.count > 0;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => TenantProfileScreen(slug: t.slug, fallbackName: t.name)),
      ),
      child: BKCard(
        padding: EdgeInsets.zero,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Stack(
              children: [
                ClipRRect(
                  borderRadius: const BorderRadius.vertical(top: Radius.circular(BK.radius)),
                  child: AspectRatio(
                    aspectRatio: 16 / 9,
                    child: BkImage(t.heroImage, cdnWidth: 800, error: _imgFallback()),
                  ),
                ),
                // Satu badge jenis (kiri-atas) + hati (kanan-atas). Buka/tutup
                // pindah ke baris teks → hero bersih.
                Positioned(top: 8, left: 8, child: _typeBadge()),
                Positioned(
                  top: 8,
                  right: 8,
                  child: Material(
                    color: Colors.black.withValues(alpha: 0.30),
                    shape: const CircleBorder(),
                    child: IconButton(
                      iconSize: 20,
                      visualDensity: VisualDensity.compact,
                      icon: Icon(isFavorite ? Icons.favorite : Icons.favorite_border, color: isFavorite ? BK.crit : Colors.white),
                      onPressed: onToggleFav,
                      tooltip: isFavorite ? 'Hapus dari favorit' : 'Tambah ke favorit',
                    ),
                  ),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 11, 14, 13),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Nama + rating satu baris — hierarki jelas.
                  Row(
                    children: [
                      Expanded(
                        child: Text(t.name, maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: BKText.h3),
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
                  const SizedBox(height: 4),
                  _metaLine(),
                  const SizedBox(height: 9),
                  // Harga netral (bukan aksen warna) + promo pill di kanan. List
                  // campuran jadi tenang; warna disimpan untuk badge jenis saja.
                  Row(children: [
                    if (t.startingPrice > 0)
                      Text.rich(TextSpan(children: [
                        const TextSpan(text: 'mulai ', style: BKText.captionN),
                        TextSpan(text: 'Rp${rupiah(t.startingPrice)}',
                            style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                      ]))
                    else
                      const SizedBox.shrink(),
                    const Spacer(),
                    if (t.promoLabel.isNotEmpty)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                        decoration: BoxDecoration(color: BK.critSoft, borderRadius: BorderRadius.circular(BK.rPill)),
                        child: Row(mainAxisSize: MainAxisSize.min, children: [
                          const Icon(Icons.local_offer_rounded, size: 11, color: BK.crit),
                          const SizedBox(width: 4),
                          Text(t.promoLabel, style: BKText.micro.copyWith(color: BK.crit)),
                        ]),
                      ),
                  ]),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _imgFallback() => Container(
        color: BK.card2,
        alignment: Alignment.center,
        child: Text(
          t.name.trim().isNotEmpty ? t.name.trim()[0].toUpperCase() : '?',
          style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w900, color: BK.ink3),
        ),
      );
}

/// Kartu ringkas untuk rail horizontal (Promo/Favorit). Lebih kecil dari
/// [_TenantCard]; tap → profil tenant.
