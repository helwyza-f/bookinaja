import 'price_units.dart';
import 'fnb_item.dart';
import 'review.dart';
import 'package_groups.dart';

/// Ringkasan tenant untuk daftar Discover (GET /public/tenants → items[]).
class TenantDirectoryItem {
  final String id;
  final String name;
  final String slug;
  final String businessCategory;
  final String tagline;
  final String logoUrl;
  final String bannerUrl;
  final String featuredImageUrl;
  final String openTime;
  final String closeTime;
  final int resourceCount;
  final int startingPrice;
  final String topResourceName;
  final String promoLabel;
  final List<String> tags;
  final double? latitude;
  final double? longitude;
  // Wilayah manusiawi untuk kartu Jelajah (scan lokasi tanpa buka profil).
  final String district;
  final String city;
  final String province;
  // Segmen feed gabungan: mode bisnis + jenis penawaran (untuk badge & routing).
  final String appMode; // booking_pos | booking_only | pos_only
  final bool fnbPublished;
  final bool offersBooking;
  final bool offersDinein;
  // Etalase katalog makan: katalog tayang + punya menu, self-order belum aktif
  // → tampil "Lihat menu" (belum bisa pesan online).
  final bool offersCatalog;

  const TenantDirectoryItem({
    required this.id,
    required this.name,
    required this.slug,
    this.businessCategory = '',
    this.tagline = '',
    this.logoUrl = '',
    this.bannerUrl = '',
    this.featuredImageUrl = '',
    this.openTime = '',
    this.closeTime = '',
    this.resourceCount = 0,
    this.startingPrice = 0,
    this.topResourceName = '',
    this.promoLabel = '',
    this.tags = const [],
    this.latitude,
    this.longitude,
    this.district = '',
    this.city = '',
    this.province = '',
    this.appMode = 'booking_pos',
    this.fnbPublished = false,
    this.offersBooking = false,
    this.offersDinein = false,
    this.offersCatalog = false,
  });

  /// Menawarkan sisi makan (bisa pesan online ATAU sekadar etalase "lihat menu").
  bool get offersMakan => offersDinein || offersCatalog;

  /// Bisa pesan online sekarang (self-order aktif). Bila false tapi offersMakan
  /// true → hanya "Lihat menu".
  bool get canOrderOnline => offersDinein;

  /// Hanya menawarkan Makan (tanpa booking) → kartu & profil fokus pesan/menu.
  bool get isMakanOnly => offersMakan && !offersBooking;
  bool get isBookingOnly => offersBooking && !offersMakan;
  bool get isHybrid => offersBooking && offersMakan;

  /// Gambar utama untuk kartu: featured → banner → logo.
  String get heroImage => featuredImageUrl.isNotEmpty
      ? featuredImageUrl
      : (bannerUrl.isNotEmpty ? bannerUrl : logoUrl);

  /// Punya foto layak dijadikan hero full-bleed (featured/banner). Bila false,
  /// kartu jatuh ke fallback logo-di-tengah agar tak ter-crop jelek.
  bool get hasHeroPhoto =>
      featuredImageUrl.isNotEmpty || bannerUrl.isNotEmpty;

  /// Thumbnail kotak kecil (kartu Jelajah): utamakan LOGO (proporsi kotak, tak
  /// ter-crop jelek), baru jatuh ke featured/banner bila logo kosong.
  String get thumbImage => logoUrl.isNotEmpty
      ? logoUrl
      : (featuredImageUrl.isNotEmpty ? featuredImageUrl : bannerUrl);

  /// Label lokasi untuk kartu Jelajah: "Kecamatan, Kota" (fallback ke Kota /
  /// Provinsi). Dinormalisasi agar data lama ter-spasi per huruf ("B A T A M")
  /// tetap tampil rapi ("Batam").
  String get locationLabel {
    final parts = [normalizeRegion(district), normalizeRegion(city)]
        .where((s) => s.isNotEmpty)
        .toList();
    if (parts.isEmpty) {
      final prov = normalizeRegion(province);
      return prov;
    }
    return parts.join(', ');
  }

