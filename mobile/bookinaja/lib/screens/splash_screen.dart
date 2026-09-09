import 'package:flutter/material.dart';

/// Splash Flutter yang mulus menyambung native splash (flutter_native_splash):
/// latar brand-dark + wordmark Bookinaja, plus indikator halus. Ditampilkan
/// selama [AuthController.booting] (restore sesi dari secure storage), jadi
/// tak ada lagi spinner telanjang di layar putih.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  // Sama dengan `color:` di konfigurasi flutter_native_splash (pubspec).
  static const Color _brandDark = Color(0xFF1A181D); // design-ok: aksen varian one-off

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      backgroundColor: _brandDark,
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Image(
              image: AssetImage('assets/branding/splash_wordmark.png'),
              width: 220,
              fit: BoxFit.contain,
            ),
            SizedBox(height: 32),
            SizedBox(
              width: 24,
              height: 24,
              child: CircularProgressIndicator(
                strokeWidth: 2.4,
                valueColor: AlwaysStoppedAnimation<Color>(Color(0x66FFFFFF)), // design-ok: scrim/overlay ber-alpha
              ),
            ),
          ],
        ),
      ),
    );
  }
}
