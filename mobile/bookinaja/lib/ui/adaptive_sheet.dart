import 'package:flutter/material.dart';

import '../theme.dart';
import 'responsive.dart';

/// Penyaji modal adaptif: di HP tampil sebagai bottom sheet (jangkauan jempol),
/// di TABLET/desktop tampil sebagai dialog ter-center dgn lebar terbatas (bottom
/// sheet yg melebar penuh terasa janggal di layar lebar — ikut Material 3).
///
/// API-nya meniru [showModalBottomSheet] agar bisa drop-in: cukup ganti nama
/// pemanggilan. Argumen khusus sheet (shape/enableDrag/dll) diabaikan di jalur
/// dialog, dan [constraints.maxHeight] dihormati bila di-set. Lebar dialog
/// default = [kContentMaxWidth] (sama dgn lebar konten global); picker kecil
/// pakai [maxWidth]: [kCompactDialogWidth].
Future<T?> showAdaptiveSheet<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  bool isScrollControlled = false,
  bool isDismissible = true,
  bool enableDrag = true,
  bool useSafeArea = false,
  Color? backgroundColor,
  Color? barrierColor,
  ShapeBorder? shape,
  BoxConstraints? constraints,
  Clip? clipBehavior,
  double maxWidth = kContentMaxWidth,
}) {
  if (isTabletDevice(context)) {
    final h = MediaQuery.of(context).size.height;
    final maxH = (constraints?.maxHeight.isFinite ?? false)
        ? constraints!.maxHeight
        : h * 0.88;
    return showDialog<T>(
      context: context,
      barrierDismissible: isDismissible,
      barrierColor: barrierColor ?? Colors.black54,
      builder: (ctx) => Dialog(
        backgroundColor: backgroundColor ?? BK.bg,
        insetPadding: const EdgeInsets.symmetric(horizontal: 40, vertical: 40),
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r20)),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: maxWidth, maxHeight: maxH),
          // Keyboard sudah ditangani oleh Dialog (menambah viewInsets ke
          // insetPadding-nya). JANGAN menambah padding lagi di sini — dulu bikin
          // isi terdorong dobel tinggi keyboard (field & tombol janggal/ketutup).
          child: builder(ctx),
        ),
      ),
    );
  }
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: isScrollControlled,
    isDismissible: isDismissible,
    enableDrag: enableDrag,
    useSafeArea: useSafeArea,
    backgroundColor: backgroundColor,
    barrierColor: barrierColor,
    shape: shape,
    constraints: constraints,
    clipBehavior: clipBehavior,
    builder: builder,
  );
}
