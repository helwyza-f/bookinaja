import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Splash Flutter yang MULUS menyambung native splash (flutter_native_splash).
/// Native & Flutter memakai MARK yang SAMA (icon_logo_white_final) di latar
/// brand #F6F9FC → saat handoff native→Flutter huruf B TIDAK melompat (artwork,
/// posisi & ukuran identik). Di atas B statis itu, Flutter MENAMBAHKAN polish
/// yang muncul SETELAH frame pertama (seam tetap mulus):
///   • glow brand halus di belakang B (fade-in),
///   • wordmark "Bookinaja" fade + slide-up,
///   • tagline "Booking · Kasir · POS" fade-in di bawahnya.
/// B memakai varian transparan agar glow menembus mulus (tak ada "kotak").
/// Ditampilkan selama [AuthController.booting] (restore sesi dari secure storage).
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen>
    with SingleTickerProviderStateMixin {
  // WAJIB sama dengan `color:` & `android_12.color:` di flutter_native_splash.
  static const Color _brandLight = Color(0xFFF6F9FC); // design-ok: brand splash light, samakan dgn native
  // Glow brand-blue (#2F6BFF) dipakai langsung sbg 0x14/0x00 di RadialGradient.
  static const Color _taglineInk = Color(0xFF8A93A8); // design-ok: abu lembut one-off utk tagline splash

  // --- Geometri (semua dari analisis piksel aset resmi 1254²) ---
  static const double _markW = 244; // 78% dari 313 — B & native dikecilkan proporsional (handoff tetap mulus, tak melompat).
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
  // Tagline di bawah wordmark.
  static const double _taglineDy = _wordmarkDy + _wordmarkH / 2 + 18;

  late final AnimationController _ctrl;
  late final Animation<double> _glow; // 0→1 opacity glow brand
  late final Animation<double> _wordFade; // 0→1 opacity wordmark
  late final Animation<double> _wordRise; // 10→0 geser naik wordmark
  late final Animation<double> _tagFade; // 0→1 opacity tagline
  late final Animation<double> _tagRise; // 6→0 geser naik tagline

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 950),
    );
    // B STATIS (identik native, tak dianimasikan agar tak melompat). Yang masuk:
    _glow = CurvedAnimation(parent: _ctrl, curve: const Interval(0.0, 0.6, curve: Curves.easeOut));
    _wordFade = CurvedAnimation(parent: _ctrl, curve: const Interval(0.15, 0.6, curve: Curves.easeOut));
    _wordRise = Tween(begin: 10.0, end: 0.0).animate(
      CurvedAnimation(parent: _ctrl, curve: const Interval(0.15, 0.6, curve: Curves.easeOutCubic)),
    );
    _tagFade = CurvedAnimation(parent: _ctrl, curve: const Interval(0.45, 0.95, curve: Curves.easeOut));
    _tagRise = Tween(begin: 6.0, end: 0.0).animate(
      CurvedAnimation(parent: _ctrl, curve: const Interval(0.45, 0.95, curve: Curves.easeOut)),
    );
    _ctrl.forward();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      // Latar terang → ikon status bar gelap agar terbaca.
      // Tanpa warna bar (API usang di Android 15); edge-to-edge → latar splash
      // tembus di belakang bar.
      value: const SystemUiOverlayStyle(
        statusBarIconBrightness: Brightness.dark,
        statusBarBrightness: Brightness.light,
        systemNavigationBarIconBrightness: Brightness.dark,
      ),
      child: Scaffold(
        backgroundColor: _brandLight,
        body: AnimatedBuilder(
          animation: _ctrl,
          builder: (context, _) {
            return Stack(
              children: [
                // Glow brand halus di belakang B — fade-in (mulai dari latar rata).
                Positioned.fill(
                  child: Opacity(
                    opacity: _glow.value,
                    child: const DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: RadialGradient(
                          center: Alignment(0, -0.08),
                          radius: 0.9,
                          colors: [Color(0x142F6BFF), Color(0x00F6F9FC)], // design-ok: glow brand-blue one-off splash
                          stops: [0.0, 1.0],
                        ),
                      ),
                    ),
                  ),
                ),
                // Huruf B — STATIS & IDENTIK native: center layar, width 313.
                // Tak dianimasikan → tak melompat saat handoff. Varian transparan
                // (bg di-flood-fill) agar glow menembus mulus tanpa "kotak".
                const Center(
                  child: SizedBox(
                    width: _markW,
                    child: Image(
                      image: AssetImage('assets/branding/icon_logo_white_final_t.png'),
                      fit: BoxFit.contain,
                    ),
                  ),
                ),
                // Wordmark "Bookinaja" — fade + slide-up, TANPA menggeser B.
                Center(
                  child: Transform.translate(
                    offset: Offset(0, _wordmarkDy + _wordRise.value),
                    child: Opacity(
                      opacity: _wordFade.value,
                      child: Image.asset(
                        'assets/branding/wordmark_text_final.png',
                        height: _wordmarkH,
                        fit: BoxFit.contain,
                      ),
                    ),
                  ),
                ),
                // Tagline — fade-in di bawah wordmark.
                Center(
                  child: Transform.translate(
                    offset: Offset(0, _taglineDy + _tagRise.value),
                    child: Opacity(
                      opacity: _tagFade.value,
                      child: const Text(
                        'Booking · Kasir · POS',
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          color: _taglineInk,
                          letterSpacing: 1.6,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
