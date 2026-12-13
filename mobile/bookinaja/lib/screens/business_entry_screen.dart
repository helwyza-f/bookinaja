import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/auth_kit.dart';
import '../ui/toast.dart';
import 'login_screen.dart';
import 'signup_screen.dart';

/// Pintu masuk app khusus bisnis (AppPolicy.customerApp = false). Tiga jalur:
/// daftar bisnis, masuk, atau coba tenant demo tanpa daftar (juga dipakai
/// reviewer App Store). Pelanggan memesan lewat website bisnis, bukan app ini.
class BusinessEntryScreen extends StatelessWidget {
  const BusinessEntryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return BkAuthScaffold(
      title: 'Kelola booking & kasir\nbisnismu',
      subtitle: 'Jadwal, booking, kasir, pelanggan, dan laporan dalam satu aplikasi.',
      mascotSize: 112,
      fields: [
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: BK.accent,
            minimumSize: const Size.fromHeight(52),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
          ),
          onPressed: () => Navigator.of(context)
              .push(MaterialPageRoute(builder: (_) => const SignupScreen())),
          child: Text('Daftar bisnis gratis', style: BKText.title.copyWith(color: Colors.white)),
        ),
        const SizedBox(height: 12),
        OutlinedButton(
          style: OutlinedButton.styleFrom(
            minimumSize: const Size.fromHeight(52),
            side: const BorderSide(color: BK.line),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
          ),
          onPressed: () => Navigator.of(context)
              .push(MaterialPageRoute(builder: (_) => const LoginScreen())),
          child: Text('Masuk', style: BKText.title.copyWith(color: BK.ink)),
        ),
      ],
      footer: Column(
        children: [
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: BK.accent),
            onPressed: () => _openDemoSheet(context),
            icon: const Icon(Icons.play_circle_outline, size: 18),
            label: const Text('Coba demo tanpa daftar',
                style: TextStyle(fontWeight: FontWeight.w800)),
          ),
          const SizedBox(height: 2),
          Text(
            'Pelangganmu booking lewat website bisnismu, tanpa perlu install app.',
            textAlign: TextAlign.center,
            style: BKText.captionN.copyWith(color: BK.ink3),
          ),
        ],
      ),
    );
  }

  void _openDemoSheet(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.bg,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      builder: (_) => const _DemoPickerSheet(),
    );
  }
}

class _DemoPickerSheet extends StatefulWidget {
  const _DemoPickerSheet();

  @override
  State<_DemoPickerSheet> createState() => _DemoPickerSheetState();
}

class _DemoPickerSheetState extends State<_DemoPickerSheet> {
  late final Future<List<Map<String, dynamic>>> _future =
      context.read<AuthController>().demoTenants();
  String? _opening;

  Future<void> _open(Map<String, dynamic> d) async {
    final slug = '${d['slug'] ?? ''}';
    final name = '${d['name'] ?? slug}';
    if (slug.isEmpty || _opening != null) return;
    setState(() => _opening = slug);
    final auth = context.read<AuthController>();
    final ok = await auth.loginDemo(slug, name);
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).popUntil((r) => r.isFirst);
      return;
    }
    setState(() => _opening = null);
    BkToast.error(context, 'Demo belum bisa dibuka', subtitle: auth.error);
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill)),
              ),
            ),
            const SizedBox(height: 16),
            const Text('Pilih bisnis demo', style: BKText.title),
            const SizedBox(height: 4),
            Text('Masuk sebagai owner dan coba semua fitur. Data demo direset setiap malam.',
                style: BKText.captionN.copyWith(color: BK.ink2)),
            const SizedBox(height: 14),
            FutureBuilder<List<Map<String, dynamic>>>(
              future: _future,
              builder: (context, snap) {
                if (snap.connectionState != ConnectionState.done) {
                  return const Padding(
                    padding: EdgeInsets.all(24),
                    child: Center(child: CircularProgressIndicator()),
                  );
                }
                final items = snap.data ?? const [];
                if (snap.hasError || items.isEmpty) {
                  return Padding(
                    padding: const EdgeInsets.symmetric(vertical: 20),
                    child: Text('Demo belum tersedia. Coba lagi nanti.',
                        textAlign: TextAlign.center, style: BKText.bodySm.copyWith(color: BK.ink2)),
                  );
                }
                return Column(
                  children: [
                    for (final d in items)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Material(
                          color: BK.card,
                          borderRadius: BorderRadius.circular(BK.r16),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(BK.r16),
                            onTap: () => _open(d),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                              child: Row(
                                children: [
                                  const Icon(Icons.storefront_outlined, color: BK.accent),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text('${d['name'] ?? ''}', style: BKText.titleSm),
                                        if ('${d['tagline'] ?? ''}'.isNotEmpty)
                                          Text('${d['tagline']}',
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: BKText.captionN.copyWith(color: BK.ink3)),
                                      ],
                                    ),
                                  ),
                                  if (_opening == d['slug'])
                                    const SizedBox(
                                        width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                                  else
                                    const Icon(Icons.chevron_right, color: BK.ink3),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}
