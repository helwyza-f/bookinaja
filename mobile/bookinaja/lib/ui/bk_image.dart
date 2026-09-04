import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../theme.dart';
import '../utils/cdn_image.dart';

/// Gambar jaringan dengan **cache disk** (cached_network_image) + transform CDN
/// ([cdnImage]) + placeholder/fallback seragam. Ganti `Image.network` di seluruh
/// app: `Image.network` TIDAK punya cache disk sehingga gambar di-download ulang
/// tiap scroll/rebuild — biang "lag & kedip" di daftar (Discover, galeri, menu).
class BkImage extends StatelessWidget {
  const BkImage(
    this.url, {
    super.key,
    this.width,
    this.height,
    this.fit = BoxFit.cover,
    this.cdnWidth,
    this.error,
    this.radius = 0,
  });

  final String? url;
  final double? width;
  final double? height;
  final BoxFit fit;

  /// Lebar hint untuk transform CDN (WebP + resize di edge). Null = tanpa resize.
  final int? cdnWidth;

  /// Widget saat URL kosong / gagal muat. Default: kotak + ikon.
  final Widget? error;

  /// Bila > 0, gambar di-clip rounded (praktis untuk thumbnail).
  final double radius;

  @override
  Widget build(BuildContext context) {
    final raw = url?.trim() ?? '';
    Widget child;
    if (raw.isEmpty) {
      child = error ?? _fallback();
    } else {
      child = CachedNetworkImage(
        imageUrl: cdnImage(raw, width: cdnWidth),
        width: width,
        height: height,
        fit: fit,
        fadeInDuration: const Duration(milliseconds: 160),
        placeholder: (_, _) => Container(width: width, height: height, color: BK.card2),
        errorWidget: (_, _, _) => error ?? _fallback(),
      );
    }
    if (radius > 0) {
      return ClipRRect(borderRadius: BorderRadius.circular(radius), child: child);
    }
    return child;
  }

  Widget _fallback() => Container(
        width: width,
        height: height,
        color: BK.card2,
        alignment: Alignment.center,
        child: const Icon(Icons.image_outlined, color: BK.ink3, size: 22),
      );
}
