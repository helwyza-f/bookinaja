import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../theme.dart';
import 'adaptive_sheet.dart';
import 'toast.dart';

/// Bagikan nota lewat WhatsApp TANPA nomor tujuan: buka share sheet OS → pilih
/// WhatsApp → pilih kontak. Dua tipe: teks (langsung) atau gambar (nota dirender
/// jadi PNG). Seragam lewat share sheet agar konsisten teks & gambar, HP & tablet.
Future<void> shareReceiptViaWa(
  BuildContext context, {
  required String text,
  String subject = 'Nota',
}) async {
  final mode = await showAdaptiveSheet<String>(
    context: context,
    builder: (_) => const _ShareModeSheet(),
  );
  if (mode == null || !context.mounted) return;

  try {
    if (mode == 'text') {
      await SharePlus.instance.share(ShareParams(text: text, subject: subject));
    } else {
      final bytes = await _renderReceiptPng(text);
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
