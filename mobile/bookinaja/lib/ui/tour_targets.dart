import 'package:flutter/widgets.dart';

/// Registry GlobalKey bersama untuk First-run Product Tour (Lapis B) versi
/// spotlight. Widget menempelkan key ini via KeyedSubtree; overlay tour membaca
/// rect-nya untuk melubangi scrim. Key bersifat "best-effort": bila konteksnya
/// tak terpasang (layar/mode lain), langkah tour degradasi jadi kartu tengah.
///
/// Catatan: tiap GlobalKey hanya boleh terpasang pada SATU widget di tree pada
/// satu waktu. navKey hanya dipasang pada pill horizontal (dock bawah HP),
/// bukan rail vertikal tablet, untuk menghindari duplikasi.
class TourTargets {
  TourTargets._();

  /// Bar navigasi (floating pill) — dock bawah HP.
  static final GlobalKey navKey = GlobalKey(debugLabel: 'tour_nav');

  /// Seksi ringkasan/omzet di dashboard.
  static final GlobalKey summaryKey = GlobalKey(debugLabel: 'tour_summary');

  /// Strip aksi cepat di dashboard.
  static final GlobalKey quickKey = GlobalKey(debugLabel: 'tour_quick');
}
