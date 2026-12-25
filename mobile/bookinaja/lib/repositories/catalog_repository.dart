import '../api/api_client.dart';
import '../config.dart';
import '../models/catalog.dart';
import '../models/package_groups.dart';
import '../models/booking_flow.dart';
import '../utils/slot_engine.dart';

/// Katalog resource + ketersediaan slot, untuk flow buat booking.
class CatalogRepository {
  CatalogRepository(this._api);
  final ApiClient _api;

  static int? _clock(dynamic v) {
    final s = '${v ?? ''}';
    if (s == '24:00') return 24 * 60;
    final p = s.split(':');
    if (p.length != 2) return null;
    final h = int.tryParse(p[0]), m = int.tryParse(p[1]);
    return (h == null || m == null) ? null : h * 60 + m;
  }

  /// metadata.time_lock → (from, to) menit; null bila tak dikunci/invalid.
  static (int, int)? _lockWindow(dynamic meta) {
    if (meta is! Map) return null;
    final tl = meta['time_lock'];
    if (tl is! Map || tl['enabled'] != true) return null;
    final f = _clock(tl['from']), t = _clock(tl['to']);
    if (f == null || t == null || f >= t) return null;
    return (f, t);
  }

  /// metadata.day_lock → hari ISO; null bila tak dikunci.
  static List<int>? _lockDays(dynamic meta) {
    if (meta is! Map) return null;
    final dl = meta['day_lock'];
    if (dl is! Map || dl['enabled'] != true || dl['days'] is! List) return null;
    final days = (dl['days'] as List).whereType<num>().map((e) => e.toInt()).where((d) => d >= 1 && d <= 7).toList();
    return days.isEmpty ? null : days;
  }

  static int _money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;

