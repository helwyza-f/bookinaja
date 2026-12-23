import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/catalog.dart';
import '../../models/discovery.dart';
import '../../models/price_units.dart';
import '../../repositories/discovery_repository.dart';
import '../../theme.dart';
import '../../ui/skeletons.dart';
import '../../ui/slot_picker.dart';
import '../../ui/bk_image.dart';
import '../../ui/gallery_viewer.dart';
import '../../ui/toast.dart';
import '../../ui/error_text.dart';
import '../../utils/slot_engine.dart';
import 'customer_booking_flow.dart';
import '../../ui/mascot.dart';
import '../../widgets/package_group_view.dart';
import '../../models/package_groups.dart';

class ResourceDetailScreen extends StatefulWidget {
  const ResourceDetailScreen({
    super.key,
    required this.tenant,
    required this.resourceId,
    this.preview,
  });

  final TenantProfile tenant;
  final String resourceId;
  final TenantResource? preview;

  @override
  State<ResourceDetailScreen> createState() => _ResourceDetailScreenState();
}

class _ResourceDetailScreenState extends State<ResourceDetailScreen> {
  late Future<_ResourceDetailData> _future;
  DateTime _peekDate = DateTime.now();
  List<BusySlot> _busySlots = const [];
  int _slotIntervalMin = 0; // 0 = Auto (step ikut durasi)
  // Window operasional per-tanggal dari server (jadwal per-hari + hari libur).
  // Kosong → fallback ke jam global tenant.
  String _peekOpenTime = '';
  String _peekCloseTime = '';
  bool _peekIs24h = false;
  bool _peekClosed = false;
  bool _peekLoading = false;
  bool _peekLoaded = false;
  // Judul app bar muncul saat hero menciut - konsisten dgn halaman tenant.
  final ScrollController _scroll = ScrollController();
  bool _collapsed = false;

  @override
  void initState() {
    super.initState();
    _future = _load();
    _scroll.addListener(_onScroll);
  }

  @override
  void dispose() {
    _scroll.removeListener(_onScroll);
    _scroll.dispose();
    super.dispose();
  }

  void _onScroll() {
    // 320 = expandedHeight hero; muncul judul saat mendekati tinggi toolbar.
    final collapsed = _scroll.hasClients && _scroll.offset > (320 - kToolbarHeight - 8);
    if (collapsed != _collapsed) setState(() => _collapsed = collapsed);
  }

  Future<_ResourceDetailData> _load() async {
    final raw = await context.read<DiscoveryRepository>().resourceDetail(
      widget.resourceId,
    );
    return _ResourceDetailData.fromJson(raw);
  }

  Future<void> _reload() async {
    setState(() {
      _future = _load();
      _peekLoaded = false;
    });
  }

  Future<void> _loadPeek(_ResourceDetailData detail) async {
    if (_peekLoading || detail.bestBookablePackage == null) return;
    _peekLoading = true;
    if (mounted) setState(() {});
    try {
      final res = await context
          .read<DiscoveryRepository>()
          .resourceAvailability(widget.resourceId, _peekDate);
      _busySlots = res.busy;
      _slotIntervalMin = res.intervalMin;
      _peekOpenTime = res.openTime;
      _peekCloseTime = res.closeTime;
      _peekIs24h = res.is24h;
      _peekClosed = res.isClosed;
    } catch (_) {
      _busySlots = const [];
    } finally {
      _peekLoading = false;
      _peekLoaded = true;
      if (mounted) setState(() {});
    }
  }

