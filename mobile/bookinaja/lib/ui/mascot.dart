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
  locked('locked', Icons.lock_outline_rounded);

  const MascotPose(this.file, this.fallbackIcon);
  final String file;
  final IconData fallbackIcon;

  String get asset => 'assets/mascot/$file.webp';
}

/// Menampilkan maskot untuk sebuah pose. Bila aset belum ada (folder/file
/// belum di-drop), otomatis fallback ke ikon garis — jadi UI tak pernah rusak
/// sebelum ilustrasi jadi. Warna [tint] hanya dipakai fallback ikon.
class Mascot extends StatelessWidget {
  const Mascot({super.key, required this.pose, this.size = 96, this.tint = const Color(0xFF8A93A8)}); // design-ok: aksen varian one-off

  final MascotPose pose;
  final double size;
  final Color tint;

  @override
  Widget build(BuildContext context) {
    return Image.asset(
      pose.asset,
      width: size,
      height: size,
      fit: BoxFit.contain,
      errorBuilder: (_, _, _) => _fallback(),
    );
  }

  Widget _fallback() {
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: tint.withValues(alpha: .12),
        borderRadius: BorderRadius.circular(size * 0.28),
      ),
      child: Icon(pose.fallbackIcon, size: size * 0.5, color: tint),
    );
  }
}
