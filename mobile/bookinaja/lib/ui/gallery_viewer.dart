import 'package:flutter/material.dart';

import '../theme.dart';
import '../utils/cdn_image.dart';

/// Penampil galeri layar-penuh yang bisa DI-SWIPE antar foto (PageView) +
/// zoom (InteractiveViewer) + penghitung "i / n". Pengganti lightbox 1-gambar
/// yang lama. Reusable — dipakai di halaman tenant, detail resource, dst.
///
/// Pakai: `GalleryViewer.open(context, images, index: i)`.
class GalleryViewer extends StatefulWidget {
  const GalleryViewer({super.key, required this.images, this.initialIndex = 0});
  final List<String> images;
  final int initialIndex;

  static Future<void> open(BuildContext context, List<String> images, {int index = 0}) {
    final imgs = images.where((e) => e.trim().isNotEmpty).toList();
    if (imgs.isEmpty) return Future<void>.value();
    return Navigator.of(context).push(MaterialPageRoute(
      fullscreenDialog: true,
      builder: (_) => GalleryViewer(images: imgs, initialIndex: index.clamp(0, imgs.length - 1)),
    ));
  }

  @override
  State<GalleryViewer> createState() => _GalleryViewerState();
}

class _GalleryViewerState extends State<GalleryViewer> {
  late final PageController _pc = PageController(initialPage: widget.initialIndex);
  late int _i = widget.initialIndex;

  @override
  void dispose() {
    _pc.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final n = widget.images.length;
    return Scaffold(
      backgroundColor: Colors.black,
      body: SafeArea(
        child: Stack(
          children: [
            PageView.builder(
              controller: _pc,
              onPageChanged: (i) => setState(() => _i = i),
              itemCount: n,
              itemBuilder: (_, i) => InteractiveViewer(
                minScale: 1,
                maxScale: 4,
                child: Center(
                  child: Image.network(
                    cdnImage(widget.images[i], width: 1080),
                    fit: BoxFit.contain,
                    loadingBuilder: (ctx, child, progress) => progress == null
                        ? child
                        : const Center(
                            child: SizedBox(
                              width: 26, height: 26,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white70),
                            ),
                          ),
                    errorBuilder: (_, _, _) =>
                        const Icon(Icons.broken_image_outlined, size: 48, color: Colors.white70),
                  ),
                ),
              ),
            ),
            Positioned(
              left: 8, top: 8,
              child: Material(
                color: Colors.transparent,
                child: IconButton(
                  onPressed: () => Navigator.of(context).maybePop(),
                  icon: const Icon(Icons.close_rounded, color: Colors.white),
                ),
              ),
            ),
            if (n > 1)
              Positioned(
                top: 14, left: 0, right: 0,
                child: Center(
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.5),
                      borderRadius: BorderRadius.circular(BK.rPill),
                    ),
                    child: Text('${_i + 1} / $n',
                        style: BKText.bodySm.copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