  void _openBooking(_ResourceDetailData detail, {int? startMin}) {
    final bookable = detail.bestBookablePackage;
    if (bookable == null) {
      _showUnsupportedBookingInfo(detail);
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => CustomerBookingFlow(
          tenant: widget.tenant,
          resource: detail.toTenantResource(),
          initialDate: _peekDate,
          initialStartMinutes: startMin,
        ),
      ),
    );
  }

  void _showUnsupportedBookingInfo(_ResourceDetailData detail) {
    final message = detail.mainItems.isEmpty
        ? 'Resource ini belum punya paket booking.'
        : 'Paketnya ada, tapi belum ada yang bisa dibooking lewat mobile. Coba web.';
    BkToast.info(context, message);
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<_ResourceDetailData>(
      future: _future,
      builder: (context, snap) {
        final preview = widget.preview;

        if (snap.connectionState == ConnectionState.waiting &&
            preview == null) {
          return const Scaffold(
            backgroundColor: BK.bg,
            body: BKDetailSkeleton(),
          );
        }

        if (snap.hasError && preview == null) {
          return Scaffold(
            backgroundColor: BK.bg,
            body: SafeArea(
              child: StateView(
                mascot: MascotPose.error,
                icon: Icons.wifi_off_rounded,
                color: BK.crit,
                title: 'Gagal memuat detail resource',
                hint: friendlyError(snap.error),
                action: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent),
                  onPressed: _reload,
                  child: const Text('Coba lagi'),
                ),
              ),
            ),
          );
        }

        final detail = snap.data ?? _ResourceDetailData.fromPreview(preview!);
        if (!_peekLoaded) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) unawaited(_loadPeek(detail));
          });
        }

        return Scaffold(
          backgroundColor: BK.bg,
          body: Stack(
            children: [
              CustomScrollView(
                controller: _scroll,
                slivers: [
              SliverAppBar(
                expandedHeight: 320,
                pinned: true,
                backgroundColor: BK.ink,
                foregroundColor: Colors.white,
                // Nama resource muncul saat hero menciut (paritas tenant profile).
                title: AnimatedOpacity(
                  opacity: _collapsed ? 1 : 0,
                  duration: const Duration(milliseconds: 180),
                  child: Text(
                    detail.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 17),
                  ),
                ),
                leading: Container(
                  margin: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: Colors.black.withValues(alpha: 0.28),
                    shape: BoxShape.circle,
                  ),
                  child: IconButton(
                    icon: const Icon(Icons.arrow_back_rounded),
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ),
                flexibleSpace: FlexibleSpaceBar(
                  background: Stack(
                    fit: StackFit.expand,
                    children: [
                      BkImage(detail.imageUrl, cdnWidth: 480, error: Container(color: BK.ink)),
                      Container(
                        decoration: const BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            colors: [
                              Colors.transparent,
                              BK.scrimStrong,
                              Color(0xDD000000), // design-ok: scrim/overlay ber-alpha
                            ],
                          ),
                        ),
                      ),
                      Positioned(
                        left: 16,
                        right: 16,
                        bottom: 20,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (detail.category.isNotEmpty)
                              Pill.acc(detail.category),
                            const SizedBox(height: 10),
                            Text(
                              detail.name,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 28,
                                height: 1.0,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              detail.heroSummary,
                              maxLines: 3,
                              overflow: TextOverflow.ellipsis,
                              style: BKText.bodyN.copyWith(color: Colors.white70, height: 1.45),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              SliverToBoxAdapter(
                  // Cap lebar & pusatkan di tablet (hero tetap full-bleed).
                  child: Center(
                  child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 720),
                  child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (detail.aboutBody.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        _sectionTitle('Tentang'),
                        const SizedBox(height: 10),
                        BKCard(
                          child: Text(
                            detail.aboutBody,
                            maxLines: 4,
                            overflow: TextOverflow.ellipsis,
                            style: BKText.bodyN.copyWith(height: 1.55),
                          ),
                        ),
                      ],
                      if (detail.galleryImages.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        _sectionTitle('Galeri'),
                        const SizedBox(height: 10),
                        SizedBox(
                          height: 122,
                          child: ListView.separated(
                            scrollDirection: Axis.horizontal,
                            itemCount: detail.galleryImages.length,
                            separatorBuilder: (_, _) =>
                                const SizedBox(width: 10),
                            itemBuilder: (_, i) =>
                                _galleryTile(detail.galleryImages, i),
                          ),
                        ),
                      ],
                      if (detail.features.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        _sectionTitle('Fasilitas utama'),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            ...detail.features
                                .take(6)
                                .map(
                                  (f) => Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 12,
                                      vertical: 9,
                                    ),
                                    decoration: BoxDecoration(
                                      color: BK.card,
                                      borderRadius: BorderRadius.circular(BK.rPill),
                                      border: Border.all(color: BK.line),
                                    ),
                                    child: Text(
                                      f,
                                      style: BKText.bodySm,
                                    ),
                                  ),
                                ),
                            if (detail.features.length > 6)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 9,
                                ),
                                decoration: BoxDecoration(
                                  color: BK.card2,
                                  borderRadius: BorderRadius.circular(BK.rPill),
                                  border: Border.all(color: BK.line),
                                ),
                                child: Text(
                                  '+${detail.features.length - 6}',
                                  style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink3),
                                ),
                              ),
                          ],
                        ),
                      ],
                      if (detail.mainItems.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        _sectionTitle('Paket'),
                        const SizedBox(height: 10),
                        PackageGroupView<_ResourceItemData>(
                          packages: detail.mainItems,
                          groupOf: (item) => item.group,
                          nameOf: (item) => item.name,
                          builder: (visible, label) => Column(
                            children: [
                              for (final item in visible) _priceCard(item, label(item)),
                            ],
                          ),
                        ),
                      ],
                      if (detail.addonItems.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        _sectionTitle('Tambahan'),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: detail.addonItems
                              .map(
                                (item) => Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 12,
                                    vertical: 9,
                                  ),
                                  decoration: BoxDecoration(
                                    color: BK.card,
                                    borderRadius: BorderRadius.circular(BK.rPill),
                                    border: Border.all(color: BK.line),
                                  ),
                                  child: Text(
                                    '${item.name} · Rp${rupiah(item.price)}',
                                    style: BKText.bodySm,
                                  ),
                                ),
                              )
                              .toList(),
                        ),
                      ],
                      const SizedBox(height: 6),
                      _sectionTitle(
                        detail.bestBookablePackage == null
                            ? 'Cek slot'
                            : 'Cek slot & booking',
                      ),
                      const SizedBox(height: 10),
                      detail.bestBookablePackage == null
                            ? _unsupportedBookingCard(detail)
                            : _availabilityPanel(detail),
                      // Alamat & peta sengaja tak ditampilkan di detail unit -
                      // lokasi cukup satu kali di profil tenant (hindari duplikasi).
                      const SizedBox(height: 120),
                    ],
                  ),
                ),
                ),
                ),
              ),
                ],
              ),
            ],
          ),
          bottomNavigationBar: _bottomBar(detail),
        );
      },
    );
  }

  Widget _galleryTile(List<String> all, int index) {
    final url = all[index];
    return ClipRRect(
    borderRadius: BorderRadius.circular(BK.r14),
    child: AspectRatio(
      aspectRatio: 4 / 3,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: url.isEmpty ? null : () => GalleryViewer.open(context, all, index: index),
          child: Stack(
            fit: StackFit.expand,
            children: [
              BkImage(url, cdnWidth: 160, error: Container(color: BK.card2)),
              const DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [Color(0x00000000), BK.scrim], // design-ok: scrim/overlay ber-alpha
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
  );
  }

  Widget _priceCard(_ResourceItemData item, String name) {
    final unitLabel = item.priceUnitLabel;
    // Paket inter-hari: "1 bulan", bukan "720 jam" (paritas web resources/[id]).
    final durationLabel = isInterdayUnit(item.priceUnit)
        ? '1 ${item.priceUnitLabel}'
        : item.unitDuration > 0
            ? humanizeDuration(item.unitDuration)
            : '';
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: BKCard(
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    name,
                    style: BKText.t145,
                  ),
                  const SizedBox(height: 3),
                  Text(
                    durationLabel.isNotEmpty ? durationLabel : unitLabel,
                    style: BKText.captionN,
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            Text(
              'Rp${rupiah(item.price)}',
              style: BKText.title.copyWith(fontWeight: FontWeight.w900, color: BK.accent),
            ),
            const SizedBox(width: 4),
            Text(
              '/$unitLabel',
              style: BKText.hint.copyWith(fontWeight: FontWeight.w700),
            ),
          ],
        ),
      ),
    );
  }

  Widget _unsupportedBookingCard(_ResourceDetailData detail) {
    final msg = detail.mainItems.isEmpty
        ? 'Belum ada paket booking yang diunggah untuk resource ini.'
        : 'Paket ada, tapi belum ada yang cocok untuk booking mobile.';
    return BKCard(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 38,
            height: 38,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: BK.card2,
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: const Icon(
              Icons.info_outline_rounded,
              size: 18,
              color: BK.ink3,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Booking belum tersedia',
                  style: BKText.t145,
                ),
                const SizedBox(height: 4),
                Text(
                  msg,
                  style: BKText.bodySmN.copyWith(height: 1.5),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _availabilityPanel(_ResourceDetailData detail) {
    final best = detail.bestBookablePackage!;
    // Slot-engine bersama dengan booking flow - satu sumber kebenaran.
    // Pakai window per-tanggal dari server (jadwal per-hari + hari libur);
    // fallback ke jam global tenant bila server tak mengirim.
    final hasServerWindow =
        _peekOpenTime.isNotEmpty || _peekCloseTime.isNotEmpty || _peekIs24h;
    final window = hasServerWindow
        ? operatingWindow(_peekOpenTime, _peekCloseTime, is24h: _peekIs24h)
        : operatingWindow(widget.tenant.openTime, widget.tenant.closeTime, is24h: widget.tenant.is24h);
    final slots = _peekClosed
        ? const <DaySlot>[]
        : buildDaySlots(
            openMin: window.open,
            closeMin: window.close,
            stepMin: best.unitDuration,
            startStepMin: _slotIntervalMin,
            date: _peekDate,
            busy: _busySlots,
          );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          height: 58,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: 7,
            separatorBuilder: (_, _) => const SizedBox(width: 8),
            itemBuilder: (_, i) {
              final day = DateTime.now().add(Duration(days: i));
              final selected =
                  _peekDate.year == day.year &&
                  _peekDate.month == day.month &&
                  _peekDate.day == day.day;
              return InkWell(
                onTap: () {
                  setState(() {
                    _peekDate = day;
                    _peekLoaded = false;
                  });
                  unawaited(_loadPeek(detail));
                },
                borderRadius: BorderRadius.circular(BK.r14),
                child: Container(
                  width: 62,
                  decoration: BoxDecoration(
                    color: selected ? BK.accent : BK.card,
                    borderRadius: BorderRadius.circular(BK.r14),
                    border: Border.all(color: selected ? BK.accent : BK.line),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        i == 0
                            ? 'Hari ini'
                            : i == 1
                            ? 'Besok'
                            : _shortDow(day.weekday),
                        style: BKText.micro.copyWith(fontWeight: FontWeight.w700, color: selected ? Colors.white70 : BK.ink3),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '${day.day}',
                        style: BKText.title.copyWith(fontWeight: FontWeight.w900, color: selected ? Colors.white : BK.ink),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
        const SizedBox(height: 10),
        if (_peekLoading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 16),
            child: Center(
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: BK.accent,
              ),
            ),
          )
        else
          BKCard(
      child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                BkSlotPicker(
                  slots: [for (final s in slots) (label: s.label, startMin: s.startMin, available: s.available, past: s.past)],
                  selected: null,
                  spanMinutes: 0,
                  onNextDay: () {
                    setState(() {
                      _peekDate = DateTime(_peekDate.year, _peekDate.month, _peekDate.day + 1);
                      _peekLoaded = false;
                    });
                    unawaited(_loadPeek(detail));
                  },
                  // Tap slot → langsung lanjut booking membawa jam-mulai slot itu
                  // (bukan mulai dari awal). Peta label→startMin dari slots lokal.
                  onSelect: (label) {
                    for (final s in slots) {
                      if (s.label == label && s.available && !s.past) {
                        _openBooking(detail, startMin: s.startMin);
                        return;
                      }
                    }
                  },
                ),
                const SizedBox(height: 10),
                Text(
                  'Tap slot untuk lanjut booking dengan jam itu. Slot indikatif; final dihitung di langkah berikutnya.',
                  style: BKText.hintN.copyWith(height: 1.4),
                ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _bottomBar(_ResourceDetailData detail) {
    final bookable = detail.bestBookablePackage != null;
    final best = detail.bestPriceLabel;
    return Container(
      decoration: BoxDecoration(
        color: BK.bg,
        border: const Border(top: BorderSide(color: BK.line)),
        boxShadow: [BoxShadow(color: BK.ink.withValues(alpha: 0.06), blurRadius: 12, offset: const Offset(0, -3))],
      ),
      child: SafeArea(
        top: false,
        child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        // heightFactor: 1 → bar menyusut ke tinggi konten (di bottomNavigationBar,
        // Center tanpa ini akan melar setinggi layar & menghimpit body).
        child: Center(
        heightFactor: 1,
        child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 720 - 32),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    bookable ? 'Mulai dari' : 'Belum bisa booking',
                    style: BKText.micro.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    bookable ? best : 'Cek detail paket dulu',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.h2.copyWith(fontWeight: FontWeight.w900, color: bookable ? BK.accent : BK.ink),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 12),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: bookable ? BK.accent : BK.card2,
                foregroundColor: bookable ? Colors.white : BK.ink3,
                padding: const EdgeInsets.symmetric(
                  horizontal: 18,
                  vertical: 14,
                ),
              ),
              onPressed: () => _openBooking(detail),
              child: Text(bookable ? 'Lanjut booking' : 'Belum didukung'),
            ),
          ],
        ),
        ),
        ),
        ),
        ),
    );
  }

  Widget _sectionTitle(String text) => Padding(
    padding: const EdgeInsets.only(top: 8, bottom: 8),
    child: Text(
      text.toUpperCase(),
      style: BKText.micro.copyWith(letterSpacing: 0.8),
    ),
  );

}

