import 'package:flutter/material.dart';
import '../../state/customer_shell_tab.dart';
import '../../theme.dart';
import 'customer_favorites_screen.dart';
import 'discover_screen.dart';

/// Tab "Tempat" = library bisnis customer: Langganan (pernah transaksi,
/// termasuk yg tak tampil di Jelajah) · Favorit · Jelajahi (marketplace).
class CustomerPlacesScreen extends StatefulWidget {
  const CustomerPlacesScreen({super.key});
  @override
  State<CustomerPlacesScreen> createState() => _CustomerPlacesScreenState();
}

class _CustomerPlacesScreenState extends State<CustomerPlacesScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabs =
      TabController(length: 3, vsync: this, initialIndex: CustomerShellTab.placesTab.value);

  @override
  void initState() {
    super.initState();
    CustomerShellTab.placesTab.addListener(_sync);
    _tabs.addListener(() => CustomerShellTab.placesTab.value = _tabs.index);
  }

  void _sync() {
    final v = CustomerShellTab.placesTab.value;
    if (_tabs.index != v) _tabs.animateTo(v);
  }

  @override
  void dispose() {
    CustomerShellTab.placesTab.removeListener(_sync);
    _tabs.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      body: SafeArea(
        bottom: false,
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 4),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Text('Tempat', style: BKText.h2.copyWith(fontWeight: FontWeight.w800)),
            ),
          ),
          TabBar(
            controller: _tabs,
            labelColor: BK.ink,
            unselectedLabelColor: BK.ink3,
            indicatorColor: BK.accent,
            labelStyle: BKText.bodySm.copyWith(fontWeight: FontWeight.w800),
            tabs: const [Tab(text: 'Langganan'), Tab(text: 'Favorit'), Tab(text: 'Jelajahi')],
          ),
          Expanded(
            child: TabBarView(
              controller: _tabs,
              children: const [
                DiscoverScreen(home: true, placesOnly: true),
                CustomerFavoritesScreen(embedded: true),
                DiscoverScreen(embedded: true),
              ],
            ),
          ),
        ]),
      ),
    );
  }
}
