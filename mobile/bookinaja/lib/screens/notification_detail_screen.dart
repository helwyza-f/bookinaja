import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/app_notification.dart';
import '../theme.dart';
import '../utils/cdn_image.dart';
import '../ui/deep_link_service.dart';
import '../ui/toast.dart';
import '../utils/biz_time.dart';

/// Detail sebuah notifikasi - dipakai sebagai fallback saat notif tidak menuju
/// screen tertentu (mis. broadcast platform), atau saat notif hanya membawa
/// tautan web. Menampilkan gambar (opsional), judul, isi, dan tombol aksi.
class NotificationDetailScreen extends StatelessWidget {
  final AppNotification notification;
  const NotificationDetailScreen({super.key, required this.notification});

  bool _isInternal(Uri u) =>
      u.scheme == 'bookinaja' ||
      (u.host.isNotEmpty && u.host.endsWith('bookinaja.com'));

  Future<void> _openLink(BuildContext context) async {
    final raw = notification.linkUrl;
    final uri = Uri.tryParse(raw);
    if (uri == null) return;
    if (_isInternal(uri)) {
      DeepLinkService.instance.handleUri(uri);
      return;
    }
    try {
      final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!ok && context.mounted) {
        BkToast.error(context, 'Tidak bisa membuka tautan');
      }
    } catch (_) {
      if (context.mounted) BkToast.error(context, 'Tidak bisa membuka tautan');
    }
  }

  @override
  Widget build(BuildContext context) {
    final n = notification;
    final img = n.imageUrl;
    final hasLink = n.linkUrl.isNotEmpty;
    final isInternalLink =
        hasLink && _isInternal(Uri.tryParse(n.linkUrl) ?? Uri());

    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Notifikasi',
            style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (img.isNotEmpty)
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: Image.network(
                cdnImage(img, width: 800),
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => const SizedBox.shrink(),
              ),
            ),
          if (img.isNotEmpty) const SizedBox(height: 16),
          Text(n.title, style: BKText.h1),
          const SizedBox(height: 6),
          Text(
            _formatTime(n.createdAt),
            style: BKText.caption,
          ),
          const SizedBox(height: 14),
          if (n.body.isNotEmpty)
            SelectableText(n.body, style: BKText.body),
          if (hasLink) ...[
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: () => _openLink(context),
                icon: Icon(isInternalLink
                    ? Icons.arrow_forward_rounded
                    : Icons.open_in_new_rounded),
                label: Text(isInternalLink ? 'Buka Halaman' : 'Buka Tautan'),
              ),
            ),
          ],
        ],
      ),
    );
  }

  static String _formatTime(DateTime d) {
    final l = d.biz;
    String two(int v) => v.toString().padLeft(2, '0');
    return '${two(l.day)}/${two(l.month)}/${l.year} ${two(l.hour)}:${two(l.minute)}';
  }
}
