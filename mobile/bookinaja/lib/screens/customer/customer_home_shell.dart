import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../ui/push_service.dart';
import '../../ui/responsive.dart';
import '../../realtime/realtime_channels.dart';
import '../../realtime/realtime_client.dart';
import '../../state/customer_shell_tab.dart';
import '../../state/my_bookings_controller.dart';
import '../../state/notifications_controller.dart';
import '../../state/auth_controller.dart';
import '../../widgets/floating_nav_host.dart';
import '../../theme.dart';
import '../../widgets/customer_floating_nav.dart';
import 'customer_profile_screen.dart';
import 'discover_screen.dart';
import 'my_bookings_screen.dart';
import 'customer_favorites_screen.dart';
import 'table_scan_screen.dart';
import 'customer_auth_screen.dart';
import '../login_screen.dart';
import '../../ui/mascot.dart';

/// Shell utama sisi pelanggan: Jelajah · Aktivitas · Profil.
/// Notifikasi diakses lewat lonceng di header Jelajah (bukan badge tab Profil).
class CustomerHomeShell extends StatefulWidget {
  /// [guest] = belum login (cold-open langsung ke browse). Tab Jelajah tetap
  /// jalan; Aktivitas & Profil menampilkan ajakan masuk (+ pintu login tenant
  /// di Profil). Tak ada fetch/realtime/push authed saat guest.
  const CustomerHomeShell({super.key, this.guest = false});
  final bool guest;
  @override
  State<CustomerHomeShell> createState() => _CustomerHomeShellState();
}

class _CustomerHomeShellState extends State<CustomerHomeShell> with WidgetsBindingObserver {
  static const _rtSource = 'customer-shell';
  final FloatingNavController _navCtrl = FloatingNavController();

