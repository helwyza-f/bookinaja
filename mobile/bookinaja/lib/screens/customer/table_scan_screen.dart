import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../theme.dart';
import 'dinein_menu_screen.dart';

/// Scanner QR meja sisi customer — supaya tak bergantung kamera bawaan OS
/// (banyak Android tak bisa baca QR dari kamera stok, beda dgn iOS). Buka dari
/// app → scan → dapat konteks meja langsung, sama seperti scan via kamera OS.
///
/// Mengenali dua format QR meja:
///   - `https://bookinaja.com/table/<token>`  (yang dicetak admin)
///   - `bookinaja://table/<token>`            (custom scheme / deep link)
class TableScanScreen extends StatefulWidget {
  const TableScanScreen({super.key, this.returnToken = false});

  /// true = kembalikan qr_token via Navigator.pop (dipakai scan-dari-cart agar
  /// keranjang tak hilang). false = langsung buka DineInMenuScreen (entry baru).
  final bool returnToken;

  @override
  State<TableScanScreen> createState() => _TableScanScreenState();
}

class _TableScanScreenState extends State<TableScanScreen> {
  final _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    facing: CameraFacing.back,
  );
  bool _handled = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _onDetect(BarcodeCapture capture) {
    if (_handled) return;
    for (final b in capture.barcodes) {
      final raw = b.rawValue?.trim() ?? '';
      if (raw.isEmpty) continue;
      final token = _tableTokenFrom(raw);
      if (token != null) {
        _handled = true;
        if (widget.returnToken) {
          Navigator.of(context).pop(token);
        } else {
          Navigator.of(context).pushReplacement(
            MaterialPageRoute(builder: (_) => DineInMenuScreen(qrToken: token)),
          );
        }
        return;
      }
    }
  }

  /// Ambil token meja dari QR: `.../table/<token>` (https atau custom scheme).
  String? _tableTokenFrom(String raw) {
    final uri = Uri.tryParse(raw);
    if (uri == null) return null;
    final segs = <String>[
      if (uri.scheme == 'bookinaja' && uri.host.isNotEmpty) uri.host,
      ...uri.pathSegments,
    ].where((s) => s.isNotEmpty).toList();
    final i = segs.indexOf('table');
    if (i >= 0 && i + 1 < segs.length) return segs[i + 1];
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        elevation: 0,
        title: const Text(
          'Scan meja',
          style: TextStyle(fontWeight: FontWeight.w800),
        ),
        actions: [
          IconButton(
            tooltip: 'Senter',
            onPressed: () => _controller.toggleTorch(),
            icon: const Icon(Icons.flash_on_rounded),
          ),
          IconButton(
            tooltip: 'Ganti kamera',
            onPressed: () => _controller.switchCamera(),
            icon: const Icon(Icons.cameraswitch_rounded),
          ),
        ],
      ),
      body: Stack(
        children: [
          MobileScanner(
            controller: _controller,
            onDetect: _onDetect,
            errorBuilder: (context, error) => Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.no_photography_outlined,
                      color: Colors.white70,
                      size: 40,
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'Tak bisa mengakses kamera',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Izinkan akses kamera di pengaturan untuk memindai QR meja.',
                      textAlign: TextAlign.center,
                      style: BKText.bodySmN.copyWith(
                        color: Colors.white60,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          IgnorePointer(
            child: Center(
              child: Container(
                width: 240,
                height: 240,
                decoration: BoxDecoration(
                  border: Border.all(
                    color: Colors.white.withValues(alpha: 0.9),
                    width: 3,
                  ),
                  borderRadius: BorderRadius.circular(BK.r20),
                ),
              ),
            ),
          ),
          Positioned(
            left: 24,
            right: 24,
            bottom: 40,
            child: Text(
              'Arahkan ke QR pada meja untuk pesan di tempat.',
              textAlign: TextAlign.center,
              style: BKText.bodyMdN.copyWith(
                color: Colors.white.withValues(alpha: 0.9),
                height: 1.4,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
