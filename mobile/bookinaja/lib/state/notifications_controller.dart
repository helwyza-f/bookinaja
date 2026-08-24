import 'package:flutter/foundation.dart';

import '../repositories/notifications_repository.dart';

/// Menyimpan jumlah notifikasi belum dibaca untuk badge. Di-refresh saat app
/// dibuka/kembali ke foreground dan ketika ada pesan push masuk (realtime).
class NotificationsController extends ChangeNotifier {
  NotificationsController(this._repo);
  final NotificationsRepository _repo;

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
      // diamkan; badge cukup best-effort
    }
  }

  /// Dipanggil setelah user membuka/menandai notifikasi agar badge sinkron.
  void setUnread(int value) {
    if (value != _unread) {
      _unread = value < 0 ? 0 : value;
      notifyListeners();
    }
  }
}
