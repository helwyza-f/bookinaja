import '../api/api_client.dart';
import '../models/favorite_tenant.dart';

/// Akses favorit tenant milik customer.
class FavoritesRepository {
  FavoritesRepository(this._api);
  final ApiClient _api;

  /// GET /user/me/places → bisnis yang pernah dibooking/dipesan customer
  /// (termasuk yang tidak tampil di Jelajah).
  Future<List<Map<String, dynamic>>> myPlaces() async {
    final res = await _api.get('/user/me/places');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items.map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  /// GET /user/me/has-business → customer ini juga punya/ikut bisnis di Bookinaja?
  Future<bool> hasBusiness() async {
    final res = await _api.get('/user/me/has-business');
    return res is Map && res['has_business'] == true;
  }

  Future<List<FavoriteTenant>> list() async {
    final res = await _api.get('/user/me/favorites');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items.map((e) => FavoriteTenant.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// Himpunan tenant_id yang difavoritkan (untuk penanda hati di kartu).
  Future<Set<String>> ids() async {
    final res = await _api.get('/user/me/favorite-ids');
    final list = (res is Map ? res['tenant_ids'] : null) as List? ?? const [];
    return list.map((e) => '$e').toSet();
  }

  /// Cek satu tenant difavoritkan - hemat (tak menarik seluruh daftar). Dipakai
  /// penanda hati di detail tenant.
  Future<bool> isFavorite(String tenantId) async {
    final res = await _api.get('/user/me/favorites/$tenantId/status');
    return res is Map && res['favorited'] == true;
  }

  Future<void> add(String tenantId) => _api.post('/user/me/favorites/$tenantId');

  Future<void> remove(String tenantId) => _api.delete('/user/me/favorites/$tenantId');
}