class _ResourceDetailData {
  final String id;
  final String name;
  final String category;
  final String description;
  final String about;
  final String imageUrl;
  final List<String> gallery;
  final List<_ResourceItemData> items;

  const _ResourceDetailData({
    required this.id,
    required this.name,
    this.category = '',
    this.description = '',
    this.about = '',
    this.imageUrl = '',
    this.gallery = const [],
    this.items = const [],
  });

  factory _ResourceDetailData.fromJson(Map<String, dynamic> j) {
    final rawItems = j['items'];
    final items = (rawItems is List)
        ? rawItems
              .whereType<Map>()
              .map(
                (e) => _ResourceItemData.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList()
        : <_ResourceItemData>[];

    final gallery = _stringList(j['gallery']);
    return _ResourceDetailData(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? ''}',
      category: '${j['category'] ?? ''}',
      description: '${j['description'] ?? ''}',
      about: '${j['about'] ?? ''}',
      imageUrl: '${j['image_url'] ?? ''}',
      gallery: gallery,
      items: items,
    );
  }

  factory _ResourceDetailData.fromPreview(TenantResource preview) =>
      _ResourceDetailData(
        id: preview.id,
        name: preview.name,
        category: preview.category,
        description: preview.description,
        imageUrl: preview.imageUrl,
        items: [...preview.packages, ...preview.addons]
            .map(
              (pkg) => _ResourceItemData(
                id: pkg.id,
                name: pkg.name,
                itemType: pkg.itemType,
                price: pkg.price,
                priceUnit: pkg.priceUnit,
                unitDuration: pkg.unitDuration,
                group: pkg.group,
              ),
            )
            .toList(growable: false),
      );

