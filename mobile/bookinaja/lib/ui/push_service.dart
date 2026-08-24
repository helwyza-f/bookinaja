import 'dart:io' show Platform;
import 'package:flutter/foundation.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import '../api/api_client.dart';

/// Push notification (FCM). Best-effort: bila Firebase belum terkonfigurasi di
/// platform (mis. plist iOS belum di target, atau APNs belum siap), init gagal
/// diam-diam & app tetap jalan. Token didaftarkan ke backend (POST /devices)
/// setelah login; dilepas saat logout.
class PushService {
  PushService._();
  static final PushService instance = PushService._();

  ApiClient? _api;
  final FlutterLocalNotificationsPlugin _local = FlutterLocalNotificationsPlugin();
  bool _ready = false;

  static const _channel = AndroidNotificationChannel(
    'bk_orders', 'Pesanan & Booking',
    description: 'Notifikasi pesanan/booking masuk',
    importance: Importance.high,
  );

  void bindApi(ApiClient api) => _api = api;

  /// Inisialisasi Firebase + local notifications + listener. Aman dipanggil
  /// sekali di main(); gagal → no-op.
  Future<void> init() async {
    if (_ready) return;
    try {
      await Firebase.initializeApp();
    } catch (e) {
      debugPrint('PushService: Firebase init gagal (lewati): $e');
      return;
    }
    try {
      const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
      const iosInit = DarwinInitializationSettings();
      await _local.initialize(settings: const InitializationSettings(android: androidInit, iOS: iosInit));
      await _local
          .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
          ?.createNotificationChannel(_channel);

      await FirebaseMessaging.instance.requestPermission();
      // iOS: tampilkan notifikasi walau foreground.
      await FirebaseMessaging.instance.setForegroundNotificationPresentationOptions(
          alert: true, badge: true, sound: true);

      FirebaseMessaging.onMessage.listen(_showForeground);
      FirebaseMessaging.instance.onTokenRefresh.listen(_register);
      _ready = true;
    } catch (e) {
      debugPrint('PushService: setup gagal: $e');
    }
  }

  /// Ambil token & daftarkan ke backend. Panggil setelah login.
  Future<void> syncToken() async {
    if (!_ready) return;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null && token.isNotEmpty) await _register(token);
    } catch (e) {
      debugPrint('PushService: getToken gagal: $e');
    }
  }

  Future<void> _register(String token) async {
    final api = _api;
    if (api == null) return;
    try {
      await api.post('/devices', body: {
        'token': token,
        'platform': Platform.isIOS ? 'ios' : 'android',
      });
    } catch (e) {
      debugPrint('PushService: register token gagal: $e');
    }
  }

  /// Lepas token perangkat dari backend (saat logout).
  Future<void> unregister() async {
    if (!_ready) return;
    final api = _api;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null && api != null) {
        await api.delete('/devices?token=${Uri.encodeQueryComponent(token)}');
      }
    } catch (e) {
      debugPrint('PushService: unregister gagal: $e');
    }
  }

  void _showForeground(RemoteMessage m) {
    final n = m.notification;
    if (n == null) return;
    _local.show(
      id: n.hashCode,
      title: n.title,
      body: n.body,
      notificationDetails: NotificationDetails(
        android: AndroidNotificationDetails(_channel.id, _channel.name,
            channelDescription: _channel.description, importance: Importance.high, priority: Priority.high),
        iOS: const DarwinNotificationDetails(),
      ),
    );
  }
}
