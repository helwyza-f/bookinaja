import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_analytics/firebase_analytics.dart';

/// Pembungkus tipis Firebase Analytics. Best-effort: bila Firebase belum
/// terinisialisasi (mis. plist/google-services belum siap di suatu platform),
/// semua panggilan jadi no-op dan app tetap jalan.
class AnalyticsService {
  AnalyticsService._();
  static final AnalyticsService instance = AnalyticsService._();

  FirebaseAnalytics? _fa;
  FirebaseAnalyticsObserver? _observer;

  /// Panggil SETELAH PushService.init() (yang menjalankan Firebase.initializeApp).
  void init() {
    try {
      if (Firebase.apps.isEmpty) return;
      _fa = FirebaseAnalytics.instance;
      _observer = FirebaseAnalyticsObserver(analytics: _fa!);
    } catch (e) {
      debugPrint('AnalyticsService: init gagal (lewati): $e');
    }
  }

  /// Observer untuk merekam screen_view otomatis (dipasang di MaterialApp).
  FirebaseAnalyticsObserver? get observer => _observer;

  /// Catat event kustom. Nama & param mengikuti batasan Firebase (snake_case).
  void log(String name, [Map<String, Object?>? params]) {
    final fa = _fa;
    if (fa == null) return;
    try {
      final clean = <String, Object>{};
      params?.forEach((k, v) {
        if (v == null) return;
        // Firebase hanya terima String/num sebagai nilai param; bool & tipe
        // lain di-coerce (bool→1/0) agar tak memicu assertion di logEvent.
        if (v is String || v is num) {
          clean[k] = v;
        } else if (v is bool) {
          clean[k] = v ? 1 : 0;
        } else {
          clean[k] = v.toString();
        }
      });
      // logEvent memvalidasi tipe di dalam Future (async) — error sebelum await
      // masuk ke Future, bukan ke try/catch ini. Tangkap via catchError supaya
      // tak jadi unhandled exception yang meng-crash build.
      // ignore: discarded_futures
      fa.logEvent(name: name, parameters: clean.isEmpty ? null : clean).catchError((_) {});
    } catch (_) {}
  }

  /// Tandai peran sesi (owner/staff/customer) untuk segmentasi.
  void setRole(String role) {
    final fa = _fa;
    if (fa == null) return;
    // ignore: discarded_futures
    fa.setUserProperty(name: 'role', value: role);
  }
}
