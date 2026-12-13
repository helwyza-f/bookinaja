import 'package:sign_in_with_apple/sign_in_with_apple.dart';

/// Sign in with Apple (iOS). Mengembalikan identity token + nama (Apple hanya
/// memberi nama pada login pertama), atau null bila dibatalkan pengguna.
class AppleAuthService {
  AppleAuthService._();

  static Future<({String idToken, String name})?> signIn() async {
    try {
      final cred = await SignInWithApple.getAppleIDCredential(
        scopes: [
          AppleIDAuthorizationScopes.email,
          AppleIDAuthorizationScopes.fullName,
        ],
      );
      final token = cred.identityToken;
      if (token == null || token.isEmpty) {
        throw Exception('Apple tidak mengirim token. Coba lagi.');
      }
      final name = [
        cred.givenName,
        cred.familyName,
      ].whereType<String>().where((s) => s.trim().isNotEmpty).join(' ');
      return (idToken: token, name: name);
    } on SignInWithAppleAuthorizationException catch (e) {
      if (e.code == AuthorizationErrorCode.canceled) return null;
      if (e.code == AuthorizationErrorCode.unknown) {
        // Mis. iPhone belum masuk Apple ID & pengguna menutup dialognya.
        throw Exception(
          'Sign in with Apple belum bisa dipakai. Pastikan iPhone sudah '
          'masuk ke Apple ID di Pengaturan, atau masuk dengan email.',
        );
      }
      throw Exception('Sign in with Apple gagal. Coba lagi atau masuk dengan email.');
    }
  }
}
