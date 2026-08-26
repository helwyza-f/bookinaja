import 'package:flutter/foundation.dart';

import '../repositories/admin_notifications_repository.dart';

/// Badge jumlah notifikasi staff belum dibaca. Di-refresh saat app dibuka/
/// foreground dan saat ada event realtime/push masuk.
class AdminNotificationsController extends ChangeNotifier {
  AdminNotificationsController(this._repo);
  final AdminNotificationsRepository _repo;

  int _unread = 0;
  int get unread => _unread;

  Future<void> refresh() async {
    try {
      final n = await _repo.unreadCount();
      if (n != _unread) {
        _unread = n;
        notifyListeners();
      }
    } catch (_) {
      // best-effort; badge tak wajib
    }
  }

  void setUnread(int value) {
    final v = value < 0 ? 0 : value;
    if (v != _unread) {
      _unread = v;
      notifyListeners();
    }
  }
}
