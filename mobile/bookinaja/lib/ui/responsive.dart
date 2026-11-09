import 'package:flutter/widgets.dart';

/// Fondasi responsif admin app. Breakpoint berbasis lebar logis:
/// - phone  : < 600
/// - tablet : 600 – 1023  (iPad portrait/landscape, foldable besar)
/// - desktop: >= 1024
///
/// Dipakai shell untuk memilih floating nav (HP) vs NavigationRail + master-
/// detail (tablet/desktop), dan layar untuk membatasi lebar konten.
enum FormFactor { phone, tablet, desktop }

const double kTabletBreakpoint = 600;
const double kDesktopBreakpoint = 1024;

/// Lebar konten maksimum di layar lebar supaya teks/konten tak melar penuh.
const double kContentMaxWidth = 820;

/// Lebar dialog utk picker kecil (jumlah, jam, kalender, menu aksi) di tablet.
const double kCompactDialogWidth = 480;

/// Ruang yang disisakan di bawah konten untuk floating pill nav (HP) supaya
/// item terakhir tak tertutup pill. ~tinggi pill + jarak melayang.
const double kFloatingNavReserve = 96;

/// Lebar maksimum floating pill di layar lebar (tablet/landscape) supaya tak
/// melar; pill di-center. Di HP lebar layar < ini jadi tak berpengaruh.
const double kPillMaxWidth = 520;

FormFactor formFactorOf(BuildContext context) {
  final w = MediaQuery.sizeOf(context).width;
  if (w >= kDesktopBreakpoint) return FormFactor.desktop;
  if (w >= kTabletBreakpoint) return FormFactor.tablet;
  return FormFactor.phone;
}

/// True untuk tablet/desktop (>= 600). Shell pakai ini untuk layout dua-panel.
bool isTablet(BuildContext context) =>
    MediaQuery.sizeOf(context).width >= kTabletBreakpoint;

/// Kelas device tablet, ORIENTATION-INDEPENDENT: sisi terpendek layar >= 600.
/// Sama di portrait & landscape untuk device yang sama (mis. iPad/tablet 8").
/// Dipakai untuk keputusan "ini tablet?" yang tak boleh berubah saat diputar.
bool isTabletDevice(BuildContext context) =>
    MediaQuery.sizeOf(context).shortestSide >= kTabletBreakpoint;

extension FormFactorContext on BuildContext {
  FormFactor get ff => formFactorOf(this);
  bool get isTablet => MediaQuery.sizeOf(this).width >= kTabletBreakpoint;

  /// Tablet berdasar kelas device (sisi terpendek), bukan lebar saat ini.
  bool get isTabletDevice => MediaQuery.sizeOf(this).shortestSide >= kTabletBreakpoint;

  /// Orientasi lanskap (lebar >= tinggi).
  bool get isLandscape {
    final s = MediaQuery.sizeOf(this);
    return s.width >= s.height;
  }

  /// Layout dua-panel (master-detail / kasir split): tablet DAN landscape.
  bool get isTwoPane => isTabletDevice && isLandscape;
}

/// Membungkus SELURUH halaman (Scaffold + AppBar) agar dibatasi lebar & di-center
/// di tablet — meniru cap yang diberikan app-shell ke konten tab. Dipakai layar
/// yang di-PUSH berdiri sendiri (mis. detail Laporan) supaya konsisten dgn tab.
/// Di HP: passthrough. Gutter diisi [background] agar tak menembus route bawah.
class TabletCentered extends StatelessWidget {
  final Widget child;
  final Color background;
  const TabletCentered({super.key, required this.child, required this.background});

  @override
  Widget build(BuildContext context) {
    if (!context.isTablet) return child;
    return ColoredBox(
      color: background,
      child: LayoutBuilder(
        builder: (ctx, c) {
          final w = c.maxWidth > kContentMaxWidth ? kContentMaxWidth : c.maxWidth;
          return Center(child: SizedBox(width: w, height: c.maxHeight, child: child));
        },
      ),
    );
  }
}
