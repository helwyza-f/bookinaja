import 'package:flutter/material.dart';

import '../theme.dart';
import 'responsive.dart';

/// Bingkai isi modal untuk [showAdaptiveSheet].
///
/// HP → tampil sebagai bottom sheet: drag handle, sudut atas melengkung, dan
/// padding keyboard (viewInsets). TABLET → isi dialog ter-center: tanpa handle
/// & tanpa padding keyboard (sudah ditangani Dialog — kalau ditambah lagi isi
/// terdorong dobel). Judul/subjudul opsional supaya semua sheet seragam.
class BkSheetFrame extends StatelessWidget {
  final String? title;
  final String? subtitle;
  final Widget child;

  /// true = isi dibungkus SingleChildScrollView (form). false = anak mengatur
  /// scroll sendiri (mis. ListView di dalam [BkDraggableSheet]).
  final bool scrollable;
  final Color color;

  const BkSheetFrame({
    super.key,
    this.title,
    this.subtitle,
    required this.child,
    this.scrollable = true,
    this.color = BK.card,
  });

  @override
  Widget build(BuildContext context) {
    final tablet = isTabletDevice(context);
    final kb = tablet ? 0.0 : MediaQuery.viewInsetsOf(context).bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: kb),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: color,
          borderRadius: tablet ? null : const BorderRadius.vertical(top: Radius.circular(BK.r20)),
        ),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: EdgeInsets.fromLTRB(20, tablet ? 20 : 12, 20, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (!tablet) ...[
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r2)),
                    ),
                  ),
                  const SizedBox(height: 14),
                ],
                if (title != null) Text(title!, style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
                if (subtitle != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(subtitle!, style: BKText.hintN),
                  ),
                if (title != null || subtitle != null) const SizedBox(height: 16),
                Flexible(child: scrollable ? SingleChildScrollView(child: child) : child),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Pengganti [DraggableScrollableSheet] yang aman di dialog tablet: HP tetap
/// bisa ditarik; tablet memakai tinggi tetap (75% layar) dgn isi ter-scroll.
class BkDraggableSheet extends StatefulWidget {
  final Widget Function(BuildContext context, ScrollController scroll) builder;
  final double initialChildSize;
  final double minChildSize;
  final double maxChildSize;

  const BkDraggableSheet({
    super.key,
    required this.builder,
    this.initialChildSize = 0.7,
    this.minChildSize = 0.4,
    this.maxChildSize = 0.92,
  });

  @override
  State<BkDraggableSheet> createState() => _BkDraggableSheetState();
}

class _BkDraggableSheetState extends State<BkDraggableSheet> {
  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (isTabletDevice(context)) {
      return SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.75,
        child: widget.builder(context, _scroll),
      );
    }
    return DraggableScrollableSheet(
      initialChildSize: widget.initialChildSize,
      minChildSize: widget.minChildSize,
      maxChildSize: widget.maxChildSize,
      expand: false,
      builder: widget.builder,
    );
  }
}
