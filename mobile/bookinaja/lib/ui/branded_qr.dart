import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../theme.dart';
import '../utils/table_qr_poster.dart' show kPoweredBy;

/// QR meja polos (hitam-putih, tanpa logo di tengah → paling andal di-scan).
/// [wordmark] menambah baris kecil "powered by Bookinaja" di bawahnya — sama
/// spt nota. Ukuran mengikuti ruang tersedia bila [size] null.
class BrandedQr extends StatelessWidget {
  final String data;
  final double? size;
  final bool wordmark;
  const BrandedQr({super.key, required this.data, this.size, this.wordmark = false});

  @override
  Widget build(BuildContext context) {
    final qr = QrImageView(
      data: data,
      size: size,
      padding: EdgeInsets.zero,
      version: QrVersions.auto,
    );
    if (!wordmark) return qr;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      qr,
      const SizedBox(height: BK.s2),
      Text(kPoweredBy, style: BKText.hint.copyWith(color: BK.ink3)),
    ]);
  }
}
