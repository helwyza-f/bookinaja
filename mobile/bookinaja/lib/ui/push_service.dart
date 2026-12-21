import 'dart:convert';
import 'dart:io' show Platform;
import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'app_version_info.dart';
import '../api/api_client.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import 'deep_link_service.dart';
import 'nav_key.dart';
import 'sound.dart';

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

  /// Dipasang ke MaterialApp.navigatorKey → navigasi dari luar widget (tap notif).
  GlobalKey<NavigatorState> get navigatorKey => appNavigatorKey;

  static const _channel = AndroidNotificationChannel(
    'bk_orders', 'Pesanan & Booking',
    description: 'Notifikasi pesanan/booking masuk',
    importance: Importance.high,
  );

  // Channel bersuara khas (suara channel Android tetap sejak dibuat → ganti
  // suara = id baru). Id & nama file harus sama dgn backend push/sender.go.
  static const _alertChannels = [
    AndroidNotificationChannel(
      'bk_alert_order_v1', 'Pesanan masuk',
      description: 'Bunyi keras saat pesanan/booking baru masuk',
      importance: Importance.max,
      sound: RawResourceAndroidNotificationSound('order_incoming'),
      audioAttributesUsage: AudioAttributesUsage.alarm,
    ),
    AndroidNotificationChannel(
      'bk_alert_payment_v1', 'Pembayaran diterima',
      description: 'Bunyi saat pembayaran pelanggan masuk',
      importance: Importance.max,
      sound: RawResourceAndroidNotificationSound('payment_received'),
    ),
    AndroidNotificationChannel(
      'bk_alert_review_v1', 'Bukti bayar perlu dicek',
      description: 'Bunyi saat bukti transfer menunggu verifikasi',
      importance: Importance.max,
      sound: RawResourceAndroidNotificationSound('payment_review'),
    ),
  ];

  void bindApi(ApiClient api) => _api = api;

  /// Callback opsional saat pesan push masuk (foreground) → dipakai untuk
  /// menyegarkan badge notifikasi (realtime-ish). Di-set dari app root.
  VoidCallback? onMessageReceived;

  /// Inisialisasi Firebase + local notifications + listener. Aman dipanggil
  /// sekali di main(); gagal → no-op.
  /// [askPermission] false → izin notifikasi belum diminta (mis. pemasangan
  /// pertama: diminta setelah slide onboarding selesai, via [requestPermission]).
  Future<void> init({bool askPermission = true}) async {
    if (_ready) return;
    try {
      await Firebase.initializeApp();
    } catch (e) {
      debugPrint('PushService: Firebase init gagal (lewati): $e');
      return;
    }
    try {
      const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
      // Jangan minta izin saat inisialisasi (default plugin = langsung minta):
      // izin diminta lewat FirebaseMessaging.requestPermission, yaitu setelah
      // slide onboarding pada pemasangan pertama.
      const iosInit = DarwinInitializationSettings(
        requestAlertPermission: false,
        requestBadgePermission: false,
        requestSoundPermission: false,
      );
      await _local.initialize(
        settings: const InitializationSettings(android: androidInit, iOS: iosInit),
        onDidReceiveNotificationResponse: (resp) => _handlePayload(resp.payload),
      );
      final android =
          _local.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
      await android?.createNotificationChannel(_channel);
      for (final c in _alertChannels) {
        await android?.createNotificationChannel(c);
      }

      if (askPermission) await FirebaseMessaging.instance.requestPermission();
      // iOS: tampilkan notifikasi walau foreground.
      await FirebaseMessaging.instance.setForegroundNotificationPresentationOptions(
          alert: true, badge: true, sound: true);

      FirebaseMessaging.onMessage.listen(_showForeground);
      FirebaseMessaging.instance.onTokenRefresh.listen(_register);
      // Tap notifikasi saat app di background → buka layar terkait.
      FirebaseMessaging.onMessageOpenedApp.listen((m) => _handleData(m.data));
      // App dibuka dari keadaan mati oleh notifikasi.
      final initial = await FirebaseMessaging.instance.getInitialMessage();
      if (initial != null) {
        WidgetsBinding.instance.addPostFrameCallback((_) => _handleData(initial.data));
      }
      _ready = true;
    } catch (e) {
      debugPrint('PushService: setup gagal: $e');
    }
  }

  /// Minta izin notifikasi (dialog sistem). Aman dipanggil berulang.
  Future<void> requestPermission() async {
    if (!_ready) return;
    try {
      await FirebaseMessaging.instance.requestPermission();
    } catch (e) {
      debugPrint('PushService: requestPermission gagal: $e');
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
        'app_version': AppVersionInfo.full,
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
    onMessageReceived?.call(); // segarkan badge notifikasi
    _bridgeToRealtime(m.data); // push → RealtimeBus agar layar detail ikut refresh
    final n = m.notification;
    if (n == null) return;
    // App terbuka: suara keras diputar di dalam app (merebut audio focus →
    // musik berhenti); notifikasi lokalnya dibuat senyap agar tak dobel.
    final alert = orderSoundForType('${m.data['type'] ?? ''}');
    if (alert != null) {
      BkSoundGate.playForEvent('${m.data['type']}',
          entityId: '${m.data['order_id'] ?? m.data['booking_id'] ?? ''}', title: n.title, body: n.body);
    }
    _local.show(
      id: n.hashCode,
      title: n.title,
      body: n.body,
      payload: m.data.isEmpty ? null : jsonEncode(m.data),
      notificationDetails: NotificationDetails(
        android: AndroidNotificationDetails(_channel.id, _channel.name,
            channelDescription: _channel.description, importance: Importance.high, priority: Priority.high,
            playSound: alert == null),
        iOS: DarwinNotificationDetails(presentSound: alert == null),
      ),
    );
  }

  /// Push (FCM) terbukti sampai walau WS realtime kadang tidak. Terbitkan event
  /// sintetis ke RealtimeBus dari data push (booking_id/order_id) agar layar
  /// detail yang sedang terbuka menyegarkan diri - pemicu refresh yang andal
  /// tanpa bergantung koneksi WebSocket. Tipe pakai prefiks '.push' agar lolos
  /// filter layar (booking./order.) tanpa keliru dianggap event spesifik.
  void _bridgeToRealtime(Map<String, dynamic> data) {
    if (data.isEmpty) return;
    final bookingId = '${data['booking_id'] ?? ''}'.trim();
    final orderId = '${data['order_id'] ?? ''}'.trim();
    if (bookingId.isNotEmpty) {
      RealtimeBus.instance.publish(RealtimeEvent(
        type: 'booking.push',
        entityId: bookingId,
        refs: {'booking_id': bookingId},
      ));
    }
    if ('${data['type'] ?? ''}' == 'bookinaja_pay') {
      RealtimeBus.instance.publish(const RealtimeEvent(type: 'bpay.push'));
    }
    if (orderId.isNotEmpty) {
      RealtimeBus.instance.publish(RealtimeEvent(
        type: 'order.push',
        entityId: orderId,
        refs: {'order_id': orderId},
      ));
    }
  }

  void _handlePayload(String? payload) {
    if (payload == null || payload.isEmpty) return;
    try {
      final data = Map<String, dynamic>.from(jsonDecode(payload) as Map);
      _handleData(data);
    } catch (_) {}
  }

  /// Rute tap notifikasi → router deep-link terpusat (satu logika dgn app_links).
  void _handleData(Map<String, dynamic> data) => DeepLinkService.instance.handleFcmData(data);
}