  List<String> get features => _parseFeatureList(description);

  /// Tagline hero = daftar fasilitas dijoin ("A · B · C") - sesuai maksud form
  /// admin (fasilitas tampil sebagai tagline singkat + chip). Fallback ke narasi
  /// "Tentang" bila fasilitas kosong.
  String get heroSummary {
    if (features.isNotEmpty) return features.join(' · ');
    final a = about.trim();
    if (a.isNotEmpty) return a;
    return 'Detail resource, paket, dan ketersediaan booking.';
  }

  /// Narasi untuk kartu "Tentang" - field terpisah dari fasilitas, jadi tak
  /// pernah dobel dengan hero/chip.
  String get aboutBody => about.trim();

  List<String> get galleryImages {
    final images = <String>[
      imageUrl,
      ...gallery,
      ...items.map((item) => item.imageUrl),
    ].map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
    return images.toSet().toList();
  }

  List<_ResourceItemData> get mainItems =>
      items.where(_isMainItem).toList(growable: false);

  List<_ResourceItemData> get addonItems =>
      items.where(_isAddonItem).toList(growable: false);

  /// Sumber kebenaran bookability = [TenantResource.bookablePackages] (dipakai
  /// juga oleh CustomerBookingFlow). Diambil lewat konversi id agar PDP & flow
  /// TIDAK PERNAH berbeda soal apa yang bisa dibooking (mencegah dead-end saat
  /// "Lanjut booking" mendarat di daftar paket kosong).
  List<_ResourceItemData> get bookablePackages {
    final bookableIds =
        toTenantResource().bookablePackages.map((p) => p.id).toSet();
    return items
        .where((it) => bookableIds.contains(it.id))
        .toList(growable: false);
  }