  /// Rapikan nama wilayah: gabungkan deret huruf tunggal (mis. "B A T A M" →
  /// "Batam") lalu Title Case ringan. Aman untuk data lama/baru.
  static String normalizeRegion(String raw) {
    final s = raw.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (s.isEmpty) return '';
    final toks = s.split(' ');
    final merged = <String>[];
    final buf = <String>[];
    for (final t in toks) {
      if (t.length == 1 && RegExp(r'[A-Za-z]').hasMatch(t)) {
        buf.add(t);
      } else {
        if (buf.isNotEmpty) {
          merged.add(buf.join());
          buf.clear();
        }
        merged.add(t);
      }
    }
    if (buf.isNotEmpty) merged.add(buf.join());
    return merged.map((w) {
      final up = w.toUpperCase();
      if (up == 'DKI' || up == 'DI') return up;
      return w.isEmpty ? w : w[0].toUpperCase() + w.substring(1).toLowerCase();
    }).join(' ');
  }

  static int _money(dynamic v) =>
      v is num ? v.round() : int.tryParse('$v') ?? 0;
  static List<String> _strList(dynamic v) => v is List
      ? v.map((e) => '$e').where((s) => s.isNotEmpty).toList()
      : const [];

  factory TenantDirectoryItem.fromJson(Map<String, dynamic> j) =>
      TenantDirectoryItem(
        id: '${j['id'] ?? ''}',
        name: '${j['name'] ?? ''}',
        slug: '${j['slug'] ?? ''}',
        businessCategory: '${j['business_category'] ?? ''}',
        tagline: '${j['tagline'] ?? j['slogan'] ?? ''}',
        logoUrl: '${j['logo_url'] ?? ''}',
        bannerUrl: '${j['banner_url'] ?? ''}',
        featuredImageUrl: '${j['featured_image_url'] ?? ''}',
        openTime: '${j['open_time'] ?? ''}',
        closeTime: '${j['close_time'] ?? ''}',
        resourceCount: _money(j['resource_count']),
        startingPrice: _money(j['starting_price']),
        topResourceName: '${j['top_resource_name'] ?? ''}',
        promoLabel: '${j['promo_label'] ?? ''}',
        tags: _strList(j['discovery_tags']),
        latitude: (j['latitude'] as num?)?.toDouble(),
        longitude: (j['longitude'] as num?)?.toDouble(),
        district: '${j['district'] ?? ''}',
        city: '${j['city'] ?? ''}',
        province: '${j['province'] ?? ''}',
        appMode: '${j['app_mode'] ?? 'booking_pos'}',
        fnbPublished: j['fnb_published'] == true,
        offersBooking: j['offers_booking'] == true,
        offersDinein: j['offers_dinein'] == true,
        offersCatalog: j['offers_catalog'] == true,
      );
}

/// Profil tenant lengkap (GET /public/landing?slug=X → {profile, resources}).
class TenantProfile {
  final String id;
  final String name;
  final String slug;
  final String businessCategory;
  final String slogan;
  final String tagline;
  final String aboutUs;
  final String logoUrl;
  final String bannerUrl;
  final String address;
  final String mapIframeUrl;
  final String googlePlaceId;
  final String googlePlaceName;
  final double? latitude;
  final double? longitude;
  final String whatsappNumber;
  final String openTime;
  final String closeTime;
  final bool is24h;
  final List<String> gallery;
  final List<TenantResource> resources;
  // Mode bisnis (dari /landing top-level) → CTA profil universal.
  final String appMode; // booking_pos | booking_only | pos_only
  final bool fnbPublished;
  // menuPublic = tampilkan section menu/produk di halaman publik (default true).
  final bool menuPublic;

  // Bundel dari /public/landing agar buka profil = 1 request (tanpa call menu &
  // ulasan terpisah). menuPreview = teaser; menuTotal = jumlah menu tersedia.
  final List<FnbItem> menuPreview;
  final int menuTotal;
  final TenantReviews? reviews;

  const TenantProfile({
    required this.id,
    required this.name,
    required this.slug,
    this.businessCategory = '',
    this.slogan = '',
    this.tagline = '',
    this.aboutUs = '',
    this.logoUrl = '',
    this.bannerUrl = '',
    this.address = '',
    this.mapIframeUrl = '',
    this.googlePlaceId = '',
    this.googlePlaceName = '',
    this.latitude,
    this.longitude,
    this.whatsappNumber = '',
    this.openTime = '',
    this.closeTime = '',
    this.is24h = false,
    this.gallery = const [],
    this.resources = const [],
    this.appMode = 'booking_pos',
    this.fnbPublished = false,
    this.menuPublic = true,
    this.menuPreview = const [],
    this.menuTotal = 0,
    this.reviews,
  });

