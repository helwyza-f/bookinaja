import '../config.dart';

/// Bungkus URL aset (Cloudflare R2 + custom domain) dengan **Image
/// Transformations** (`/cdn-cgi/image/...`) agar diserve **WebP** + di-resize
/// di edge — mengecilkan payload gambar tanpa pipeline server & tanpa simpan
/// varian. Transform terjadi di CDN, jadi manfaatnya terasa di app (Image.network
/// cukup memuat URL hasil).
///
/// Catatan format: sengaja `format=webp` (bukan `auto`). Flutter tak selalu
/// mengirim header `Accept: image/webp` sehingga `auto` bisa balik ke format
/// asli; dan Flutter tak bisa decode AVIF. WebP didecode native di iOS/Android/
/// Web → aman & pasti hemat.
///
/// Hanya URL aset milik kita yang di-rewrite. URL lain (data:, host asing, atau
/// yang sudah ditransform) dikembalikan apa adanya.
String cdnImage(
  String? url, {
  int? width,
  int quality = 75,
  String fit = 'cover',
  double dpr = 2,
}) {
  final raw = url?.trim() ?? '';
  if (raw.isEmpty) return raw;
  // Opt-in: transform hanya bila CDN_HOST diset (menandakan Image
  // Transformations sudah AKTIF di Cloudflare). Tanpa itu, `/cdn-cgi/image/`
  // justru error—bukan fallback—jadi kembalikan URL asli agar tak merusak.
  final host = AppConfig.cdnHost;
  if (host.isEmpty) return raw;
  final uri = Uri.tryParse(raw);
  if (uri == null || !(uri.scheme == 'http' || uri.scheme == 'https')) return raw;
  if (uri.host != host) return raw; // hanya aset di host CDN kita
  if (uri.path.contains('/cdn-cgi/image/')) return raw; // sudah ditransform

  final opts = <String>[
    if (width != null && width > 0) 'width=${(width * dpr).round()}',
    'quality=$quality',
    'format=webp',
    'fit=$fit',
  ].join(',');

  // Sisipkan /cdn-cgi/image/<opts> tepat sebelum path aset.
  return uri.replace(path: '/cdn-cgi/image/$opts${uri.path}').toString();
}
