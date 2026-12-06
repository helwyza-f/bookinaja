import 'package:google_sign_in/google_sign_in.dart';
import 'package:flutter/foundation.dart';
import '../config.dart';

/// Pembungkus Google Sign-In (paket v7, singleton + initialize/authenticate).
/// Menghasilkan `idToken` Google yang lalu dikirim ke backend:
///   - staff  → POST /auth/google
///   - customer → POST /customer/google/login
///
/// idToken ber-audience = serverClientId (Web client ID), yang divalidasi
/// backend (GOOGLE_CLIENT_ID_WEB). Bila belum dikonfigurasi
/// ([AppConfig.googleEnabled] false), jangan panggil ini - tombol disembunyikan.
class GoogleAuthService {
  GoogleAuthService._();
  static bool _initialized = false;

  static Future<void> _ensureInit() async {
    if (_initialized) return;
    await GoogleSignIn.instance.initialize(
      serverClientId: AppConfig.googleWebClientId.isEmpty
          ? null
          : AppConfig.googleWebClientId,
      clientId: AppConfig.googleIosClientId.isEmpty
          ? null
          : AppConfig.googleIosClientId,
    );
    _initialized = true;
  }

  /// Mulai alur sign-in interaktif. Mengembalikan idToken, atau **null** bila
  /// pengguna membatalkan. Melempar untuk error lain (mis. konfigurasi salah).
  static Future<String?> signInIdToken() async {
    await _ensureInit();
    if (!GoogleSignIn.instance.supportsAuthenticate()) {
      throw Exception('Google Sign-In tidak didukung di platform ini.');
    }
    try {
      final account = await GoogleSignIn.instance.authenticate(
        scopeHint: const ['email', 'profile'],
      );
      debugPrint('GoogleAuthService: account selected=${account.email}');
      final idToken = account.authentication.idToken;
      if (idToken == null || idToken.isEmpty) {
        throw Exception(
          'Google tidak mengirim idToken. Pastikan Web client ID (serverClientId) benar.',
        );
      }
      debugPrint('GoogleAuthService: idToken received, len=${idToken.length}');
      return idToken;
    } on GoogleSignInException catch (e) {
      debugPrint('GoogleAuthService: GoogleSignInException code=${e.code} desc=${e.description}');
      // Batal MURNI oleh pengguna (tanpa detail) → diam. Error konfigurasi di
      // v7 (Credential Manager) kadang menyamar sebagai `canceled` TAPI membawa
      // description (mis. DEVELOPER_ERROR / SHA-1 salah / no credential) → itu
      // harus DIMUNCULKAN, bukan ditelan, agar bisa didiagnosis di build rilis.
      final desc = e.description?.trim() ?? '';
      if (e.code == GoogleSignInExceptionCode.canceled && desc.isEmpty) {
        return null;
      }
      throw Exception('Google Sign-In gagal [${e.code.name}]: '
          '${desc.isEmpty ? "tanpa detail" : desc}');
    }
  }

  /// Lepas sesi Google lokal (dipanggil saat logout app).
  static Future<void> signOut() async {
    if (!_initialized) return;
    try {
      await GoogleSignIn.instance.signOut();
    } catch (_) {
      // Best-effort - logout app tetap lanjut.
    }
  }
}
