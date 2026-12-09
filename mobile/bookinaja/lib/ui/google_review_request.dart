import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../theme.dart';
import 'toast.dart';

String googleReviewUrl(String placeId) =>
    'https://search.google.com/local/writereview?placeid=${Uri.encodeQueryComponent(placeId)}';

/// Pesan ajakan ulasan Google - dikirim manual dari WhatsApp tenant sendiri.
String googleReviewMessage(String placeId, {String customerName = '', String tenantName = ''}) {
  final parts = customerName.trim().split(RegExp(r'\s+'));
  final name = parts.first.isNotEmpty ? parts.first : 'kak';
  final biz = tenantName.trim().isNotEmpty ? tenantName.trim() : 'kami';
  return 'Halo $name, terima kasih sudah berkunjung ke $biz 🙏\n\n'
      'Kalau berkenan, bantu kami dengan ulasan singkat di Google ya, cukup 1 menit:\n'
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
    // Satu baris minimalis: seluruh baris = aksi utama (kirim WA / salin
    // pesan), ikon salin di kanan utk salin pesan / link saja.
    void primary() => wa.isNotEmpty
        ? launchUrl(
            Uri.parse('https://wa.me/$wa?text=${Uri.encodeComponent(msg)}'),
            mode: LaunchMode.externalApplication,
          )
        : copyGoogleReview(context, msg, 'Pesan');
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Material(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r10),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: primary,
          child: Container(
            padding: const EdgeInsets.fromLTRB(12, 6, 2, 6),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(BK.r10),
              border: Border.all(color: BK.line),
            ),
            child: Row(children: [
              Container(
                width: 32,
                height: 32,
                decoration: const BoxDecoration(color: BK.goldSoft, shape: BoxShape.circle),
                child: const Icon(Icons.star_rounded, color: BK.gold, size: 18),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  wa.isNotEmpty ? 'Minta ulasan via WA' : 'Salin pesan ulasan',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.bodyN.copyWith(fontWeight: FontWeight.w700, color: BK.ink),
                ),
              ),
              PopupMenuButton<int>(
                tooltip: 'Salin',
                icon: const Icon(Icons.content_copy_rounded, size: 18, color: BK.ink3),
                onSelected: (v) => v == 0
                    ? copyGoogleReview(context, msg, 'Pesan')
                    : copyGoogleReview(context, googleReviewUrl(placeId), 'Link ulasan'),
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 0, child: Text('Salin pesan')),
                  PopupMenuItem(value: 1, child: Text('Salin link saja')),
                ],
              ),
              if (wa.isNotEmpty) const Icon(Icons.chevron_right_rounded, color: BK.ink3, size: 20),
              const SizedBox(width: 6),
            ]),
          ),
        ),
      ),
    );
  }
}
