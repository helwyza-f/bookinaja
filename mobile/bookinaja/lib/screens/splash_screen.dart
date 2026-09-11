import 'package:flutter/material.dart';

/// Splash Flutter yang MULUS menyambung native splash (flutter_native_splash):
/// latar & wordmark dibuat identik dengan konfigurasi native supaya handoff
/// native→Flutter tak "patah". Ditampilkan selama [AuthController.booting]
/// (restore sesi dari secure storage).
///
/// Agar seamless, tiga hal WAJIB sama dengan native (di pubspec `flutter_native_splash`):
///   1. warna latar  → `_brandDark` == `color:` native (#0D1526)
///   2. wordmark      → aset & posisi (center layar) sama; spinner tak boleh
///                      menggeser logo, jadi ia di-overlay di bawah (Stack).
///   3. ukuran        → native menampilkan wordmark pada 288dp konstan di semua
///                      densitas (splash.png 288..1152px ÷ density = 288dp), jadi
///                      di sini pakai width 288 (logical px = dp) → persis sama.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  // WAJIB sama dengan `color:` & `android_12.color:` di flutter_native_splash.
  static const Color _brandDark = Color(0xFF0D1526); // design-ok: brand splash, samakan dgn native

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      backgroundColor: _brandDark,
      body: Stack(
        children: [
          // Wordmark di TENGAH layar — sama seperti native (image di-center).
          // Spinner sengaja TIDAK di sini agar posisi logo tak bergeser.
          Center(
            child: SizedBox(
              width: 288, // == 288dp native (splash.png / density)
              child: Image(
                image: AssetImage('assets/branding/splash_wordmark.png'),
                fit: BoxFit.contain,
              ),
            ),
          ),
          // Indikator halus di bawah — overlay, tak memengaruhi posisi logo.
          Align(
            alignment: Alignment(0, 0.72),
            child: SizedBox(
              width: 24,
              height: 24,
              child: CircularProgressIndicator(
                strokeWidth: 2.4,
                valueColor: AlwaysStoppedAnimation<Color>(Color(0x66FFFFFF)), // design-ok: scrim putih transparan di atas brand gelap
              ),
            ),
          ),
        ],
      ),
    );
  }
}
