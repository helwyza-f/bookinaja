import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../theme.dart';
import '../ui/app_version_info.dart';
import '../models/permissions.dart';
import '../state/auth_controller.dart';
import '../ui/responsive.dart';
import '../widgets/master_detail.dart';
import '../widgets/langganan_hero.dart';
import 'customers.dart';
import 'business_profile_hub.dart';
import 'payment_settings_hub.dart';
import 'fnb_menu_screen.dart';
import 'tables_admin_screen.dart';
import 'dinein_publish_screen.dart';
import 'expenses_screen.dart';
import 'reports_screen.dart';
import 'resources_screen.dart';
import 'staff_access_screen.dart';
import 'staff_account_screen.dart';
import 'promo_settings_screen.dart';
import 'app_mode_settings.dart';
import 'owner_account_settings.dart';
import 'feedback_settings_screen.dart';
import 'activity_log_screen.dart';
import 'help_support_screen.dart';

class MoreHubScreen extends StatelessWidget {
  const MoreHubScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final owner = auth.isOwner;

    // Buka layar: fullscreen (HP) / di area konten (tablet) lewat DetailScope.
    void go(Widget page) => DetailScope.open(context, page);

    // KELOLA — data harian yang paling sering dibuka, gated per mode + izin.
    final kelola = <Widget>[
      // Customer relevan di semua mode: kasir pun mengumpulkan pelanggan
      // (opsional saat order + sync CRM). Gating cukup lewat izin, bukan mode.
      if (auth.can(Perm.customersRead))
        _tile(context, Icons.people_outline, 'Customer', 'Profil & histori pelanggan',
            () => go(const CustomersScreen())),
      if (auth.bookingEnabled && auth.can(Perm.resourcesRead))
        _tile(context, Icons.storefront_outlined, 'Resource', 'Unit yang dibooking',
            () => go(const ResourcesScreen())),
      // Menu F&B: terjangkau bila kasir standalone ATAU F&B boleh dijual di sesi
      // (booking_pos + posOnSession) — kalau tidak, owner tak bisa mengelola item
      // yang justru boleh ditambahkan ke sesi lewat tombol "Tambah F&B".
      if ((auth.kasirEnabled || auth.sessionFnbEnabled) && auth.can(Perm.fnbRead))
        _tile(context, Icons.ramen_dining_outlined, 'Menu F&B', 'Kelola item & stok',
            () => go(const FnbMenuScreen())),
    ];

    // JUALAN & LAYANAN — cara terima order (operasional) + tuas pertumbuhan.
    final jualan = <Widget>[
      if (auth.kasirEnabled && auth.can(Perm.fnbRead))
        _tile(context, Icons.qr_code_2_outlined, 'Meja / Pesan di Meja', 'QR self-order dine-in',
            () => go(const TablesAdminScreen())),
      if (owner && auth.kasirEnabled)
        _tile(context, Icons.room_service_outlined, 'Terima pesanan customer',
            'Tayang & self-order vs pure kasir', () => go(const DineInPublishScreen())),
      // Promo di sini karena di-edit rutin & berdampak langsung ke pendapatan.
      if (owner && auth.bookingEnabled)
        _tile(context, Icons.local_offer_outlined, 'Promo & voucher', 'Diskon & kode promo',
            () => go(const PromoSettingsScreen())),
      // "Kasir / Direct sale" (buat order) TIDAK ditaruh di sini — sudah jadi
      // tombol tengah shell di semua mode kasir, jadi tak perlu diulang.
    ];

    // KEUANGAN — laporan, biaya, dan hub pembayaran terkonsolidasi.
    final keuangan = <Widget>[
      if (auth.canAny(const [Perm.reportsRead, Perm.analyticsRead]))
        _tile(context, Icons.bar_chart, 'Laporan', 'Pendapatan & transaksi',
            () => go(const ReportsScreen())),
      if (auth.can(Perm.expensesRead))
        _tile(context, Icons.receipt_outlined, 'Biaya operasional', 'Catat pengeluaran',
            () => go(const ExpensesScreen())),
      // Semua hal pembayaran (metode, gateway, laci, nota, DP, self-order,
      // pembatalan) disatukan di satu hub — owner only.
      if (owner)
        _tile(context, Icons.credit_card_outlined, 'Pembayaran & kebijakan',
            'Metode, gateway, DP, self-order, nota',
            () => go(const PaymentSettingsHubScreen())),
    ];

