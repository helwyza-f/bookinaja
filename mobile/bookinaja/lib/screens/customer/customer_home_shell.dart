import 'package:flutter/material.dart';
import '../../ui/push_service.dart';
import '../../state/customer_shell_tab.dart';
import 'customer_profile_screen.dart';
import 'discover_screen.dart';
import 'my_bookings_screen.dart';

/// Shell utama sisi pelanggan: Discover · Booking Saya · Profil.
class CustomerHomeShell extends StatefulWidget {
  const CustomerHomeShell({super.key});
  @override
  State<CustomerHomeShell> createState() => _CustomerHomeShellState();
}

class _CustomerHomeShellState extends State<CustomerHomeShell> {
  @override
  void initState() {
    super.initState();
    CustomerShellTab.index.addListener(_onTabChanged);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      PushService.instance.syncToken(); // daftarkan token FCM customer
    });
  }

  void _onTabChanged() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    CustomerShellTab.index.removeListener(_onTabChanged);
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
    return Scaffold(
      body: IndexedStack(index: i, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: i,
        onDestinationSelected: CustomerShellTab.go,
        destinations: const [
          NavigationDestination(icon: Icon(Icons.explore_outlined), selectedIcon: Icon(Icons.explore), label: 'Discover'),
          NavigationDestination(icon: Icon(Icons.event_note_outlined), selectedIcon: Icon(Icons.event_note), label: 'Booking'),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Profil'),
        ],
      ),
    );
  }
}
