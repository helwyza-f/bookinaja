import 'staff_reminders_screen.dart';
import 'signup_screen.dart';
import '../ui/nav_key.dart';
import 'booking_questions_screen.dart';
import '../widgets/floating_nav_host.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../theme.dart';
import '../ui/app_version_info.dart';
import '../models/permissions.dart';
import '../utils/catalog_labels.dart';
import '../state/auth_controller.dart';
import '../widgets/pro_badge.dart';
import '../state/inventory_controller.dart';
import '../widgets/master_detail.dart';
import '../widgets/langganan_hero.dart';
import 'customers.dart';
import 'business_profile_hub.dart';
import 'payment_settings_hub.dart';
import 'bookinaja_pay_screen.dart';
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
import 'bogo_promos_screen.dart';
import 'crm_segments_screen.dart';
import 'loyalty_settings_screen.dart';
import 'promo_settings_screen.dart';
import 'advanced_settings_screen.dart';
import 'cash_drawer_settings_screen.dart';
import 'manager_pin_screen.dart';
import 'google_calendar_screen.dart';
import 'wa_sender_screen.dart';
import 'receipt_settings_screen.dart';
import 'help_support_screen.dart';
import 'referral_screen.dart';

// CRM Retensi disembunyikan sementara (belum matang). Nyalakan lagi = true.
const bool kCrmRetentionVisible = false;

class MoreHubScreen extends StatelessWidget {
  const MoreHubScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final owner = auth.isOwner;

    // Buka layar: fullscreen (HP) / di area konten (tablet) lewat DetailScope.
    void go(Widget page) => DetailScope.open(context, page);

