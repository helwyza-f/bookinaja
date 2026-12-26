import '../utils/biz_time.dart';

/// Satu notifikasi inbox customer (GET /user/me/notifications).
class AppNotification {
  final String id;
  final String type; // booking_paid | booking_cancelled | booking_completed | general
  final String title;
  final String body;
  final Map<String, dynamic> data;
  final DateTime? readAt;
  final DateTime createdAt;

  const AppNotification({
    required this.id,
    required this.type,
    required this.title,
    this.body = '',
    this.data = const {},
    this.readAt,
    required this.createdAt,
  });

  bool get isRead => readAt != null;

  /// booking_id yang tertaut (bila ada) untuk navigasi ke detail.
  String get bookingId => '${data['booking_id'] ?? ''}';

  /// order_id yang tertaut (bila ada) - notif terkait self-order/penjualan.
  String get orderId => '${data['order_id'] ?? ''}';

  /// Tautan tujuan notif (advanced): deep-link internal (`bookinaja://...` atau
  /// `https://bookinaja.com/...`) ATAU URL web eksternal. Kosong = tanpa target.
  String get linkUrl => '${data['deep_link'] ?? data['link'] ?? ''}'.trim();

  /// Gambar/banner opsional untuk ditampilkan di detail notifikasi.
  String get imageUrl => '${data['image_url'] ?? data['image'] ?? ''}'.trim();

  factory AppNotification.fromJson(Map<String, dynamic> j) {
    DateTime? parse(dynamic v) => v == null ? null : DateTime.tryParse('$v')?.biz;
    return AppNotification(
      id: '${j['id'] ?? ''}',
      type: '${j['type'] ?? 'general'}',
      title: '${j['title'] ?? ''}',
      body: '${j['body'] ?? ''}',
      data: (j['data'] is Map) ? Map<String, dynamic>.from(j['data'] as Map) : const {},
      readAt: parse(j['read_at']),
      createdAt: parse(j['created_at']) ?? bizNow(),
    );
  }
}
