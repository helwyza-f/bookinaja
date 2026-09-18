import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import '../theme.dart';

/// Header katalog (mis. search + chip filter) yang menyembunyikan diri saat
/// scroll turun & muncul saat scroll naik / di paling atas — pola kasir.
///
/// Header dirender sebagai overlay mengambang di atas [child] yang scrollable,
/// jadi hide/show tak menggeser layout. [child] WAJIB diberi padding atas
/// setara tinggi header ([reserveTop]) supaya item pertama tak tertutup saat
/// header tampil. Empty/error state non-scroll aman (header diam terlihat).
class ScrollHideHeader extends StatefulWidget {
  const ScrollHideHeader({
    super.key,
    required this.header,
    required this.child,
    this.background,
  });

  final Widget header;
  final Widget child;
  final Color? background;

  @override
  State<ScrollHideHeader> createState() => _ScrollHideHeaderState();
}

class _ScrollHideHeaderState extends State<ScrollHideHeader> {
  bool _visible = true;

  bool _onScroll(UserScrollNotification n) {
    final dir = n.direction;
    if (dir == ScrollDirection.reverse && _visible) {
      setState(() => _visible = false);
    } else if (dir == ScrollDirection.forward && !_visible) {
      setState(() => _visible = true);
    } else if (n.metrics.pixels <= 0 && !_visible) {
      setState(() => _visible = true);
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        Positioned.fill(
          child: NotificationListener<UserScrollNotification>(
            onNotification: _onScroll,
            child: widget.child,
          ),
        ),
        Positioned(
          top: 0,
          left: 0,
          right: 0,
          child: IgnorePointer(
            ignoring: !_visible,
            child: AnimatedSlide(
              duration: const Duration(milliseconds: 200),
              curve: Curves.easeOut,
              offset: _visible ? Offset.zero : const Offset(0, -1),
              child: AnimatedOpacity(
                duration: const Duration(milliseconds: 160),
                opacity: _visible ? 1 : 0,
                child: ColoredBox(
                  color: widget.background ?? BK.bg,
                  child: widget.header,
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
