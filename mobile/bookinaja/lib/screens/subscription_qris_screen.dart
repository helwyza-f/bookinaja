import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../models/subscription.dart';
import '../repositories/billing_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';

/// Layar pembayaran langganan via QRIS (Core API Midtrans). Me-render string QR
/// langsung (bukan Snap/WebView) lalu polling status langganan tiap 4 detik;
/// begitu webhook menandai lunas (status active & plan sesuai) → pop(true).
class SubscriptionQrisScreen extends StatefulWidget {
  const SubscriptionQrisScreen({super.key, required this.result, required this.planKey});
  final CheckoutResult result;
  final String planKey;

  @override
  State<SubscriptionQrisScreen> createState() => _SubscriptionQrisScreenState();
}

class _SubscriptionQrisScreenState extends State<SubscriptionQrisScreen> {
  Timer? _poll;
  bool _paid = false;

  @override
  void initState() {
    super.initState();
    _poll = Timer.periodic(const Duration(seconds: 4), (_) => _check());
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _check() async {
    try {
      final sub = await context.read<BillingRepository>().getSubscription();
      if (!mounted) return;
      if (sub.status == 'active' && sub.plan == widget.planKey.toLowerCase()) {
        _poll?.cancel();
        setState(() => _paid = true);
        await Future.delayed(const Duration(milliseconds: 900));
        if (mounted) Navigator.of(context).pop(true);
      }
    } catch (_) {
      /* diamkan — lanjut polling */
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.result;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: Text('Pembayaran', style: BKText.title),
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text('Scan QRIS untuk bayar',
                      style: BKText.micro.copyWith(color: BK.ink3, letterSpacing: 1)),
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(BK.r20),
                      border: Border.all(color: BK.line),
                    ),
                    child: QrImageView(
                      data: r.qrString,
                      version: QrVersions.auto,
                      size: 240,
                      backgroundColor: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text('Rp${rupiah(r.amount)}',
                      style: BKText.h2.copyWith(fontWeight: FontWeight.w900)),
                  const SizedBox(height: 6),
                  Text(
                    'Scan pakai aplikasi e-wallet / m-banking apa saja (GoPay, OVO, Dana, BCA, dll.).',
                    textAlign: TextAlign.center,
                    style: BKText.hintN,
                  ),
                  if (r.expiryTime.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text('Berlaku s/d ${r.expiryTime}', style: BKText.small.copyWith(color: BK.ink3)),
                  ],
                  // Tes sandbox: simulator Midtrans minta URL gambar QR (bukan
                  // scan). Tampil hanya bila URL-nya sandbox.
                  if (r.qrUrl.contains('sandbox')) ...[
                    const SizedBox(height: 4),
                    TextButton(
                      onPressed: () {
                        Clipboard.setData(ClipboardData(text: r.qrUrl));
                        BkToast.success(context, 'URL gambar QR disalin (tes sandbox)');
                      },
                      child: Text('Salin URL gambar QR (tes sandbox)',
                          style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
                    ),
                  ],
                  const SizedBox(height: 18),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      if (_paid) ...[
                        const Icon(Icons.check_circle_rounded, color: BK.live, size: 18),
                        const SizedBox(width: 8),
                        Text('Pembayaran diterima',
                            style: BKText.bodyStrong.copyWith(color: BK.live)),
                      ] else ...[
                        const SizedBox(
                            width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                        const SizedBox(width: 10),
                        Text('Menunggu pembayaran…',
                            style: BKText.bodyMdN.copyWith(color: BK.ink2)),
                      ],
                    ],
                  ),
                  const SizedBox(height: 22),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: BK.ink2,
                        side: const BorderSide(color: BK.line),
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
                      ),
                      onPressed: () => Navigator.of(context).pop(false),
                      child: const Text('Batalkan'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
