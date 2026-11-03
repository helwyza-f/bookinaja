import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:qr_flutter/qr_flutter.dart';

import '../theme.dart';

/// Satu meja untuk export batch — hanya yang dibutuhkan poster.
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

/// Render sebuah poster QR meja ber-branding Bookinaja ke PNG (byte) siap
/// unduh/cetak. Isi: header brand (mark + wordmark), QR besar hitam-putih agar
/// gampang di-scan, label meja, nama bisnis, instruksi, dan footer domain.
///
/// QR hitam pekat di atas putih dengan mark Bookinaja kecil di tengah; error
/// correction H menjaga keandalan pemindaian.
Future<Uint8List> buildTableQrPoster({
  required String url,
  required String tableLabel,
  required String tenantName,
}) async {
  // Kanvas potret resolusi tinggi (siap cetak ~A-kecil / stiker meja).
  const double w = 1080;
  const double h = 1500;
  const double margin = 72;

  const Color brandDark = Color(0xFF1A181D); // sama dgn splash/ikon // design-ok: aksen varian one-off
  const Color qrInk = Color(0xFF141414); // design-ok: aksen varian one-off

  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder, const Rect.fromLTWH(0, 0, w, h));

  // Latar putih penuh.
  canvas.drawRect(const Rect.fromLTWH(0, 0, w, h), Paint()..color = Colors.white);

  // --- Header brand (pita gelap) ---
  const double headerH = 210;
  canvas.drawRect(const Rect.fromLTWH(0, 0, w, headerH), Paint()..color = brandDark);

  ui.Image? mark;
  try {
    mark = await _loadAsset('assets/branding/splash_mark.png');
  } catch (_) {
    mark = null;
  }

  final wordmark = _text('Bookinaja', 62, FontWeight.w900, Colors.white, letterSpacing: -0.5);
  const double markSize = 108;
  final double groupW = (mark != null ? markSize + 24 : 0) + wordmark.width;
  double gx = (w - groupW) / 2;
  final double groupCy = headerH / 2;
  if (mark != null) {
    _drawImageFit(canvas, mark, Rect.fromLTWH(gx, groupCy - markSize / 2, markSize, markSize));
    gx += markSize + 24;
  }
  wordmark.paint(canvas, Offset(gx, groupCy - wordmark.height / 2));

  // --- Kartu QR ---
  const double qrSize = 720;
  const double cardPad = 40;
  const double cardW = qrSize + cardPad * 2;
  final double cardLeft = (w - cardW) / 2;
  const double cardTop = headerH + 70;
  final cardRect = RRect.fromRectAndRadius(
    Rect.fromLTWH(cardLeft, cardTop, cardW, cardW),
    const Radius.circular(28),
  );
  canvas.drawRRect(cardRect, Paint()..color = Colors.white);
  canvas.drawRRect(
    cardRect,
    Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2
      ..color = BK.line,
  );

  // Mark Bookinaja di tengah QR (EC level H) — sama dgn tampilan di layar.
  final qrPainter = QrPainter(
    data: url,
    version: QrVersions.auto,
    errorCorrectionLevel: QrErrorCorrectLevel.H,
    embeddedImage: mark,
    embeddedImageStyle: const QrEmbeddedImageStyle(size: Size(qrSize * 0.22, qrSize * 0.22)),
    gapless: true,
    eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: qrInk),
    dataModuleStyle: const QrDataModuleStyle(dataModuleShape: QrDataModuleShape.square, color: qrInk),
  );
  final qrImage = await qrPainter.toImage(qrSize);
  canvas.drawImage(qrImage, Offset(cardLeft + cardPad, cardTop + cardPad), Paint());

  // --- Label meja ---
  double y = cardTop + cardW + 56;
  final mejaLabel = tableLabel.trim().isEmpty ? 'Meja' : 'Meja ${tableLabel.trim()}';
  final mejaTp = _text(mejaLabel, 76, FontWeight.w900, BK.ink, letterSpacing: -1);
  mejaTp.paint(canvas, Offset((w - mejaTp.width) / 2, y));
  y += mejaTp.height + 10;

  // --- Nama bisnis ---
  final name = tenantName.trim();
  if (name.isNotEmpty) {
    final nameTp = _text(name, 36, FontWeight.w700, BK.accent, maxWidth: w - margin * 2, align: TextAlign.center);
    nameTp.paint(canvas, Offset((w - nameTp.width) / 2, y));
    y += nameTp.height + 18;
  } else {
    y += 8;
  }

  // --- Instruksi ---
  final instrTp = _text(
    'Scan untuk lihat menu & pesan langsung dari meja — tanpa antre di kasir.',
    30,
    FontWeight.w500,
    BK.ink3,
    maxWidth: w - margin * 2,
    align: TextAlign.center,
    height: 1.4,
  );
  instrTp.paint(canvas, Offset((w - instrTp.width) / 2, y));

  // --- Footer domain ---
  final footTp = _text('bookinaja.com', 28, FontWeight.w800, BK.ink2, letterSpacing: 0.5);
  footTp.paint(canvas, Offset((w - footTp.width) / 2, h - footTp.height - 44));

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

/// Muat aset gambar → ui.Image untuk digambar ke kanvas.
Future<ui.Image> _loadAsset(String path) async {
  final data = await rootBundle.load(path);
  final codec = await ui.instantiateImageCodec(data.buffer.asUint8List());
  final frame = await codec.getNextFrame();
  return frame.image;
}

/// Gambar [img] ke dalam [dst] dengan menjaga rasio (contain, ter-center).
void _drawImageFit(Canvas canvas, ui.Image img, Rect dst) {
  final iw = img.width.toDouble();
  final ih = img.height.toDouble();
  final double scale = (dst.width / iw) < (dst.height / ih) ? dst.width / iw : dst.height / ih;
  final dw = iw * scale;
  final dh = ih * scale;
  final off = Offset(dst.left + (dst.width - dw) / 2, dst.top + (dst.height - dh) / 2);
  canvas.drawImageRect(
    img,
    Rect.fromLTWH(0, 0, iw, ih),
    Rect.fromLTWH(off.dx, off.dy, dw, dh),
    Paint()..filterQuality = FilterQuality.high,
  );
}
