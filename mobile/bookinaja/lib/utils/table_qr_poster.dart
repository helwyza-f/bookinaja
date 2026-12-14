import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:qr_flutter/qr_flutter.dart';

import '../theme.dart';

/// Legacy tables only store a number. Custom labels already include a name.
String formatTableLabel(String label, {String defaultPrefix = 'Meja'}) {
  final name = label.trim();
  return RegExp(r'^\d+$').hasMatch(name) ? '$defaultPrefix $name' : name;
}

/// Satu meja untuk export batch - hanya yang dibutuhkan poster.
class TableQrEntry {
  final String url;
  final String tableLabel;
  const TableQrEntry({required this.url, required this.tableLabel});
}

/// Susun PDF multi-halaman: satu poster QR ber-branding per meja (per halaman
/// A4), siap cetak massal saat setup awal. Mengembalikan byte PDF.
Future<Uint8List> buildTablesQrPdf({
  required List<TableQrEntry> tables,
  required String tenantName,
}) async {
  final doc = pw.Document();
  for (final t in tables) {
    final png = await buildTableQrPoster(url: t.url, tableLabel: t.tableLabel, tenantName: tenantName);
    final img = pw.MemoryImage(png);
    doc.addPage(
      pw.Page(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.all(24),
        build: (ctx) => pw.Center(child: pw.Image(img, fit: pw.BoxFit.contain)),
      ),
    );
  }
  return doc.save();
}

/// Wordmark kecil Bookinaja - sama spt baris "powered by" di nota.
const kPoweredBy = 'powered by Bookinaja';

/// Render poster QR meja ke PNG (byte) siap unduh/cetak. Brand tenant di atas,
/// QR polos hitam-putih (paling andal di-scan), label meja, instruksi, dan
/// wordmark kecil "powered by Bookinaja" di bawah.
Future<Uint8List> buildTableQrPoster({
  required String url,
  required String tableLabel,
  required String tenantName,
}) async {
  // Kanvas potret resolusi tinggi (siap cetak ~A-kecil / stiker meja).
  const double w = 1080;
  const double h = 1500;
  const double margin = 72;

  const Color qrInk = Color(0xFF141414); // design-ok: aksen varian one-off

  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder, const Rect.fromLTWH(0, 0, w, h));

  // Latar putih penuh.
  canvas.drawRect(const Rect.fromLTWH(0, 0, w, h), Paint()..color = Colors.white);

  // --- Nama bisnis (brand tenant di atas) ---
  double y = 110;
  final name = tenantName.trim();
  if (name.isNotEmpty) {
    final nameTp = _text(name, 44, FontWeight.w800, BK.accent, maxWidth: w - margin * 2, align: TextAlign.center);
    nameTp.paint(canvas, Offset((w - nameTp.width) / 2, y));
    y += nameTp.height + 48;
  }

  // --- Kartu QR (polos hitam-putih → paling andal di-scan) ---
  const double qrSize = 720;
  const double cardPad = 40;
  const double cardW = qrSize + cardPad * 2;
  final double cardLeft = (w - cardW) / 2;
  final double cardTop = y;
  final cardRect = RRect.fromRectAndRadius(
    Rect.fromLTWH(cardLeft, cardTop, cardW, cardW),
    const Radius.circular(28),
  );
  canvas.drawRRect(
    cardRect,
    Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2
      ..color = BK.line,
  );
  final qrPainter = QrPainter(
    data: url,
    version: QrVersions.auto,
    gapless: true,
    eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: qrInk),
    dataModuleStyle: const QrDataModuleStyle(dataModuleShape: QrDataModuleShape.square, color: qrInk),
  );
  final qrImage = await qrPainter.toImage(qrSize);
  canvas.drawImage(qrImage, Offset(cardLeft + cardPad, cardTop + cardPad), Paint());

  // --- Label meja ---
  y = cardTop + cardW + 56;
  final mejaLabel = tableLabel.trim().isEmpty ? 'Meja' : formatTableLabel(tableLabel);
  final mejaTp = _text(mejaLabel, 76, FontWeight.w900, BK.ink, letterSpacing: -1);
  mejaTp.paint(canvas, Offset((w - mejaTp.width) / 2, y));
  y += mejaTp.height + 22;

  // --- Instruksi ---
  final instrTp = _text(
    'Scan untuk lihat menu & pesan langsung dari meja, tanpa antre di kasir.',
    30,
    FontWeight.w500,
    BK.ink3,
    maxWidth: w - margin * 2,
    align: TextAlign.center,
    height: 1.4,
  );
  instrTp.paint(canvas, Offset((w - instrTp.width) / 2, y));

  // --- Wordmark kecil (sama spt nota): "powered by Bookinaja" ---
  final footTp = _text(kPoweredBy, 26, FontWeight.w600, BK.ink3, letterSpacing: 0.3);
  footTp.paint(canvas, Offset((w - footTp.width) / 2, h - footTp.height - 48));

  final picture = recorder.endRecording();
  final img = await picture.toImage(w.toInt(), h.toInt());
  final bytes = await img.toByteData(format: ui.ImageByteFormat.png);
  return bytes!.buffer.asUint8List();
}

TextPainter _text(
  String s,
  double size,
  FontWeight weight,
  Color color, {
  double? maxWidth,
  TextAlign align = TextAlign.left,
  double letterSpacing = 0,
  double height = 1.1,
}) {
  final tp = TextPainter(
    text: TextSpan(
      text: s,
      style: TextStyle(fontSize: size, fontWeight: weight, color: color, letterSpacing: letterSpacing, height: height),
    ),
    textDirection: TextDirection.ltr,
    textAlign: align,
    maxLines: 3,
    ellipsis: '…',
  );
  tp.layout(maxWidth: maxWidth ?? double.infinity);
  return tp;
}


