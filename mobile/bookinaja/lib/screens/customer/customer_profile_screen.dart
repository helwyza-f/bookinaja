import '../../widgets/floating_nav_host.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../repositories/favorites_repository.dart';
import '../../app_policy.dart';
import '../signup_screen.dart';

import '../../data/app_runtime_config.dart';
import '../../theme.dart';
import '../../ui/app_version_info.dart';
import '../../ui/toast.dart';
import '../../state/auth_controller.dart';
import 'customer_account_screen.dart';
import 'customer_favorites_screen.dart';
import 'customer_loyalty_screen.dart';
import 'review_form.dart';
import 'static_info_screen.dart';

/// Tab Profil sisi customer: header identitas + loyalitas, lalu menu
/// (kelola akun, poin, bantuan, syarat, privasi, tentang) dan tombol keluar.
class CustomerProfileScreen extends StatelessWidget {
  const CustomerProfileScreen({super.key});

  /// Nomor CS untuk tautan bantuan WhatsApp (tanpa tanda +, format wa.me).
  /// Runtime dari admin panel ([AppRuntimeConfig]), fallback default build.
  static String get _supportWa => AppRuntimeConfig.instance.supportWhatsapp;

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final c = auth.customer;
    return SafeArea(
      child: ListView(
        padding: EdgeInsets.fromLTRB(20, 16, 20, FloatingNavScope.reserveOf(context)),
        children: [
          // --- Header identitas (kartu) ---
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.radius),
              border: Border.all(color: BK.line),
            ),
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(2.5),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: const LinearGradient(
                      colors: BK.accentGradient,
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                  ),
                  child: CircleAvatar(
                    radius: 28,
                    backgroundColor: BK.accentSoft,
                    backgroundImage: (c?.avatarUrl.isNotEmpty ?? false) ? NetworkImage(c!.avatarUrl) : null,
                    child: (c?.avatarUrl.isEmpty ?? true)
                        ? Text(
                            (c?.name.isNotEmpty ?? false) ? c!.name.trim()[0].toUpperCase() : '?',
                            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: BK.accent),
                          )
                        : null,
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(c?.name ?? 'Pelanggan',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.t17),
                      const SizedBox(height: 3),
                      Row(
                        children: [
                          const Icon(Icons.phone_iphone_rounded, size: 14, color: BK.ink3),
                          const SizedBox(width: 4),
                          Flexible(
                            child: Text(c?.phone ?? '',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: BKText.bodyMdN.copyWith(color: BK.ink3)),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          // --- Kartu loyalitas (tap → detail) ---
          Material(
            color: BK.pendSoft,
            borderRadius: BorderRadius.circular(BK.radius),
            child: InkWell(
              borderRadius: BorderRadius.circular(BK.radius),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const CustomerLoyaltyScreen()),
              ),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    const Icon(Icons.workspace_premium, color: BK.gold, size: 22),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Kartu Loyalti',
                              style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, color: BK.gold)),
                          const SizedBox(height: 1),
                          const Text('Reward & stempel per bisnis',
                              style: BKText.captionN),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right, color: BK.gold),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 24),
          // --- Akun & aktivitas (notifikasi lewat lonceng di Jelajah;
          //     loyalitas lewat kartu di atas - tak diulang di sini). ---
          _sectionLabel('AKUN'),
          _group([
            _MenuItem(Icons.manage_accounts_outlined, 'Kelola akun', 'Profil, password, nomor WhatsApp',
                () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerAccountScreen()))),
            _MenuItem(Icons.favorite_border, 'Favorit', 'Tenant yang kamu simpan',
                () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerFavoritesScreen()))),
            _MenuItem(Icons.rate_review_outlined, 'Beri ulasan', 'Booking selesai yang belum diulas',
                () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerPendingReviewsScreen()))),
          ]),
          const _BizPromo(),
          const SizedBox(height: 18),
          // --- Menu bantuan & legal ---
          _sectionLabel('BANTUAN & INFORMASI'),
          _group([
            // Tampil hanya bila nomor WA support tersedia (runtime dari admin
            // panel, fallback default build) - paritas gating sisi admin.
            if (AppRuntimeConfig.instance.supportWhatsappEnabled)
              _MenuItem(Icons.chat_bubble_outline_rounded, 'Bantuan', 'Chat customer service via WhatsApp',
                  () => _openHelp(context), tint: BK.live),
            _MenuItem(Icons.description_outlined, 'Syarat & ketentuan', '', () => _openTerms(context)),
            _MenuItem(Icons.privacy_tip_outlined, 'Kebijakan privasi', '', () => _openPrivacy(context)),
            _MenuItem(Icons.info_outline, 'Tentang Bookinaja', 'Versi ${AppVersionInfo.plain}', () => _openAbout(context)),
          ]),
          const SizedBox(height: 24),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
                foregroundColor: BK.crit, side: const BorderSide(color: BK.line), padding: const EdgeInsets.symmetric(vertical: 14)),
            onPressed: () => auth.logout(),
            icon: const Icon(Icons.logout, size: 18),
            label: const Text('Keluar', style: TextStyle(fontWeight: FontWeight.w700)),
          ),
          const SizedBox(height: 16),
          Center(
            child: Text('Bookinaja · ${AppVersionInfo.display}', style: BKText.hintN),
          ),
        ],
      ),
    );
  }

  Widget _sectionLabel(String t) => Padding(
        padding: const EdgeInsets.only(left: 4, bottom: 8),
        child: Text(t, style: BKText.micro.copyWith(letterSpacing: 0.8)),
      );

  Widget _group(List<_MenuItem> items) => Container(
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.line),
        ),
        child: Column(
          children: [
            for (var i = 0; i < items.length; i++) ...[
              if (i > 0) const Divider(height: 1, color: BK.line, indent: 56),
              _tile(items[i]),
            ],
          ],
        ),
      );

  Widget _tile(_MenuItem m) => Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: m.onTap,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Row(
              children: [
                Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                      color: (m.tint ?? BK.accent).withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(BK.r8)),
                  child: Icon(m.icon, size: 18, color: m.tint ?? BK.accent),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(m.title, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                      if (m.subtitle.isNotEmpty) ...[
                        const SizedBox(height: 1),
                        Text(m.subtitle, style: BKText.captionN),
                      ],
                    ],
                  ),
                ),
                const Icon(Icons.chevron_right, color: BK.ink3, size: 20),
              ],
            ),
          ),
        ),
      );

  Future<void> _openHelp(BuildContext context) async {
    final uri = Uri.parse('https://wa.me/$_supportWa?text=${Uri.encodeComponent('Halo, saya butuh bantuan terkait aplikasi Bookinaja.')}');
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && context.mounted) {
      BkToast.error(context, 'Tidak bisa membuka WhatsApp', subtitle: 'Pastikan WhatsApp terpasang.');
    }
  }

  void _openTerms(BuildContext context) => Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => const StaticInfoScreen(
          title: 'Syarat & Ketentuan',
          footer: 'Terakhir diperbarui: 2026.',
          sections: [
            InfoSection(
              body: 'Dengan menggunakan aplikasi Bookinaja, kamu menyetujui syarat dan ketentuan berikut. '
                  'Bacalah dengan saksama sebelum melakukan pemesanan.',
            ),
            InfoSection(
              heading: '1. Pemesanan',
              body: 'Setiap booking yang kamu buat merupakan kesepakatan antara kamu dan tenant terkait. '
                  'Bookinaja bertindak sebagai platform penghubung, bukan penyedia layanan langsung.',
            ),
            InfoSection(
              heading: '2. Pembayaran & DP',
              body: 'Sebagian tenant mensyaratkan uang muka (DP) untuk mengunci jadwal. DP mengikuti kebijakan '
                  'pembatalan masing-masing tenant. Pastikan kamu membaca ketentuan sebelum membayar.',
            ),
            InfoSection(
              heading: '3. Pembatalan',
              body: 'Ketentuan pembatalan dan pengembalian dana ditentukan oleh tenant. Periksa detail booking '
                  'untuk melihat kebijakan yang berlaku.',
            ),
            InfoSection(
              heading: '4. Tanggung Jawab',
              body: 'Bookinaja tidak bertanggung jawab atas kualitas layanan tenant. Keluhan terkait layanan '
                  'sebaiknya disampaikan langsung ke tenant atau melalui menu Bantuan.',
            ),
          ],
        ),
      ));

  void _openPrivacy(BuildContext context) => Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => const StaticInfoScreen(
          title: 'Kebijakan Privasi',
          footer: 'Terakhir diperbarui: 2026.',
          sections: [
            InfoSection(
              body: 'Privasimu penting bagi kami. Kebijakan ini menjelaskan data yang kami kumpulkan dan '
                  'bagaimana kami menggunakannya.',
            ),
            InfoSection(
              heading: 'Data yang dikumpulkan',
              body: 'Nama, nomor WhatsApp, email, dan riwayat transaksi kamu di tenant Bookinaja. Data ini '
                  'digunakan untuk memproses booking dan meningkatkan layanan.',
            ),
            InfoSection(
              heading: 'Penggunaan data',
              body: 'Data kamu dibagikan ke tenant tempat kamu bertransaksi sebatas kebutuhan pemesanan. '
                  'Kami tidak menjual data pribadimu ke pihak ketiga.',
            ),
            InfoSection(
              heading: 'Notifikasi',
              body: 'Kami mengirim notifikasi terkait status booking dan pembayaran. Kamu dapat mengatur '
                  'izin notifikasi melalui pengaturan perangkat.',
            ),
            InfoSection(
              heading: 'Hak kamu',
              body: 'Kamu dapat memperbarui atau menghapus akun kapan saja melalui menu Kelola Akun. '
                  'Penghapusan akun bersifat permanen.',
            ),
          ],
        ),
      ));

  void _openAbout(BuildContext context) => Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => StaticInfoScreen(
          title: 'Tentang Bookinaja',
          footer: 'Versi ${AppVersionInfo.plain}',
          sections: const [
            InfoSection(
              body: 'Bookinaja adalah platform pemesanan yang menghubungkan kamu dengan berbagai tenant, '
                  'mulai dari lapangan olahraga, studio, hingga tempat usaha lainnya, dalam satu aplikasi.',
            ),
            InfoSection(
              heading: 'Misi kami',
              body: 'Membuat proses booking jadi mudah, transparan, dan bisa dilakukan kapan saja langsung '
                  'dari genggaman kamu.',
            ),
          ],
        ),
      ));
}

