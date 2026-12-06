import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'responsive.dart';
import 'package:flutter/services.dart' show NetworkAssetBundle;
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../theme.dart';
import 'adaptive_sheet.dart';
import 'toast.dart';

/// Nota terstruktur untuk gambar WA WYSIWYG - header/footer sudah di-gate toggle,
/// plus logo + perataan + ukuran kertas (ikut setelan, sama dgn cetak & preview).
class ReceiptShareDoc {
  final List<String> header; // judul/subjudul/alamat (sudah di-gate)
  final String body;
  final List<String> footer;
  final String logoUrl;
  final String headerAlign; // left | center | right
  final String footerAlign;
  final String paperSize; // 58 | 80
  final String wordmark; // '' = disembunyikan (Pro)

  const ReceiptShareDoc({
    required this.header,
    required this.body,
    required this.footer,
    this.logoUrl = '',
    this.headerAlign = 'center',
    this.footerAlign = 'center',
    this.paperSize = '58',
    this.wordmark = '',
  });
}

/// Bagikan nota lewat WhatsApp TANPA nomor tujuan: buka share sheet OS → pilih
/// WhatsApp → pilih kontak. Dua tipe: teks (langsung) atau gambar. Bila [doc]
/// diberikan, gambar dirender WYSIWYG (logo + perataan); jika tidak, fallback
/// render teks jadi PNG.
Future<void> shareReceiptViaWa(
  BuildContext context, {
  required String text,
  String subject = 'Nota',
  ReceiptShareDoc? doc,
}) async {
  final mode = await showAdaptiveSheet<String>(
    context: context,
    maxWidth: kCompactDialogWidth,
    builder: (_) => const _ShareModeSheet(),
  );
  if (mode == null || !context.mounted) return;

  try {
    if (mode == 'text') {
      await SharePlus.instance.share(ShareParams(text: text, subject: subject));
    } else {
      final bytes = doc != null ? await _renderReceiptImage(doc) : await _renderReceiptPng(text);
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/nota-${DateTime.now().millisecondsSinceEpoch}.png');
      await file.writeAsBytes(bytes, flush: true);
      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(file.path, mimeType: 'image/png')],
          subject: subject,
        ),
      );
    }
  } catch (e) {
    if (context.mounted) {
      BkToast.error(context, 'Gagal membagikan nota',
          subtitle: '$e'.replaceFirst('Exception: ', ''));
    }
  }
}

ui.TextAlign _align(String v) => v == 'left'
    ? ui.TextAlign.left
    : v == 'right'
        ? ui.TextAlign.right
        : ui.TextAlign.center;

Future<ui.Image?> _loadNetworkImage(String url) async {
  if (url.trim().isEmpty) return null;
  try {
    final data = await NetworkAssetBundle(Uri.parse(url)).load(url);
    final codec = await ui.instantiateImageCodec(data.buffer.asUint8List());
    final frame = await codec.getNextFrame();
    return frame.image;
  } catch (_) {
    return null; // gagal muat → gambar tanpa logo
  }
}

