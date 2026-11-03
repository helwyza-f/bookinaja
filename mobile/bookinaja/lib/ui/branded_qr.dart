import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

/// Aset mark Bookinaja (B biru di atas putih) untuk tengah QR.
const kQrBrandMark = AssetImage('assets/branding/splash_mark.png');

/// QR ber-branding: mark Bookinaja di tengah (~22% sisi). Error correction H
/// (tahan ~30% modul tertutup) supaya tetap mudah di-scan. Ukuran mengikuti
/// ruang yang tersedia bila [size] null.
class BrandedQr extends StatelessWidget {
  final String data;
  final double? size;
  const BrandedQr({super.key, required this.data, this.size});

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, c) {
      final s = size ?? (c.maxWidth.isFinite ? c.maxWidth : 200).clamp(0, c.maxHeight.isFinite ? c.maxHeight : 9999).toDouble();
      final mark = s * 0.22;
      return QrImageView(
        data: data,
        size: s,
        padding: EdgeInsets.zero,
        version: QrVersions.auto,
        errorCorrectionLevel: QrErrorCorrectLevel.H,
        embeddedImage: kQrBrandMark,
        embeddedImageStyle: QrEmbeddedImageStyle(size: Size(mark, mark)),
      );
    });
  }
}
