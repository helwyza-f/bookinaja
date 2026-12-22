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
          onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SignupScreen())),
          child: Text('Daftar bisnis gratis', style: BKText.title.copyWith(color: Colors.white)),
        ),
        const SizedBox(height: 12),
        OutlinedButton(
          style: OutlinedButton.styleFrom(
            minimumSize: const Size.fromHeight(52),
            side: const BorderSide(color: BK.line),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
          ),
          onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const LoginScreen())),
          child: Text('Masuk', style: BKText.title.copyWith(color: BK.ink)),
        ),
      ],
      footer: Column(
        children: [
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: BK.accent),
            onPressed: () => _openDemoSheet(context),
            icon: const Icon(Icons.play_circle_outline, size: 18),
            label: const Text('Coba demo tanpa daftar', style: TextStyle(fontWeight: FontWeight.w800)),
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
      backgroundColor: BK.card,
      isScrollControlled: true,
      useSafeArea: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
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
  final String examples;
  final IconData icon;
  final Color color;
  final Color soft;
  const _DemoKind(this.mode, this.title, this.desc, this.examples, this.icon, this.color, this.soft);
}

const _kinds = <_DemoKind>[
  _DemoKind(
    'booking_only',
    'Booking',
    'Jadwal, reservasi & sewa unit',
    'Studio · Lapangan · Sewa ruang',
    Icons.event_available_rounded,
    BK.accent,
    BK.accentSoft,
  ),
  _DemoKind(
    'pos_only',
    'Kasir',
    'Transaksi, menu & stok',
    'Kafe · Resto · Toko',
    Icons.point_of_sale_rounded,
    BK.live,
    BK.liveSoft,
  ),
  _DemoKind(
    'booking_pos',
    'Booking + Kasir',
    'Sewa per jam plus jualan F&B',
    'Gaming · Billiard · Olahraga',
    Icons.dashboard_customize_rounded,
    BK.friction,
    BK.pendSoft,
  ),
];

class _DemoPickerSheetState extends State<_DemoPickerSheet> {
  late final Future<List<Map<String, dynamic>>> _future = context.read<AuthController>().demoTenants();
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
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 12),
        child: FutureBuilder<List<Map<String, dynamic>>>(
          future: _future,
          builder: (context, snap) {
            final loading = snap.connectionState != ConnectionState.done;
            final all = snap.data ?? const <Map<String, dynamic>>[];
            final kind = _kind;
            return AnimatedSize(
              duration: const Duration(milliseconds: 220),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Center(
                    child: Container(
                      width: 36,
                      height: 4,
                      decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill)),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      if (kind != null) ...[
                        _RoundIconButton(
                          icon: Icons.arrow_back_rounded,
                          onTap: _opening == null ? () => setState(() => _kind = null) : null,
                        ),
                        const SizedBox(width: 12),
                      ],
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(kind == null ? 'Coba demo' : 'Demo ${kind.title}', style: BKText.h2),
                            const SizedBox(height: 2),
                            Text(
                              kind == null ? 'Pilih jenis bisnis yang paling mirip punyamu' : 'Pilih contoh bisnis',
                              style: BKText.bodySmN.copyWith(color: BK.ink2),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),
                  if (loading)
                    const Padding(
                      padding: EdgeInsets.all(28),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  else if (snap.hasError || all.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 24),
                      child: Text(
                        'Demo belum bisa dimuat. Periksa koneksi lalu coba lagi.',
                        textAlign: TextAlign.center,
                        style: BKText.bodySm.copyWith(color: BK.ink2),
                      ),
                    )
                  else
                    // Hanya daftarnya yang bergulir; judul & catatan tetap terlihat.
                    Flexible(
                      child: SingleChildScrollView(
                        key: ValueKey(kind?.mode),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            if (kind == null)
                              for (final k in _kinds)
                                _KindCard(
                                  kind: k,
                                  enabled: all.any((d) => d['app_mode'] == k.mode),
                                  onTap: () => setState(() => _kind = k),
                                )
                            else
                              for (final d in all.where((d) => d['app_mode'] == kind.mode))
                                _DemoBusinessCard(
                                  data: d,
                                  opening: _opening == d['slug'],
                                  busy: _opening != null,
                                  onTap: () => _open(d),
                                ),
                          ],
                        ),
                      ),
                    ),
                  const SizedBox(height: 6),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(Icons.refresh_rounded, size: 14, color: BK.ink3),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          'Masuk sebagai owner · data demo direset tiap malam',
                          style: BKText.hintN,
                          textAlign: TextAlign.center,
                        ),
                      ),
                    ],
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

