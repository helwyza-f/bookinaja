import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config.dart';

/// Konfigurasi app yang bisa diubah dari admin panel platform tanpa rebuild
/// (mis. nomor WhatsApp support untuk chat admin Bookinaja). Diambil sekali saat
/// start dari GET /public/app-config; bila gagal/kosong → fallback ke default
/// build-time di [AppConfig].
class AppRuntimeConfig {
  AppRuntimeConfig._();
  static final AppRuntimeConfig instance = AppRuntimeConfig._();

  String? _supportWhatsapp; // null = belum dimuat; '' = di-set kosong oleh admin

  /// Nomor WA support efektif: hasil admin panel bila terisi, selain itu default
  /// build. Tak pernah benar-benar kosong selama default build terisi → support
  /// selalu bisa dihubungi.
  String get supportWhatsapp {
    final s = _supportWhatsapp;
    if (s != null && s.trim().isNotEmpty) return s.trim();
    return AppConfig.supportWhatsapp;
  }

  bool get supportWhatsappEnabled => supportWhatsapp.trim().isNotEmpty;

  /// Muat konfigurasi runtime (best-effort, tak melempar).
  Future<void> load() async {
    try {
      final uri = Uri.parse('${AppConfig.apiBaseUrl}/public/app-config');
      final res = await http.get(uri).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final body = jsonDecode(res.body);
        if (body is Map && body.containsKey('support_whatsapp')) {
          _supportWhatsapp = '${body['support_whatsapp'] ?? ''}';
        }
      }
    } catch (_) {
      // Abaikan - pakai fallback default build.
    }
  }
}
