import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../models/permissions.dart';
import '../state/auth_controller.dart';
import '../ui/toast.dart';
import '../ui/responsive.dart';
import '../widgets/floating_pill_nav.dart';
import '../widgets/grace_banner.dart';
import '../widgets/master_detail.dart';
import '../screens/dashboard.dart';
import '../screens/bookings.dart';
import '../screens/operations.dart';
import '../screens/more_hub.dart';
import '../screens/create_booking.dart';
import '../screens/kasir.dart';

/// Satu destinasi shell (Home/Booking/POS/Lainnya).
class _Dest {
  const _Dest({
    required this.icon,
    required this.activeIcon,
    required this.label,
    required this.body,
  });
  final IconData icon;
  final IconData activeIcon;
  final String label;
  final Widget Function() body;
}

/// Aksi utama (tombol tengah / FAB rail), mode + izin aware.
class _Action {
  const _Action({required this.label, required this.icon, required this.page});
  final String label;
  final IconData icon;
  final Widget Function() page;
}

/// Shell admin adaptif: floating pill nav (HP) atau NavigationRail + konten
/// ter-center (tablet/iPad). Sumber tunggal destinasi & aksi utama untuk kedua
/// layout, dihitung dari Mode Aplikasi + izin peran.
class AdminShell extends StatefulWidget {
  const AdminShell({super.key});

  @override
  State<AdminShell> createState() => _AdminShellState();
}

class _AdminShellState extends State<AdminShell> {
  int _index = 0;
  bool? _lastBookingEnabled;

  List<_Dest> _destinations(AuthController auth) {
    final showBooking = auth.bookingEnabled && auth.can(Perm.bookingsRead);
    // Papan operasional/kasir: mode booking butuh bookings.read, mode kasir
    // butuh pos.read.
    final showOps = auth.bookingEnabled ? auth.can(Perm.bookingsRead) : auth.can(Perm.posRead);
    return [
      _Dest(
        icon: Icons.grid_view_outlined,
        activeIcon: Icons.grid_view_rounded,
        label: 'Home',
        body: () => const DashboardScreen(),
      ),
      if (showBooking)
        _Dest(
          icon: Icons.event_note_outlined,
          activeIcon: Icons.event_note,
          label: 'Booking',
          body: () => const BookingsScreen(),
        ),
      if (showOps)
        _Dest(
          icon: auth.bookingEnabled ? Icons.sensors_outlined : Icons.point_of_sale_outlined,
          activeIcon: auth.bookingEnabled ? Icons.sensors : Icons.point_of_sale,
          label: auth.bookingEnabled ? 'POS' : 'Kasir',
          body: () => const OperationsScreen(),
        ),
      _Dest(
        icon: Icons.more_horiz,
        activeIcon: Icons.more_horiz,
        label: 'Lainnya',
        body: () => const MoreHubScreen(),
      ),
    ];
  }

  /// Aksi utama sesuai mode + izin. Kosong = user read-only (tombol tetap ada
  /// tapi memberi tahu tak ada izin).
  List<_Action> _actions(AuthController auth) {
    final out = <_Action>[];
    if (auth.bookingEnabled && auth.can(Perm.bookingsCreate)) {
      out.add(_Action(label: 'Booking baru', icon: Icons.event_available_outlined, page: () => const CreateBookingScreen()));
    }
    if (auth.kasirEnabled && auth.can(Perm.posRead)) {
      out.add(_Action(label: 'Order kasir', icon: Icons.shopping_cart_outlined, page: () => const KasirScreen()));
    }
    return out;
  }

  void _runAction(BuildContext context, _Action a) {
    if (!guardCanTransact(context, action: a.label.toLowerCase())) return;
    Navigator.of(context, rootNavigator: true).push(MaterialPageRoute(builder: (_) => a.page()));
  }

