import 'package:flutter/material.dart';

/// Pose maskot Bookinaja. Nama = nama file di `assets/mascot/<pose>.webp`.
enum MascotPose {
  happy('happy', Icons.emoji_emotions_outlined),
  empty('empty', Icons.inbox_outlined),
  noResult('no_result', Icons.search_off_rounded),
  error('error', Icons.sentiment_dissatisfied_outlined),
  success('success', Icons.celebration_outlined),
  thinking('thinking', Icons.psychology_outlined),
  sleeping('sleeping', Icons.bedtime_outlined),
  working('working', Icons.storefront_outlined),
  locked('locked', Icons.lock_outline_rounded),
  explore('explore', Icons.travel_explore_rounded),
  inventoryEmpty('inventory_empty', Icons.inventory_2_outlined),
  upgrade('upgrade', Icons.workspace_premium_outlined);

  const MascotPose(this.file, this.fallbackIcon);
  final String file;
  final IconData fallbackIcon;

  String get asset => 'assets/mascot/$file.webp';
}

/// Menampilkan maskot untuk sebuah pose. Bila aset belum ada (folder/file
/// belum di-drop), otomatis fallback ke ikon garis - jadi UI tak pernah rusak
/// sebelum ilustrasi jadi. Warna [tint] hanya dipakai fallback ikon.
class Mascot extends StatelessWidget {
  const Mascot({super.key, required this.pose, this.size = 96, this.tint = const Color(0xFF8A93A8)}); // design-ok: aksen varian one-off

  final MascotPose pose;
  final double size;
  final Color tint;

  /// Ukuran maskot yang menyesuaikan tinggi viewport. Di layar pendek (tablet
  /// kecil / orientasi lanskap) maskot dibatasi agar tak makan ruang vertikal &
  /// memaksa scroll sebelum tombol utama terjangkau. Di potrait ponsel & tablet
  /// besar tinggi cukup → ukuran asli dipakai (hanya mengecil, tak membesar).
  ///
  /// Dipakai bersama oleh widget ini dan pembungkusnya (mis. AuthMascot yang
  /// mem-frame ring seukuran maskot) agar kotak & ilustrasi tetap sinkron.
  static double adaptiveSize(BuildContext context, double base) {
    final h = MediaQuery.sizeOf(context).height;
    // ~19% tinggi viewport: pada 640px → 122, pada 500px (lanskap sempit) → 95.
    final cap = h * 0.19;
    if (cap < base) {
      // Jangan terlalu kecil di layar sangat pendek.
      return cap < 64 ? 64 : cap;
    }
    return base;
  }

  @override
  Widget build(BuildContext context) {
    final s = adaptiveSize(context, size);
    return Image.asset(
      pose.asset,
      width: s,
      height: s,
      fit: BoxFit.contain,
      errorBuilder: (_, _, _) => _fallback(s),
    );
  }

  Widget _fallback(double s) {
    return Container(
      width: s,
      height: s,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: tint.withValues(alpha: .12),
        borderRadius: BorderRadius.circular(s * 0.28),
      ),
      child: Icon(pose.fallbackIcon, size: s * 0.5, color: tint),
    );
  }
}
