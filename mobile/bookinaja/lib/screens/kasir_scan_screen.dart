import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../theme.dart';

import 'kasir_order_detail.dart';
import 'customer/dinein_menu_screen.dart';

/// Scanner QR sisi kasir: baca QR "tunjukkan ke kasir" milik customer
/// (`bookinaja://order/<id>`) lalu buka detail order kasir. Juga mengenali QR
/// meja (`bookinaja://table/<token>`) sebagai jalan pintas self-order.
///
/// QR encode UUID order (bukan nomor SO-...), jadi scan langsung membuka detail
/// tanpa perlu pencarian. Bila kasir tak bisa scan, mereka tetap bisa mengetik
/// nomor pesanan di daftar order.
class KasirScanScreen extends StatefulWidget {
  const KasirScanScreen({super.key});

  @override
  State<KasirScanScreen> createState() => _KasirScanScreenState();
}

class _KasirScanScreenState extends State<KasirScanScreen> {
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
      final orderId = _orderIdFrom(raw);
      if (orderId != null) {
        _handled = true;
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(
            builder: (_) => KasirOrderDetailScreen(orderId: orderId),
          ),
        );
        return;
      }
      final tableToken = _tableTokenFrom(raw);
      if (tableToken != null) {
        _handled = true;
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(
            builder: (_) => DineInMenuScreen(qrToken: tableToken),
          ),
        );
        return;
      }
    }
  }

  /// Ambil UUID order dari QR: `bookinaja://order/<id>`,
  /// `https://…/order/<id>`, atau UUID mentah.
  String? _orderIdFrom(String raw) {
    final uri = Uri.tryParse(raw);
    if (uri != null) {
      final segs = <String>[
        if (uri.scheme == 'bookinaja' && uri.host.isNotEmpty) uri.host,
        ...uri.pathSegments,
      ].where((s) => s.isNotEmpty).toList();
      final i = segs.indexOf('order');
      if (i >= 0 && i + 1 < segs.length && _isUuid(segs[i + 1])) {
        return segs[i + 1];
      }
    }
    if (_isUuid(raw)) return raw;
    return null;
  }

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

  static final _uuidRe = RegExp(
    r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
  );
  bool _isUuid(String s) => _uuidRe.hasMatch(s.trim());

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        elevation: 0,
        title: const Text(
          'Scan pesanan',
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
                      'Izinkan akses kamera di pengaturan, atau ketik nomor pesanan di daftar order.',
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
          // Bingkai bidik + petunjuk.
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
              'Arahkan ke QR "Tunjukkan ke kasir" pada layar customer.',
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
