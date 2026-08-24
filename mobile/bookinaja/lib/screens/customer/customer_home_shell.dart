import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../ui/push_service.dart';
import '../../state/customer_shell_tab.dart';
import '../../state/notifications_controller.dart';
import 'customer_profile_screen.dart';
import 'discover_screen.dart';
import 'my_bookings_screen.dart';

/// Shell utama sisi pelanggan: Discover · Booking Saya · Profil.
class CustomerHomeShell extends StatefulWidget {
  const CustomerHomeShell({super.key});
  @override
  State<CustomerHomeShell> createState() => _CustomerHomeShellState();
}

class _CustomerHomeShellState extends State<CustomerHomeShell> with WidgetsBindingObserver {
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
    CustomerShellTab.index.removeListener(_onTabChanged);
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    const pages = [
      DiscoverScreen(),
      MyBookingsScreen(),
      CustomerProfileScreen(),
    ];
    final i = CustomerShellTab.index.value;
    final unread = context.watch<NotificationsController>().unread;
    return Scaffold(
      body: IndexedStack(index: i, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: i,
        onDestinationSelected: CustomerShellTab.go,
        destinations: [
          const NavigationDestination(icon: Icon(Icons.explore_outlined), selectedIcon: Icon(Icons.explore), label: 'Discover'),
          const NavigationDestination(icon: Icon(Icons.event_note_outlined), selectedIcon: Icon(Icons.event_note), label: 'Booking'),
          NavigationDestination(
            icon: Badge(
              isLabelVisible: unread > 0,
              label: Text(unread > 9 ? '9+' : '$unread'),
              child: const Icon(Icons.person_outline),
            ),
            selectedIcon: Badge(
              isLabelVisible: unread > 0,
              label: Text(unread > 9 ? '9+' : '$unread'),
              child: const Icon(Icons.person),
            ),
            label: 'Profil',
          ),
        ],
      ),
    );
  }
}
