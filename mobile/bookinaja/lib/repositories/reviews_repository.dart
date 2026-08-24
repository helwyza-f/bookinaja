import '../api/api_client.dart';
import '../models/review.dart';

/// Akses ulasan/rating tenant.
class ReviewsRepository {
  ReviewsRepository(this._api);
  final ApiClient _api;

  /// Ulasan publik + agregat rating sebuah tenant.
  Future<TenantReviews> forTenant(String tenantId, {int limit = 50}) async {
    final res = await _api.get('/public/tenants/$tenantId/reviews?limit=$limit');
    return TenantReviews.fromJson(res is Map ? Map<String, dynamic>.from(res) : const {});
  }

  /// Buat / perbarui ulasan untuk sebuah booking selesai.
  Future<void> submit({required String bookingId, required int rating, String comment = ''}) {
    return _api.post('/user/me/reviews', body: {
      'booking_id': bookingId,
      'rating': rating,
      'comment': comment,
    });
  }

  /// Ulasan yang sudah saya tulis.
  Future<List<Review>> mine() async {
    final res = await _api.get('/user/me/reviews');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items.map((e) => Review.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// Booking selesai yang belum diulas.
  Future<List<PendingReview>> pending() async {
    final res = await _api.get('/user/me/reviews/pending');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items.map((e) => PendingReview.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// Agregat rating banyak tenant sekaligus (untuk kartu discover).
  /// Mengembalikan map tenantId → (average, count).
  Future<Map<String, ({double average, int count})>> aggregates(List<String> tenantIds) async {
    if (tenantIds.isEmpty) return {};
    final res = await _api.get('/public/reviews/aggregates?ids=${tenantIds.join(',')}');
    final map = (res is Map ? res['aggregates'] : null) as Map? ?? const {};
    final out = <String, ({double average, int count})>{};
    map.forEach((k, v) {
      if (v is Map) {
        final avg = (v['average'] is num) ? (v['average'] as num).toDouble() : 0.0;
        final cnt = (v['count'] is num) ? (v['count'] as num).toInt() : 0;
        out['$k'] = (average: avg, count: cnt);
      }
    });
    return out;
  }

  /// Ulasan saya untuk satu booking (null bila belum ada).
  Future<Review?> forBooking(String bookingId) async {
    final res = await _api.get('/user/me/bookings/$bookingId/review');
    final rv = (res is Map) ? res['review'] : null;
    if (rv is Map) return Review.fromJson(Map<String, dynamic>.from(rv));
    return null;
  }
}
