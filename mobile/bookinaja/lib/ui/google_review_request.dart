import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../theme.dart';
import 'toast.dart';

String googleReviewUrl(String placeId) =>
    'https://search.google.com/local/writereview?placeid=${Uri.encodeQueryComponent(placeId)}';

/// Pesan ajakan ulasan Google — dikirim manual dari WhatsApp tenant sendiri.
String googleReviewMessage(String placeId, {String customerName = '', String tenantName = ''}) {
  final parts = customerName.trim().split(RegExp(r'\s+'));
  final name = parts.first.isNotEmpty ? parts.first : 'kak';
  final biz = tenantName.trim().isNotEmpty ? tenantName.trim() : 'kami';
  return 'Halo $name, terima kasih sudah berkunjung ke $biz 🙏\n\n'
      'Kalau berkenan, bantu kami dengan ulasan singkat di Google ya — cukup 1 menit:\n'
      '${googleReviewUrl(placeId)}\n\n'
      'Terima kasih banyak! ⭐';
}

Future<void> copyGoogleReview(BuildContext context, String text, String label) async {
  await Clipboard.setData(ClipboardData(text: text));
  if (context.mounted) BkToast.success(context, '$label disalin');
}

/// CTA "Minta ulasan Google" di booking selesai. Tak bergantung WA otomatis:
/// buka WhatsApp tenant dgn pesan terisi, atau salin pesan / link.
class GoogleReviewRequest extends StatelessWidget {
  const GoogleReviewRequest({
    super.key,
    required this.placeId,
    this.customerName = '',
    this.customerPhone = '',
    this.tenantName = '',
  });

  final String placeId;
  final String customerName;
  final String customerPhone;
  final String tenantName;

  String get _wa {
    var d = customerPhone.replaceAll(RegExp(r'\D'), '');
    if (d.startsWith('0')) d = '62${d.substring(1)}';
    return d.length >= 9 ? d : '';
  }

  @override
  Widget build(BuildContext context) {
    if (placeId.isEmpty) return const SizedBox.shrink();
    final msg = googleReviewMessage(placeId, customerName: customerName, tenantName: tenantName);
    final wa = _wa;
    return Container(
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.r10)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            const Icon(Icons.star_rounded, color: BK.gold, size: 18),
            const SizedBox(width: 6),
            Text('Minta ulasan Google', style: BKText.bodyN.copyWith(fontWeight: FontWeight.w800)),
          ]),
          const SizedBox(height: 2),
          Text(
            'Kirim link ulasan ke ${customerName.trim().isNotEmpty ? customerName.trim() : 'pelanggan'} dari WhatsApp kamu sendiri.',
            style: BKText.captionN,
          ),
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 8, children: [
            if (wa.isNotEmpty)
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: BK.live),
                onPressed: () => launchUrl(
                  Uri.parse('https://wa.me/$wa?text=${Uri.encodeComponent(msg)}'),
                  mode: LaunchMode.externalApplication,
                ),
                icon: const Icon(Icons.chat_rounded, size: 16),
                label: const Text('Kirim via WhatsApp'),
              ),
            OutlinedButton.icon(
              onPressed: () => copyGoogleReview(context, msg, 'Pesan'),
              icon: const Icon(Icons.copy_rounded, size: 16),
              label: const Text('Salin pesan'),
            ),
            TextButton(
              onPressed: () => copyGoogleReview(context, googleReviewUrl(placeId), 'Link ulasan'),
              child: const Text('Salin link saja'),
            ),
          ]),
        ],
      ),
    );
  }
}
