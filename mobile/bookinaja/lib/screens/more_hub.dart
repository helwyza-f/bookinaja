import '../widgets/floating_nav_host.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../theme.dart';
import '../ui/app_version_info.dart';
import '../models/permissions.dart';
import '../state/auth_controller.dart';
import '../widgets/pro_badge.dart';
import '../state/inventory_controller.dart';
import '../widgets/master_detail.dart';
import '../widgets/langganan_hero.dart';
import 'customers.dart';
import 'business_profile_hub.dart';
import 'payment_settings_hub.dart';
import 'fnb_menu_screen.dart';
import 'inventory_screen.dart';
import 'inventory_settings_screen.dart';
import 'tables_admin_screen.dart';
import 'dinein_publish_screen.dart';
import 'expenses_screen.dart';
import 'advanced_analytics_screen.dart';
import 'reports_screen.dart';
import 'resources_screen.dart';
import 'staff_access_screen.dart';
import 'staff_account_screen.dart';
import 'pricing_rules_screen.dart';
import 'crm_segments_screen.dart';
import 'membership_settings_screen.dart';
import 'promo_settings_screen.dart';
import 'advanced_settings_screen.dart';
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
        _tile(
          context,
          Icons.people_outline,
          'Customer',
          'Profil & histori pelanggan',
          () => go(const CustomersScreen()),
        ),
      if (auth.bookingEnabled && auth.can(Perm.resourcesRead))
        _tile(
          context,
          Icons.storefront_outlined,
          'Resource',
          'Unit yang dibooking',
          () => go(const ResourcesScreen()),
        ),
      // Menu F&B: terjangkau bila kasir standalone ATAU F&B boleh dijual di sesi
      // (booking_pos + posOnSession) — kalau tidak, owner tak bisa mengelola item
      // yang justru boleh ditambahkan ke sesi lewat tombol "Tambah F&B".
      if ((auth.kasirEnabled || auth.sessionFnbEnabled) &&
          auth.can(Perm.fnbRead))
        _tile(
          context,
          Icons.ramen_dining_outlined,
          'Menu',
          'Kelola item & stok',
          () => go(const FnbMenuScreen()),
        ),
      // Jangan sembunyikan jalan masuk saat modul belum aktif: owner/staff
      // berizin setelan harus bisa menemukan toggle untuk menyalakannya.
      if (auth.can(Perm.inventoryRead) &&
          (context.watch<InventoryController>().enabled ||
              auth.can(Perm.settingsContent)))
        _tile(
          context,
          Icons.inventory_2_outlined,
          'Stok & Inventory',
          context.watch<InventoryController>().enabled
              ? 'Lacak stok, terima barang & opname'
              : 'Aktifkan pelacakan stok dan bahan baku',
          () => go(
            context.read<InventoryController>().enabled
                ? const InventoryScreen()
                : const InventorySettingsScreen(),
          ),
          proFeatures: const ['inventory'],
        ),
    ];

    // JUALAN & LAYANAN — cara terima order (operasional) + tuas pertumbuhan.
    final jualan = <Widget>[
      if (auth.kasirEnabled && auth.can(Perm.fnbRead))
        _tile(
          context,
          Icons.qr_code_2_outlined,
          'Meja / Pesan di Meja',
          'QR self-order dine-in',
          () => go(const TablesAdminScreen()),
        ),
      if (auth.can(Perm.settingsContent) && auth.kasirEnabled)
        _tile(
          context,
          Icons.room_service_outlined,
          'Terima pesanan customer',
          'Tayang & self-order vs pure kasir',
          () => go(const DineInPublishScreen()),
        ),
      // Promo di sini karena di-edit rutin & berdampak langsung ke pendapatan.
      if (auth.can(Perm.promosRead))
        _tile(
          context,
          Icons.local_offer_outlined,
          'Promo & voucher',
          'Diskon & kode promo',
          () => go(const PromoSettingsScreen()),
        ),
      // Kartu stempel / membership (Loyalty Fase 2, Pro+).
      if (auth.can(Perm.customersRead))
        _tile(
          context,
          Icons.card_giftcard_outlined,
          'Kartu Stempel',
          'Beli sekian, gratis satu — reward member',
          () => go(const MembershipSettingsScreen()),
          proFeatures: const ['membership_enabled'],
        ),
      // CRM Retensi — segmentasi pelanggan (Loyalty Fase 3, Pro+).
      if (auth.can(Perm.customersRead))
        _tile(
          context,
          Icons.groups_2_outlined,
          'CRM Retensi',
          'Segmen pelanggan: win-back, VIP, ulang tahun',
          () => go(const CrmSegmentsScreen()),
          proFeatures: const ['advanced_analytics'],
        ),
      if (auth.bookingEnabled && auth.can(Perm.settingsContent))
        _tile(
          context,
          Icons.schedule_outlined,
          'Aturan harga',
          'Happy hour / peak per jam & hari',
          () => go(const PricingRulesScreen()),
          proFeatures: const ['pricing_rules_flexible'],
        ),
      // "Kasir / Direct sale" (buat order) TIDAK ditaruh di sini — sudah jadi
      // tombol tengah shell di semua mode kasir, jadi tak perlu diulang.
    ];

    // KEUANGAN — laporan, biaya, dan hub pembayaran terkonsolidasi.
    final keuangan = <Widget>[
      if (auth.canAny(const [Perm.reportsRead, Perm.analyticsRead]))
        _tile(
          context,
          Icons.bar_chart,
          'Laporan',
          'Pendapatan & transaksi',
          () => go(const ReportsScreen()),
        ),
      if (auth.canAny(const [Perm.reportsRead, Perm.analyticsRead]))
        _tile(
          context,
          Icons.insights_outlined,
          'Analitik lanjutan',
          'Jam & hari sibuk, retensi pelanggan',
          () => go(const AdvancedAnalyticsScreen()),
          proFeatures: const ['advanced_analytics'],
        ),
      if (auth.can(Perm.expensesRead))
        _tile(
          context,
          Icons.receipt_outlined,
          'Biaya operasional',
          'Catat pengeluaran',
          () => go(const ExpensesScreen()),
        ),
      // Semua hal pembayaran (metode, gateway, laci, nota, DP, self-order,
      // pembatalan) disatukan di satu hub — owner atau staff ber-izin setelan.
      if (auth.canAny(const [Perm.settingsPayments, Perm.settingsReceipts]))
        _tile(
          context,
          Icons.credit_card_outlined,
          'Pembayaran & kebijakan',
          'Metode, gateway, DP, self-order, nota',
          () => go(const PaymentSettingsHubScreen()),
        ),
    ];

    // TAMPILAN & HALAMAN — profil bisnis & konten landing (settings.content).
    final tampilan = <Widget>[
      if (auth.can(Perm.settingsContent))
        _tile(
          context,
          Icons.storefront_outlined,
          'Profil bisnis',
          'Identitas, jam, branding, tema, landing',
          () => go(const BusinessProfileHubScreen()),
        ),
    ];

    // SISTEM & AKUN — hanya yang sering dipakai (kelola tim). Setelan lanjutan
    // (mode aplikasi, akun owner, umpan balik, log) diciutkan ke sub-halaman
    // "Pengaturan lanjutan" agar hub utama tetap ringkas.
    final hasAdvanced = owner || auth.can(Perm.staffManage);
    final sistem = <Widget>[
      if (auth.can(Perm.staffManage))
        _tile(
          context,
          Icons.group_outlined,
          'Staff & akses',
          'Anggota tim & peran',
          () => go(const StaffAccessScreen()),
          proFeatures: const ['staff_accounts', 'role_permissions'],
        ),
      if (hasAdvanced)
        _tile(
          context,
          Icons.tune,
          'Pengaturan lanjutan',
          'Mode aplikasi, akun owner, umpan balik, log',
          () => go(const AdvancedSettingsScreen()),
        ),
    ];

    return SafeArea(
      child: ListView(
        padding: EdgeInsets.fromLTRB(
          16,
          12,
          16,
          FloatingNavScope.reserveOf(context),
        ),
        children: [
          // Tanpa judul "Lainnya" — kartu Langganan langsung di paling atas.
          // Hero Langganan (billing) hanya untuk owner — staff tak punya akses.
          if (owner) ...[const LanggananHero(), const SizedBox(height: 18)],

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

          // Staff: akun sendiri (ganti password). Owner kelola akunnya di "Akun owner".
          if (!owner) ...[
            const _SectionLabel('AKUN'),
            _tile(
              context,
              Icons.person_outline,
              'Akun saya',
              'Profil & ganti password',
              () => go(const StaffAccountScreen()),
            ),
            const SizedBox(height: 18),
          ],

          // TAMPILAN & HALAMAN — muncul untuk owner atau staff ber-settings.content.
          if (tampilan.isNotEmpty) ...[
            const _SectionLabel('TAMPILAN & HALAMAN'),
            ...tampilan,
            const SizedBox(height: 18),
          ],

          // SISTEM & AKUN — item didelegasikan (kelola tim, log) + owner-only.
          if (sistem.isNotEmpty) ...[
            const _SectionLabel('SISTEM & AKUN'),
            ...sistem,
            const SizedBox(height: 18),
          ],
          _tile(
            context,
            Icons.help_outline,
            'Bantuan & Dukungan',
            'FAQ, kontak, beri rating',
            () => go(const HelpSupportScreen()),
          ),
          const SizedBox(height: 18),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: BK.ink,
              backgroundColor: BK.card,
              side: const BorderSide(color: BK.line),
              padding: const EdgeInsets.symmetric(vertical: 14),
              minimumSize: const Size.fromHeight(0),
            ),
            onPressed: () => context.read<AuthController>().switchWorkspace(),
            icon: const Icon(Icons.swap_horiz, size: 18),
            label: const Text(
              'Ganti workspace',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
          const SizedBox(height: 9),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: BK.critSoft,
                foregroundColor: BK.crit,
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
              onPressed: () => context.read<AuthController>().logout(),
              child: const Text(
                'Keluar',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          ),
          const SizedBox(height: 16),
          Center(
            child: Text(
              'Bookinaja · ${AppVersionInfo.display}',
              style: BKText.hintN,
            ),
          ),
        ],
      ),
    );
  }

  Widget _tile(
    BuildContext context,
    IconData icon,
    String title,
    String sub,
    VoidCallback onTap, {
    // Fitur berbayar: bila tenant belum punya salah satu key ini, tampilkan
    // badge PRO (pre-gate). Navigasi tetap jalan → layar tujuan menampilkan
    // paywall inline (server 403 tetap pengaman utama).
    List<String> proFeatures = const [],
  }) {
    final locked = featureLocked(context, proFeatures);
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: onTap,
        child: BKCard(
          child: Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Icon(icon, color: BK.accent, size: 20),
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
                            style: BKText.bodyLg.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        if (locked) ...[
                          const SizedBox(width: 8),
                          const ProBadge(),
                        ],
                      ],
                    ),
                    Text(sub, style: BKText.hintN),
                  ],
                ),
              ),
              Icon(locked ? Icons.lock_outline : Icons.chevron_right,
                  color: BK.ink3, size: locked ? 18 : 24),
            ],
          ),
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
    child: Text(
      text,
      style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1),
    ),
  );
}
