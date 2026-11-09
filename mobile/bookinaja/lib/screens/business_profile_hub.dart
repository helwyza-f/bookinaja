import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../config.dart';
import '../state/auth_controller.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';
import 'business_branding_screen.dart';
import 'business_identity_screen.dart';
import 'business_info_screen.dart';
import 'business_basic_screen.dart';
import 'business_landing_screen.dart';
import 'business_theme_screen.dart';
import 'legal_settings_screen.dart';
import 'operating_hours_screen.dart';
import 'landing_preview_screen.dart';
import '../widgets/adaptive_page.dart';

/// Hub Profil Bisnis — pintu ke pengaturan presence tenant, disusun per *intent*
/// (bukan meniru section web). Pratinjau landing dibuka on-demand fullscreen
/// (bukan WebView inline) supaya layar hub ringan & instan saat dibuka.
///
/// Pratinjau hanya bisa dibuka setelah profil wajib (Identitas & Branding)
/// terisi — `can_publish` dari onboarding-summary. Sebelum itu kartunya grey &
/// tak bisa ditekan, mengarahkan owner mengisi Identitas + Branding dulu.
class BusinessProfileHubScreen extends StatefulWidget {
  const BusinessProfileHubScreen({super.key});

  @override
  State<BusinessProfileHubScreen> createState() => _BusinessProfileHubScreenState();
}

