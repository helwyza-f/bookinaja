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
import '../../theme.dart';
import '../../widgets/customer_floating_nav.dart';
import 'customer_profile_screen.dart';
import 'discover_screen.dart';
import 'my_bookings_screen.dart';

/// Shell utama sisi pelanggan: Jelajah · Aktivitas · Profil.
/// Notifikasi diakses lewat lonceng di header Jelajah (bukan badge tab Profil).
class CustomerHomeShell extends StatefulWidget {
  const CustomerHomeShell({super.key});
  @override
  State<CustomerHomeShell> createState() => _CustomerHomeShellState();
}

class _CustomerHomeShellState extends State<CustomerHomeShell> with WidgetsBindingObserver {
  static const _rtSource = 'customer-shell';

  @override
  void initState() {
    super.initState();
    CustomerShellTab.index.addListener(_onTabChanged);
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      PushService.instance.syncToken(); // daftarkan token FCM customer
      context.read<NotificationsController>().refresh(); // badge awal
    });
  }

  void _onTabChanged() {
    if (mounted) setState(() {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      context.read<NotificationsController>().refresh();
    }
  }

  @override
  void dispose() {
    RealtimeClient.instance.clearChannels(source: _rtSource);
    CustomerShellTab.index.removeListener(_onTabChanged);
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

    const pages = [
      DiscoverScreen(),
      MyBookingsScreen(),
      CustomerProfileScreen(),
    ];
    final i = CustomerShellTab.index.value;
    final tablet = context.isTablet;

    // Badge tab Aktivitas = jumlah aktivitas yang perlu tindakan (perlu bayar /
    // bukti direview / pesanan siap). Menggantikan banner di Jelajah.
    final needAction =
        (context.watch<MyBookingsController>().active.data ?? const []).where((e) => e.needsAction).length;

    Widget nav = CustomerFloatingNav(
      currentIndex: i,
      onSelect: CustomerShellTab.go,
      destinations: [
        (icon: Icons.explore_outlined, activeIcon: Icons.explore, label: 'Jelajah', badge: 0),
        (icon: Icons.receipt_long_outlined, activeIcon: Icons.receipt_long, label: 'Aktivitas', badge: needAction),
        (icon: Icons.person_outline, activeIcon: Icons.person, label: 'Profil', badge: 0),
      ],
    );
    if (tablet) {
      nav = ConstrainedBox(constraints: const BoxConstraints(maxWidth: kPillMaxWidth), child: nav);
    }

    return Scaffold(
      backgroundColor: BK.bg,
      // Pill mengambang di atas konten (konten menyisakan kFloatingNavReserve
      // di bawah) — pola sama dengan shell admin.
      body: Stack(
        children: [
          Positioned.fill(child: IndexedStack(index: i, children: pages)),
          Align(alignment: Alignment.bottomCenter, child: nav),
        ],
      ),
    );
  }
}
