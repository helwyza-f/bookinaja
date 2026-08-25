import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/auth_controller.dart';
import '../theme.dart';
import 'cancellation_settings.dart';
import 'booking_dp_settings.dart';
import 'app_mode_settings.dart';
import 'payment_methods_settings.dart';
import 'payment_gateway_settings.dart';
import 'payment_setup_wizard_screen.dart';
import 'promo_settings_screen.dart';
import 'receipt_settings_screen.dart';
import 'cash_drawer_settings_screen.dart';
import '../models/permissions.dart';
import 'feedback_settings_screen.dart';
import '../widgets/adaptive_page.dart';

/// Pengaturan lanjutan tenant — config sekali-atur (mode aplikasi, pembayaran,
/// nota, kebijakan booking, promo). Item akun yang sering disentuh (Langganan,
/// Profil bisnis, Staff) hidup di hub "Lainnya", bukan di sini.
class SettingsHubScreen extends StatelessWidget {
  const SettingsHubScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Pengaturan lanjutan',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink)),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          // Mode Aplikasi = setting app-wide (bukan booking), diletakkan paling
          // atas & selalu tampil — termasuk pintu untuk keluar dari pos_only.
          _section('APLIKASI'),
          _tile(context, Icons.dashboard_customize_outlined, 'Mode Aplikasi',
              'Booking, kasir, atau keduanya', () {
            Navigator.of(context).push(adaptiveRoute(const AppModeSettingsScreen()));
          }),
          _tile(context, Icons.notifications_active_outlined, 'Umpan balik & suara',
              'Getar (haptic) & suara efek', () {
            Navigator.of(context).push(adaptiveRoute(const FeedbackSettingsScreen()));
          }),
          const SizedBox(height: 18),

          _section('PEMBAYARAN'),
          _tile(context, Icons.checklist_rtl, 'Setup wizard',
              'Panduan setup pembayaran step-by-step', () {
            Navigator.of(context).push(adaptiveRoute(const PaymentSetupWizardScreen()));
          }),
          _tile(context, Icons.account_balance_wallet_outlined, 'Metode pembayaran',
              'Transfer, e-wallet, QRIS, tunai', () {
            Navigator.of(context).push(MaterialPageRoute(
                builder: (_) => const PaymentMethodsSettingsScreen()));
          }),
          _tile(context, Icons.vpn_key_outlined, 'Payment gateway',
              'Midtrans / Xendit otomatis', () {
            Navigator.of(context).push(adaptiveRoute(const PaymentGatewaySettingsScreen()));
          }),
          _tile(context, Icons.receipt_long_outlined, 'Nota / struk',
              'Branding, template & printer', () {
            Navigator.of(context).push(adaptiveRoute(const ReceiptSettingsScreen()));
          }),
          if (auth.can(Perm.posCashSettle))
            _tile(context, Icons.point_of_sale_outlined, 'Cash drawer',
                'Laci kas & sesi shift (opsional)', () {
              Navigator.of(context).push(adaptiveRoute(const CashDrawerSettingsScreen()));
            }),
          const SizedBox(height: 18),

          // Section booking disembunyikan utuh saat mode kasir-saja.
          if (auth.bookingEnabled) ...[
            _section('BOOKING'),
            _tile(context, Icons.payments_outlined, 'Kebijakan DP',
                'Jaminan pembayaran dimuka', () {
              Navigator.of(context).push(adaptiveRoute(const BookingDpSettingsScreen()));
            }),
            _tile(context, Icons.event_busy_outlined, 'Kebijakan pembatalan',
                'Cancel, cutoff, refund DP', () {
              Navigator.of(context).push(adaptiveRoute(const CancellationSettingsScreen()));
            }),
            _tile(context, Icons.local_offer_outlined, 'Promo & voucher',
                'Diskon & kode promo', () {
              Navigator.of(context).push(adaptiveRoute(const PromoSettingsScreen()));
            }),
            const SizedBox(height: 18),
          ],
        ],
      ),
    );
  }

  Widget _section(String label) => Padding(
        padding: const EdgeInsets.only(bottom: 9),
        child: Text(label,
            style: const TextStyle(
                fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1, color: BK.ink3)),
      );

  Widget _tile(BuildContext context, IconData icon, String title, String sub, VoidCallback onTap,
      {bool soon = false}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: onTap,
        child: Opacity(
          opacity: soon ? 0.6 : 1,
          child: BKCard(
            child: Row(children: [
              Container(
                width: 40, height: 40,
                decoration: BoxDecoration(
                    color: soon ? BK.card2 : BK.accentSoft, borderRadius: BorderRadius.circular(11)),
                child: Icon(icon, color: soon ? BK.ink3 : BK.accent, size: 20),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: BK.ink)),
                  Text(sub, style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
                ]),
              ),
              if (soon)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(20)),
                  child: const Text('Segera',
                      style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: BK.ink3)),
                )
              else
                const Icon(Icons.chevron_right, color: BK.ink3),
            ]),
          ),
        ),
      ),
    );
  }
}
