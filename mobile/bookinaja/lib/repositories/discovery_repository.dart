import '../api/api_client.dart';
import '../models/catalog.dart';
import '../models/discovery.dart';

/// Discovery publik (tanpa auth): daftar tenant & profil lengkap untuk sisi
/// pelanggan. Memakai endpoint `/public/*` - tidak butuh konteks tenant aktif.
class DiscoveryRepository {
  DiscoveryRepository(this._api);
  final ApiClient _api;

  /// GET /public/tenants → {items:[...]}. Direktori tenant untuk layar Discover.
  Future<List<TenantDirectoryItem>> listTenants() async {
    final res = await _api.get('/public/tenants');
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : (res is List ? res : const []);
    return list
        .whereType<Map>()
        .map((e) => TenantDirectoryItem.fromJson(Map<String, dynamic>.from(e)))
        .where((t) => t.slug.isNotEmpty)
        .toList();
  }

  /// GET /public/landing?slug=X → {profile, resources}. Profil tenant + katalog
  /// resource/paket untuk layar TenantProfile.
  Future<TenantProfile> tenantProfile(String slug) async {
    final res = await _api.get(
      '/public/landing?slug=${Uri.encodeQueryComponent(slug)}',
    );
    return TenantProfile.fromLanding(Map<String, dynamic>.from(res as Map));
  }

  /// GET /public/resources/:id → detail resource untuk layar detail unit.
  Future<Map<String, dynamic>> resourceDetail(String id) async {
    final res = await _api.get('/public/resources/${Uri.encodeComponent(id)}');
    return Map<String, dynamic>.from(res as Map);
  }

  /// GET /guest/availability/:resource_id?date=YYYY-MM-DD → busy slots.
  Future<
    ({
      List<BusySlot> busy,
      int intervalMin,
      String openTime,
      String closeTime,
      bool is24h,
      bool isClosed,
    })
  >
  resourceAvailability(String id, DateTime date) async {
    final d =
        '${date.year.toString().padLeft(4, '0')}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
    final res = await _api.get(
      '/guest/availability/${Uri.encodeComponent(id)}?date=$d',
    );
    final map = res is Map ? res : const {};
    final slots = map['busy_slots'] is List ? map['busy_slots'] as List : const [];
    final busy = slots
        .whereType<Map>()
        .map((e) => BusySlot.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    // 0 = Auto (step ikut durasi paket di sisi engine); jangan dikoersi ke 30.
    final interval = (map['slot_interval_minutes'] is num) ? (map['slot_interval_minutes'] as num).toInt() : 0;
    final openTime = (map['open_time'] is String) ? map['open_time'] as String : '';
    final closeTime = (map['close_time'] is String) ? map['close_time'] as String : '';
    final is24h = map['is_24h'] == true;
    final isClosed = map['is_closed'] == true;
    return (
      busy: busy,
      intervalMin: interval < 0 ? 0 : interval,
      openTime: openTime,
      closeTime: closeTime,
      is24h: is24h,
      isClosed: isClosed,
    );
  }
}