  /// Menawarkan Makan (self-order dine-in): opt-in F&B & bukan booking_only.
  bool get offersDinein => fnbPublished && appMode != 'booking_only';

  /// Menawarkan booking: bukan pos_only & ada resource dengan paket bookable.
  bool get offersBooking =>
      appMode != 'pos_only' && resources.any((r) => r.hasBookable);

  factory TenantProfile.fromLanding(Map<String, dynamic> j) {
    final p = (j['profile'] is Map)
        ? Map<String, dynamic>.from(j['profile'] as Map)
        : <String, dynamic>{};
    final rawResources = j['resources'];
    final resources = (rawResources is List)
        ? rawResources
              .whereType<Map>()
              .map((e) => TenantResource.fromJson(Map<String, dynamic>.from(e)))
              .toList()
        : <TenantResource>[];
    return TenantProfile(
      id: '${p['id'] ?? ''}',
      name: '${p['name'] ?? ''}',
      slug: '${p['slug'] ?? ''}',
      businessCategory: '${p['business_category'] ?? ''}',
      slogan: '${p['slogan'] ?? ''}',
      tagline: '${p['tagline'] ?? p['slogan'] ?? ''}',
      aboutUs: '${p['about_us'] ?? ''}',
      logoUrl: '${p['logo_url'] ?? ''}',
      bannerUrl: '${p['banner_url'] ?? ''}',
      address: '${p['address'] ?? ''}',
      mapIframeUrl: '${p['map_iframe_url'] ?? ''}',
      googlePlaceId: '${p['google_place_id'] ?? ''}',
      googlePlaceName: '${p['google_place_name'] ?? ''}',
      latitude: (p['latitude'] as num?)?.toDouble(),
      longitude: (p['longitude'] as num?)?.toDouble(),
      whatsappNumber: '${p['whatsapp_number'] ?? ''}',
      openTime: '${p['open_time'] ?? ''}',
      closeTime: '${p['close_time'] ?? ''}',
      is24h: p['is_24h'] == true,
      gallery: TenantDirectoryItem._strList(p['gallery']),
      resources: resources,
      // app_mode & fnb_published dipaparkan di top-level respons /landing.
      appMode: '${j['app_mode'] ?? p['booking_form_config']?['app_mode'] ?? 'booking_pos'}',
      fnbPublished: (j['fnb_published'] ?? p['fnb_published']) == true,
      menuPublic: (j['menu_public'] ?? p['menu_public']) != false,
      menuPreview: (j['menu_preview'] is List)
          ? (j['menu_preview'] as List)
              .whereType<Map>()
              .map((e) => FnbItem.fromJson(Map<String, dynamic>.from(e)))
              .toList()
          : const <FnbItem>[],
      menuTotal: (j['menu_total'] is num) ? (j['menu_total'] as num).toInt() : 0,
      reviews: (j['reviews'] is Map)
          ? TenantReviews.fromJson(Map<String, dynamic>.from(j['reviews'] as Map))
          : null,
    );
  }
}

/// Resource tenant beserta paket harga (dari data landing).
class TenantResource {
  final String id;
  final String name;
  final String category;
  final String description;
  final String imageUrl;
  final List<String> gallery;
  final List<TenantPackage> packages;

  /// Add-on/F&B (itemType add_on) milik resource - bisa dipilih bersama paket
  /// utama. Dipisah dari [packages] karena bukan paket bookable mandiri.
  final List<TenantPackage> addons;

  // Ringkasan yang dihitung server (endpoint landing ramping tanpa array item).
  // Bila ada, dipakai langsung; bila null (mis. sumber lama/detail penuh),
  // jatuh ke perhitungan dari [packages].
  final int? startingPriceBackend;
  final int? bookableCountBackend;
  final int? packageCountBackend;

  const TenantResource({
    required this.id,
    required this.name,
    this.category = '',
    this.description = '',
    this.imageUrl = '',
    this.gallery = const [],
    this.packages = const [],
    this.addons = const [],
    this.startingPriceBackend,
    this.bookableCountBackend,
    this.packageCountBackend,
  });