  _ResourceItemData? get bestBookablePackage {
    if (bookablePackages.isEmpty) return null;
    final sorted = [...bookablePackages]
      ..sort((a, b) => a.price.compareTo(b.price));
    return sorted.first;
  }

  String get bestPriceLabel {
    final best = bestBookablePackage;
    if (best != null) {
      return 'Rp${rupiah(best.price)}';
    }
    final allMain = [...mainItems]..sort((a, b) => a.price.compareTo(b.price));
    if (allMain.isNotEmpty && allMain.first.price > 0) {
      return 'Rp${rupiah(allMain.first.price)}';
    }
    return '';
  }

  TenantResource toTenantResource() {
    TenantPackage toPkg(_ResourceItemData item) => TenantPackage(
      id: item.id,
      name: item.name,
      itemType: item.itemType,
      price: item.price,
      priceUnit: item.priceUnit,
      unitDuration: item.unitDuration,
      group: item.group,
    );
    // Pisahkan add-on dari paket agar CustomerBookingController.addons terisi.
    // packages tetap berisi item non-add-on (bookablePackages menyaring lagi).
    return TenantResource(
      id: id,
      name: name,
      category: category,
      description: description,
      imageUrl: imageUrl,
      packages: items
          .where((it) => !_isAddonItem(it))
          .map(toPkg)
          .toList(growable: false),
      addons: addonItems.map(toPkg).toList(growable: false),
    );
  }
}

