import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api/api_client.dart';
import '../models/subscription.dart';
import '../repositories/billing_repository.dart';
import '../screens/manual_subscription_payment_screen.dart';
import '../screens/payment_webview_screen.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/center_dialog.dart';
import '../ui/toast.dart';

enum _SubscriptionPaymentMethod { manualQris, gateway }

Future<_SubscriptionPaymentMethod?> _chooseSubscriptionPaymentMethod(
  BuildContext context,
  SubscriptionPaymentOptions options,
) {
  return showDialog<_SubscriptionPaymentMethod>(
    context: context,
    barrierColor: Colors.black.withValues(alpha: 0.45),
    builder: (dialogContext) => BkDialog(
      maxWidth: 520,
      padding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: const Icon(
                  Icons.payments_outlined,
                  color: BK.accent,
                  size: 22,
                ),
              ),
              const SizedBox(width: 12),
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Pilih metode pembayaran', style: BKText.t20),
                    SizedBox(height: 4),
                    Text(
                      'Pilih cara membayar langganan Bookinaja.',
                      style: BKText.bodySmN,
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Tutup',
                visualDensity: VisualDensity.compact,
                onPressed: () => Navigator.pop(dialogContext),
                icon: const Icon(Icons.close_rounded, color: BK.ink3),
              ),
            ],
          ),
          const SizedBox(height: 20),
          _PaymentMethodOption(
            icon: Icons.qr_code_2_rounded,
            title: 'QRIS Bookinaja',
            subtitle: 'Bayar dengan QRIS, lalu unggah bukti pembayaran.',
            badge: 'DIREKOMENDASIKAN',
            emphasized: true,
            onTap: () => Navigator.pop(
              dialogContext,
              _SubscriptionPaymentMethod.manualQris,
            ),
          ),
          const SizedBox(height: 12),
          _PaymentMethodOption(
            icon: Icons.account_balance_wallet_outlined,
            title: options.gatewayDisplayName,
            subtitle: options.gatewayIsSandbox
                ? 'Transaksi simulasi ${options.gatewayDisplayName}—bukan pembayaran asli.'
                : 'Pembayaran otomatis melalui ${options.gatewayDisplayName}.',
            badge: options.gatewayIsSandbox ? 'TEST MODE' : 'OTOMATIS',
            warning: options.gatewayIsSandbox,
            onTap: () => Navigator.pop(
              dialogContext,
              _SubscriptionPaymentMethod.gateway,
            ),
          ),
          if (options.gatewayIsSandbox) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: BK.pendSoft,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.science_outlined, color: BK.pend, size: 18),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Gateway sedang dalam mode pengujian. Untuk pembayaran nyata, pilih QRIS Bookinaja.',
                      style: BKText.bodySmN.copyWith(color: BK.ink2),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    ),
  );
}

class _PaymentMethodOption extends StatelessWidget {
  const _PaymentMethodOption({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.badge,
    required this.onTap,
    this.emphasized = false,
    this.warning = false,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final String badge;
  final VoidCallback onTap;
  final bool emphasized;
  final bool warning;

  @override
  Widget build(BuildContext context) {
    final color = warning ? BK.pend : BK.accent;
    return Material(
      color: emphasized ? BK.accentSoft.withValues(alpha: 0.45) : BK.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(BK.r16),
        side: BorderSide(color: emphasized ? BK.accent : BK.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: warning ? BK.pendSoft : BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Icon(icon, color: color, size: 22),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            title,
                            style: BKText.body.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: warning ? BK.pendSoft : BK.accentSoft,
                            borderRadius: BorderRadius.circular(99),
                          ),
                          child: Text(
                            badge,
                            style: BKText.caption.copyWith(
                              color: color,
                              fontWeight: FontWeight.w800,
                              fontSize: 9,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      subtitle,
                      style: BKText.bodySmN.copyWith(color: BK.ink2),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              const Icon(Icons.chevron_right_rounded, color: BK.ink3),
            ],
          ),
        ),
      ),
    );
  }
}

/// Jalankan checkout langganan untuk [planKey] pada [interval]:
///   1. POST /billing/checkout → dapat halaman pembayaran
///   2. buka WebView pembayaran
///   3. refresh status langganan setelah kembali
/// Mengembalikan `true` bila alur pembayaran diselesaikan (perlu refresh UI).
/// Hanya owner yang boleh — staff diberi info untuk minta owner.
Future<bool> runSubscriptionCheckout(
  BuildContext context, {
  required String planKey,
  required BillingInterval interval,
}) async {
  final auth = context.read<AuthController>();
  if (!auth.isOwner) {
    if (context.mounted) {
      BkToast.info(
        context,
        'Perlu owner',
        subtitle: 'Hanya owner workspace yang bisa mengaktifkan langganan.',
      );
    }
    return false;
  }

  final billing = context.read<BillingRepository>();
  try {
    // Metode bayar langganan diatur granular dari admin platform: manual QRIS,
    // gateway, atau gateway sandbox (demo). Pilih alur sesuai konfigurasi.
    final opts = await billing.getSubscriptionPaymentOptions();
    if (!context.mounted) return false;

    _SubscriptionPaymentMethod? method;
    if (opts.manualQrisEnabled && opts.gatewayEnabled) {
      method = await _chooseSubscriptionPaymentMethod(context, opts);
      if (method == null || !context.mounted) return false;
    } else if (opts.manualQrisEnabled) {
      method = _SubscriptionPaymentMethod.manualQris;
    } else if (opts.gatewayEnabled) {
      method = _SubscriptionPaymentMethod.gateway;
    }

    if (method == _SubscriptionPaymentMethod.manualQris) {
      final order = await billing.startManualSubscription(
        plan: planKey,
        interval: interval,
      );
      if (!context.mounted) return false;
      final done = await Navigator.of(context).push<bool>(
        MaterialPageRoute(
          builder: (_) => ManualSubscriptionPaymentScreen(order: order),
        ),
      );
      if (done == true) await auth.refreshAppMode();
      return done == true;
    }

    if (method != _SubscriptionPaymentMethod.gateway) {
      BkToast.info(
        context,
        'Metode bayar belum tersedia',
        subtitle: 'Belum ada metode pembayaran langganan yang aktif.',
      );
      return false;
    }

    final res = await billing.checkout(plan: planKey, interval: interval);
    if (!context.mounted) return false;
    if (!res.hasPaymentPage) {
      BkToast.info(
        context,
        'Gagal menyiapkan pembayaran',
        subtitle: 'Coba lagi sebentar.',
      );
      return false;
    }
    final paid = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => PaymentWebViewScreen(url: res.redirectUrl),
      ),
    );
    // Apa pun hasilnya, muat ulang bootstrap: status final ditentukan callback
    // gateway → server, bukan UI.
    await auth.refreshAppMode();
    return paid == true;
  } on ApiException catch (e) {
    if (context.mounted) {
      BkToast.info(context, 'Gagal checkout', subtitle: e.message);
    }
    return false;
  } catch (_) {
    if (context.mounted) {
      BkToast.info(
        context,
        'Gagal checkout',
        subtitle: 'Cek koneksi lalu coba lagi.',
      );
    }
    return false;
  }
}

/// Buka halaman konsultasi Scale (paket enterprise) di browser.
Future<void> openScaleConsult(BuildContext context) async {
  final uri = Uri.parse('https://bookinaja.com/pricing/scale');
  if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
    if (context.mounted) {
      BkToast.info(
        context,
        'Tak bisa membuka tautan',
        subtitle: 'Hubungi kami di bookinaja.com.',
      );
    }
  }
}
