import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/auth_controller.dart';
import '../theme.dart';
import '../models/permissions.dart';
import '../repositories/settings_repository.dart';
import '../widgets/adaptive_page.dart';
import 'payment_methods_settings.dart';
import 'payment_gateway_settings.dart';
import 'payment_setup_wizard_screen.dart';
import 'qris_bookinaja_screen.dart';
import 'saldo_bookinaja_screen.dart';
import 'cash_drawer_settings_screen.dart';
import 'inventory_settings_screen.dart';
import 'receipt_settings_screen.dart';
import 'booking_dp_settings.dart';
import 'cancellation_settings.dart';

/// Hub tunggal untuk semua hal pembayaran & kebijakan uang — menyatukan yang
/// dulu tersebar di level atas hub "Lainnya" (metode, nota) dan di dalam
/// "Pengaturan lanjutan" (gateway, cash drawer, DP, self-order, pembatalan).
///
/// Dua section:
///   METODE & TRANSAKSI — cara terima & catat uang (metode, gateway, laci, nota).
///   KEBIJAKAN          — aturan kapan & berapa customer bayar (DP, self-order, batal).
class PaymentSettingsHubScreen extends StatelessWidget {
  const PaymentSettingsHubScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Pembayaran & kebijakan', style: BKText.title),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          _section('METODE & TRANSAKSI'),
          // Wizard hanya tampil selama pembayaran belum siap (kontekstual);
          // begitu terkonfigurasi, tile ini hilang agar tak jadi clutter.
          const _WizardTile(),
          _tile(context, Icons.account_balance_wallet_outlined, 'Metode pembayaran',
              'Transfer, e-wallet, QRIS, tunai',
              () => Navigator.of(context).push(adaptiveRoute(const PaymentMethodsSettingsScreen()))),
          _tile(context, Icons.qr_code_2_rounded, 'QRIS Bookinaja',
              'Verifikasi manual oleh tim Bookinaja',
              () => Navigator.of(context).push(adaptiveRoute(const QrisBookinajaScreen()))),
          _tile(context, Icons.account_balance_wallet_rounded, 'Saldo Bookinaja',
              'Saldo payable & penarikan',
              () => Navigator.of(context).push(adaptiveRoute(const SaldoBookinajaScreen()))),
          _tile(context, Icons.vpn_key_outlined, 'Payment gateway',
              'Midtrans / Xendit otomatis',
              () => Navigator.of(context).push(adaptiveRoute(const PaymentGatewaySettingsScreen()))),
          if (auth.can(Perm.posCashSettle))
            _tile(context, Icons.point_of_sale_outlined, 'Cash drawer',
                'Laci kas & sesi shift (opsional)',
                () => Navigator.of(context).push(adaptiveRoute(const CashDrawerSettingsScreen()))),
          _tile(context, Icons.receipt_long_outlined, 'Nota / struk',
              'Branding, template & printer',
              () => Navigator.of(context).push(adaptiveRoute(const ReceiptSettingsScreen()))),
          if (auth.can(Perm.inventoryRead))
            _tile(context, Icons.inventory_2_outlined, 'Stok & Inventory',
                'Lacak stok & opname (opsional)',
                () => Navigator.of(context).push(adaptiveRoute(const InventorySettingsScreen()))),
          const SizedBox(height: 18),

          // KEBIJAKAN — khusus booking (DP & pembatalan). Alur bayar self-order
          // F&B TIDAK di sini: sudah diatur di layar "Terima pesanan customer"
          // (bagian "Alur pembayaran pesanan"), jadi tak diduplikasi.
          if (auth.bookingEnabled) ...[
            _section('KEBIJAKAN'),
            _tile(context, Icons.payments_outlined, 'Kebijakan pembayaran',
                'Penuh di depan, DP, atau bayar nanti',
                () => Navigator.of(context).push(adaptiveRoute(const BookingDpSettingsScreen()))),
            _tile(context, Icons.event_busy_outlined, 'Kebijakan pembatalan',
                'Cancel, cutoff, refund DP',
                () => Navigator.of(context).push(adaptiveRoute(const CancellationSettingsScreen()))),
            const SizedBox(height: 18),
          ],
        ],
      ),
    );
  }

  Widget _section(String label) => Padding(
        padding: const EdgeInsets.only(bottom: 9),
        child: Text(label, style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
      );

  Widget _tile(BuildContext context, IconData icon, String title, String sub, VoidCallback onTap) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: onTap,
        child: BKCard(
          child: Row(children: [
            Container(
              width: 40, height: 40,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
              child: Icon(icon, color: BK.accent, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                Text(sub, style: BKText.hintN),
              ]),
            ),
            const Icon(Icons.chevron_right, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}

/// Tile Setup wizard pembayaran yang KONTEKSTUAL: hanya muncul selama
/// pembayaran belum siap (`needs_setup`). Begitu terkonfigurasi, tile hilang
/// agar tak jadi clutter permanen di puncak section.
class _WizardTile extends StatefulWidget {
  const _WizardTile();
  @override
  State<_WizardTile> createState() => _WizardTileState();
}

class _WizardTileState extends State<_WizardTile> {
  bool _show = false; // sembunyi sampai status terbukti butuh setup

  @override
  void initState() {
    super.initState();
    _check();
  }

  Future<void> _check() async {
    final status = await context.read<SettingsRepository>().getPaymentSetupStatus();
    if (!mounted) return;
    // Tampilkan bila backend bilang butuh setup. Status kosong (gagal fetch) →
    // sembunyikan; metode pembayaran tetap bisa diatur manual di bawah.
    setState(() => _show = status['needs_setup'] == true);
  }

  @override
  Widget build(BuildContext context) {
    if (!_show) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () => Navigator.of(context).push(adaptiveRoute(const PaymentSetupWizardScreen())),
        child: BKCard(
          color: BK.accentSoft,
          border: BK.accent,
          child: Row(children: [
            Container(
              width: 40, height: 40,
              decoration: BoxDecoration(color: BK.accent, borderRadius: BorderRadius.circular(BK.rSm)),
              child: const Icon(Icons.checklist_rtl, color: Colors.white, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Selesaikan setup pembayaran',
                    style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
                Text('Aktifkan agar bisa terima pembayaran',
                    style: BKText.hintN.copyWith(color: BK.ink2)),
              ]),
            ),
            const Icon(Icons.chevron_right, color: BK.accent),
          ]),
        ),
      ),
    );
  }
}
