import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../theme.dart';
import '../ui/haptics.dart';

/// Tepi tempat nav ditambatkan.
enum NavDock { bottom, left, right }

/// Host gesture untuk floating nav (AssistiveTouch-style). Membungkus pill nav
/// dan menambah:
///  - Long-press → drag; nav mengikuti jari (bulatan) → lepas → snap ke tepi
///    terdekat (bawah / kiri / kanan). Pill tetap mengembang di tepi itu:
///    horizontal saat di bawah, rail vertikal saat di kiri/kanan.
///  - Double-tap Home → collapse jadi bulatan (bebaskan layar); tap bulatan →
///    mengembang lagi.
/// Dock, posisi (fraksi), & status collapse dipersist per [storageKey]
/// (mis. 'admin'/'customer') supaya bertahan lintas sesi & rotasi.
class FloatingNavHost extends StatefulWidget {
  const FloatingNavHost({
    super.key,
    required this.storageKey,
    required this.collapsedIcon,
    required this.pillBuilder,
    this.keyboardOpen = false,
  });

  final String storageKey;
  final IconData collapsedIcon;

  /// Membangun pill dengan [axis] sesuai dock (horizontal=bawah, vertical=sisi).
  /// [onHomeDoubleTap] harus dipasang ke tombol Home (index 0).
  final Widget Function(BuildContext context, {required VoidCallback onHomeDoubleTap, required Axis axis}) pillBuilder;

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
      });
    } catch (_) {/* default */}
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
    _save();
  }

  void _expand() {
    BkHaptic.light();
    setState(() => _collapsed = false);
    _save();
  }

  void _onDragStart(LongPressStartDetails d) {
    BkHaptic.selection();
    setState(() {
      _dragging = true;
      _dragLocal = _toLocal(d.globalPosition);
    });
  }

  void _onDragUpdate(LongPressMoveUpdateDetails d) {
    setState(() => _dragLocal = _toLocal(d.globalPosition));
  }

  void _onDragEnd(Size size) {
    final local = _dragLocal;
    if (local != null && size.width > 0 && size.height > 0) {
      // Jarak ke tiap tepi → pilih terdekat (bawah / kiri / kanan).
      final dLeft = local.dx;
      final dRight = size.width - local.dx;
      final dBottom = size.height - local.dy;
      NavDock dock;
      if (dBottom <= dLeft && dBottom <= dRight) {
        dock = NavDock.bottom;
      } else {
        dock = dLeft <= dRight ? NavDock.left : NavDock.right;
      }
      // Untuk sisi kiri/kanan: posisi vertikal dari jari (clamp agar tak melebihi
      // layar; rail vertikal cukup tinggi).
      final along = (local.dy / size.height).clamp(0.28, 0.72);
      setState(() {
        _dragging = false;
        _dock = dock;
        if (dock != NavDock.bottom) _along = along;
      });
    } else {
      setState(() => _dragging = false);
    }
    BkHaptic.selection();
    _save();
  }

  Alignment get _bubbleAlign => switch (_dock) {
        NavDock.bottom => const Alignment(0, 1),
        NavDock.left => Alignment(-1, _along * 2 - 1),
        NavDock.right => Alignment(1, _along * 2 - 1),
      };

  EdgeInsets get _bubblePad => switch (_dock) {
        NavDock.bottom => const EdgeInsets.only(bottom: _margin + 4),
        NavDock.left => const EdgeInsets.only(left: _margin),
        NavDock.right => const EdgeInsets.only(right: _margin),
      };

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, c) {
        final size = Size(c.maxWidth, c.maxHeight);
        final axis = _dock == NavDock.bottom ? Axis.horizontal : Axis.vertical;
        final showBubbleRest = _collapsed && !_dragging;
        final pillShown = !_collapsed && !_dragging;

        // Penempatan pill mengembang sesuai dock.
        final pill = widget.pillBuilder(context, onHomeDoubleTap: _collapse, axis: axis);
        Widget expandedLayer;
        if (_dock == NavDock.bottom) {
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
                  child: _dragWrap(size, pill),
                ),
              ),
            ),
          );
        } else {
          expandedLayer = Align(
            alignment: _dock == NavDock.left ? Alignment(-1, _along * 2 - 1) : Alignment(1, _along * 2 - 1),
            child: Padding(
              padding: _dock == NavDock.left ? const EdgeInsets.only(left: _margin) : const EdgeInsets.only(right: _margin),
              child: AnimatedOpacity(
                duration: const Duration(milliseconds: 150),
                opacity: pillShown ? 1 : 0,
                child: SafeArea(child: _dragWrap(size, pill)),
              ),
            ),
          );
        }

        return Stack(
          key: _stackKey,
          children: [
            if (!_collapsed) expandedLayer,

            // Bulatan istirahat (collapsed).
            if (showBubbleRest)
              Align(
                alignment: _bubbleAlign,
                child: Padding(
                  padding: _bubblePad,
                  child: SafeArea(
                    child: GestureDetector(
                      onTap: _expand,
                      onLongPressStart: _onDragStart,
                      onLongPressMoveUpdate: _onDragUpdate,
                      onLongPressEnd: (_) => _onDragEnd(size),
                      child: _NavBubble(icon: widget.collapsedIcon),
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

  // Bungkus pill dengan detektor long-press untuk memulai drag.
  Widget _dragWrap(Size size, Widget child) => GestureDetector(
        onLongPressStart: _onDragStart,
        onLongPressMoveUpdate: _onDragUpdate,
        onLongPressEnd: (_) => _onDragEnd(size),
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
