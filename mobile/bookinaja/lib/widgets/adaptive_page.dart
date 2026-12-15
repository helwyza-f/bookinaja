import 'package:flutter/material.dart';
import '../theme.dart';
import '../ui/responsive.dart';

/// Penanda: halaman yang MINTA lebar penuh di tablet (tak di-cap AdaptivePage).
/// Mis. Kasir/POS yang butuh katalog selebar mungkin. Pasang di widget layar:
/// `class KasirScreen extends StatefulWidget with FullWidthPage`.
mixin FullWidthPage {}

/// Membungkus halaman fullscreen (route yang di-push) supaya di tablet/landscape
/// kontennya di-center & dibatasi lebar - bukan melar penuh ke tepi. Di HP
/// tak berpengaruh (lebar layar < batas). Area sisi (gutter) diberi warna bg
/// supaya menyatu.
class AdaptivePage extends StatelessWidget {
  const AdaptivePage({
    super.key,
    required this.child,
    this.maxWidth = kContentMaxWidth,
  });

  final Widget child;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    // HP, atau halaman yang minta full-width → tak dibatasi.
    if (!context.isTablet || child is FullWidthPage) return child;
    // Row(stretch) + Spacer supaya halaman dapat lebar dibatasi TAPI tinggi
    // tetap penuh (tight). Hindari Align/Center yang melonggarkan tinggi →
    // Scaffold detail bisa error "unbounded height".
    return ColoredBox(
      color: BK.bg,
      child: LayoutBuilder(
        builder: (context, c) {
          final w = c.maxWidth > maxWidth ? maxWidth : c.maxWidth;
          return Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Spacer(),
              SizedBox(width: w, child: child),
              const Spacer(),
            ],
          );
        },
      ),
    );
  }
}

/// Route yang otomatis membatasi lebar halaman di tablet. Pakai ini alih-alih
/// MaterialPageRoute langsung untuk layar detail/form yang di-push fullscreen.
Route<T> adaptiveRoute<T>(Widget page, {bool fullscreenDialog = false}) {
  return MaterialPageRoute<T>(
    fullscreenDialog: fullscreenDialog,
    builder: (_) => AdaptivePage(child: page),
  );
}
