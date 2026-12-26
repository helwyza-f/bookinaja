import '../utils/biz_time.dart';

/// Ulasan customer terhadap tenant.
class Review {
  final String id;
  final String tenantId;
  final String bookingId;
  final int rating; // 1..5
  final String comment;
  final String customerName;
  final DateTime createdAt;

  const Review({
    required this.id,
    required this.tenantId,
    required this.bookingId,
    required this.rating,
    this.comment = '',
    this.customerName = '',
    required this.createdAt,
  });

  factory Review.fromJson(Map<String, dynamic> j) {
    int r(dynamic v) => v is num ? v.toInt() : int.tryParse('$v') ?? 0;
    return Review(
      id: '${j['id'] ?? ''}',
      tenantId: '${j['tenant_id'] ?? ''}',
      bookingId: '${j['booking_id'] ?? ''}',
      rating: r(j['rating']),
      comment: '${j['comment'] ?? ''}',
      customerName: '${j['customer_name'] ?? ''}',
      createdAt: DateTime.tryParse('${j['created_at'] ?? ''}')?.biz ?? bizNow(),
    );
  }
}

/// Agregat rating tenant + daftar ulasan.
class TenantReviews {
  final double average;
  final int count;
  final List<Review> items;
  const TenantReviews({this.average = 0, this.count = 0, this.items = const []});

  factory TenantReviews.fromJson(Map<String, dynamic> j) {
    double avg(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
    int cnt(dynamic v) => v is num ? v.toInt() : int.tryParse('$v') ?? 0;
    final list = (j['items'] as List?) ?? const [];
    return TenantReviews(
      average: avg(j['average']),
      count: cnt(j['count']),
      items: list.map((e) => Review.fromJson(Map<String, dynamic>.from(e as Map))).toList(),
    );
  }
}

/// Booking selesai yang belum diulas (GET /user/me/reviews/pending).
class PendingReview {
  final String bookingId;
  final String tenantId;
  final String tenantName;
  final String resourceName;
  final DateTime startTime;

  const PendingReview({
    required this.bookingId,
    required this.tenantId,
    this.tenantName = '',
    this.resourceName = '',
    required this.startTime,
  });

  factory PendingReview.fromJson(Map<String, dynamic> j) => PendingReview(
        bookingId: '${j['booking_id'] ?? ''}',
        tenantId: '${j['tenant_id'] ?? ''}',
        tenantName: '${j['tenant_name'] ?? ''}',
        resourceName: '${j['resource_name'] ?? ''}',
        startTime: DateTime.tryParse('${j['start_time'] ?? ''}')?.biz ?? bizNow(),
      );
}
