import 'package:flutter/material.dart';
import '../theme.dart';
import 'haptics.dart';
import 'sound.dart';
import 'mascot.dart';

enum BkStatusKind { success, error, warning, info }

extension _StatusStyle on BkStatusKind {
  Color get color => switch (this) {
        BkStatusKind.success => BK.live,
        BkStatusKind.error => BK.crit,
        BkStatusKind.warning => BK.pend,
        BkStatusKind.info => BK.accent,
      };
  Color get soft => switch (this) {
        BkStatusKind.success => BK.liveSoft,
        BkStatusKind.error => BK.critSoft,
        BkStatusKind.warning => BK.pendSoft,
        BkStatusKind.info => BK.accentSoft,
      };
  MascotPose get mascot => switch (this) {
        BkStatusKind.success => MascotPose.success,
        BkStatusKind.error => MascotPose.error,
        BkStatusKind.warning => MascotPose.thinking,
        BkStatusKind.info => MascotPose.happy,
      };
  IconData get icon => switch (this) {
        BkStatusKind.success => Icons.check_rounded,
        BkStatusKind.error => Icons.close_rounded,
        BkStatusKind.warning => Icons.priority_high_rounded,
        BkStatusKind.info => Icons.info_outline_rounded,
      };
  void feedback() {
    switch (this) {
      case BkStatusKind.success:
        BkHaptic.success();
        BkSound.play(BkSoundEvent.success);
      case BkStatusKind.error:
        BkHaptic.error();
        BkSound.play(BkSoundEvent.error);
      case BkStatusKind.warning:
        BkHaptic.warning();
      case BkStatusKind.info:
        BkHaptic.light();
    }
  }
}

/// Sistem status terpusat - sheet/dialog konsisten untuk success/error/warning/
/// info, lengkap dengan maskot (fallback ikon), haptic, & suara sesuai jenis.
class BkStatus {
  BkStatus._();

  /// Bottom sheet status. Memicu haptic + suara saat muncul. [content] opsional
  /// untuk menyisipkan rincian (mis. rincian pembayaran) di atas tombol.
  static Future<T?> sheet<T>(
    BuildContext context, {
    required BkStatusKind kind,
    required String title,
    String? message,
    Widget? content,
    String primaryLabel = 'Selesai',
    T? primaryResult,
    String? secondaryLabel,
    T? secondaryResult,
    bool useMascot = true,
  }) {
    kind.feedback();
    // Tablet (sisi terpendek >= 600) → dialog di tengah; HP → bottom sheet.
    final tablet = MediaQuery.sizeOf(context).shortestSide >= 600;
    Widget body(BuildContext sheetCtx) => SafeArea(
        child: Padding(
          padding: EdgeInsets.fromLTRB(20, tablet ? 22 : 14, 20, 18),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            if (!tablet) ...[
              Container(width: 40, height: 4, decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.r4))),
              const SizedBox(height: 16),
            ],
            _badge(kind, useMascot),
            const SizedBox(height: 14),
            Text(title, textAlign: TextAlign.center,
                style: BKText.h2.copyWith(fontWeight: FontWeight.w900)),
            if (message != null) ...[
              const SizedBox(height: 6),
              Text(message, textAlign: TextAlign.center,
                  style: BKText.bodyMdN.copyWith(color: BK.ink3, height: 1.4)),
            ],
            if (content != null) ...[const SizedBox(height: 16), content],
            const SizedBox(height: 18),
            Row(children: [
              if (secondaryLabel != null) ...[
                Expanded(
                  child: SizedBox(
                    height: 50,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: BK.ink,
                        side: const BorderSide(color: BK.line),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                      ),
                      onPressed: () => Navigator.of(sheetCtx).pop(secondaryResult),
                      child: FittedBox(fit: BoxFit.scaleDown, child: Text(secondaryLabel, style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800))),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: SizedBox(
                  height: 50,
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                    ),
                    onPressed: () => Navigator.of(sheetCtx).pop(primaryResult),
                    child: FittedBox(fit: BoxFit.scaleDown, child: Text(primaryLabel, style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800, color: Colors.white))),
                  ),
                ),
              ),
            ]),
          ]),
        ),
      );
    if (tablet) {
      return showDialog<T>(
        context: context,
        builder: (dCtx) => Dialog(
          backgroundColor: BK.card,
          insetPadding: const EdgeInsets.all(24),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rLg)),
          child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 420), child: body(dCtx)),
        ),
      );
    }
    return showModalBottomSheet<T>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      constraints: const BoxConstraints(maxWidth: 460),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
      builder: body,
    );
  }

  static Widget _badge(BkStatusKind kind, bool useMascot) {
    if (useMascot) {
      return Container(
        width: 96, height: 96,
        decoration: BoxDecoration(color: kind.soft, shape: BoxShape.circle),
        alignment: Alignment.center,
        child: Mascot(pose: kind.mascot, size: 78, tint: kind.color),
      );
    }
    return Container(
      width: 72, height: 72,
      decoration: BoxDecoration(color: kind.soft, shape: BoxShape.circle),
      child: Icon(kind.icon, color: kind.color, size: 38),
    );
  }
}
