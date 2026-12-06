import 'package:flutter/material.dart';

/// Indireksi untuk membuka layar "detail" dari layar list. Saat ini selalu
/// push fullscreen ke root Navigator (HP maupun tablet) - layout tablet memakai
/// rail + konten ter-center, bukan master-detail dua panel. Abstraksi ini tetap
/// dipertahankan agar mudah diubah lagi bila perlu.
class DetailScope extends InheritedWidget {
  const DetailScope({super.key, required this.opener, required super.child});

  /// Mendorong [page]; Future selesai saat rute ditutup (agar pemanggil bisa
  /// refresh list saat kembali).
  final Future<void> Function(Widget page) opener;

  static Future<void> open(BuildContext context, Widget page) {
    final scope = context.dependOnInheritedWidgetOfExactType<DetailScope>();
    if (scope != null) {
      return scope.opener(page);
    }
    return Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
  }

  @override
  bool updateShouldNotify(DetailScope oldWidget) => oldWidget.opener != opener;
}
