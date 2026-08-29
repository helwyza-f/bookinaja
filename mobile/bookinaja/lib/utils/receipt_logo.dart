import 'package:image/image.dart' as img;

/// Ubah gambar sumber menjadi logo **hitam-putih murni** siap cetak thermal.
///
/// Robust terhadap variasi format `image` 4.x: tidak memakai `grayscale()` atau
/// mutasi channel per-piksel (yang bisa memicu error pada gambar 1-channel /
/// tanpa alpha). Sebagai gantinya membangun gambar RGB baru dan menulis tiap
/// piksel via `setPixelRgb`.
///
/// PENTING: lebar output dipaksa **kelipatan 8**. `esc_pos_utils_plus` 2.0.4
/// punya bug di `_toRasterFormat` — bila lebar tak habis dibagi 8 ia memanggil
/// `insertAll` pada `List.filled` (fixed-length) → "Cannot add to a fixed-length
/// list". Menjaga lebar kelipatan 8 melewati cabang buggy itu sepenuhnya.
///
/// - Transparansi di-flatten ke putih (tak jadi blok hitam di kertas).
/// - Diperkecil agar muat ([maxW]×[maxH]) tanpa pernah memperbesar.
/// - Threshold luminance → 0/255 (tajam di printer 1-bit).
img.Image toThermalLogo(img.Image source, {int maxW = 360, int maxH = 240, int threshold = 145}) {
  var w = source.width;
  var h = source.height;
  // Skala agar muat (jangan pernah memperbesar).
  if (w > maxW || h > maxH) {
    final scale = (maxW / w) < (maxH / h) ? maxW / w : maxH / h;
    w = (w * scale).round();
    h = (h * scale).round();
  }
  // Bulatkan lebar ke kelipatan 8 (minimal 8) — lihat catatan bug di atas.
  w = (w ~/ 8) * 8;
  if (w < 8) w = 8;

  final resized = img.copyResize(source, width: w); // tinggi mengikuti rasio

  // Luminance tiap piksel (0..255) setelah composite di atas putih.
  double lumAt(int x, int y) {
    final p = resized.getPixel(x, y);
    final a = (p.a / p.maxChannelValue).clamp(0.0, 1.0);
    final r = p.r * a + 255 * (1 - a);
    final g = p.g * a + 255 * (1 - a);
    final b = p.b * a + 255 * (1 - a);
    return 0.299 * r + 0.587 * g + 0.114 * b;
  }

  // Deteksi background gelap dari 4 sudut. Bila gelap → invert supaya background
  // jadi putih (kertas) & desain jadi hitam — logo "terang di atas bg gelap"
  // (mis. logo biru/putih di kanvas hitam) tetap kebaca saat dicetak.
  final wLast = resized.width - 1;
  final hLast = resized.height - 1;
  final corners = (lumAt(0, 0) + lumAt(wLast, 0) + lumAt(0, hLast) + lumAt(wLast, hLast)) / 4;
  final invert = corners < 128;

  final out = img.Image(width: resized.width, height: resized.height, numChannels: 3);
  for (var y = 0; y < resized.height; y++) {
    for (var x = 0; x < resized.width; x++) {
      var v = lumAt(x, y) < threshold ? 0 : 255;
      if (invert) v = 255 - v;
      out.setPixelRgb(x, y, v, v, v);
    }
  }
  return out;
}
