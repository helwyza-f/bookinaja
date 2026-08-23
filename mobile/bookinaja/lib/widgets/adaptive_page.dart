import 'package:flutter/material.dart';
import '../theme.dart';
import '../ui/responsive.dart';

/// Membungkus halaman fullscreen (route yang di-push) supaya di tablet/landscape
/// kontennya di-center & dibatasi lebar — bukan melar penuh ke tepi. Di HP
/// tak berpengaruh (lebar layar < batas). Area sisi (gutter) diberi warna bg
/// supaya menyatu.
class AdaptivePage extends StatelessWidget {
  const AdaptivePage({super.key, required this.child, this.maxWidth = kContentMaxWidth});

  final Widget child;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    if (!context.isTablet) return child;
    return ColoredBox(
      color: BK.bg,
      child: Align(
        alignment: Alignment.topCenter,
        child: ConstrainedBox(constraints: BoxConstraints(maxWidth: maxWidth), child: child),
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
