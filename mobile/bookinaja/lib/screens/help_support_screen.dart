import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../config.dart';
import '../data/app_runtime_config.dart';
import '../theme.dart';
import '../ui/analytics.dart';
import '../ui/rate_service.dart';
import '../ui/toast.dart';

/// Pusat Bantuan & Dukungan aplikasi: kontak (WhatsApp/email), tautan panduan &
/// legal, FAQ ringkas, dan tombol beri rating. Dipakai owner maupun customer.
class HelpSupportScreen extends StatelessWidget {
  const HelpSupportScreen({super.key});

  Future<void> _launch(BuildContext context, String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    try {
      final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!ok && context.mounted) BkToast.error(context, 'Tidak bisa membuka');
    } catch (_) {
      if (context.mounted) BkToast.error(context, 'Tidak bisa membuka');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Bantuan & Dukungan',
            style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _section('Hubungi kami'),
          if (AppRuntimeConfig.instance.supportWhatsappEnabled)
            _tile(
              context,
              Icons.chat_outlined,
              'WhatsApp',
              'Chat tim dukungan',
              () {
                AnalyticsService.instance.log('support_contact', {'channel': 'whatsapp'});
                _launch(context,
                    'https://wa.me/${AppRuntimeConfig.instance.supportWhatsapp}?text=${Uri.encodeComponent('Halo, saya butuh bantuan Bookinaja.')}');
              },
            ),
          _tile(
            context,
            Icons.mail_outline,
            'Email',
            AppConfig.supportEmail,
            () {
              AnalyticsService.instance.log('support_contact', {'channel': 'email'});
              _launch(context,
                  'mailto:${AppConfig.supportEmail}?subject=${Uri.encodeComponent('Bantuan Bookinaja')}');
            },
          ),
          const SizedBox(height: 16),
          _section('Panduan & kebijakan'),
          _tile(context, Icons.menu_book_outlined, 'Dokumentasi', 'Panduan pemakaian',
              () => _launch(context, AppConfig.docsUrl)),
          _tile(context, Icons.privacy_tip_outlined, 'Kebijakan Privasi', 'Bagaimana data dikelola',
              () => _launch(context, AppConfig.privacyUrl)),
          _tile(context, Icons.description_outlined, 'Syarat & Ketentuan', 'Ketentuan layanan',
              () => _launch(context, AppConfig.termsUrl)),
          const SizedBox(height: 16),
          _section('Beri dukungan'),
          _tile(context, Icons.star_outline, 'Beri Rating', 'Nilai Bookinaja di toko aplikasi',
              () {
            AnalyticsService.instance.log('rate_app_tapped');
            RateService.instance.openStoreListing();
          }),
          const SizedBox(height: 20),
          _section('FAQ'),
          for (final f in _faqs) _FaqItem(q: f.$1, a: f.$2),
        ],
      ),
    );
  }

  Widget _section(String t) => Padding(
        padding: const EdgeInsets.only(bottom: 8, top: 4),
        child: Text(t.toUpperCase(), style: BKText.label),
      );

  Widget _tile(BuildContext context, IconData icon, String title, String? sub,
      VoidCallback onTap) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: BK.line),
      ),
      child: ListTile(
        leading: Icon(icon, color: BK.ink2),
        title: Text(title, style: BKText.bodyMd),
        subtitle: sub == null ? null : Text(sub, style: BKText.caption),
        trailing: const Icon(Icons.chevron_right, color: BK.ink3),
        onTap: onTap,
      ),
    );
  }

  static const List<(String, String)> _faqs = [
    (
      'Bagaimana cara mengubah metode/gateway pembayaran?',
      'Buka Setelan → Pembayaran & kebijakan. Untuk langganan Bookinaja, gateway diatur oleh tim platform.'
    ),
    (
      'Kenapa notifikasi tidak muncul?',
      'Pastikan izin notifikasi aktif di pengaturan HP, dan Anda sudah login. Coba buka ulang aplikasi bila baru saja login.'
    ),
    (
      'Bagaimana pelanggan memesan lewat QR meja?',
      'Aktifkan Pesan di Meja pada tenant, cetak QR meja, lalu pelanggan scan untuk memesan langsung dari meja.'
    ),
    (
      'Bagaimana menghubungi dukungan?',
      'Gunakan tombol WhatsApp atau Email di bagian atas halaman ini.'
    ),
  ];
}

class _FaqItem extends StatelessWidget {
  const _FaqItem({required this.q, required this.a});
  final String q;
  final String a;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: BK.line),
      ),
      child: Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          iconColor: BK.ink2,
          collapsedIconColor: BK.ink3,
          title: Text(q, style: BKText.bodyMd),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: Text(a, style: BKText.body),
            ),
          ],
        ),
      ),
    );
  }
}
