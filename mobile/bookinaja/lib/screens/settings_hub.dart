import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/auth_controller.dart';
import '../theme.dart';
import 'cancellation_settings.dart';
import 'booking_dp_settings.dart';
import 'app_mode_settings.dart';
import 'payment_gateway_settings.dart';
import 'payment_setup_wizard_screen.dart';
import 'cash_drawer_settings_screen.dart';
import 'owner_account_settings.dart';
import 'activity_log_screen.dart';
import '../models/permissions.dart';
import '../repositories/settings_repository.dart';
import 'feedback_settings_screen.dart';
import '../widgets/adaptive_page.dart';

/// Pengaturan lanjutan tenant — config sekali-atur (mode aplikasi, akun owner,
/// gateway & cash drawer, kebijakan booking, keamanan). Item operasional/etalase
/// (Profil bisnis, Metode pembayaran, Nota/struk) hidup di hub "Lainnya".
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

          // AKUN — password/email/linked accounts: jarang disentuh → di sini,
          // bukan di level atas hub Lainnya.
          _section('AKUN'),
          _tile(context, Icons.person_outline, 'Akun owner',
              'Password, email, linked accounts', () {
            Navigator.of(context).push(adaptiveRoute(const OwnerAccountSettingsScreen()));
          }),
          const SizedBox(height: 18),

          _section('PEMBAYARAN'),
          // Wizard hanya tampil selama pembayaran belum siap (kontekstual);
          // begitu terkonfigurasi, tile ini hilang agar tak jadi clutter.
          const _WizardTile(),
          // Metode pembayaran & Nota/struk dinaikkan ke hub "Lainnya" (operasional);
          // di sini tinggal config teknis: gateway & cash drawer.
          _tile(context, Icons.vpn_key_outlined, 'Payment gateway',
              'Midtrans / Xendit otomatis', () {
            Navigator.of(context).push(adaptiveRoute(const PaymentGatewaySettingsScreen()));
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
            const SizedBox(height: 18),
          ],

          // KEAMANAN — audit jarang dibuka; diturunkan ke sini dari hub Lainnya.
          _section('KEAMANAN'),
          _tile(context, Icons.history, 'Log aktivitas', 'Siapa mengubah apa & kapan', () {
            Navigator.of(context).push(adaptiveRoute(const ActivityLogScreen()));
          }),
          const SizedBox(height: 18),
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

/// Tile Setup wizard pembayaran yang KONTEKSTUAL: hanya muncul selama
/// pembayaran belum siap (`needs_setup`). Begitu terkonfigurasi, tile hilang
/// agar tak jadi clutter permanen di puncak section Pembayaran.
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
              decoration: BoxDecoration(color: BK.accent, borderRadius: BorderRadius.circular(11)),
              child: const Icon(Icons.checklist_rtl, color: Colors.white, size: 20),
            ),
            const SizedBox(width: 12),
            const Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Selesaikan setup pembayaran',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: BK.ink)),
                Text('Aktifkan agar bisa terima pembayaran',
                    style: TextStyle(fontSize: 11.5, color: BK.ink2)),
              ]),
            ),
            const Icon(Icons.chevron_right, color: BK.accent),
          ]),
        ),
      ),
    );
  }
}
