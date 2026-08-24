import '../api/api_client.dart';
import '../models/point_event.dart';

/// Akses riwayat poin loyalti customer.
class LoyaltyRepository {
  LoyaltyRepository(this._api);
  final ApiClient _api;

  Future<List<PointEvent>> pointHistory({int limit = 30}) async {
    final res = await _api.get('/user/me/points?limit=$limit');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items.map((e) => PointEvent.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }
}