class _RoundIconButton extends StatelessWidget {
  final IconData icon;
  final VoidCallback? onTap;
  const _RoundIconButton({required this.icon, this.onTap});

  @override
  Widget build(BuildContext context) => Material(
    color: BK.card2,
    shape: const CircleBorder(),
    child: InkWell(
      customBorder: const CircleBorder(),
      onTap: onTap,
      child: SizedBox(width: 38, height: 38, child: Icon(icon, size: 20, color: BK.ink)),
    ),
  );
}

class _KindCard extends StatelessWidget {
  final _DemoKind kind;
  final bool enabled;
  final VoidCallback onTap;
  const _KindCard({required this.kind, required this.enabled, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Opacity(
        opacity: enabled ? 1 : 0.5,
        child: Material(
          color: BK.card2,
          borderRadius: BorderRadius.circular(BK.r20),
          child: InkWell(
            borderRadius: BorderRadius.circular(BK.r20),
            onTap: enabled ? onTap : null,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 14, 12, 14),
              child: Row(
                children: [
                  Container(
                    width: 52,
                    height: 52,
                    decoration: BoxDecoration(color: kind.soft, borderRadius: BorderRadius.circular(BK.r16)),
                    child: Icon(kind.icon, color: kind.color, size: 26),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(kind.title, style: BKText.t145),
                        const SizedBox(height: 2),
                        Text(kind.desc, style: BKText.bodyMdN.copyWith(color: BK.ink2)),
                        const SizedBox(height: 4),
                        Text(
                          enabled ? kind.examples : 'Segera hadir',
                          style: BKText.hint.copyWith(color: enabled ? kind.color : BK.ink3),
                        ),
                      ],
                    ),
                  ),
                  if (enabled)
                    Container(
                      width: 30,
                      height: 30,
                      decoration: const BoxDecoration(color: BK.card, shape: BoxShape.circle),
                      child: const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink2),
                    ),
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
  final bool busy;
  final VoidCallback onTap;
  const _DemoBusinessCard({required this.data, required this.opening, required this.busy, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final banner = '${data['banner_url'] ?? ''}';
    final tagline = '${data['tagline'] ?? ''}';
    final name = '${data['name'] ?? ''}'.replaceFirst(RegExp(r'\s+Demo$'), '');
    final hasBanner = banner.isNotEmpty;
    // Tagline yg hanya mengulang nama (mis. "Gaming Hub Demo") tak menambah info.
    final showTagline =
        tagline.isNotEmpty && tagline.replaceFirst(RegExp(r'\s+Demo$'), '').toLowerCase() != name.toLowerCase();
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Material(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r20),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: busy ? null : onTap,
          child: Container(
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(BK.r20),
              border: Border.all(color: BK.line),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                AspectRatio(
                  aspectRatio: 2.2,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      hasBanner
                          ? CachedNetworkImage(
                              imageUrl: banner,
                              fit: BoxFit.cover,
                              errorWidget: (_, _, _) => const _BannerFallback(),
                            )
                          : const _BannerFallback(),
                      if (hasBanner)
                        const DecoratedBox(
                          decoration: BoxDecoration(
                            gradient: LinearGradient(
                              begin: Alignment.topCenter,
                              end: Alignment.bottomCenter,
                              colors: [Colors.transparent, BK.scrimStrong],
                              stops: [0.35, 1],
                            ),
                          ),
                        ),
                      Positioned(
                        left: 14,
                        right: 14,
                        bottom: 12,
                        child: Text(
                          name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.t17.copyWith(color: hasBanner ? Colors.white : BK.ink),
                        ),
                      ),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (showTagline) ...[
                        Text(
                          tagline,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.bodyMdN.copyWith(color: BK.ink2),
                        ),
                        const SizedBox(height: 12),
                      ],
                      FilledButton(
                        style: FilledButton.styleFrom(
                          backgroundColor: BK.accent,
                          minimumSize: const Size.fromHeight(46),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                        ),
                        onPressed: busy ? null : onTap,
                        child: opening
                            ? const SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                              )
                            : Text(
                                'Masuk demo',
                                style: BKText.bodyLg.copyWith(color: Colors.white, fontWeight: FontWeight.w800),
                              ),
                      ),
                    ],
                  ),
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
    decoration: const BoxDecoration(
      gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [BK.accentSoft, BK.card2]),
    ),
    alignment: const Alignment(0.75, -0.2),
    child: Icon(Icons.storefront_rounded, color: BK.accent.withValues(alpha: 0.35), size: 64),
  );
}