class _BusinessProfileHubScreenState extends State<BusinessProfileHubScreen> {
  bool _canPreview = false;
  bool _loading = true;
  bool? _published; // null = belum termuat
  bool _discoverListed = true;
  bool _listingBusy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final repo = context.read<SettingsRepository>();
    try {
      final o = await repo.getOnboardingProgress();
      // Pratinjau butuh Identitas & kontak + Branding benar-benar terisi —
      // pakai flag top-level summary (selalu ada, tak tergantung mode/steps).
      // Default false bila key tak ada (mis. gagal muat) → aman: jangan buka
      // pratinjau halaman dengan placeholder awal ke customer.
      final ok = o['has_business_identity'] == true &&
          o['has_business_contact'] == true &&
          o['has_visual_identity'] == true;
      Map<String, dynamic> p = const {};
      try {
        p = await repo.getProfile();
      } catch (_) {}
      if (!mounted) return;
      setState(() {
        _canPreview = ok;
        _loading = false;
        _published = (p['is_published'] ?? o['is_published']) == true;
        _discoverListed = p['discover_listed'] != false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// Buka layar anak lalu muat ulang status — supaya kartu pratinjau ter-un-grey
  /// begitu Identitas/Branding wajib selesai diisi.
  Future<void> _go(Widget screen) async {
    await Navigator.of(context).push(adaptiveRoute(screen));
    if (mounted) await _load();
  }

  /// URL pratinjau publik (mode owner) = pola kanonik SUBDOMAIN
  /// `slug.host?preview=1` (mis. slug.bookinaja.com), bukan path
  /// `host/slug` — sesuai resolusi tenant lewat subdomain (backend PreviewURL).
  /// Dihitung dari slug workspace aktif tanpa panggilan API.
  String? _previewUrl() {
    final slug = context.read<AuthController>().workspace?.slug.trim() ?? '';
    if (slug.isEmpty) return null;
    final uri = Uri.tryParse(AppConfig.apiBaseUrl);
    final host = (uri?.host.isNotEmpty ?? false) ? uri!.host : 'bookinaja.com';
    final scheme = (uri?.scheme.isNotEmpty ?? false) ? uri!.scheme : 'https';
    return '$scheme://$slug.$host?preview=1';
  }

  void _openPreview() {
    final url = _previewUrl();
    if (url == null) {
      BkToast.info(context, 'Pratinjau belum tersedia', subtitle: 'Alamat halaman belum siap.');
      return;
    }
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => LandingPreviewScreen(url: url),
      fullscreenDialog: true,
    ));
  }

  Future<void> _toggleListed(bool v) async {
    setState(() {
      _listingBusy = true;
      _discoverListed = v;
    });
    try {
      await context.read<SettingsRepository>().setDiscoverListed(v);
      if (mounted) {
        BkToast.success(context, v ? 'Tampil di Jelajah Bookinaja' : 'Disembunyikan dari Jelajah',
            subtitle: v ? null : 'Link booking tetap aktif untuk dibagikan.');
      }
    } catch (e) {
      if (mounted) {
        setState(() => _discoverListed = !v);
        BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
      }
    } finally {
      if (mounted) setState(() => _listingBusy = false);
    }
  }

  Widget _listingCard() => BKCard(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
        child: SwitchListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          activeThumbColor: BK.accent,
          value: _discoverListed,
          onChanged: _listingBusy ? null : _toggleListed,
          secondary: Icon(_discoverListed ? Icons.travel_explore_rounded : Icons.link_rounded,
              size: 22, color: _discoverListed ? BK.accent : BK.ink3),
          title: const Text('Tampil di Jelajah Bookinaja', style: BKText.bodyStrong),
          subtitle: Text(
            _discoverListed
                ? 'Bisnismu bisa ditemukan pelanggan baru di Jelajah Bookinaja & Google.'
                : 'Disembunyikan dari Jelajah & Google. Pelanggan tetap bisa booking lewat link yang kamu bagikan (IG, WA).',
            style: BKText.smallN,
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final hasPreview = _previewUrl() != null;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Profil Bisnis',
            style: BKText.title),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 2, bottom: 12),
            child: Text('Atur bagaimana bisnismu tampil & ditemukan pelanggan.',
                style: BKText.bodyMdN.copyWith(height: 1.4)),
          ),
          if (hasPreview) ...[
            _previewCard(),
            const SizedBox(height: 16),
          ],
          if (_published == true) ...[
            _listingCard(),
            const SizedBox(height: 16),
          ],
          _tile(
            context,
            icon: Icons.storefront_outlined,
            title: 'Informasi Usaha',
            sub: 'Nama, bidang usaha, wilayah, lokasi & pemilik',
            onTap: () => _go(const BusinessInfoScreen()),
          ),
          _tile(
            context,
            icon: Icons.badge_outlined,
            title: 'Identitas dasar',
            sub: 'Slogan, tentang, kontak, hero & keunggulan',
            onTap: () => _go(const BusinessBasicScreen()),
          ),
          _tile(
            context,
            icon: Icons.dashboard_customize_outlined,
            title: 'Konten halaman',
            sub: 'Tombol booking, media sosial, galeri & section',
            onTap: () => _go(const BusinessIdentityScreen()),
          ),
          // Branding dinaikkan ke atas Jam operasional: bersama Identitas, ia
          // syarat wajib yang membuka pratinjau — jadi didahulukan.
          _tile(
            context,
            icon: Icons.palette_outlined,
            title: 'Branding',
            sub: 'Logo & banner',
            onTap: () => _go(const BusinessBrandingScreen()),
          ),
          _tile(
            context,
            icon: Icons.schedule_outlined,
            title: 'Jam operasional',
            sub: 'Jam buka/tutup atau buka 24 jam',
            onTap: () => _go(const OperatingHoursScreen()),
          ),
          _tile(
            context,
            icon: Icons.brush_outlined,
            title: 'Tema',
            sub: 'Preset, warna aksen, sudut tampilan',
            onTap: () => _go(const BusinessThemeScreen()),
          ),
          _tile(
            context,
            icon: Icons.dashboard_outlined,
            title: 'Halaman landing',
            sub: 'Susun & atur section booking site',
            onTap: () => _go(const BusinessLandingScreen()),
          ),
          _tile(
            context,
            icon: Icons.gavel_outlined,
            title: 'Syarat & Privasi',
            sub: 'Opsional — kosong = ikut kebijakan Bookinaja',
            onTap: () => _go(const LegalSettingsScreen()),
          ),
          // TODO: aktifkan (buang soon + wire ke BusinessDiscoveryScreen) begitu
          // feed Explore Bookinaja sudah berjalan. Layar sudah siap.
          _tile(
            context,
            icon: Icons.travel_explore_outlined,
            title: 'Biar ditemukan',
            sub: 'Headline discovery, tag, badge, sorotan',
            onTap: () => _soon(context, 'Discovery'),
            soon: true,
          ),
        ],
      ),
    );
  }

  /// Kartu pratinjau. Aktif (gradient, bisa ditekan) hanya bila profil wajib
  /// sudah lengkap; sebelum itu grey & tak bisa ditekan dengan arahan mengisi
  /// Identitas + Branding — jadi pratinjau dibuka "dari dalam" setelah diisi.
  Widget _previewCard() {
    if (!_canPreview) {
      return Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: BK.card2,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.line),
        ),
        child: Row(children: [
          Container(
            width: 46,
            height: 46,
            decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(BK.rSm)),
            child: Icon(_loading ? Icons.visibility_outlined : Icons.lock_outline_rounded,
                color: BK.ink3, size: 22),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Pratinjau halaman',
                  style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800, color: BK.ink2)),
              const SizedBox(height: 2),
              Text(
                _loading
                    ? 'Memeriksa kelengkapan…'
                    : 'Lengkapi Identitas & Branding dulu untuk bisa melihat pratinjau.',
                style: BKText.captionN.copyWith(color: BK.ink3, height: 1.35),
              ),
            ]),
          ),
        ]),
      );
    }
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: _openPreview,
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: [BK.accent, Color(0xFF6E93FF)], // design-ok: aksen varian one-off
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: BorderRadius.circular(BK.radius),
          boxShadow: [BoxShadow(color: BK.accent.withValues(alpha: .28), blurRadius: 18, offset: const Offset(0, 8))],
        ),
        child: Row(children: [
          Container(
            width: 46,
            height: 46,
            decoration: BoxDecoration(color: BK.onImageSoft, borderRadius: BorderRadius.circular(BK.rSm)),
            child: const Icon(Icons.visibility_rounded, color: Colors.white, size: 24),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Pratinjau halaman',
                  style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
              const SizedBox(height: 2),
              Text('Lihat tampilan halaman publik seperti yang dilihat pelanggan.',
                  style: BKText.captionN.copyWith(color: BK.onImage, height: 1.35)),
            ]),
          ),
          const SizedBox(width: 8),
          const Icon(Icons.fullscreen_rounded, color: Colors.white, size: 24),
        ]),
      ),
    );
  }

  void _soon(BuildContext c, String m) => BkToast.info(c, m, subtitle: 'Fitur ini segera hadir.');

  Widget _tile(
    BuildContext context, {
    required IconData icon,
    required String title,
    required String sub,
    required VoidCallback onTap,
    bool soon = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: onTap,
        child: Opacity(
          opacity: soon ? 0.6 : 1,
          child: BKCard(
            child: Row(children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                    color: soon ? BK.card2 : BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
                child: Icon(icon, color: soon ? BK.ink3 : BK.accent, size: 20),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                  Text(sub, style: BKText.hintN),
                ]),
              ),
              if (soon)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r20)),
                  child: Text('Segera',
                      style: BKText.micro.copyWith(fontWeight: FontWeight.w700)),
                )
              else
                const Icon(Icons.chevron_right, color: BK.ink3),
            ]),
          ),
        ),
      ),
    );
  }
}
