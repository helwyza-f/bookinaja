import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Splash Flutter yang MULUS menyambung native splash (flutter_native_splash).
/// Native menampilkan MARK (icon_logo_white_final) di 313dp — di Android 12+ ia
/// otomatis dibulatkan oleh OS. Splash Flutter memakai MARK yang SAMA PERSIS
/// (aset & ukuran 313 identik), lalu menambahkan WORDMARK "Bookinaja" di bawahnya.
/// Jadi saat handoff native→Flutter, huruf B TIDAK berubah ukuran/posisi — yang
/// terjadi hanya wordmark muncul di bawah B. Ditampilkan selama
/// [AuthController.booting] (restore sesi dari secure storage).
///
/// Wordmark dipakai dari aset teks-transparan terpisah (wordmark_text_final,
/// hasil ekstraksi dari lockup resmi, di-recolor brand blue) — BUKAN PNG lockup
/// gabungan, supaya (a) tak ada "kotak" latar berbeda warna, dan (b) huruf B
/// tetap seukuran native. Posisi & ukuran wordmark mengikuti proporsi lockup asli
/// relatif terhadap tinggi B.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  // WAJIB sama dengan `color:` & `android_12.color:` di flutter_native_splash.
  static const Color _brandLight = Color(0xFFF6F9FC); // design-ok: brand splash light, samakan dgn native

  // --- Geometri (semua dari analisis piksel aset resmi 1254²) ---
  static const double _markW = 313; // == 313dp native → B identik, tak melompat saat handoff.
  static const double _scale = _markW / 1254; // 0.2496 logical-px per canvas-px
  // Glyph B pada icon_logo_white_final: rows 301–960 (tinggi 660, center = tengah kanvas).
  static const double _bBottomFromCenter = (960 - 627) * _scale; // tepi bawah B, relatif center layar (+83)
  static const double _bHeight = 660 * _scale; // tinggi B di layar (~165)
  // Proporsi dari lockup resmi (icon_logo_white_wordmark_final):
  //   gap B→teks = 0.097 × tinggiB,  tinggi ink teks = 0.279 × tinggiB.
  static const double _gap = 0.0973 * _bHeight; // ~16
  static const double _textInkH = 0.2786 * _bHeight; // ~46
  // Aset wordmark_text_final: 757×174, ink teks 146 px (pad simetris 14 atas/bawah).
  static const double _wordmarkH = _textInkH * 174 / 146; // tinggi render PNG agar ink = _textInkH (~55)
  // Pad simetris → center PNG == center ink. Offset center wordmark dari center layar:
  static const double _wordmarkDy = _bBottomFromCenter + _gap + _textInkH / 2; // ~122

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      // Latar terang → ikon status bar gelap agar terbaca.
      value: SystemUiOverlayStyle.dark.copyWith(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: _brandLight,
        systemNavigationBarIconBrightness: Brightness.dark,
      ),
      child: Scaffold(
        backgroundColor: _brandLight,
        body: Stack(
          children: [
            // Huruf B — IDENTIK native: center layar, width 313. Tak bergeser saat handoff.
            const Center(
              child: SizedBox(
                width: _markW,
                child: Image(
                  image: AssetImage('assets/branding/icon_logo_white_final.png'),
                  fit: BoxFit.contain,
                ),
              ),
            ),
            // Wordmark "Bookinaja" — MUNCUL di bawah B tanpa menggeser B.
            // Center + translate: center anak ditaruh di (center layar + _wordmarkDy).
            Center(
              child: Transform.translate(
                offset: const Offset(0, _wordmarkDy),
                child: Image.asset(
                  'assets/branding/wordmark_text_final.png',
                  height: _wordmarkH,
                  fit: BoxFit.contain,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
