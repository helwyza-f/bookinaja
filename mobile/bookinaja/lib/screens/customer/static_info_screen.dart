import 'package:flutter/material.dart';
import '../../theme.dart';

/// Satu blok konten pada [StaticInfoScreen]: judul opsional + isi paragraf.
class InfoSection {
  const InfoSection({this.heading, required this.body});
  final String? heading;
  final String body;
}

/// Layar informasi statis reusable (Bantuan, Syarat & Ketentuan, Kebijakan
/// Privasi, Tentang). Konten diisi lewat daftar [InfoSection] agar satu layar
/// melayani banyak halaman tanpa duplikasi widget.
class StaticInfoScreen extends StatelessWidget {
  const StaticInfoScreen({super.key, required this.title, required this.sections, this.footer});

  final String title;
  final List<InfoSection> sections;
  final String? footer;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 40),
        children: [
          for (final s in sections) ...[
            if (s.heading != null) ...[
              Text(s.heading!, style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
            ],
            Text(s.body, style: BKText.bodyN.copyWith(height: 1.6)),
            const SizedBox(height: 20),
          ],
          if (footer != null) ...[
            const Divider(color: BK.line),
            const SizedBox(height: 10),
            Text(footer!, style: BKText.captionN.copyWith(height: 1.5)),
          ],
        ],
      ),
    );
  }
}
