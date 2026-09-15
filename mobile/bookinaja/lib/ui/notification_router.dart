import 'package:flutter/material.dart';

import '../models/app_notification.dart';
import '../screens/notification_detail_screen.dart';
import 'deep_link_service.dart';

/// Satu titik untuk memutuskan aksi ketika sebuah notifikasi inbox ditekan.
/// Prioritas:
///   1. Ada tautan internal (`bookinaja://...` / `https://bookinaja.com/...`)
///      → arahkan lewat DeepLinkService (branch staff/customer otomatis).
///   2. Ada order_id/booking_id → deep-link internal terkait.
///   3. Selain itu (broadcast, tautan web eksternal, atau tanpa target)
///      → buka NotificationDetailScreen (gambar + isi + tombol tautan).
class NotificationRouter {
  static bool _isInternal(Uri u) =>
      u.scheme == 'bookinaja' ||
      (u.host.isNotEmpty && u.host.endsWith('bookinaja.com'));

  static void open(BuildContext context, AppNotification n) {
    final link = n.linkUrl;
    if (link.isNotEmpty) {
      final uri = Uri.tryParse(link);
      if (uri != null && _isInternal(uri)) {
        DeepLinkService.instance.handleUri(uri);
        return;
      }
      // Tautan web eksternal → detail (tombol "Buka Tautan").
      _openDetail(context, n);
      return;
    }
    if (n.orderId.isNotEmpty) {
      DeepLinkService.instance.handleUri(Uri.parse('bookinaja://order/${n.orderId}'));
      return;
    }
    if (n.bookingId.isNotEmpty) {
      DeepLinkService.instance.handleUri(Uri.parse('bookinaja://booking/${n.bookingId}'));
      return;
    }
    _openDetail(context, n);
  }

  static void _openDetail(BuildContext context, AppNotification n) {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => NotificationDetailScreen(notification: n)),
    );
  }
}