  @override
  void initState() {
    super.initState();
    _navCtrl.addListener(_onTabChanged); // reserve dinamis saat dock/collapse
    CustomerShellTab.index.addListener(_onTabChanged);
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (widget.guest) return; // guest: tak ada token/badge authed
      PushService.instance.syncToken(); // daftarkan token FCM customer
      context.read<NotificationsController>().refresh(); // badge awal
    });
  }

  void _onTabChanged() {
    if (mounted) setState(() {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted && !widget.guest) {
      context.read<NotificationsController>().refresh();
    }
  }

  @override
  void dispose() {
    RealtimeClient.instance.clearChannels(source: _rtSource);
    CustomerShellTab.index.removeListener(_onTabChanged);
    _navCtrl.removeListener(_onTabChanged);
    _navCtrl.dispose();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final customerId = context.watch<AuthController>().customer?.id ?? '';
    if (customerId.isNotEmpty) {
      RealtimeClient.instance.setChannels(
        [customerBookingsChannel(customerId), customerOrdersChannel(customerId)],
        source: _rtSource,
      );
    } else {
      RealtimeClient.instance.clearChannels(source: _rtSource);
    }

    final pages = widget.guest
        ? const [
            DiscoverScreen(isGuest: true),
            _GuestGate(
              title: 'Masuk untuk lihat aktivitas',
              hint: 'Booking & pesananmu tersimpan di akun. Masuk untuk melihat status & bayar.',
            ),
            _GuestGate(
              title: 'Masuk untuk simpan favorit',
              hint: 'Favoritkan tempat kesukaanmu agar gampang ditemukan lagi. Masuk untuk mulai menyimpan.',
            ),
            _GuestProfile(),
          ]
        : const [
            DiscoverScreen(),
            MyBookingsScreen(),
            CustomerFavoritesScreen(),
            CustomerProfileScreen(),
          ];
    final i = CustomerShellTab.index.value;
    final tablet = context.isTablet;

    // Badge tab Aktivitas = jumlah aktivitas yang perlu tindakan (perlu bayar /
    // bukti direview / pesanan siap). Guest tak punya aktivitas.
    final needAction = widget.guest
        ? 0
        : (context.watch<MyBookingsController>().active.data ?? const []).where((e) => e.needsAction).length;

    const activeIcons = [Icons.explore, Icons.receipt_long, Icons.favorite, Icons.person];

    Widget buildNav(BuildContext ctx, {required Axis axis}) {
      Widget nav = CustomerFloatingNav(
        currentIndex: i,
        onSelect: CustomerShellTab.go,
        onScan: () => Navigator.of(ctx).push(
          MaterialPageRoute(builder: (_) => const TableScanScreen()),
        ),
        axis: axis,
        destinations: [
          (icon: Icons.explore_outlined, activeIcon: Icons.explore, label: 'Jelajah', badge: 0),
          (icon: Icons.receipt_long_outlined, activeIcon: Icons.receipt_long, label: 'Aktivitas', badge: needAction),
          (icon: Icons.favorite_border, activeIcon: Icons.favorite, label: 'Favorit', badge: 0),
          (icon: Icons.person_outline, activeIcon: Icons.person, label: 'Profil', badge: 0),
        ],
      );
      if (tablet && axis == Axis.horizontal) {
        nav = ConstrainedBox(constraints: const BoxConstraints(maxWidth: kPillMaxWidth), child: nav);
      }
      return nav;
    }

    final keyboardOpen = MediaQuery.of(context).viewInsets.bottom > 0;
    return Scaffold(
      backgroundColor: BK.bg,
      // Pill mengambang di atas konten (konten menyisakan reserve dinamis di
      // bawah) — pola sama dengan shell admin.
      body: FloatingNavScope(
        controller: _navCtrl,
        child: Stack(
          children: [
            Positioned.fill(child: IndexedStack(index: i, children: pages)),
            Positioned.fill(
              child: FloatingNavHost(
                storageKey: 'customer',
                collapsedIcon: activeIcons[i.clamp(0, activeIcons.length - 1)],
                keyboardOpen: keyboardOpen,
                controller: _navCtrl,
                pillBuilder: buildNav,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Pola empty-state guest yang dipakai bersama tab Aktivitas & Profil supaya
/// KONSISTEN: mascot dalam lingkaran lembut + judul + subtitle + CTA "Masuk /
/// Daftar", lalu satu aksi sekunder ([secondary]) khusus per tab. Konten
/// dipusatkan & dibatasi lebarnya (maxWidth) agar tak melar di tablet.
class _GuestPrompt extends StatelessWidget {
  const _GuestPrompt({required this.title, required this.hint, required this.secondary});
  final String title;
  final String hint;
  final Widget secondary;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Center(
        child: SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(24, 24, 24, FloatingNavScope.reserveOf(context)),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 108,
                    height: 108,
                    decoration: BoxDecoration(
                      color: BK.accent.withValues(alpha: .08),
                      shape: BoxShape.circle,
                    ),
                    child: const Center(
                      child: Mascot(pose: MascotPose.happy, size: 72, tint: BK.accent),
                    ),
                  ),
                ),
                const SizedBox(height: 20),
                Text(title,
                    textAlign: TextAlign.center,
                    style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
                const SizedBox(height: 6),
                Text(hint,
                    textAlign: TextAlign.center,
                    style: BKText.bodyN.copyWith(color: BK.ink3, height: 1.45)),
                const SizedBox(height: 22),
                SizedBox(
                  height: 52,
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(BK.r14),
                      ),
                    ),
                    onPressed: () => Navigator.of(context).push(
                        MaterialPageRoute(builder: (_) => const CustomerAuthScreen())),
                    child: const Text('Masuk / Daftar',
                        style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                  ),
                ),
                const SizedBox(height: 12),
                secondary,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Tab guest (Aktivitas): pola sama + jalan pintas kembali ke Jelajah.
class _GuestGate extends StatelessWidget {
  const _GuestGate({required this.title, required this.hint});
  final String title;
  final String hint;

  @override
  Widget build(BuildContext context) {
    return _GuestPrompt(
      title: title,
      hint: hint,
      secondary: TextButton(
        onPressed: () => CustomerShellTab.go(CustomerShellTab.discover),
        child: Text('Jelajah tempat',
            style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
      ),
    );
  }
}

/// Tab guest (Profil): ajakan masuk customer + PINTU LOGIN TENANT/BISNIS.
class _GuestProfile extends StatelessWidget {
  const _GuestProfile();

  @override
  Widget build(BuildContext context) {
    // Pola sama dengan tab Aktivitas (_GuestPrompt), aksi sekunder = PINTU LOGIN
    // TENANT/BISNIS. Di sinilah owner/staff masuk (bukan lagi di tembok Landing).
    return _GuestPrompt(
      title: 'Masuk untuk pengalaman penuh',
      hint: 'Simpan pesanan & riwayat, favoritkan tempat, dan bayar lebih cepat.',
      secondary: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () => Navigator.of(context).push(
            MaterialPageRoute(builder: (_) => const LoginScreen())),
        child: BKCard(
          child: Row(children: [
            Container(
              width: 40, height: 40,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
              child: const Icon(Icons.store_mall_directory_outlined, color: BK.accent, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Punya bisnis?', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                Text('Masuk sebagai tenant / staff', style: BKText.hintN),
              ]),
            ),
            const Icon(Icons.chevron_right, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}