class _ResourceItemData {
  final String id;
  final String name;
  final String itemType;
  final int price;
  final String priceUnit;
  final int unitDuration;
  final String imageUrl;
  final String group; // kategori paket (metadata.group), boleh kosong

  const _ResourceItemData({
    required this.id,
    required this.name,
    this.itemType = '',
    this.price = 0,
    this.priceUnit = '',
    this.unitDuration = 60,
    this.imageUrl = '',
    this.group = '',
  });

  factory _ResourceItemData.fromJson(Map<String, dynamic> j) =>
      _ResourceItemData(
        id: '${j['id'] ?? ''}',
        name: '${j['name'] ?? ''}',
        itemType: '${j['item_type'] ?? ''}',
        price: _money(j['price']),
        priceUnit: '${j['price_unit'] ?? ''}',
        unitDuration: j['unit_duration'] is num
            ? (j['unit_duration'] as num).toInt()
            : 60,
        imageUrl: '${j['image_url'] ?? ''}',
        group: packageGroupFromMetadata(j['metadata']),
      );

  String get priceUnitLabel {
    switch (priceUnit.trim().toLowerCase()) {
      case 'hour':
        return 'jam';
      case 'session':
      case 'sesi':
        return 'sesi';
      case 'day':
        return 'hari';
      case 'week':
        return 'minggu';
      case 'month':
        return 'bulan';
      case 'year':
        return 'tahun';
      default:
        return priceUnit.trim().isEmpty ? 'unit' : priceUnit.trim();
    }
  }
}

bool _isMainItem(_ResourceItemData item) {
  return [
    'main_option',
    'main',
    'console_option',
    'package',
    'pricing',
    'service',
  ].contains(item.itemType.trim().toLowerCase());
}

bool _isAddonItem(_ResourceItemData item) {
  return ['add_on', 'addon'].contains(item.itemType.trim().toLowerCase());
}

List<String> _stringList(dynamic value) {
  if (value is List) {
    return value
        .map((e) => '$e')
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty)
        .toList();
  }
  return const [];
}

int _money(dynamic value) {
  if (value is num) return value.round();
  return int.tryParse('$value') ?? 0;
}

String _shortDow(int weekday) {
  switch (weekday) {
    case DateTime.monday:
      return 'Sen';
    case DateTime.tuesday:
      return 'Sel';
    case DateTime.wednesday:
      return 'Rab';
    case DateTime.thursday:
      return 'Kam';
    case DateTime.friday:
      return 'Jum';
    case DateTime.saturday:
      return 'Sab';
    default:
      return 'Min';
  }
}

String humanizeDuration(int minutesValue) {
  final total = minutesValue;
  if (total <= 0) return '';
  final hours = total ~/ 60;
  final minutes = total % 60;
  if (hours == 0) return '$minutes menit';
  if (minutes == 0) return '$hours jam';
  return '$hours jam $minutes menit';
}

List<String> _parseFeatureList(String? description) {
  final raw = '$description'.trim();
  if (raw.isEmpty || raw.contains('.')) return const [];
  final parts = raw
      .split(',')
      .map((part) => part.trim())
      .where((part) => part.isNotEmpty)
      .toList();
  return parts.length >= 2 ? parts : const [];
}
