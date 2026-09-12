import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Splash Flutter yang MULUS menyambung native splash (flutter_native_splash):
/// latar & wordmark dibuat identik dengan konfigurasi native supaya handoff
/// native→Flutter tak "patah". Ditampilkan selama [AuthController.booting]
/// (restore sesi dari secure storage).
///
/// Agar seamless, tiga hal WAJIB sama dengan native (di pubspec `flutter_native_splash`):
///   1. warna latar  → `_brandLight` == `color:` native (#F5FAFE)
///   2. wordmark      → aset & posisi (center layar) sama; spinner tak boleh
///                      menggeser logo, jadi ia di-overlay di bawah (Stack).
///   3. ukuran        → native menampilkan wordmark pada ~288dp; di sini pakai
///                      width 288 (logical px = dp) → dekat dengan native.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  // WAJIB sama dengan `color:` & `android_12.color:` di flutter_native_splash.
  static const Color _brandLight = Color(0xFFF5FAFE); // design-ok: brand splash light, samakan dgn native

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      // Latar terang → ikon status bar gelap agar terbaca.
      value: SystemUiOverlayStyle.dark.copyWith(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: _brandLight,
        systemNavigationBarIconBrightness: Brightness.dark,
      ),
      child: const Scaffold(
        backgroundColor: _brandLight,
        body: Stack(
          children: [
            // Wordmark di TENGAH layar — sama seperti native (image di-center).
            // Spinner sengaja TIDAK di sini agar posisi logo tak bergeser.
            Center(
              child: SizedBox(
                width: 288, // == ~288dp native
                child: Image(
                  image: AssetImage('assets/branding/ic_light_wordmark_full.png'),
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
                  valueColor: AlwaysStoppedAnimation<Color>(Color(0x552F6BFF)), // design-ok: aksen brand transparan di atas latar terang
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
