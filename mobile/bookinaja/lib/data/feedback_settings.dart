import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Preferensi umpan balik lokal-perangkat (haptic & suara). Disimpan di
/// SharedPreferences; di-load sekali di main() sebelum runApp. Dipakai
/// [BkHaptic] & [BkSound] sebagai gerbang, dan oleh FeedbackSettingsScreen.
class BkFeedbackSettings {
  BkFeedbackSettings._();
  static final BkFeedbackSettings instance = BkFeedbackSettings._();

  static const _kHaptics = 'fx_haptics_on';
  static const _kSound = 'fx_sound_on';
  static const _kAlerts = 'fx_alerts_on';
  static const _kPopup = 'fx_popup_on';

  /// Getah taktil aktif - default ON.
  final ValueNotifier<bool> haptics = ValueNotifier<bool>(true);

  /// Suara efek aktif - default OFF (konteks POS sering senyap).
  final ValueNotifier<bool> sound = ValueNotifier<bool>(false);

  /// Bunyi pesanan masuk & pembayaran (keras, menghentikan musik) - default ON.
  final ValueNotifier<bool> alerts = ValueNotifier<bool>(true);

  /// Pop-up pesanan/booking masuk di atas layar - default ON.
  final ValueNotifier<bool> popup = ValueNotifier<bool>(true);

  SharedPreferences? _prefs;

  Future<void> load() async {
    try {
      final p = await SharedPreferences.getInstance();
      _prefs = p;
      haptics.value = p.getBool(_kHaptics) ?? true;
      sound.value = p.getBool(_kSound) ?? false;
      alerts.value = p.getBool(_kAlerts) ?? true;
      popup.value = p.getBool(_kPopup) ?? true;
    } catch (_) {
      // Prefs gagal → pakai default (haptic on, sound off).
    }
  }

  Future<void> setHaptics(bool on) async {
    haptics.value = on;
    await _prefs?.setBool(_kHaptics, on);
  }

  Future<void> setAlerts(bool on) async {
    alerts.value = on;
    await _prefs?.setBool(_kAlerts, on);
  }

  Future<void> setPopup(bool on) async {
    popup.value = on;
    await _prefs?.setBool(_kPopup, on);
  }

  Future<void> setSound(bool on) async {
    sound.value = on;
    await _prefs?.setBool(_kSound, on);
  }
}