  /// Harga mulai: pakai hitungan server bila ada, else min harga paket lokal.
  int? get startingPrice {
    if (startingPriceBackend != null && startingPriceBackend! > 0) {
      return startingPriceBackend;
    }
    final prices = packages.map((p) => p.price).where((p) => p > 0).toList()
      ..sort();
    return prices.isEmpty ? null : prices.first;
  }

  /// Jumlah paket bookable (server-computed bila ada, else dari list lokal).
  int get bookableCount => bookableCountBackend ?? bookablePackages.length;

  /// Ada paket yang bisa dibooking?
  bool get hasBookable => bookableCount > 0;

  /// Resource punya paket sama sekali (untuk status "Belum ada paket").
  bool get hasAnyPackage => (packageCountBackend ?? packages.length) > 0;

  factory TenantResource.fromJson(Map<String, dynamic> j) {
    final rawItems = j['items'];
    // Parse sekali, lalu pisahkan: paket bookable vs add-on. Backend
    // mengirim keduanya dalam list `items` yang sama.
    final parsed = (rawItems is List)
        ? rawItems
              .whereType<Map>()
              .map((e) => TenantPackage.fromJson(Map<String, dynamic>.from(e)))
              .toList()
        : <TenantPackage>[];
    // Paket resource dari backend bisa datang sebagai:
    // main_option / main / console_option / package / service.
    final packages = parsed.where(_isBookingPackageType).toList();
    // Add-on/F&B sengaja dipisah dari daftar paket utama.
    final addons = parsed.where(_isAddonType).toList();
    int? intOrNull(dynamic v) {
      if (v == null) return null;
      if (v is num) return v.toInt();
      return int.tryParse('$v');
    }

    return TenantResource(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? ''}',
      category: '${j['category'] ?? ''}',
      description: '${j['description'] ?? ''}',
      imageUrl: '${j['image_url'] ?? ''}',
      gallery: TenantDirectoryItem._strList(j['gallery']),
      packages: packages,
      addons: addons,
      startingPriceBackend: intOrNull(j['starting_price']),
      bookableCountBackend: intOrNull(j['bookable_count']),
      packageCountBackend: intOrNull(j['package_count']),
    );
  }

  /// Paket yang bisa dibooking customer: jam/sesi dan inter-hari
  /// (hari/minggu/bulan/tahun). Selaras dengan bookableUnit di backend
  /// (tenant/repository.go) dan alur web.
  List<TenantPackage> get bookablePackages => packages
      .where(_isBookingPackageType)
      .where((p) {
        final unit = p.priceUnit.trim().toLowerCase();
        return unit.isEmpty ||
            unit == 'hour' ||
            unit == 'session' ||
            unit == 'sesi' ||
            isInterdayUnit(unit);
      })
      .toList(growable: false);

  static bool _isBookingPackageType(TenantPackage p) {
    final type = p.itemType.trim().toLowerCase();
    if (type.isEmpty) return true;
    return type == 'main_option' ||
        type == 'main' ||
        type == 'console_option' ||
        type == 'package' ||
        type == 'service';
  }

  static bool _isAddonType(TenantPackage p) {
    final type = p.itemType.trim().toLowerCase();
    return type == 'add_on' || type == 'addon';
  }
}

/// Paket/harga bookable pada sebuah resource.
class TenantPackage {
  final String id;
  final String name;
  final String itemType;
  final int price;
  final String priceUnit;
  final int unitDuration;
  final String group; // kategori paket (metadata.group), boleh kosong

  const TenantPackage({
    required this.id,
    required this.name,
    this.itemType = '',
    this.price = 0,
    this.priceUnit = '',
    this.unitDuration = 60,
    this.group = '',
  });

  factory TenantPackage.fromJson(Map<String, dynamic> j) => TenantPackage(
    id: '${j['id'] ?? ''}',
    name: '${j['name'] ?? ''}',
    itemType: '${j['item_type'] ?? ''}',
    price: TenantDirectoryItem._money(j['price']),
    priceUnit: '${j['price_unit'] ?? ''}',
    unitDuration: j['unit_duration'] is num
        ? (j['unit_duration'] as num).toInt()
        : 60,
    group: packageGroupFromMetadata(j['metadata']),
  );

  bool get isInterday => isInterdayUnit(priceUnit);

  String get unitLabel {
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