    return SafeArea(
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, kFloatingNavReserve),
        children: [
          // Tanpa judul "Lainnya" — kartu Langganan langsung di paling atas.
          // Hero Langganan (billing) hanya untuk owner — staff tak punya akses.
          if (owner) ...[
            const LanggananHero(),
            const SizedBox(height: 18),
          ],

          if (kelola.isNotEmpty) ...[
            const _SectionLabel('KELOLA'),
            ...kelola,
            const SizedBox(height: 18),
          ],

          if (jualan.isNotEmpty) ...[
            const _SectionLabel('JUALAN & LAYANAN'),
            ...jualan,
            const SizedBox(height: 18),
          ],

          if (keuangan.isNotEmpty) ...[
            const _SectionLabel('KEUANGAN'),
            ...keuangan,
            const SizedBox(height: 18),
          ],

          // Staff: hanya akun sendiri (ganti password). Area owner disembunyikan.
          if (!owner) ...[
            const _SectionLabel('AKUN'),
            _tile(context, Icons.person_outline, 'Akun saya', 'Profil & ganti password',
                () => go(const StaffAccountScreen())),
            const SizedBox(height: 18),
          ],

          // TAMPILAN & HALAMAN + SISTEM & AKUN — area owner-only (backend OwnerOnly).
          // Staff tak melihat sama sekali (kalau ditekan pun pasti 403).
          if (owner) ...[
            const _SectionLabel('TAMPILAN & HALAMAN'),
            _tile(context, Icons.storefront_outlined, 'Profil bisnis',
                'Identitas, jam, branding, tema, landing',
                () => go(const BusinessProfileHubScreen())),
            const SizedBox(height: 18),

            // SISTEM & AKUN — gantikan hub "Pengaturan lanjutan" (diratakan).
            // Item set-once & jarang disentuh, jadi diletakkan paling bawah.
            const _SectionLabel('SISTEM & AKUN'),
            _tile(context, Icons.group_outlined, 'Staff & akses', 'Anggota tim & peran',
                () => go(const StaffAccessScreen())),
            _tile(context, Icons.dashboard_customize_outlined, 'Mode Aplikasi',
                'Booking, kasir, atau keduanya', () => go(const AppModeSettingsScreen())),
            _tile(context, Icons.person_outline, 'Akun owner',
                'Password, email, linked accounts', () => go(const OwnerAccountSettingsScreen())),
            _tile(context, Icons.notifications_active_outlined, 'Umpan balik & suara',
                'Getar (haptic) & suara efek', () => go(const FeedbackSettingsScreen())),
            _tile(context, Icons.history, 'Log aktivitas',
                'Siapa mengubah apa & kapan', () => go(const ActivityLogScreen())),
            const SizedBox(height: 18),
          ],
          _tile(context, Icons.help_outline, 'Bantuan & Dukungan',
              'FAQ, kontak, beri rating', () => go(const HelpSupportScreen())),
          const SizedBox(height: 18),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(foregroundColor: BK.ink, backgroundColor: BK.card, side: const BorderSide(color: BK.line), padding: const EdgeInsets.symmetric(vertical: 14), minimumSize: const Size.fromHeight(0)),
            onPressed: () => context.read<AuthController>().switchWorkspace(),
            icon: const Icon(Icons.swap_horiz, size: 18),
            label: const Text('Ganti workspace', style: TextStyle(fontWeight: FontWeight.w700)),
          ),
          const SizedBox(height: 9),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.critSoft, foregroundColor: BK.crit, padding: const EdgeInsets.symmetric(vertical: 14)),
              onPressed: () => context.read<AuthController>().logout(),
              child: const Text('Keluar', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
          ),
          const SizedBox(height: 16),
          Center(
            child: Text('Bookinaja · ${AppVersionInfo.display}', style: BKText.hintN),
          ),
        ],
      ),
    );
  }

  Widget _tile(BuildContext context, IconData icon, String title, String sub, VoidCallback onTap) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: onTap,
        child: BKCard(
          child: Row(children: [
            Container(width: 40, height: 40, decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)), child: Icon(icon, color: BK.accent, size: 20)),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
              Text(sub, style: BKText.hintN),
            ])),
            const Icon(Icons.chevron_right, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}

class _SectionLabel extends StatelessWidget {
  final String text;
  const _SectionLabel(this.text);
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 9),
        child: Text(text,
            style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
      );
}
