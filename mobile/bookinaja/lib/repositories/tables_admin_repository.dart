import '../api/api_client.dart';

/// Meja tenant untuk "Pesan di Meja". Cermin tabel `tenant_tables` backend.
class TenantTable {
  final String id;
  final String label;
  final String qrToken;
  final bool isActive;

  const TenantTable({
    required this.id,
    this.label = '',
    this.qrToken = '',
    this.isActive = true,
  });

  factory TenantTable.fromJson(Map<String, dynamic> j) => TenantTable(
        id: '${j['id'] ?? ''}',
        label: '${j['label'] ?? ''}',
        qrToken: '${j['qr_token'] ?? ''}',
        isActive: j['is_active'] == null ? true : j['is_active'] == true,
      );

  /// Payload deep link yang di-encode ke QR meja. Dibuka OS → app resolve.
  String get deepLink => 'bookinaja://table/$qrToken';
}

/// Kesiapan tayang "Makan di tempat". blocking mencegah tayang; warnings hanya
/// membatasi (mis. belum ada meja → hanya takeaway).
class DineInReadiness {
  final bool ready;
  final List<String> blocking;
  final List<String> warnings;
  const DineInReadiness({this.ready = false, this.blocking = const [], this.warnings = const []});
}

/// Kelola meja (admin/owner). Endpoint `/admin/tables` (permission fnb.*).
class TablesAdminRepository {
  TablesAdminRepository(this._api);
  final ApiClient _api;

  Future<List<TenantTable>> list() async {
    final res = await _api.get('/admin/tables');
    final list = res is List ? res : const [];
    return list
        .whereType<Map>()
        .map((e) => TenantTable.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  Future<TenantTable> create(String label) async {
    final res = await _api.post('/admin/tables', body: {'label': label});
    return TenantTable.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<TenantTable> update(String id, {required String label, required bool isActive}) async {
    final res = await _api.put('/admin/tables/$id', body: {'label': label, 'is_active': isActive});
    return TenantTable.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<TenantTable> rotateToken(String id) async {
    final res = await _api.post('/admin/tables/$id/rotate');
    return TenantTable.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<void> delete(String id) async {
    await _api.delete('/admin/tables/$id');
  }

  /// Status opt-in "Makan di tempat" (fnb_published) dari profil tenant.
  Future<bool> getFnbPublished() async {
    final res = await _api.get('/admin/profile');
    final map = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    return map['fnb_published'] == true;
  }

  /// GET /admin/tenant/dinein-readiness → {ready, blocking[], warnings[]}.
  Future<DineInReadiness> dineInReadiness() async {
    final res = await _api.get('/admin/tenant/dinein-readiness');
    final map = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    List<String> strs(dynamic v) => v is List ? v.map((e) => '$e').toList() : const [];
    return DineInReadiness(
      ready: map['ready'] == true,
      blocking: strs(map['blocking']),
      warnings: strs(map['warnings']),
    );
  }

  /// POST /admin/tenant/fnb-publish → toggle tayang "Makan di tempat".
  Future<bool> setFnbPublished(bool published) async {
    final res = await _api.post('/admin/tenant/fnb-publish', body: {'published': published});
    final map = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    return map['fnb_published'] == true;
  }
}
