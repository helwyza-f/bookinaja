import 'package:cached_network_image/cached_network_image.dart';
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

/// Jenis demo = Mode Aplikasi tenant (booking_only | pos_only | booking_pos).
class _DemoKind {
  final String mode;
  final String title;
  final String desc;
  final IconData icon;
  const _DemoKind(this.mode, this.title, this.desc, this.icon);
}

const _kinds = <_DemoKind>[
  _DemoKind('booking_only', 'Booking', 'Jadwal, reservasi & sewa unit. Cocok untuk studio, lapangan, sewa ruang.',
      Icons.event_available_outlined),
  _DemoKind('pos_only', 'Kasir', 'Transaksi, menu & stok. Cocok untuk kafe, resto, toko.',
      Icons.point_of_sale_outlined),
  _DemoKind('booking_pos', 'Booking + Kasir', 'Sewa per jam plus jualan F&B di satu tempat. Cocok untuk gaming, billiard, olahraga.',
      Icons.dashboard_customize_outlined),
];

class _DemoPickerSheetState extends State<_DemoPickerSheet> {
  late final Future<List<Map<String, dynamic>>> _future =
      context.read<AuthController>().demoTenants();
  _DemoKind? _kind;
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
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 16),
        child: FutureBuilder<List<Map<String, dynamic>>>(
          future: _future,
          builder: (context, snap) {
            final loading = snap.connectionState != ConnectionState.done;
            final all = snap.data ?? const <Map<String, dynamic>>[];
            final kind = _kind;
            return AnimatedSize(
              duration: const Duration(milliseconds: 200),
              alignment: Alignment.topCenter,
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
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      if (kind != null)
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          onPressed: _opening == null ? () => setState(() => _kind = null) : null,
                          icon: const Icon(Icons.arrow_back),
                        ),
                      Expanded(
                        child: Text(kind == null ? 'Mau coba demo apa?' : 'Demo ${kind.title}', style: BKText.title),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    kind == null
                        ? 'Pilih jenis bisnismu. Kamu masuk sebagai owner, data demo direset setiap malam.'
                        : 'Pilih contoh bisnis untuk dicoba.',
                    style: BKText.captionN.copyWith(color: BK.ink2),
                  ),
                  const SizedBox(height: 16),
                  if (loading)
                    const Padding(
                      padding: EdgeInsets.all(28),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  else if (snap.hasError || all.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 24),
                      child: Text('Demo belum bisa dimuat. Periksa koneksi lalu coba lagi.',
                          textAlign: TextAlign.center, style: BKText.bodySm.copyWith(color: BK.ink2)),
                    )
                  else if (kind == null)
                    for (final k in _kinds)
                      _KindCard(
                        kind: k,
                        count: all.where((d) => d['app_mode'] == k.mode).length,
                        onTap: () => setState(() => _kind = k),
                      )
                  else
                    for (final d in all.where((d) => d['app_mode'] == kind.mode))
                      _DemoBusinessCard(
                        data: d,
                        opening: _opening == d['slug'],
                        onTap: () => _open(d),
                      ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

class _KindCard extends StatelessWidget {
  final _DemoKind kind;
  final int count;
  final VoidCallback onTap;
  const _KindCard({required this.kind, required this.count, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final enabled = count > 0;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Opacity(
        opacity: enabled ? 1 : 0.55,
        child: Material(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r16),
          child: InkWell(
            borderRadius: BorderRadius.circular(BK.r16),
            onTap: enabled ? onTap : null,
            child: Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(BK.r16),
                border: Border.all(color: BK.line),
              ),
              child: Row(
                children: [
                  Container(
                    width: 48,
                    height: 48,
                    decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(14)),
                    child: Icon(kind.icon, color: BK.accent),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Text(kind.title, style: BKText.titleSm),
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                              decoration: BoxDecoration(
                                color: enabled ? BK.accentSoft : BK.line,
                                borderRadius: BorderRadius.circular(BK.rPill),
                              ),
                              child: Text(enabled ? '$count demo' : 'Segera hadir',
                                  style: BKText.captionN.copyWith(
                                      color: enabled ? BK.accent : BK.ink2, fontWeight: FontWeight.w700)),
                            ),
                          ],
                        ),
                        const SizedBox(height: 3),
                        Text(kind.desc, style: BKText.captionN.copyWith(color: BK.ink2)),
                      ],
                    ),
                  ),
                  if (enabled) const Icon(Icons.chevron_right, color: BK.ink3),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DemoBusinessCard extends StatelessWidget {
  final Map<String, dynamic> data;
  final bool opening;
  final VoidCallback onTap;
  const _DemoBusinessCard({required this.data, required this.opening, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final banner = '${data['banner_url'] ?? ''}';
    final tagline = '${data['tagline'] ?? ''}';
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r16),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Container(
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(BK.r16),
              border: Border.all(color: BK.line),
            ),
            padding: const EdgeInsets.all(10),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: SizedBox(
                    width: 64,
                    height: 64,
                    child: banner.isNotEmpty
                        ? CachedNetworkImage(
                            imageUrl: banner,
                            fit: BoxFit.cover,
                            errorWidget: (_, __, ___) => const _BannerFallback(),
                          )
                        : const _BannerFallback(),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('${data['name'] ?? ''}', style: BKText.titleSm),
                      if (tagline.isNotEmpty) ...[
                        const SizedBox(height: 3),
                        Text(tagline,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: BKText.captionN.copyWith(color: BK.ink2)),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                if (opening)
                  const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                else
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    decoration: BoxDecoration(color: BK.accent, borderRadius: BorderRadius.circular(BK.rPill)),
                    child: Text('Coba',
                        style: BKText.captionN.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _BannerFallback extends StatelessWidget {
  const _BannerFallback();

  @override
  Widget build(BuildContext context) => Container(
        color: BK.accentSoft,
        child: const Icon(Icons.storefront_outlined, color: BK.accent),
      );
}
