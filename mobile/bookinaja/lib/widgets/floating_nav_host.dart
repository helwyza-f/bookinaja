import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../theme.dart';
import '../ui/haptics.dart';
import '../ui/responsive.dart';

/// Tepi tempat nav ditambatkan.
enum NavDock { bottom, left, right }

/// Sisi-terpendek minimum (px) agar dock sisi (rail vertikal) diizinkan =
/// breakpoint tablet Material. Pakai shortestSide (bukan lebar) supaya HP di
/// orientasi LANDSCAPE - yang lebarnya besar tapi TINGGINYA kecil - tetap
/// dilarang dock sisi (rail vertikal butuh tinggi, bukan lebar). HP → selalu
/// dock bawah; tablet → dock sisi boleh (tinggi pasti cukup untuk rail).
const double kSideDockMinShortestSide = 600;

/// State bersama floating nav: dibaca shell (posisi speed-dial) & layar
/// (reserve bawah dinamis). Diperbarui oleh [FloatingNavHost].
class FloatingNavController extends ChangeNotifier {
  NavDock dock = NavDock.bottom;
  double along = 0.5; // posisi vertikal 0..1 saat dock sisi
  bool collapsed = false;

  void set({NavDock? dock, double? along, bool? collapsed}) {
    var changed = false;
    if (dock != null && dock != this.dock) {
      this.dock = dock;
      changed = true;
    }
    if (along != null && along != this.along) {
      this.along = along;
      changed = true;
    }
    if (collapsed != null && collapsed != this.collapsed) {
      this.collapsed = collapsed;
      changed = true;
    }
    if (changed) notifyListeners();
  }

  /// Reserve bawah efektif: penuh hanya saat pill mengembang di bawah; selain
  /// itu (sisi / collapse) cukup jarak aman kecil.
  double get bottomReserve =>
      (dock == NavDock.bottom && !collapsed) ? kFloatingNavReserve : 24;
}

/// Scope agar layar membaca reserve bawah dinamis. Fallback ke reserve penuh
/// bila tak ada host (mis. layar dipakai di luar shell).
class FloatingNavScope extends InheritedNotifier<FloatingNavController> {
  const FloatingNavScope({
    super.key,
    required FloatingNavController controller,
    required super.child,
  }) : super(notifier: controller);

  static double reserveOf(BuildContext context) {
    final scope = context
        .dependOnInheritedWidgetOfExactType<FloatingNavScope>();
    return scope?.notifier?.bottomReserve ?? kFloatingNavReserve;
  }
}

/// Host gesture untuk floating nav (AssistiveTouch-style). Membungkus pill nav
/// dan menambah:
///  - Long-press pill → collapse jadi bulatan (bebaskan layar; tap item tetap
///    navigasi, tanpa delay).
///  - Seret bulatan → pindah, lepas → snap ke tepi terdekat (bawah/kiri/kanan);
///    pill mengembang di tepi itu (horizontal di bawah, rail vertikal di sisi).
///  - Tap bulatan → mengembang lagi.
/// Dock, posisi (fraksi), & status collapse dipersist per [storageKey]
/// (mis. 'admin'/'customer') supaya bertahan lintas sesi & rotasi.
class FloatingNavHost extends StatefulWidget {
  const FloatingNavHost({
    super.key,
    required this.storageKey,
    required this.collapsedIcon,
    required this.pillBuilder,
    required this.controller,
    this.keyboardOpen = false,
  });

  final String storageKey;
  final IconData collapsedIcon;

  /// State bersama (dibaca shell & layar). Host adalah penulisnya.
  final FloatingNavController controller;

  /// Membangun pill dengan [axis] sesuai dock (horizontal=bawah, vertical=sisi).
  final Widget Function(BuildContext context, {required Axis axis}) pillBuilder;

  final bool keyboardOpen;

  @override
  State<FloatingNavHost> createState() => _FloatingNavHostState();
}

class _FloatingNavHostState extends State<FloatingNavHost> {
  static const double _bubble = 56;
  static const double _margin = 12;
  // Estimasi setengah-tinggi rail vertikal (≈ maks 5 item×66 + tombol). Dipakai
  // meng-clamp `along` agar rail tak melewati status bar / terpotong di tepi.
  static const double _railHalf = 220;

  final GlobalKey _stackKey = GlobalKey();

  NavDock _dock = NavDock.bottom;
  bool _collapsed = false;
  bool _dragging = false;
  bool _restored =
      false; // posisi tersimpan sudah dimuat? (hindari flash bawah)
  double _along = 0.5; // posisi sepanjang tepi kiri/kanan (fraksi tinggi)
  Offset? _dragLocal;

  String get _kDock => '${widget.storageKey}_nav_dock';
  String get _kAlong => '${widget.storageKey}_nav_along';
  String get _kCollapsed => '${widget.storageKey}_nav_collapsed';

  @override
  void initState() {
    super.initState();
    _restore();
  }

