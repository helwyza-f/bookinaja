import '../api/api_client.dart';
import '../models/app_notification.dart';

/// Akses inbox notifikasi customer.
class NotificationsRepository {
  NotificationsRepository(this._api);
  final ApiClient _api;

  Future<({List<AppNotification> items, int unread})> list({int limit = 50}) async {
    final res = await _api.get('/user/me/notifications?limit=$limit');
    final map = res is Map ? res : const {};
    final items = (map['items'] as List? ?? const [])
        .map((e) => AppNotification.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
    final unread = (map['unread'] is num) ? (map['unread'] as num).toInt() : 0;
    return (items: items, unread: unread);
  }

  Future<int> unreadCount() async {
    final res = await _api.get('/user/me/notifications/unread-count');
    return (res is Map && res['unread'] is num) ? (res['unread'] as num).toInt() : 0;
  }

  Future<void> markRead(String id) => _api.post('/user/me/notifications/read', body: {'id': id});

  Future<void> markAllRead() => _api.post('/user/me/notifications/read-all');
}