class _MenuItem {
  const _MenuItem(this.icon, this.title, this.subtitle, this.onTap, {this.tint});
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  // Warna aksen ikon (opsional) - mis. hijau WhatsApp utk tile Bantuan.
  final Color? tint;
}

/// Ajakan "Punya usaha sendiri?" → coba Bookinaja untuk bisnis. Disembunyikan
/// bila customer sudah punya bisnis (GET /user/me/has-business). Bisa ditutup →
/// tinggal satu baris link kecil. Android: daftar di app; iOS: buka web (AppPolicy).
class _BizPromo extends StatefulWidget {
  const _BizPromo();
  @override
  State<_BizPromo> createState() => _BizPromoState();
}

class _BizPromoState extends State<_BizPromo> {
  static const _key = 'biz_promo_dismissed';
  bool _show = false;
  bool _dismissed = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final repo = context.read<FavoritesRepository>();
      final prefs = await SharedPreferences.getInstance();
      final has = await repo.hasBusiness();
      if (!mounted) return;
      setState(() {
        _dismissed = prefs.getBool(_key) ?? false;
        _show = !has;
      });
    } catch (_) {}
  }

  Future<void> _dismiss() async {
    setState(() => _dismissed = true);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_key, true);
  }

  void _open() {
    if (AppPolicy.inAppBusinessSignup) {
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SignupScreen()));
    } else {
      AppPolicy.openWebSignup();
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_show) return const SizedBox.shrink();
    if (_dismissed) {
      return Padding(
        padding: const EdgeInsets.only(top: 12, left: 4),
        child: GestureDetector(
          onTap: _open,
          child: Text('Punya usaha? Daftarkan bisnismu →',
              style: BKText.bodySm.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(top: 18),
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 14, 6, 14),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.accent.withValues(alpha: 0.18)),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(color: BK.accent, borderRadius: BorderRadius.circular(BK.rSm)),
            child: const Icon(Icons.storefront_outlined, color: BK.card, size: 20),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Punya usaha sendiri?', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
              const SizedBox(height: 2),
              Text('Kelola booking, kasir & pelanggan bisnismu pakai Bookinaja. Coba gratis.',
                  style: BKText.captionN.copyWith(color: BK.ink2, height: 1.35)),
              const SizedBox(height: 10),
              FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                  minimumSize: const Size(0, 36),
                ),
                onPressed: _open,
                child: const Text('Coba gratis'),
              ),
            ]),
          ),
          IconButton(
            visualDensity: VisualDensity.compact,
            onPressed: _dismiss,
            icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
          ),
        ]),
      ),
    );
  }
}