/// Render nota WYSIWYG jadi PNG (kartu putih): logo (grayscale) + header
/// (judul/subjudul/alamat) ikut perataan, body monospace rata kiri, footer ikut
/// perataan. Mengikuti setelan nota (sama dgn preview & cetak thermal).
Future<List<int>> _renderReceiptImage(ReceiptShareDoc doc) async {
  const scale = 2.0;
  final contentW = doc.paperSize == '80' ? 560.0 : 400.0;
  const padX = 28.0;
  const padY = 30.0;
  const ink = Color(0xFF1A1A1A); // design-ok: nota hitam di atas putih (independen tema)
  const faint = Color(0xFF9AA0A6); // design-ok
  final divider = '-' * (doc.paperSize == '80' ? 48 : 32);

  TextPainter tp(String text, TextStyle style, {ui.TextAlign align = ui.TextAlign.left, double? width}) {
    final painter = TextPainter(
      text: TextSpan(text: text, style: style),
      textAlign: align,
      textDirection: TextDirection.ltr,
      maxLines: null,
    )..layout(
        // minWidth penuh utk teks non-kiri: tanpa ini lebar painter = lebar teks
        // sehingga textAlign center/right tak berefek (semua tampak rata kiri).
        minWidth: align == ui.TextAlign.left ? 0 : (width ?? contentW),
        maxWidth: width ?? contentW,
      );
    return painter;
  }

  final monoStyle = TextStyle(
    fontFamily: 'monospace',
    fontSize: 20,
    height: 1.5,
    color: ink,
    fontFeatures: const [ui.FontFeature.tabularFigures()],
  );
  // 24/w800: Roboto w900 28 terlalu lebar → alamat 1 baris membungkus (beda dgn web).
  final titleStyle = const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: ink, height: 1.2);
  final subStyle = const TextStyle(fontSize: 15, color: ink, height: 1.35);
  final footStyle = const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: ink, height: 1.35);
  final dividerStyle = const TextStyle(fontFamily: 'monospace', fontSize: 20, height: 1.5, color: faint);

  final hAlign = _align(doc.headerAlign);
  final fAlign = _align(doc.footerAlign);
  final logo = await _loadNetworkImage(doc.logoUrl);
  double logoW = 0, logoH = 0;
  if (logo != null) {
    logoW = (contentW).clamp(0, 200).toDouble();
    logoW = logoW > logo.width ? logo.width.toDouble() : logoW;
    logoH = logoW * logo.height / logo.width;
  }

  // Painters header/footer/body + ukur tinggi.
  final bodyTp = tp(doc.body, monoStyle);
  final headerTps = <TextPainter>[];
  for (var i = 0; i < doc.header.length; i++) {
    headerTps.add(tp(doc.header[i], i == 0 ? titleStyle : subStyle, align: hAlign));
  }
  final footerTps = doc.footer.map((l) => tp(l, footStyle, align: fAlign)).toList();
  final dividerTp = tp(divider, dividerStyle);
  final hasHeader = logo != null || headerTps.isNotEmpty;
  final wordmarkTp = doc.wordmark.isEmpty
      ? null
      : tp(doc.wordmark, const TextStyle(fontSize: 12, color: faint, height: 1.3), align: TextAlign.center);

  double h = padY;
  if (logo != null) h += logoH + 10;
  for (final p in headerTps) {
    h += p.height;
  }
  if (hasHeader) h += 6 + dividerTp.height + 6;
  h += bodyTp.height;
  if (footerTps.isNotEmpty) {
    h += 6 + dividerTp.height + 6;
    for (final p in footerTps) {
      h += p.height;
    }
  }
  if (wordmarkTp != null) h += 14 + wordmarkTp.height;
  h += padY;

  final w = contentW + padX * 2;
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.scale(scale);
  canvas.drawRect(Rect.fromLTWH(0, 0, w, h), Paint()..color = Colors.white);

  double y = padY;
  if (logo != null) {
    final lx = doc.headerAlign == 'left'
        ? padX
        : doc.headerAlign == 'right'
            ? padX + contentW - logoW
            : padX + (contentW - logoW) / 2;
    // Grayscale (luminance) meniru hasil cetak hitam-putih.
    final paint = Paint()
      ..colorFilter = const ColorFilter.matrix(<double>[
        0.2126, 0.7152, 0.0722, 0, 0,
        0.2126, 0.7152, 0.0722, 0, 0,
        0.2126, 0.7152, 0.0722, 0, 0,
        0, 0, 0, 1, 0,
      ]);
    canvas.drawImageRect(
      logo,
      Rect.fromLTWH(0, 0, logo.width.toDouble(), logo.height.toDouble()),
      Rect.fromLTWH(lx, y, logoW, logoH),
      paint,
    );
    y += logoH + 10;
  }
  for (final p in headerTps) {
    p.paint(canvas, Offset(padX, y));
    y += p.height;
  }
  if (hasHeader) {
    y += 6;
    dividerTp.paint(canvas, Offset(padX, y));
    y += dividerTp.height + 6;
  }
  bodyTp.paint(canvas, Offset(padX, y));
  y += bodyTp.height;
  if (footerTps.isNotEmpty) {
    y += 6;
    dividerTp.paint(canvas, Offset(padX, y));
    y += dividerTp.height + 6;
    for (final p in footerTps) {
      p.paint(canvas, Offset(padX, y));
      y += p.height;
    }
  }
  if (wordmarkTp != null) {
    y += 14;
    wordmarkTp.paint(canvas, Offset(padX, y));
  }

  final img = await recorder.endRecording().toImage((w * scale).ceil(), (h * scale).ceil());
  final data = await img.toByteData(format: ui.ImageByteFormat.png);
  return data!.buffer.asUint8List();
}

/// Render teks nota (monospace, sudah selaras kolom) jadi PNG kartu putih.
Future<List<int>> _renderReceiptPng(String text) async {
  const pad = 40.0;
  const scale = 2.0; // tajam saat dibuka/di-zoom di WhatsApp
  final style = TextStyle(
    fontFamily: 'monospace',
    fontSize: 26,
    height: 1.4,
    color: const Color(0xFF111111), // design-ok: nota selalu hitam di atas putih (independen tema)
    fontFeatures: const [ui.FontFeature.tabularFigures()],
  );
  final tp = TextPainter(
    text: TextSpan(text: text, style: style),
    textDirection: TextDirection.ltr,
  )..layout();

  final w = (tp.width + pad * 2);
  final h = (tp.height + pad * 2);

  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.scale(scale);
  canvas.drawRect(Rect.fromLTWH(0, 0, w, h), Paint()..color = Colors.white);
  tp.paint(canvas, const Offset(pad, pad));

  final img = await recorder
      .endRecording()
      .toImage((w * scale).ceil(), (h * scale).ceil());
  final data = await img.toByteData(format: ui.ImageByteFormat.png);
  return data!.buffer.asUint8List();
}

/// Sheet pilih tipe kirim: Teks atau Gambar.
class _ShareModeSheet extends StatelessWidget {
  const _ShareModeSheet();

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: BK.line,
                  borderRadius: BorderRadius.circular(BK.rPill),
                ),
              ),
            ),
            Text('Kirim nota via WhatsApp', style: BKText.title),
            const SizedBox(height: 2),
            Text('Pilih tipe, lalu pilih kontak di WhatsApp.',
                style: BKText.bodyMdN.copyWith(color: BK.ink3)),
            const SizedBox(height: 16),
            _tile(context, 'text', Icons.chat_rounded, 'Teks',
                'Isi nota sebagai pesan teks'),
            const SizedBox(height: 10),
            _tile(context, 'image', Icons.image_rounded, 'Gambar',
                'Nota dirender jadi gambar (PNG)'),
          ],
        ),
      ),
    );
  }

  Widget _tile(BuildContext context, String mode, IconData icon, String title,
          String sub) =>
      Material(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.r14),
        child: InkWell(
          onTap: () => Navigator.of(context).pop(mode),
          borderRadius: BorderRadius.circular(BK.r14),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
            child: Row(children: [
              Container(
                width: 42,
                height: 42,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.r10),
                ),
                child: Icon(icon, color: BK.accent, size: 22),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: BKText.bodyStrong),
                    const SizedBox(height: 2),
                    Text(sub, style: BKText.hintN),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right_rounded, color: BK.ink3),
            ]),
          ),
        ),
      );
}
