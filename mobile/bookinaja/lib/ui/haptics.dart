import 'package:flutter/services.dart';
import '../data/feedback_settings.dart';

/// Haptic terpusat & konsisten - semua getar lewat sini supaya bisa dimatikan
/// via [BkFeedbackSettings.haptics] dan intensitasnya seragam.
class BkHaptic {
  BkHaptic._();

  static bool get _on => BkFeedbackSettings.instance.haptics.value;

  /// Sentuhan ringan - tekan tombol biasa, ganti tab.
  static void light() {
    if (_on) HapticFeedback.lightImpact();
  }

  /// Pemilihan - pilih chip/kategori, +/- qty. Paling halus.
  static void selection() {
    if (_on) HapticFeedback.selectionClick();
  }

  /// Sukses - checkout beres, tersimpan, terbit. Dua ketuk halus.
  static void success() {
    if (!_on) return;
    HapticFeedback.mediumImpact();
  }

  /// Peringatan - aksi ditolak/butuh perhatian.
  static void warning() {
    if (_on) HapticFeedback.mediumImpact();
  }

  /// Error - gagal simpan/bayar. Getar tegas.
  static void error() {
    if (_on) HapticFeedback.heavyImpact();
  }
}
