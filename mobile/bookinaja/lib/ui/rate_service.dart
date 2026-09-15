import 'package:flutter/foundation.dart';
import 'package:in_app_review/in_app_review.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../config.dart';

/// Rate Your App — dua jalur:
///  1) [openStoreListing] : tombol eksplisit "Beri Rating" di setelan → buka
///     halaman toko.
///  2) [maybeAskReview]    : In-App Review API resmi, dipicu setelah user
///     menyelesaikan aksi bernilai (mis. checkout/booking sukses). Dibatasi
///     agar tidak mengganggu: minimal N aksi sukses & jeda antar-permintaan.
class RateService {
  RateService._();
  static final RateService instance = RateService._();

  final InAppReview _review = InAppReview.instance;

  static const _kCount = 'rate_positive_actions';
  static const _kLastAsk = 'rate_last_asked_ms';
  static const _minActions = 3; // minimal aksi sukses sebelum diminta
  static const _cooldown = Duration(days: 60); // jeda antar permintaan

  /// Buka halaman toko untuk memberi rating (dipakai tombol di setelan).
  Future<void> openStoreListing() async {
    try {
      await _review.openStoreListing(
        appStoreId: AppConfig.iosAppStoreId.isNotEmpty ? AppConfig.iosAppStoreId : null,
      );
    } catch (e) {
      debugPrint('RateService: openStoreListing gagal: $e');
    }
  }

  /// Catat satu aksi sukses; bila ambang & cooldown terpenuhi, munculkan
  /// prompt In-App Review resmi (sistem yang memutuskan tampil atau tidak).
  Future<void> registerPositiveActionAndMaybeAsk() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final count = (prefs.getInt(_kCount) ?? 0) + 1;
      await prefs.setInt(_kCount, count);
      if (count < _minActions) return;

      final lastMs = prefs.getInt(_kLastAsk) ?? 0;
      final last = DateTime.fromMillisecondsSinceEpoch(lastMs);
      if (lastMs != 0 && DateTime.now().difference(last) < _cooldown) return;

      if (await _review.isAvailable()) {
        await _review.requestReview();
        await prefs.setInt(_kLastAsk, DateTime.now().millisecondsSinceEpoch);
      }
    } catch (e) {
      debugPrint('RateService: requestReview gagal: $e');
    }
  }
}
