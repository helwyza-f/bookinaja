import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../models/permissions.dart';
import '../state/auth_controller.dart';
import '../ui/toast.dart';
import '../ui/responsive.dart';
import '../ui/tour_targets.dart';
import '../widgets/adaptive_page.dart';
import '../widgets/floating_pill_nav.dart';
import '../widgets/floating_nav_host.dart';
import '../widgets/grace_banner.dart';
import '../widgets/master_detail.dart';
import '../screens/dashboard.dart';
import '../screens/bookings.dart';
import '../screens/operations.dart';
import '../screens/more_hub.dart';
import '../screens/create_booking.dart';
import '../screens/kasir.dart';
import '../screens/reports_screen.dart';

/// Jembatan navigasi shell untuk kode di luar pohon shell (mis. bottom sheet
/// yang di-overlay root Navigator, sehingga tak bisa pakai InheritedWidget).
/// Shell mendaftarkan label destinasi aktifnya & mendengar permintaan pindah tab.
class ShellNav {
  ShellNav._();
  static final ShellNav instance = ShellNav._();

  /// Label destinasi yang sedang tampil di nav (diperbarui shell tiap build).
  List<String> currentLabels = const [];

  /// Permintaan pindah ke tab berlabel X; shell mendengarkan & mereset ke null.
  final ValueNotifier<String?> jumpTo = ValueNotifier<String?>(null);

  bool hasTab(String label) => currentLabels.contains(label);
  void requestTab(String label) => jumpTo.value = label;
}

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
  const _Action({required this.label, required this.icon, required this.page, this.adaptive = true});
  final String label;
  final IconData icon;
  final Widget Function() page;
  // adaptive=false → buka full-width di tablet (mis. Kasir/POS yang butuh lebar
  // penuh untuk katalog + panel cart), bukan dibatasi lebar seperti form.
  final bool adaptive;
}

/// Shell admin adaptif: floating pill nav yang sama di semua ukuran. Di
/// tablet/landscape konten & pill di-center (dibatasi lebar) supaya tak melar.
/// Sumber tunggal destinasi & aksi utama, dihitung dari Mode Aplikasi + izin.
class AdminShell extends StatefulWidget {
  const AdminShell({super.key});

  @override
  State<AdminShell> createState() => _AdminShellState();
}

class _AdminShellState extends State<AdminShell> with SingleTickerProviderStateMixin {
  int _index = 0;
  bool? _lastBookingEnabled;

  // Speed-dial menu tombol tengah (mode reservasi+kasir, ≥2 aksi). Mengembang
  // dari tombol, tanpa overlay gelap — bukan bottom sheet.
  late final AnimationController _menuCtrl;
  bool _menuOpen = false;
  // State floating nav (dock/collapse) — dibagi ke layar (reserve dinamis) &
  // dipakai memosisikan speed-dial mengikuti tombol +.
  final FloatingNavController _navCtrl = FloatingNavController();

