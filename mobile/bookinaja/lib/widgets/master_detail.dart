import 'package:flutter/material.dart';
import '../theme.dart';

/// Menyediakan cara membuka layar "detail" yang lokasinya tergantung layout:
/// - HP (single pane): push ke root Navigator (fullscreen, seperti biasa).
/// - Tablet (master-detail): push ke Navigator pane kanan, list tetap terlihat.
///
/// Layar list memanggil `DetailScope.open(context, DetailWidget())` alih-alih
/// `Navigator.of(context).push(...)`. Alur pembuatan (CreateBooking, dsb) tetap
/// pakai root Navigator karena sifatnya fullscreen modal, bukan detail.
class DetailScope extends InheritedWidget {
  const DetailScope({super.key, required this.opener, required super.child});

  /// Mendorong [page] ke target detail yang sesuai layout. Future selesai saat
  /// rute detail ditutup (agar pemanggil bisa refresh list saat kembali).
  final Future<void> Function(Widget page) opener;

  static Future<void> open(BuildContext context, Widget page) {
    final scope = context.dependOnInheritedWidgetOfExactType<DetailScope>();
    if (scope != null) {
      return scope.opener(page);
    }
    // Fallback aman bila dipakai di luar shell.
    return Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
  }

  @override
  bool updateShouldNotify(DetailScope oldWidget) => oldWidget.opener != opener;
}

/// Layout master-detail untuk tablet: [master] di kiri (lebar tetap), pane
/// detail di kanan (Navigator sendiri, mulai dari [placeholder]). Taps di
/// [master] yang lewat `DetailScope.open` mendarat di pane kanan.
class MasterDetailPane extends StatefulWidget {
  const MasterDetailPane({
    super.key,
    required this.master,
    this.masterWidth = 380,
    this.placeholder,
  });

  final Widget master;
  final double masterWidth;
  final Widget? placeholder;

  @override
  State<MasterDetailPane> createState() => MasterDetailPaneState();
}

class MasterDetailPaneState extends State<MasterDetailPane> {
  final _detailNav = GlobalKey<NavigatorState>();

  Future<void> _open(Widget page) async {
    await _detailNav.currentState?.push(MaterialPageRoute(builder: (_) => page));
  }

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          width: widget.masterWidth,
          child: DetailScope(opener: _open, child: widget.master),
        ),
        const VerticalDivider(width: 1, thickness: 1, color: BK.line),
        Expanded(
          child: ClipRect(
            child: Navigator(
              key: _detailNav,
              onGenerateRoute: (settings) => MaterialPageRoute(
                settings: settings,
                builder: (_) => widget.placeholder ?? const _DetailPlaceholder(),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _DetailPlaceholder extends StatelessWidget {
  const _DetailPlaceholder();

  @override
  Widget build(BuildContext context) {
    return Container(
      color: BK.bg,
      alignment: Alignment.center,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: const [
          Icon(Icons.touch_app_outlined, size: 40, color: BK.ink3),
          SizedBox(height: 10),
          Text('Pilih item untuk melihat detail',
              style: TextStyle(fontSize: 13.5, color: BK.ink3, fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }
}