  /// GET /admin/resources/pricing-catalog → resource + paket-paketnya.
  Future<List<ResourceEntry>> pricingCatalog() async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      return _demoResources;
    }
    final res = await _api.get('/admin/resources/pricing-catalog');
    final resources = _asList(res);
    final out = <ResourceEntry>[];
    for (final r in resources.whereType<Map>()) {
      final rid = '${r['resource_id'] ?? ''}';
      final rname = '${r['resource_name'] ?? '-'}';
      final packages = <ResourcePackage>[];
      for (final m in _asList(r['main_items']).whereType<Map>()) {
        packages.add(ResourcePackage(
          resourceId: rid,
          resourceName: rname,
          itemId: '${m['id'] ?? ''}',
          name: '${m['name'] ?? 'Paket'}',
          price: _money(m['price']),
          unitDuration: (m['unit_duration'] is num) ? (m['unit_duration'] as num).toInt() : 60,
          priceUnit: '${m['price_unit'] ?? 'hour'}',
          lockFromMin: _lockWindow(m['metadata'])?.$1,
          lockToMin: _lockWindow(m['metadata'])?.$2,
          lockDays: _lockDays(m['metadata']),
          group: packageGroupFromMetadata(m['metadata']),
        ));
      }
      if (packages.isEmpty) continue; // resource tanpa paket tak bisa dibooking
      out.add(ResourceEntry(
        resourceId: rid,
        resourceName: rname,
        imageUrl: '${r['resource_image_url'] ?? ''}',
        category: '${r['category'] ?? ''}',
        status: '${r['status'] ?? ''}',
        packages: packages,
      ));
    }
    return out;
  }

  /// GET /admin/resources/addons-catalog → addon per resource.
  Future<List<Addon>> addonsCatalog() async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 200));
      return _demoAddons;
    }
    final res = await _api.get('/admin/resources/addons-catalog');
    final resources = _asList(res);
    final out = <Addon>[];
    for (final r in resources.whereType<Map>()) {
      final rid = '${r['resource_id'] ?? ''}';
      for (final a in _asList(r['addons']).whereType<Map>()) {
        out.add(Addon(resourceId: rid, itemId: '${a['id'] ?? ''}', name: '${a['name'] ?? 'Add-on'}', price: _money(a['price'])));
      }
    }
    return out;
  }

  /// GET /guest/availability/:id?date=YYYY-MM-DD → busy_slots.
  Future<({List<BusySlot> busy, int intervalMin})> availability(String resourceId, DateTime date) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 250));
      return (busy: const [BusySlot(14 * 60, 16 * 60), BusySlot(19 * 60, 20 * 60)], intervalMin: 30);
    }
    final d = '${date.year.toString().padLeft(4, '0')}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
    final res = await _api.get('/guest/availability/$resourceId?date=$d');
    final map = res is Map ? res : const {};
    final slots = _asList(map['busy_slots']);
    final busy = slots.whereType<Map>().map((e) => BusySlot.fromJson(Map<String, dynamic>.from(e))).toList();
    // 0 = Auto (step ikut durasi paket di sisi engine); jangan dikoersi ke 30.
    final interval = (map['slot_interval_minutes'] is num) ? (map['slot_interval_minutes'] as num).toInt() : 0;
    return (busy: busy, intervalMin: interval < 0 ? 0 : interval);
  }

  /// Jam operasional + id tenant dari GET /public/profile (menit dari 00:00).
  /// Fallback 08:00–24:00. Menangani tutup tengah malam / lintas hari.
  /// tenantId dipakai untuk preview promo; packageFirst = setelan Alur booking.
  Future<({int openMin, int closeMin, String tenantId, bool packageFirst})> operatingHours() async {
    const fallback = (openMin: 8 * 60, closeMin: 24 * 60, tenantId: '', packageFirst: false);
    if (AppConfig.useDemoData) return fallback;
    try {
      final slug = _api.tenantSlug ?? '';
      final res = await _api.get('/public/profile${slug.isEmpty ? '' : '?slug=$slug'}');
      if (res is! Map) return fallback;
      final tenantId = '${res['id'] ?? res['tenant_id'] ?? ''}';
      // Satu sumber logika window (24 jam & lewat tengah malam) via slot_engine.
      final w = operatingWindow(
        '${res['open_time'] ?? ''}',
        '${res['close_time'] ?? ''}',
        is24h: res['is_24h'] == true,
      );
      return (
        openMin: w.open,
        closeMin: w.close,
        tenantId: tenantId,
        packageFirst: isPackageFirstPage(res['landing_page_config']),
      );
    } catch (_) {
      return fallback;
    }
  }

  List _asList(dynamic v) {
    if (v is List) return v;
    if (v is Map) {
      for (final k in ['resources', 'items', 'data']) {
        if (v[k] is List) return v[k] as List;
      }
    }
    return const [];
  }

  // --- data demo ---
  static const _demoResources = [
    ResourceEntry(resourceId: 'r1', resourceName: 'Station 03', category: 'PC', status: 'active', packages: [
      ResourcePackage(resourceId: 'r1', resourceName: 'Station 03', itemId: 'p1', name: 'Reguler', price: 15000, unitDuration: 60, priceUnit: 'hour'),
      ResourcePackage(resourceId: 'r1', resourceName: 'Station 03', itemId: 'p1b', name: 'Paket 3 Jam', price: 40000, unitDuration: 180, priceUnit: 'session'),
    ]),
    ResourceEntry(resourceId: 'r3', resourceName: 'PS5 Room B', category: 'PS5', status: 'active', packages: [
      ResourcePackage(resourceId: 'r3', resourceName: 'PS5 Room B', itemId: 'p3', name: 'Private / jam', price: 20000, unitDuration: 60, priceUnit: 'hour'),
    ]),
    ResourceEntry(resourceId: 'r5', resourceName: 'Kamar Kos A1', category: 'Room', status: 'active', packages: [
      ResourcePackage(resourceId: 'r5', resourceName: 'Kamar Kos A1', itemId: 'p5', name: 'Harian', price: 120000, unitDuration: 1440, priceUnit: 'day'),
    ]),
  ];
  static const _demoAddons = [
    Addon(resourceId: 'r1', itemId: 'a1', name: 'Headset', price: 5000),
    Addon(resourceId: 'r3', itemId: 'a2', name: 'Kursi tambahan', price: 8000),
  ];
}