  @override
  void initState() {
    super.initState();
    // Animasi speed-dial diisolasi (AnimatedBuilder), TIDAK me-rebuild seluruh
    // shell tiap frame — dulu itu menggoyang/flash rail nav saat menu dibuka.
    // StatusListener hanya me-rebuild sekali saat menu benar-benar tertutup
    // (untuk melepas layer-nya).
    _menuCtrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 240))
      ..addStatusListener((s) {
        if (s == AnimationStatus.dismissed && mounted) setState(() {});
      });
    // Rebuild shell saat dock/collapse berubah → speed-dial & host selaras.
    _navCtrl.addListener(_onNavChanged);
    ShellNav.instance.jumpTo.addListener(_onJumpRequest);
  }

  void _onNavChanged() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    ShellNav.instance.jumpTo.removeListener(_onJumpRequest);
    _navCtrl.removeListener(_onNavChanged);
    _navCtrl.dispose();
    _menuCtrl.dispose();
    super.dispose();
  }

  /// Permintaan pindah tab dari luar (mis. cash sheet → tab Laporan).
  void _onJumpRequest() {
    final label = ShellNav.instance.jumpTo.value;
    if (label == null || !mounted) return;
    ShellNav.instance.jumpTo.value = null; // konsumsi sekali
    final dests = _destinations(context.read<AuthController>());
    final i = dests.indexWhere((d) => d.label == label);
    if (i >= 0) {
      _closeMenu();
      setState(() => _index = i);
    }
  }

  // Snapshot posisi nav saat menu dibuka → speed-dial tak ikut berubah/flash
  // bila state nav ter-notify di tengah animasi.
  NavDock _menuDock = NavDock.bottom;
  double _menuAlong = 0.5;
  bool _menuCollapsed = false;

  void _toggleMenu() {
    if (_menuOpen) {
      setState(() => _menuOpen = false);
      _menuCtrl.reverse();
    } else {
      _menuDock = _navCtrl.dock;
      _menuAlong = _navCtrl.along;
      _menuCollapsed = _navCtrl.collapsed;
      setState(() => _menuOpen = true);
      _menuCtrl.forward();
    }
  }
  void _closeMenu() {
    if (_menuOpen) setState(() => _menuOpen = false);
    if (_menuCtrl.value > 0) _menuCtrl.reverse();
  }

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
      // Mode booking (booking_only / booking_pos): papan operasional gabungan
      // (booking + order). Saat berjualan (booking_pos) ini = hub "Pesanan"
      // (Aktif + Riwayat) — satu nama dengan web & pos_only, label "POS" yang
      // ambigu dibuang. Booking murni (tanpa penjualan) tetap "Operasi".
      // Di pos_only papan ini TIDAK dipakai — diganti hub "Pesanan" di bawah.
      if (auth.bookingEnabled && showOps)
        _Dest(
          icon: auth.hasPosActivity ? Icons.receipt_long_outlined : Icons.sensors_outlined,
          activeIcon: auth.hasPosActivity ? Icons.receipt_long : Icons.sensors,
          label: auth.hasPosActivity ? 'Pesanan' : 'Operasi',
          body: () => const OperationsScreen(),
        ),
      // Mode POS-only: hub "Pesanan" pakai OperationsScreen yang sama dengan
      // booking_pos — permukaan konsisten, panel lengkap (cari + scan + chip
      // filter lane). OperationsScreen adaptif: di pos_only lane Live/Siap
      // disembunyikan, hanya Prioritas & Transaksi yang tampil.
      if (!auth.bookingEnabled && showOps)
        _Dest(
          icon: Icons.receipt_long_outlined,
          activeIcon: Icons.receipt_long,
          label: 'Pesanan',
          body: () => const OperationsScreen(),
        ),
      // Mode POS-only: Laporan dinaikkan jadi destinasi (bukan aksi cepat) —
      // sekaligus menyeimbangkan nav jadi 2+2 mengapit tombol tengah. Selalu
      // tampil (walau tanpa izin) supaya nav tetap seimbang; ReportsScreen
      // sendiri menampilkan state "belum punya izin" bila tak berizin.
      if (!auth.bookingEnabled)
        _Dest(
          icon: Icons.bar_chart_outlined,
          activeIcon: Icons.bar_chart,
          label: 'Laporan',
          body: () => const ReportsScreen(),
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
      out.add(_Action(label: 'Order kasir', icon: Icons.shopping_cart_outlined, page: () => const KasirScreen(), adaptive: false));
    }
    return out;
  }

  void _runAction(BuildContext context, _Action a) {
    if (!guardCanTransact(context, action: a.label.toLowerCase())) return;
    final route = a.adaptive
        ? adaptiveRoute(a.page())
        : MaterialPageRoute<void>(builder: (_) => a.page());
    Navigator.of(context, rootNavigator: true).push(route);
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
    _toggleMenu();
  }

  void _pickAction(BuildContext context, _Action a) {
    // Tutup penuh (reset _menuOpen + animasi), bukan sekadar reverse — kalau
    // hanya reverse, ikon FAB (centerExpanded bergantung _menuOpen) tetap "X"
    // setelah balik dari halaman aksi.
    _closeMenu();
    _runAction(context, a);
  }

  /// Overlay speed-dial: kartu aksi mengembang dari tombol tengah ke atas.
  /// Tanpa scrim gelap — hanya penangkap ketukan transparan untuk menutup.
  /// [bottomOffset] = ruang dari tepi bawah sampai di atas pill.
  Widget _speedDial(BuildContext context, List<_Action> actions, double bottomOffset) {
    final t = _menuCtrl.value;
    final dock = _menuDock;
    final along = _menuAlong;
    final collapsed = _menuCollapsed;

    // Susunan item: menumpuk ke atas (dock bawah / collapsed), atau ke samping
    // tombol + saat dock kiri/kanan — mengikuti posisi tombol tambah.
    final column = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: dock == NavDock.right ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      children: [
        for (var i = 0; i < actions.length; i++) ...[
          _speedDialItem(context, actions[i], i, actions.length, t),
          if (i != actions.length - 1) const SizedBox(height: 10),
        ],
      ],
    );

    // Penempatan container menu relatif ke tombol +.
    late final Alignment align;
    late final EdgeInsets pad;
    if (dock == NavDock.left && !collapsed) {
      align = Alignment(-1, along * 2 - 1);
      pad = const EdgeInsets.only(left: 64 + 12 + 8, right: 12); // lewati rail
    } else if (dock == NavDock.right && !collapsed) {
      align = Alignment(1, along * 2 - 1);
      pad = const EdgeInsets.only(right: 64 + 12 + 8, left: 12);
    } else {
      // Bawah / collapsed → menumpuk di atas tombol (tengah bawah).
      align = Alignment.bottomCenter;
      pad = EdgeInsets.only(bottom: bottomOffset, left: 24, right: 24);
    }

    return Positioned.fill(
      child: Stack(
        children: [
          Positioned.fill(
            child: GestureDetector(behavior: HitTestBehavior.opaque, onTap: _closeMenu),
          ),
          Align(
            alignment: align,
            child: Padding(padding: pad, child: SafeArea(child: column)),
          ),
        ],
      ),
    );
  }

  Widget _speedDialItem(BuildContext context, _Action a, int index, int count, double t) {
    // Stagger: item terbawah (dekat tombol) muncul lebih dulu.
    final order = count - 1 - index;
    final start = (order * 0.05).clamp(0.0, 0.4);
    final local = ((t - start) / (1 - start)).clamp(0.0, 1.0);
    // Halus & tak menarik perhatian: easeOut (tanpa overshoot), geser & skala
    // tipis — cukup untuk terasa mulus, tak "pop".
    final eased = Curves.easeOut.transform(local);
    final scale = 0.97 + 0.03 * eased;
    return Opacity(
      opacity: local.clamp(0.0, 1.0),
      child: Transform.translate(
        offset: Offset(0, (1 - eased) * 6),
        child: Transform.scale(
          scale: scale,
          alignment: Alignment.bottomCenter,
          child: Material(
            color: BK.card,
            elevation: 6,
            shadowColor: Colors.black26,
            borderRadius: BorderRadius.circular(BK.rPill),
            child: InkWell(
              borderRadius: BorderRadius.circular(BK.rPill),
              onTap: () => _pickAction(context, a),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(BK.rPill),
                  border: Border.all(color: BK.line),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 32, height: 32,
                      decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
                      child: Icon(a.icon, color: BK.accent, size: 18),
                    ),
                    const SizedBox(width: 10),
                    Text(a.label, style: BKText.bodyStrong),
                  ],
                ),
              ),
            ),
          ),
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
    // Daftarkan label tab aktif agar kode luar (mis. cash sheet) tahu apakah
    // Laporan tersedia sebagai tab & bisa memintanya, bukan push route baru.
    ShellNav.instance.currentLabels = [for (final d in dests) d.label];
    final safeIndex = _index >= dests.length ? 0 : _index;
    final tablet = context.isTablet;
    // Keyboard terbuka → sembunyikan pill (viewInsets.bottom naik saat body
    // menyusut karena resizeToAvoidBottomInset).
    final keyboardOpen = MediaQuery.of(context).viewInsets.bottom > 0;

    final rawContent = IndexedStack(index: safeIndex, children: [for (final d in dests) d.body()]);

    // Floating pill sama di semua ukuran; di layar lebar dibatasi lebarnya.
    // Posisi (bawah-tengah) ditentukan Align di Stack — JANGAN pakai Center di
    // sini karena Center mengisi penuh & ikut memusatkan vertikal.
    // Menu ekstra hanya relevan saat ≥2 aksi. Bila berubah, pastikan tertutup.
    if (actions.length < 2 && (_menuOpen || _menuCtrl.value > 0)) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        _menuCtrl.value = 0;
        if (_menuOpen) setState(() => _menuOpen = false);
      });
    }

    Widget buildPill(BuildContext ctx, {required Axis axis}) {
      Widget pill = FloatingPillNav(
        destinations: [for (final d in dests) (icon: d.icon, activeIcon: d.activeIcon, label: d.label)],
        currentIndex: safeIndex,
        onSelect: (v) {
          _closeMenu();
          setState(() => _index = v);
        },
        centerIcon: actions.length == 1 ? actions.first.icon : Icons.add_rounded,
        centerTooltip: actions.length == 1 ? actions.first.label : 'Buat baru',
        centerExpanded: actions.length >= 2 && _menuOpen,
        onCenter: () => _onCenter(context, actions),
        axis: axis,
      );
      // Batasi lebar hanya saat horizontal (dock bawah) di tablet.
      if (tablet && axis == Axis.horizontal) {
        pill = ConstrainedBox(constraints: const BoxConstraints(maxWidth: kPillMaxWidth), child: pill);
      }
      // Anchor spotlight Product Tour hanya pada pill horizontal (dock bawah HP)
      // agar GlobalKey tak terpasang ganda dgn rail vertikal tablet.
      if (axis == Axis.horizontal) {
        pill = KeyedSubtree(key: TourTargets.navKey, child: pill);
      }
      return pill;
    }

    return Scaffold(
      backgroundColor: BK.bg,
      body: FloatingNavScope(
        controller: _navCtrl,
        child: _detailScope(
        context,
        Stack(
          children: [
            // Konten menggulir di belakang pill; di tablet lebar dibatasi &
            // di-center tapi tetap mengisi tinggi penuh (SizedBox tight).
            Positioned.fill(
              child: tablet
                  ? LayoutBuilder(
                      builder: (ctx, c) {
                        final w = c.maxWidth > kContentMaxWidth ? kContentMaxWidth : c.maxWidth;
                        return Center(child: SizedBox(width: w, height: c.maxHeight, child: rawContent));
                      },
                    )
                  : rawContent,
            ),
            // Speed-dial di atas konten tapi di bawah pill (pill tetap bisa
            // ditekan untuk menutup). Hanya dibangun saat sedang animasi/terbuka.
            if (actions.length >= 2 && (_menuOpen || _menuCtrl.value > 0) && !keyboardOpen)
              AnimatedBuilder(
                animation: _menuCtrl,
                builder: (_, _) => _speedDial(context, actions, MediaQuery.of(context).viewPadding.bottom + 90),
              ),
            // Saat keyboard terbuka (mis. ketik pencarian), pill diluncurkan
            // turun & dinonaktifkan — navigasi tak relevan saat mengetik, dan
            // pill mengambang di atas keyboard menutupi konten.
            Positioned.fill(
              child: FloatingNavHost(
                storageKey: 'admin',
                collapsedIcon: dests[safeIndex].activeIcon,
                keyboardOpen: keyboardOpen,
                controller: _navCtrl,
                pillBuilder: buildPill,
              ),
            ),
          ],
        ),
      ),
      ),
    );
  }

  /// Opener detail: selalu fullscreen ke root Navigator (HP & tablet).
  DetailScope _detailScope(BuildContext context, Widget child) => DetailScope(
        opener: (page) async {
          await Navigator.of(context, rootNavigator: true).push(adaptiveRoute(page));
        },
        child: child,
      );
}