  void _onCenter(BuildContext context, List<_Action> actions) {
    if (actions.isEmpty) {
      BkToast.info(context, 'Tak ada aksi', subtitle: 'Peranmu tidak punya izin membuat transaksi.');
      return;
    }
    if (actions.length == 1) {
      _runAction(context, actions.first);
      return;
    }
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
      builder: (sheetCtx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const SizedBox(height: 8),
            Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill))),
            const SizedBox(height: 8),
            for (final a in actions)
              ListTile(
                leading: Container(
                  width: 40, height: 40,
                  decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
                  child: Icon(a.icon, color: BK.accent, size: 20),
                ),
                title: Text(a.label, style: const TextStyle(fontWeight: FontWeight.w700, color: BK.ink)),
                onTap: () {
                  Navigator.of(sheetCtx).pop();
                  _runAction(context, a);
                },
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    // Reset ke Home saat mode berubah (jumlah/urutan destinasi bisa berganti).
    if (_lastBookingEnabled != null && _lastBookingEnabled != auth.bookingEnabled) {
      _index = 0;
    }
    _lastBookingEnabled = auth.bookingEnabled;

    final dests = _destinations(auth);
    final actions = _actions(auth);
    final safeIndex = _index >= dests.length ? 0 : _index;

    return context.isTablet
        ? _buildTablet(context, dests, actions, safeIndex)
        : _buildPhone(context, dests, actions, safeIndex);
  }

  /// Opener detail: selalu fullscreen ke root Navigator (HP & tablet).
  DetailScope _detailScope(BuildContext context, Widget child) => DetailScope(
        opener: (page) async {
          await Navigator.of(context, rootNavigator: true).push(MaterialPageRoute(builder: (_) => page));
        },
        child: child,
      );

  // --- HP: floating pill nav benar-benar melayang di atas konten ---
  Widget _buildPhone(BuildContext context, List<_Dest> dests, List<_Action> actions, int safeIndex) {
    return Scaffold(
      backgroundColor: BK.bg,
      body: _detailScope(
        context,
        Stack(
          children: [
            // Konten penuh; sisakan ruang bawah supaya item terakhir tak
            // tertutup pill yang melayang di atasnya.
            Positioned.fill(
              child: Padding(
                padding: const EdgeInsets.only(bottom: kFloatingNavReserve),
                child: IndexedStack(index: safeIndex, children: [for (final d in dests) d.body()]),
              ),
            ),
            Align(
              alignment: Alignment.bottomCenter,
              child: FloatingPillNav(
                destinations: [for (final d in dests) (icon: d.icon, activeIcon: d.activeIcon, label: d.label)],
                currentIndex: safeIndex,
                onSelect: (v) => setState(() => _index = v),
                centerIcon: actions.length == 1 ? actions.first.icon : Icons.add_rounded,
                centerTooltip: actions.length == 1 ? actions.first.label : 'Buat baru',
                onCenter: () => _onCenter(context, actions),
              ),
            ),
          ],
        ),
      ),
    );
  }

  // --- Tablet/iPad: NavigationRail + konten ter-center (bukan master-detail) ---
  Widget _buildTablet(BuildContext context, List<_Dest> dests, List<_Action> actions, int safeIndex) {
    final dest = dests[safeIndex];
    return Scaffold(
      backgroundColor: BK.bg,
      body: Row(
        children: [
          _Rail(
            destinations: dests,
            currentIndex: safeIndex,
            onSelect: (v) => setState(() => _index = v),
            centerIcon: actions.length == 1 ? actions.first.icon : Icons.add_rounded,
            onCenter: () => _onCenter(context, actions),
          ),
          const VerticalDivider(width: 1, thickness: 1, color: BK.line),
          Expanded(
            child: SafeArea(
              right: false,
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: kContentMaxWidth),
                  child: _detailScope(context, dest.body()),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Rail extends StatelessWidget {
  const _Rail({
    required this.destinations,
    required this.currentIndex,
    required this.onSelect,
    required this.centerIcon,
    required this.onCenter,
  });
  final List<_Dest> destinations;
  final int currentIndex;
  final ValueChanged<int> onSelect;
  final IconData centerIcon;
  final VoidCallback onCenter;

  @override
  Widget build(BuildContext context) {
    return NavigationRail(
      backgroundColor: BK.card,
      selectedIndex: currentIndex,
      onDestinationSelected: onSelect,
      labelType: NavigationRailLabelType.all,
      indicatorColor: BK.accentSoft,
      leading: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: FloatingActionButton(
          heroTag: 'rail-action',
          elevation: 0,
          backgroundColor: BK.accent,
          onPressed: onCenter,
          child: Icon(centerIcon, color: Colors.white),
        ),
      ),
      selectedIconTheme: const IconThemeData(color: BK.accent),
      unselectedIconTheme: const IconThemeData(color: BK.ink3),
      selectedLabelTextStyle: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: BK.accent),
      unselectedLabelTextStyle: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: BK.ink3),
      destinations: [
        for (final d in destinations)
          NavigationRailDestination(
            icon: Icon(d.icon),
            selectedIcon: Icon(d.activeIcon),
            label: Text(d.label),
          ),
      ],
    );
  }
}
