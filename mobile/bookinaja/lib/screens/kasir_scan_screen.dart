import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:provider/provider.dart';

import '../ui/sound.dart';
import '../app_policy.dart';
import '../repositories/loyalty_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';

import 'kasir_order_detail.dart';
import 'customer/dinein_menu_screen.dart';

/// Scanner QR sisi kasir: baca QR "tunjukkan ke kasir" milik customer
/// (`bookinaja://order/<id>`) lalu buka detail order kasir. Pelanggan membuka
/// QR meja lewat kamera HP dan memesan di website.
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
  bool _tableHintShown = false;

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
      // Kartu loyalti: token berawalan `lc_`.
      if (raw.startsWith('lc_')) {
        _handled = true;
        BkSound.play(BkSoundEvent.scan);
        _openLoyalty(raw);
        return;
      }
      final orderId = _orderIdFrom(raw);
      if (orderId != null) {
        _handled = true;
        BkSound.play(BkSoundEvent.scan);
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(
            builder: (_) => KasirOrderDetailScreen(orderId: orderId),
          ),
        );
        return;
      }
      final tableToken = _tableTokenFrom(raw);
      if (tableToken != null) {
        if (!AppPolicy.customerApp) {
          if (!_tableHintShown) {
            _tableHintShown = true;
            BkToast.info(
              context,
              'Ini QR meja',
              subtitle: 'Pindai dengan kamera HP untuk membuka menu di website.',
            );
          }
          return;
        }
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

  /// Kartu loyalti: lookup state, lalu tampilkan sheet aksi (tebus/tambah).
  Future<void> _openLoyalty(String token) async {
    final repo = context.read<LoyaltyRepository>();
    LoyaltyLookup lookup;
    try {
      lookup = await repo.lookupCard(token);
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, 'Kartu tidak dikenal',
          subtitle: '$e'.replaceFirst('Exception: ', ''));
      _handled = false; // izinkan scan ulang
      return;
    }
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.bg,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => _LoyaltySheet(token: token, lookup: lookup, repo: repo),
    );
    if (mounted) Navigator.of(context).maybePop();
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
              'Arahkan ke QR pesanan atau kartu loyalti customer.',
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

/// Sheet aksi kartu loyalti di sisi kasir: tampilkan state kartu + tombol
/// "Tebus hadiah" (bila siap) dan "+1 stempel".
class _LoyaltySheet extends StatefulWidget {
  const _LoyaltySheet(
      {required this.token, required this.lookup, required this.repo});
  final String token;
  final LoyaltyLookup lookup;
  final LoyaltyRepository repo;

  @override
  State<_LoyaltySheet> createState() => _LoyaltySheetState();
}

class _LoyaltySheetState extends State<_LoyaltySheet> {
  late LoyaltyCardView _card = widget.lookup.card;
  late bool _redeemable = widget.lookup.redeemable;
  bool _busy = false;

  Future<void> _act(String action) async {
    setState(() => _busy = true);
    try {
      final res = await widget.repo.scan(widget.token, action);
      if (!mounted) return;
      setState(() {
        _card = res.card;
        _redeemable = res.card.rewardReady;
      });
      BkToast.success(context, res.message,
          subtitle: action == 'redeem' && res.rewardLabel.isNotEmpty
              ? 'Hadiah: ${res.rewardLabel}'
              : null);
    } catch (e) {
      if (mounted) {
        BkToast.error(context, 'Gagal',
            subtitle: '$e'.replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final total = (_card.progressTarget ?? 1).round().clamp(1, 1 << 30);
    final filled = (_card.progressCurrent ?? 0).round().clamp(0, total);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: BK.line,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            const SizedBox(height: 16),
            Text(_card.cardholder.isEmpty ? 'Kartu Loyalti' : _card.cardholder,
                style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 2),
            Text('${_card.primaryValue} ${_card.secondary} ${_card.primaryLabel.toLowerCase()}'.trim(),
                style: BKText.bodyMdN.copyWith(color: BK.ink2)),
            const SizedBox(height: 14),
            if (_card.kind == 'stamp')
              Wrap(
                spacing: 7,
                runSpacing: 7,
                children: [
                  for (int i = 0; i < (total > 20 ? 20 : total); i++)
                    Container(
                      width: 26,
                      height: 26,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: i < filled ? BK.accent : BK.card2,
                        border: Border.all(
                            color: i < filled ? BK.accent : BK.line, width: 1.4),
                      ),
                      child: i < filled
                          ? const Icon(Icons.check_rounded, size: 15, color: Colors.white)
                          : null,
                    ),
                ],
              ),
            if (_redeemable) ...[
              const SizedBox(height: 14),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: BK.live.withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(BK.rSm),
                  border: Border.all(color: BK.live.withValues(alpha: 0.4)),
                ),
                child: Row(children: [
                  const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.live),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                        _card.rewardLabel.isEmpty
                            ? 'Hadiah siap ditebus'
                            : 'Hadiah siap: ${_card.rewardLabel}',
                        style: BKText.bodyStrong.copyWith(color: BK.ink)),
                  ),
                ]),
              ),
            ],
            const SizedBox(height: 18),
            if (_redeemable)
              BKButton.primary(
                _busy ? 'Memproses...' : 'Tebus hadiah',
                expand: true,
                size: BKSize.lg,
                loading: _busy,
                onPressed: () => _act('redeem'),
              ),
            if (_redeemable) const SizedBox(height: 10),
            BKButton.secondary(
              '+1 stempel',
              expand: true,
              size: BKSize.lg,
              onPressed: _busy ? null : () => _act('earn'),
            ),
            const SizedBox(height: 8),
            Center(
              child: TextButton(
                onPressed: _busy ? null : () => Navigator.of(context).maybePop(),
                child: Text('Tutup', style: BKText.bodyMdN.copyWith(color: BK.ink2)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
