import 'dart:async';
import 'package:flutter/foundation.dart';

import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../repositories/admin_notifications_repository.dart';

/// Badge jumlah notifikasi staff belum dibaca. Di-refresh saat app dibuka/
/// foreground, saat navigasi, dan otomatis saat ada event realtime masuk
/// (booking/pembayaran/order/sesi menghasilkan notifikasi staff).
class AdminNotificationsController extends ChangeNotifier {
  AdminNotificationsController(this._repo, {this.isAdminSession}) {
    _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
  }
  final AdminNotificationsRepository _repo;

  /// Sesi aktif adalah admin/staff (bukan customer)? Badge notifikasi staff
  /// memakai endpoint admin (/notifications/unread-count, AdminOnly). Saat sesi
  /// customer, memanggilnya = 403 sah + bocor ke log. Guard di sini agar refresh
  /// realtime hanya jalan untuk sesi bisnis. Null = anggap boleh (kompat lama).
  final bool Function()? isAdminSession;
  bool get _adminActive => isAdminSession?.call() ?? true;

  int _unread = 0;
  int get unread => _unread;

  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _refreshDebounce;

  void _onRealtimeEvent(RealtimeEvent event) {
    // Sesi customer: jangan pernah menembak endpoint admin dari event realtime
    // (mis. customer meng-upload bukti → event payment.* → 403 sah di log).
    if (!_adminActive) return;
    final type = event.type.toLowerCase();
    if (type.isEmpty) return;
    // Event yang berpotensi memunculkan notifikasi staff baru.
    if (!(type.startsWith('booking.') ||
        type.startsWith('payment.') ||
        type.startsWith('order.') ||
        type.startsWith('session.'))) {
      return;
    }
    // Beberapa event beruntun → satu refresh count.
    _refreshDebounce?.cancel();
    _refreshDebounce = Timer(const Duration(milliseconds: 400), refresh);
  }

  Future<void> refresh() async {
    if (!_adminActive) return; // sesi non-admin → endpoint admin akan 403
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

  @override
  void dispose() {
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    super.dispose();
  }
}
