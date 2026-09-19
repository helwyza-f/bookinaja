import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../theme.dart';
import '../ui/haptics.dart';
import '../ui/responsive.dart';

/// Tepi tempat nav ditambatkan.
enum NavDock { bottom, left, right }

/// Lebar minimum (px) agar dock sisi (rail vertikal) diizinkan. Di bawah ini
/// (HP/portrait sempit) nav selalu di bawah — rail vertikal butuh ruang.
const double kSideDockMinWidth = 600;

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
  double get bottomReserve => (dock == NavDock.bottom && !collapsed) ? kFloatingNavReserve : 24;
}

/// Scope agar layar membaca reserve bawah dinamis. Fallback ke reserve penuh
/// bila tak ada host (mis. layar dipakai di luar shell).
class FloatingNavScope extends InheritedNotifier<FloatingNavController> {
  const FloatingNavScope({super.key, required FloatingNavController controller, required super.child})
      : super(notifier: controller);

  static double reserveOf(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<FloatingNavScope>();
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

  final GlobalKey _stackKey = GlobalKey();

  NavDock _dock = NavDock.bottom;
  bool _collapsed = false;
  bool _dragging = false;
  bool _restored = false; // posisi tersimpan sudah dimuat? (hindari flash bawah)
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
        _dock = NavDock.values[(p.getInt(_kDock) ?? 0).clamp(0, NavDock.values.length - 1)];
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
  void _sync() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      widget.controller.set(dock: _dock, along: _along, collapsed: _collapsed);
    });
  }

  Future<void> _save() async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setInt(_kDock, _dock.index);
      await p.setDouble(_kAlong, _along);
      await p.setBool(_kCollapsed, _collapsed);
    } catch (_) {/* best-effort */}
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
      // Gate: dock sisi hanya di layar cukup lebar (tablet). Di layar sempit,
      // selalu snap ke bawah — rail vertikal butuh ruang.
      final sideAllowed = size.width >= kSideDockMinWidth;
      if (!sideAllowed || (dBottom <= dLeft && dBottom <= dRight)) {
        dock = NavDock.bottom;
      } else {
        dock = dLeft <= dRight ? NavDock.left : NavDock.right;
      }
      // Untuk sisi kiri/kanan: posisi vertikal dari jari (clamp aman).
      final along = (local.dy / size.height).clamp(0.25, 0.75);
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
        // Layar sempit → paksa dock bawah (rail sisi butuh ruang). State asli
        // tetap tersimpan; hanya rendering & controller yang diselaraskan.
        final effDock = (_dock != NavDock.bottom && size.width < kSideDockMinWidth) ? NavDock.bottom : _dock;
        if (widget.controller.dock != effDock || widget.controller.collapsed != _collapsed) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) widget.controller.set(dock: effDock, along: _along, collapsed: _collapsed);
          });
        }
        final axis = effDock == NavDock.bottom ? Axis.horizontal : Axis.vertical;
        // Sebelum posisi tersimpan dipulihkan, sembunyikan (hindari flash di
        // posisi default bawah lalu lompat ke sisi). Bulatan tetap TER-MOUNT saat
        // drag (dibuat transparan) supaya GestureDetector pemilik gesture pan tak
        // terlepas di tengah drag (dulu itu membuat drag batal & nyangkut).
        final showBubbleRest = _restored && _collapsed;
        final pillShown = _restored && !_collapsed && !_dragging;

        // Penempatan pill mengembang sesuai dock.
        final pill = widget.pillBuilder(context, axis: axis);
        final bubbleAlign = switch (effDock) {
          NavDock.bottom => const Alignment(0, 1),
          NavDock.left => Alignment(-1, _along * 2 - 1),
          NavDock.right => Alignment(1, _along * 2 - 1),
        };
        final bubblePad = switch (effDock) {
          NavDock.bottom => const EdgeInsets.only(bottom: _margin + 4),
          NavDock.left => const EdgeInsets.only(left: _margin),
          NavDock.right => const EdgeInsets.only(right: _margin),
        };
        Widget expandedLayer;
        if (effDock == NavDock.bottom) {
          expandedLayer = Align(
            alignment: Alignment.bottomCenter,
            child: IgnorePointer(
              ignoring: widget.keyboardOpen,
              child: AnimatedSlide(
                duration: const Duration(milliseconds: 200),
                curve: Curves.easeOut,
                offset: widget.keyboardOpen ? const Offset(0, 2) : Offset.zero,
                child: AnimatedOpacity(
                  duration: const Duration(milliseconds: 150),
                  opacity: (pillShown && !widget.keyboardOpen) ? 1 : 0,
                  child: _dragWrap(pill),
                ),
              ),
            ),
          );
        } else {
          expandedLayer = Align(
            alignment: effDock == NavDock.left ? Alignment(-1, _along * 2 - 1) : Alignment(1, _along * 2 - 1),
            child: Padding(
              padding: effDock == NavDock.left ? const EdgeInsets.only(left: _margin) : const EdgeInsets.only(right: _margin),
              child: AnimatedOpacity(
                duration: const Duration(milliseconds: 150),
                opacity: pillShown ? 1 : 0,
                child: SafeArea(child: _dragWrap(pill)),
              ),
            ),
          );
        }

        return Stack(
          key: _stackKey,
          children: [
            if (!_collapsed) expandedLayer,

            // Bulatan istirahat (collapsed). Tetap ter-mount saat drag (opacity 0)
            // agar recognizer pan-nya bertahan; yang terlihat = ghost yang ikut
            // jari di bawah.
            if (showBubbleRest)
              Align(
                alignment: bubbleAlign,
                child: Padding(
                  padding: bubblePad,
                  child: SafeArea(
                    child: Opacity(
                      opacity: _dragging ? 0 : 1,
                      child: GestureDetector(
                        // Bulatan: tap = mengembang; geser = pindah. opaque +
                        // pan menang lawan scroll konten di belakang.
                        behavior: HitTestBehavior.opaque,
                        onTap: _expand,
                        onPanStart: (d) => _beginDrag(d.globalPosition),
                        onPanUpdate: (d) => _moveDrag(d.globalPosition),
                        onPanEnd: (_) => _onDragEnd(size),
                        onPanCancel: () => _onDragEnd(size), // jaga-jaga: jangan nyangkut
                        child: _NavBubble(icon: widget.collapsedIcon),
                      ),
                    ),
                  ),
                ),
              ),

            // Bulatan mengikuti jari (visual saja) selama drag.
            if (_dragging && _dragLocal != null)
              Positioned(
                left: _dragLocal!.dx - _bubble / 2,
                top: _dragLocal!.dy - _bubble / 2,
                child: IgnorePointer(child: _NavBubble(icon: widget.collapsedIcon, dragging: true)),
              ),
          ],
        );
      },
    );
  }

  // Pill: long-press → collapse jadi bulatan (tap item tetap navigasi; tak ada
  // delay karena long-press ≠ tap). Pindah posisi dilakukan dengan menyeret
  // bulatan setelah collapse.
  Widget _dragWrap(Widget child) => GestureDetector(
        onLongPress: _collapse,
        child: child,
      );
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
        border: Border.all(color: Colors.white.withValues(alpha: 0.7), width: 2),
      ),
      child: Icon(icon, color: Colors.white, size: 24),
    );
  }
}
