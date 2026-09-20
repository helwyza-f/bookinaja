import 'package:flutter/material.dart';
import '../theme.dart';

/// Dialog tengah standar app: lebar dibatasi (tak melar penuh di tablet),
/// kartu + sudut membulat konsisten. Gunakan untuk SEMUA center dialog.
class BkDialog extends StatelessWidget {
  final Widget child;
  final EdgeInsets padding;
  final double maxWidth;
  final double? maxHeightFactor; // fraksi tinggi layar (mis. 0.7) bila konten panjang
  final Color? backgroundColor;

  const BkDialog({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.fromLTRB(20, 20, 20, 16),
    this.maxWidth = 420,
    this.maxHeightFactor,
    this.backgroundColor,
  });

  @override
  Widget build(BuildContext context) {
    final maxH = maxHeightFactor == null
        ? double.infinity
        : MediaQuery.of(context).size.height * maxHeightFactor!;
    return Dialog(
      backgroundColor: backgroundColor ?? BK.card,
      insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth, maxHeight: maxH),
        child: Padding(padding: padding, child: child),
      ),
    );
  }
}