  Future<void> _restore() async {
    try {
      final p = await SharedPreferences.getInstance();
      if (!mounted) return;
      setState(() {
        _dock =
            NavDock.values[(p.getInt(_kDock) ?? 0).clamp(
              0,
              NavDock.values.length - 1,
            )];
        _along = p.getDouble(_kAlong) ?? _along;
        _collapsed = p.getBool(_kCollapsed) ?? false;
        _restored = true;
      });
      _sync();
    } catch (_) {
      if (mounted) setState(() => _restored = true);
    }
  }

  // Dorong state terkini ke controller bersama (setelah frame agar aman notify).
  // Cek mounted: kalau host sudah di-dispose sebelum callback jalan, controller
  // (milik shell) bisa sudah di-dispose → set()/notifyListeners() akan throw.
  void _sync() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      widget.controller.set(dock: _dock, along: _along, collapsed: _collapsed);
    });
  }

  Future<void> _save() async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setInt(_kDock, _dock.index);
      await p.setDouble(_kAlong, _along);
      await p.setBool(_kCollapsed, _collapsed);
    } catch (_) {
      /* best-effort */
    }
  }

  Offset _toLocal(Offset global) {
    final box = _stackKey.currentContext?.findRenderObject() as RenderBox?;
    return box?.globalToLocal(global) ?? global;
  }

  void _collapse() {
    if (_collapsed) return;
    BkHaptic.selection();
    setState(() => _collapsed = true);
    _sync();
    _save();
  }

  void _expand() {
    BkHaptic.light();
    setState(() => _collapsed = false);
    _sync();
    _save();
  }

  // Drag generik (dipakai long-press pada pill & pan pada bulatan).
  void _beginDrag(Offset global) {
    BkHaptic.selection();
    setState(() {
      _dragging = true;
      _dragLocal = _toLocal(global);
    });
  }

  void _moveDrag(Offset global) {
    setState(() => _dragLocal = _toLocal(global));
  }

  void _onDragEnd(Size size) {
    final local = _dragLocal;
    if (local != null && size.width > 0 && size.height > 0) {
      // Jarak ke tiap tepi → pilih terdekat (bawah / kiri / kanan).
      final dLeft = local.dx;
      final dRight = size.width - local.dx;
      final dBottom = size.height - local.dy;
      NavDock dock;
      // Gate: dock sisi hanya di KELAS device tablet (sisi terpendek layar >=
      // 600), orientation-independent - tablet boleh rail di portrait & landscape.
      // HP (shortestSide < 600) selalu snap ke bawah.
      final sideAllowed =
          MediaQuery.sizeOf(context).shortestSide >= kSideDockMinShortestSide;
      if (!sideAllowed || (dBottom <= dLeft && dBottom <= dRight)) {
        dock = NavDock.bottom;
      } else {
        dock = dLeft <= dRight ? NavDock.left : NavDock.right;
      }
      // Simpan posisi vertikal "niat" user (clamp longgar); build (effAlong)
      // yang menjamin rail muat sesuai tinggi & safe-area device.
      final along = (local.dy / size.height).clamp(0.1, 0.9);
      setState(() {
        _dragging = false;
        _dock = dock;
        if (dock != NavDock.bottom) _along = along;
      });
    } else {
      setState(() => _dragging = false);
    }
    _sync();
    BkHaptic.selection();
    _save();
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, c) {
        final size = Size(c.maxWidth, c.maxHeight);
        // Bukan kelas device tablet → paksa dock bawah. Pakai sisi-terpendek
        // LAYAR (bukan kotak lokal) supaya tablet landscape tetap boleh rail
        // sisi. State asli tetap tersimpan; hanya rendering yg diselaraskan.
        final deviceShortest = MediaQuery.sizeOf(context).shortestSide;
        final effDock =
            (_dock != NavDock.bottom &&
                deviceShortest < kSideDockMinShortestSide)
            ? NavDock.bottom
            : _dock;
        if (widget.controller.dock != effDock ||
            widget.controller.collapsed != _collapsed) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted)
              widget.controller.set(
                dock: effDock,
                along: _along,
                collapsed: _collapsed,
              );
          });
        }
        final axis = effDock == NavDock.bottom
            ? Axis.horizontal
            : Axis.vertical;
        final pill = widget.pillBuilder(context, axis: axis);

        // === PILL (mengembang) ===
        // Selalu ter-mount; disembunyikan via opacity + IgnorePointer. Morph
        // collapse→bulatan = cross-fade + skala nyaris tak terlihat (tanpa pop).
        final pillVisible = _restored && !_collapsed && !widget.keyboardOpen;
        Widget pillMorph(Widget child) => IgnorePointer(
          ignoring: !pillVisible,
          child: AnimatedScale(
            duration: const Duration(milliseconds: 90),
            curve: Curves.easeOut,
            scale: pillVisible ? 1.0 : 0.98,
            child: AnimatedOpacity(
              duration: const Duration(milliseconds: 90),
              curve: Curves.easeOut,
              opacity: pillVisible ? 1 : 0,
              child: child,
            ),
          ),
        );
        // Geometri untuk menyelaraskan PUSAT bulatan ↔ pusat pill (collapse tak
        // "meloncat"). Pill bawah: safeBottom + gap 14 + tebal 64/2. Rail sisi:
        // safeEdge + margin 12 + tebal 64/2.
        const pillThick = 64.0;
        const pillBottomGap = 14.0;
        final vp = MediaQuery.of(context).viewPadding;

        // effAlong: posisi vertikal rail/bulatan yang dijamin muat (rail tak
        // melewati status bar / tepi bawah), sadar safe-area & tinggi rail.
        // Dipakai SAMA oleh pill & bulatan → keduanya selalu sejajar. Clamp di
        // sini (bukan hanya saat drag) supaya nilai tersimpan dari device lain
        // tetap aman.
        final loF = (vp.top + _railHalf) / size.height;
        final hiF = (size.height - vp.bottom - _railHalf) / size.height;
        final effAlong = loF < hiF ? _along.clamp(loF, hiF) : 0.5;
        final alongY = effAlong * size.height;

        final Widget expandedLayer = effDock == NavDock.bottom
            ? Align(
                alignment: Alignment.bottomCenter,
                child: AnimatedSlide(
                  duration: const Duration(milliseconds: 180),
                  curve: Curves.easeOut,
                  offset: widget.keyboardOpen
                      ? const Offset(0, 2)
                      : Offset.zero,
                  child: pillMorph(_dragWrap(pill)),
                ),
              )
            : Align(
                // Pakai effAlong (bukan _along mentah) & pad safe-area horizontal
                // → sejajar bulatan + tak kena notch samping di landscape. Tanpa
                // SafeArea vertikal (effAlong sudah menjaga batas atas/bawah).
                alignment: Alignment(
                  effDock == NavDock.left ? -1 : 1,
                  effAlong * 2 - 1,
                ),
                child: Padding(
                  padding: effDock == NavDock.left
                      ? EdgeInsets.only(left: vp.left + _margin)
                      : EdgeInsets.only(right: vp.right + _margin),
                  child: pillMorph(_dragWrap(pill)),
                ),
              );

        // === BULATAN (collapsed) ===
        // Satu widget ber-AnimatedPositioned: saat drag ikut jari (tanpa jeda),
        // saat lepas MELUNCUR halus ke tepi (easeOut, tanpa overshoot).
        final restCenter = switch (effDock) {
          NavDock.bottom => Offset(
            size.width / 2,
            size.height - vp.bottom - pillBottomGap - pillThick / 2,
          ),
          NavDock.left => Offset(vp.left + _margin + pillThick / 2, alongY),
          NavDock.right => Offset(
            size.width - vp.right - _margin - pillThick / 2,
            alongY,
          ),
        };
        final center = (_dragging && _dragLocal != null)
            ? _dragLocal!
            : restCenter;
        final bubbleVisible = _restored && _collapsed;

        final bubbleLayer = AnimatedPositioned(
          duration: _dragging
              ? Duration.zero
              : const Duration(milliseconds: 180),
          curve: Curves.easeOut,
          left: center.dx - _bubble / 2,
          top: center.dy - _bubble / 2,
          child: IgnorePointer(
            ignoring: !bubbleVisible && !_dragging,
            child: AnimatedScale(
              duration: const Duration(milliseconds: 90),
              curve: Curves.easeOut,
              scale: bubbleVisible ? 1.0 : 0.98,
              child: AnimatedOpacity(
                duration: const Duration(milliseconds: 90),
                curve: Curves.easeOut,
                opacity: bubbleVisible ? 1 : 0,
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: _expand,
                  onPanStart: (d) => _beginDrag(d.globalPosition),
                  onPanUpdate: (d) => _moveDrag(d.globalPosition),
                  onPanEnd: (_) => _onDragEnd(size),
                  onPanCancel: () => _onDragEnd(size),
                  child: _NavBubble(
                    icon: widget.collapsedIcon,
                    dragging: _dragging,
                  ),
                ),
              ),
            ),
          ),
        );

        return Stack(key: _stackKey, children: [expandedLayer, bubbleLayer]);
      },
    );
  }

  // Pill: long-press → collapse jadi bulatan (tap item tetap navigasi; tak ada
  // delay karena long-press ≠ tap). Pindah posisi dilakukan dengan menyeret
  // bulatan setelah collapse.
  Widget _dragWrap(Widget child) =>
      GestureDetector(onLongPress: _collapse, child: child);
}

class _NavBubble extends StatelessWidget {
  const _NavBubble({required this.icon, this.dragging = false});
  final IconData icon;
  final bool dragging;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 56,
      height: 56,
      decoration: BoxDecoration(
        color: BK.accent,
        shape: BoxShape.circle,
        boxShadow: dragging ? BK.elev3 : BK.elev2,
        border: Border.all(
          color: Colors.white.withValues(alpha: 0.7),
          width: 2,
        ),
      ),
      child: Icon(icon, color: Colors.white, size: 24),
    );
  }
}
