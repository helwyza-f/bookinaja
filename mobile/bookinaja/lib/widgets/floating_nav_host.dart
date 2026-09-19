import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../theme.dart';
import '../ui/haptics.dart';

/// Host gesture untuk floating nav (AssistiveTouch-style). Membungkus pill nav
/// dan menambah:
///  - Double-tap tombol Home → collapse pill jadi bulatan (bebaskan layar).
///  - Long-press → drag; nav jadi bulatan mengikuti jari → lepas → snap ke tepi
///    terdekat (kiri/kanan), posisi vertikal bebas.
///  - Tap bulatan → mengembang lagi jadi pill.
/// Posisi & status collapse dipersist per [storageKey] (mis. 'admin'/'customer')
/// supaya bertahan lintas sesi & rotasi (disimpan sebagai fraksi layar).
class FloatingNavHost extends StatefulWidget {
  const FloatingNavHost({
    super.key,
    required this.storageKey,
    required this.collapsedIcon,
    required this.pillBuilder,
    this.keyboardOpen = false,
  });

  final String storageKey;

  /// Ikon yang tampil di bulatan saat collapse (biasanya ikon tab aktif).
  final IconData collapsedIcon;

  /// Membangun pill; [onHomeDoubleTap] harus dipasang ke tombol Home (index 0)
  /// agar double-tap meng-collapse.
  final Widget Function(BuildContext context, {required VoidCallback onHomeDoubleTap}) pillBuilder;

  /// Keyboard terbuka → pill disembunyikan (navigasi tak relevan saat mengetik).
  final bool keyboardOpen;

  @override
  State<FloatingNavHost> createState() => _FloatingNavHostState();
}

class _FloatingNavHostState extends State<FloatingNavHost> {
  static const double _bubble = 56; // diameter bulatan
  static const double _margin = 12; // jarak bulatan dari tepi

  final GlobalKey _stackKey = GlobalKey();

  bool _collapsed = false;
  bool _dragging = false;
  // Pusat bulatan sebagai fraksi (0..1) dari area host — tahan rotasi.
  double _fx = 0.94;
  double _fy = 0.72;
  Offset? _dragLocal; // posisi jari (lokal) selama drag

  String get _kC => '${widget.storageKey}_nav_collapsed';
  String get _kX => '${widget.storageKey}_nav_fx';
  String get _kY => '${widget.storageKey}_nav_fy';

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
        _collapsed = p.getBool(_kC) ?? false;
        _fx = p.getDouble(_kX) ?? _fx;
        _fy = p.getDouble(_kY) ?? _fy;
      });
    } catch (_) {/* default dipakai */}
  }

  Future<void> _save() async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setBool(_kC, _collapsed);
      await p.setDouble(_kX, _fx);
      await p.setDouble(_kY, _fy);
    } catch (_) {/* best-effort */}
  }

  Offset _toLocal(Offset global) {
    final box = _stackKey.currentContext?.findRenderObject() as RenderBox?;
    if (box == null) return global;
    return box.globalToLocal(global);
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
    setState(() {
      _dragging = false;
      _collapsed = true; // hasil drag selalu bulatan di tepi
    });
    if (local != null && size.width > 0 && size.height > 0) {
      // Snap horizontal ke tepi terdekat; vertikal bebas (di-clamp aman).
      final toLeft = local.dx < size.width / 2;
      final cx = toLeft ? (_margin + _bubble / 2) : (size.width - _margin - _bubble / 2);
      final minY = _margin + _bubble / 2 + MediaQuery.of(context).viewPadding.top;
      final maxY = size.height - _margin - _bubble / 2 - MediaQuery.of(context).viewPadding.bottom;
      final cy = local.dy.clamp(minY, maxY);
      _fx = (cx / size.width).clamp(0.0, 1.0);
      _fy = (cy / size.height).clamp(0.0, 1.0);
    }
    BkHaptic.selection();
    _save();
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, c) {
        final size = Size(c.maxWidth, c.maxHeight);
        final showBubbleRest = _collapsed && !_dragging;
        final pillVisible = !_collapsed && !widget.keyboardOpen;
        return Stack(
          key: _stackKey,
          children: [
            // PILL — tetap ter-mount selama tak collapsed (agar recognizer
            // long-press miliknya bertahan sepanjang drag); disembunyikan saat
            // sedang di-drag (visual bulatan yang mengikuti jari di atas).
            if (!_collapsed)
              Align(
                alignment: Alignment.bottomCenter,
                child: IgnorePointer(
                  ignoring: widget.keyboardOpen,
                  child: AnimatedSlide(
                    duration: const Duration(milliseconds: 200),
                    curve: Curves.easeOut,
                    offset: widget.keyboardOpen ? const Offset(0, 2) : Offset.zero,
                    child: AnimatedOpacity(
                      duration: const Duration(milliseconds: 150),
                      opacity: (pillVisible && !_dragging) ? 1 : 0,
                      child: GestureDetector(
                        onLongPressStart: _onDragStart,
                        onLongPressMoveUpdate: _onDragUpdate,
                        onLongPressEnd: (_) => _onDragEnd(size),
                        child: widget.pillBuilder(context, onHomeDoubleTap: _collapse),
                      ),
                    ),
                  ),
                ),
              ),

            // BULATAN ISTIRAHAT — saat collapsed & tak sedang drag.
            if (showBubbleRest)
              Positioned(
                left: (_fx * size.width - _bubble / 2).clamp(_margin, size.width - _bubble - _margin),
                top: (_fy * size.height - _bubble / 2).clamp(_margin, size.height - _bubble - _margin),
                child: GestureDetector(
                  onTap: _expand,
                  onLongPressStart: _onDragStart,
                  onLongPressMoveUpdate: _onDragUpdate,
                  onLongPressEnd: (_) => _onDragEnd(size),
                  child: _NavBubble(icon: widget.collapsedIcon),
                ),
              ),

            // BULATAN MENGIKUTI JARI — hanya visual selama drag.
            if (_dragging && _dragLocal != null)
              Positioned(
                left: (_dragLocal!.dx - _bubble / 2),
                top: (_dragLocal!.dy - _bubble / 2),
                child: IgnorePointer(child: _NavBubble(icon: widget.collapsedIcon, dragging: true)),
              ),
          ],
        );
      },
    );
  }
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