    // KELOLA - data harian yang paling sering dibuka, gated per mode + izin.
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
      if (auth.can(Perm.settingsContent) && auth.bookingEnabled)
        _tile(
          context,
          Icons.checklist_rounded,
          'Pertanyaan booking',
          'Ditanyakan ke customer saat booking',
          () => go(const BookingQuestionsScreen()),
        ),
      if (auth.can(Perm.settingsContent) && auth.bookingEnabled)
        _tile(
          context,
          Icons.notifications_active_outlined,
          'Pengingat sesi',
          'Notifikasi ke staff sebelum sesi mulai',
          () => go(const StaffRemindersScreen()),
        ),
      // Menu F&B: terjangkau bila kasir standalone ATAU F&B boleh dijual di sesi
      // (booking_pos + posOnSession) - kalau tidak, owner tak bisa mengelola item
      // yang justru boleh ditambahkan ke sesi lewat tombol "Tambah F&B".
      if ((auth.kasirEnabled || auth.sessionFnbEnabled) &&
          auth.can(Perm.fnbRead))
        _tile(
          context,
          Icons.ramen_dining_outlined,
          catalogLabels(auth.businessCategory).title,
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

    // OPERASIONAL - cara terima order sehari-hari (self-order). "Terima pesanan"
    // selalu tampil untuk bisnis ber-kasir sbg pintu OPT-IN self-order (termasuk
    // non-default spt bengkel/retail). QR hanya muncul saat self-order aktif
    // (efektif). Label fitur netral utk non-F&B ("Pesan Mandiri").
    final selfOrder = auth.offersSelfOrder;
    final boardLabel = selfOrderBoardLabel(auth.businessCategory);
    final spotCap = selfOrderSpotCap(auth.businessCategory);
    final operasional = <Widget>[
      if (selfOrder && auth.kasirEnabled && auth.can(Perm.fnbRead))
        _tile(
          context,
          Icons.qr_code_2_outlined,
          '$spotCap / $boardLabel',
          'QR self-order',
          () => go(const TablesAdminScreen()),
        ),
      if (auth.can(Perm.settingsContent) && auth.kasirEnabled)
        _tile(
          context,
          Icons.room_service_outlined,
          'Halaman & pesanan online',
          selfOrder
              ? 'Halaman publik, menu, & terima pesanan'
              : 'Halaman publik & etalase katalog',
          () => go(const DineInPublishScreen()),
        ),
    ];

    // PERTUMBUHAN - tuas pendapatan: promo, loyalty, segmentasi, aturan harga.
    final pertumbuhan = <Widget>[
      // Ajak teman (referral v2) - urusan langganan, owner saja.
      if (owner && !auth.isDemo)
        _tile(
          context,
          Icons.card_giftcard_outlined,
          'Ajak teman',
          'Kalian berdua dapat 1 bulan gratis',
          () => go(const ReferralScreen()),
        ),
      // Promo di-edit rutin & berdampak langsung ke pendapatan.
      if (auth.can(Perm.promosRead))
        _tile(
          context,
          Icons.local_offer_outlined,
          'Promo & voucher',
          'Diskon & kode promo',
          () => go(const PromoSettingsScreen()),
        ),
      // Program Loyalti terpadu (greenfield, menggantikan Kartu Stempel; Pro+).
      if (auth.can(Perm.customersRead))
        _tile(
          context,
          Icons.workspace_premium_outlined,
          'Program Loyalti',
          'Kartu loyalti pelanggan, pilih tipe (stempel dst.)',
          () => go(const LoyaltySettingsScreen()),
          proFeatures: const ['membership_enabled'],
        ),
      // CRM Retensi - segmentasi pelanggan (Loyalty Fase 3, Pro+).
      if (kCrmRetentionVisible && auth.can(Perm.customersRead))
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
      if (auth.bookingEnabled && auth.can(Perm.settingsContent))
        _tile(
          context,
          Icons.card_giftcard_outlined,
          'Promo BOGO',
          'Beli 1 gratis 1 di jam sama',
          () => go(const BogoPromosScreen()),
          proFeatures: const ['pricing_rules_flexible'],
        ),
      // "Kasir / Direct sale" (buat order) TIDAK ditaruh di sini - sudah jadi
      // tombol tengah shell di semua mode kasir, jadi tak perlu diulang.
    ];

    // KEUANGAN - laporan, biaya, dan hub pembayaran terkonsolidasi.
    final keuangan = <Widget>[
      // Bookinaja Pay (QRIS otomatis): saldo, transaksi & pencairan - akses
      // cepat, bukan terkubur di Pengaturan → Metode pembayaran.
      if (auth.can(Perm.settingsPayments))
        _tile(
          context,
          Icons.account_balance_wallet_outlined,
          'Saldo QRIS otomatis',
          'Saldo, transaksi masuk & pencairan',
          () => go(const BookinajaPayScreen()),
        ),
      if (auth.canAny(const [Perm.reportsCashier, Perm.reportsBooking]))
        _tile(
          context,
          Icons.bar_chart,
          'Laporan',
          'Pendapatan & transaksi',
          () => go(const ReportsScreen()),
        ),
      // Analitik lanjutan di semua mode (paritas sidebar web): heatmap & kontribusi
      // menu ikut order kasir; keterisian unit otomatis tersembunyi tanpa booking.
      if (auth.can(Perm.analyticsRead))
        _tile(
          context,
          Icons.insights_outlined,
          'Analitik lanjutan',
          'Jam ramai, unit & menu laku, pelanggan yang hilang',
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
      // Hub pembayaran: metode, gateway, QRIS, DP & pembatalan. (Nota & cash
      // drawer dipindah ke PENGATURAN - itu setelan POS/perangkat.)
      if (auth.can(Perm.settingsPayments))
        _tile(
          context,
          Icons.credit_card_outlined,
          'Pembayaran & kebijakan',
          auth.bookingEnabled
              ? 'Metode, gateway, QRIS, DP & pembatalan'
              : 'Metode, gateway & QRIS',
          () => go(const PaymentSettingsHubScreen()),
        ),
    ];

    // PENGATURAN - setup bisnis & sistem, ditaruh paling bawah (jarang dibuka
    // dibanding operasional harian). Gabung profil bisnis + tim + lanjutan.
    final hasAdvanced = owner || auth.can(Perm.staffManage);
    final pengaturan = <Widget>[
      if (auth.can(Perm.settingsContent))
        _tile(
          context,
          Icons.storefront_outlined,
          'Profil bisnis',
          'Identitas, jam, branding, tema, landing',
          () => go(const BusinessProfileHubScreen()),
        ),
      // Nota/struk & Cash drawer = setelan POS/perangkat (dipindah dari hub
      // Pembayaran, karena bukan metode/kebijakan bayar).
      if (auth.can(Perm.settingsReceipts))
        _tile(
          context,
          Icons.receipt_long_outlined,
          'Nota / struk',
          'Branding, template & printer',
          // Gratis semua paket; hanya "sembunyikan wordmark" yang Pro (di dalam layar).
          () => go(const ReceiptSettingsScreen()),
        ),
      if (auth.can(Perm.posCashSettle))
        _tile(
          context,
          Icons.point_of_sale_outlined,
          'Cash drawer',
          'Laci kas & sesi shift (opsional)',
          () => go(const CashDrawerSettingsScreen()),
        ),
      // WA pengirim & Google Calendar isinya notifikasi/sinkron booking.
      if (auth.isOwner && auth.bookingEnabled)
        _tile(
          context,
          Icons.chat_outlined,
          'Nomor WhatsApp',
          'Kirim notifikasi booking dari nomor bisnismu',
          () => go(const WaSenderScreen()),
        ),
      if (auth.isOwner && auth.bookingEnabled)
        _tile(
          context,
          Icons.event_available_outlined,
          'Google Calendar',
          'Sinkron booking ke kalender',
          () => go(const GoogleCalendarScreen()),
        ),
      if (auth.can(Perm.posCashSettle))
        _tile(
          context,
          Icons.verified_user_outlined,
          'PIN Manajer',
          'Kunci hapus & batal transaksi dengan PIN',
          () => go(const ManagerPinScreen()),
        ),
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
          auth.isDemo
              ? 'Mode aplikasi, umpan balik, log'
              : 'Mode aplikasi, akun owner, umpan balik, log',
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
          // Tanpa judul "Lainnya" - kartu Langganan langsung di paling atas.
          // Hero Langganan (billing) hanya untuk owner - staff tak punya akses.
          if (owner) ...[const LanggananHero(), const SizedBox(height: 18)],

          if (kelola.isNotEmpty) ...[
            const _SectionLabel('KELOLA'),
            ...kelola,
            const SizedBox(height: 18),
          ],

          if (operasional.isNotEmpty) ...[
            const _SectionLabel('OPERASIONAL'),
            ...operasional,
            const SizedBox(height: 18),
          ],

          if (pertumbuhan.isNotEmpty) ...[
            const _SectionLabel('PERTUMBUHAN'),
            ...pertumbuhan,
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

          // PENGATURAN - setup bisnis + tim + lanjutan (paling bawah).
          if (pengaturan.isNotEmpty) ...[
            const _SectionLabel('PENGATURAN'),
            ...pengaturan,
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
          if (auth.isDemo)
            const _DemoSignupCard()
          else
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
              Icon(
                locked ? Icons.lock_outline : Icons.chevron_right,
                color: BK.ink3,
                size: locked ? 18 : 24,
              ),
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

/// Sesi "Coba demo": tak ada akun Bookinaja, jadi ganti workspace & menu akun
/// diganti ajakan daftar. Keluar dulu dari demo, lalu buka form daftar.
class _DemoSignupCard extends StatelessWidget {
  const _DemoSignupCard();

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Kamu sedang mencoba demo', style: BKText.titleSm),
          const SizedBox(height: 4),
          Text(
            'Daftar bisnis gratis untuk punya akun & data sendiri.',
            style: BKText.captionN.copyWith(color: BK.ink2),
          ),
          const SizedBox(height: 12),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: BK.accent,
              padding: const EdgeInsets.symmetric(vertical: 14),
            ),
            onPressed: () async {
              await context.read<AuthController>().logout();
              appNavigatorKey.currentState?.push(
                MaterialPageRoute(builder: (_) => const SignupScreen()),
              );
            },
            child: const Text(
              'Daftar bisnis gratis',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}
