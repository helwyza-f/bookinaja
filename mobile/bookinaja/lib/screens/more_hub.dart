import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../theme.dart';
import '../models/permissions.dart';
import '../state/auth_controller.dart';
import '../ui/responsive.dart';
import '../widgets/master_detail.dart';
import '../widgets/langganan_hero.dart';
import 'customers.dart';
import 'settings_hub.dart';
import 'business_profile_hub.dart';
import 'fnb_menu_screen.dart';
import 'tables_admin_screen.dart';
import 'dinein_publish_screen.dart';
import 'expenses_screen.dart';
import 'reports_screen.dart';
import 'resources_screen.dart';
import 'payment_methods_settings.dart';
import 'receipt_settings_screen.dart';
import 'staff_access_screen.dart';
import 'staff_account_screen.dart';
import 'promo_settings_screen.dart';

class MoreHubScreen extends StatelessWidget {
  const MoreHubScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final ws = auth.workspace;
    final owner = auth.isOwner;

    // Buka layar: fullscreen (HP) / di area konten (tablet) lewat DetailScope.
    void go(Widget page) => DetailScope.open(context, page);

    // KELOLA — data harian, gated per mode + izin peran.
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
      if (auth.kasirEnabled && auth.can(Perm.fnbRead))
        _tile(context, Icons.qr_code_2_outlined, 'Meja / Pesan di Meja', 'QR self-order dine-in',
            () => go(const TablesAdminScreen())),
      if (owner && auth.kasirEnabled)
        _tile(context, Icons.room_service_outlined, 'Terima pesanan customer',
            'Tayang & self-order vs pure kasir', () => go(const DineInPublishScreen())),
      // "Kasir / Direct sale" (buat order) TIDAK ditaruh di sini — sudah jadi
      // tombol tengah shell di semua mode kasir, jadi tak perlu diulang.
    ];

    // KEUANGAN — laporan & biaya, gated per izin.
    final keuangan = <Widget>[
      if (auth.canAny(const [Perm.reportsRead, Perm.analyticsRead]))
        _tile(context, Icons.bar_chart, 'Laporan', 'Pendapatan & transaksi',
            () => go(const ReportsScreen())),
      if (auth.can(Perm.expensesRead))
        _tile(context, Icons.payments_outlined, 'Biaya operasional', 'Catat pengeluaran',
            () => go(const ExpensesScreen())),
    ];

    // PEMASARAN — tuas pertumbuhan (owner). Promo dinaikkan ke sini karena
    // di-edit rutin & berdampak ke pendapatan (dulu terkubur di Pengaturan
    // lanjutan > BOOKING).
    final pemasaran = <Widget>[
      if (owner && auth.bookingEnabled)
        _tile(context, Icons.local_offer_outlined, 'Promo & voucher', 'Diskon & kode promo',
            () => go(const PromoSettingsScreen())),
    ];

    return SafeArea(
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, kFloatingNavReserve),
        children: [
          const Text('Lainnya', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: BK.ink)),
          const SizedBox(height: 4),
          Text('${auth.account?.name ?? ''} · ${ws?.name ?? ''} (${ws?.role ?? ''})', style: const TextStyle(fontSize: 12.5, color: BK.ink3)),
          const SizedBox(height: 16),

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

          if (keuangan.isNotEmpty) ...[
            const _SectionLabel('KEUANGAN'),
            ...keuangan,
            const SizedBox(height: 18),
          ],

          if (pemasaran.isNotEmpty) ...[
            const _SectionLabel('PEMASARAN'),
            ...pemasaran,
            const SizedBox(height: 18),
          ],

          // Staff: hanya akun sendiri (ganti password). Area owner disembunyikan.
          if (!owner) ...[
            const _SectionLabel('AKUN'),
            _tile(context, Icons.person_outline, 'Akun saya', 'Profil & ganti password',
                () => go(const StaffAccountScreen())),
            const SizedBox(height: 18),
          ],

          // BISNIS + AKUN & PENGATURAN — area owner-only (backend OwnerOnly).
          // Staff tak melihat sama sekali (kalau ditekan pun pasti 403).
          // Item operasional/etalase (profil, metode bayar, nota) ditaruh di
          // level atas; config sekali-atur & akun turun ke Pengaturan lanjutan.
          if (owner) ...[
            const _SectionLabel('BISNIS'),
            _tile(context, Icons.storefront_outlined, 'Profil bisnis', 'Nama, kontak, tampilan',
                () => go(const BusinessProfileHubScreen())),
            _tile(context, Icons.account_balance_wallet_outlined, 'Metode pembayaran',
                'Transfer, e-wallet, QRIS, tunai', () => go(const PaymentMethodsSettingsScreen())),
            _tile(context, Icons.receipt_long_outlined, 'Nota / struk', 'Branding, template & printer',
                () => go(const ReceiptSettingsScreen())),
            const SizedBox(height: 18),
            const _SectionLabel('AKUN & PENGATURAN'),
            _tile(context, Icons.group_outlined, 'Staff & akses', 'Anggota tim & peran',
                () => go(const StaffAccessScreen())),
            _tile(context, Icons.tune, 'Pengaturan lanjutan', 'Mode, akun, gateway, cash drawer, kebijakan',
                () => go(const SettingsHubScreen())),
            const SizedBox(height: 18),
          ],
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
            Container(width: 40, height: 40, decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(11)), child: Icon(icon, color: BK.accent, size: 20)),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: BK.ink)),
              Text(sub, style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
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
            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1, color: BK.ink3)),
      );
}
