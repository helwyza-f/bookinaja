import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../theme.dart';
import '../../ui/responsive.dart';
import '../../state/auth_controller.dart';
import 'customer_account_screen.dart';
import 'customer_favorites_screen.dart';
import 'customer_loyalty_screen.dart';
import 'customer_notifications_screen.dart';
import 'review_form.dart';
import 'static_info_screen.dart';

/// Tab Profil sisi customer: header identitas + loyalitas, lalu menu
/// (kelola akun, poin, bantuan, syarat, privasi, tentang) dan tombol keluar.
class CustomerProfileScreen extends StatelessWidget {
  const CustomerProfileScreen({super.key});

  /// Nomor CS untuk tautan bantuan WhatsApp (tanpa tanda +, format wa.me).
  static const _supportWa = '6281234567890';
  static const _appVersion = '1.0.0';

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final c = auth.customer;
    return SafeArea(
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, kFloatingNavReserve),
        children: [
          // --- Header identitas ---
          Row(
            children: [
              CircleAvatar(
                radius: 30,
                backgroundColor: BK.accentSoft,
                backgroundImage: (c?.avatarUrl.isNotEmpty ?? false) ? NetworkImage(c!.avatarUrl) : null,
                child: (c?.avatarUrl.isEmpty ?? true)
                    ? Text(
                        (c?.name.isNotEmpty ?? false) ? c!.name.trim()[0].toUpperCase() : '?',
                        style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: BK.accent),
                      )
                    : null,
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(c?.name ?? 'Pelanggan',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: BK.ink)),
                    const SizedBox(height: 2),
                    Text(c?.phone ?? '', style: const TextStyle(fontSize: 13, color: BK.ink3)),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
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
                    const Icon(Icons.workspace_premium, color: Color(0xFFB8860B), size: 22),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('${c?.tier ?? 'NEW'} · ${c?.loyaltyPoints ?? 0} poin',
                              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Color(0xFFB8860B))),
                          const SizedBox(height: 1),
                          const Text('Lihat tier & cara kumpulkan poin',
                              style: TextStyle(fontSize: 12, color: BK.ink3)),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right, color: Color(0xFFB8860B)),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 22),
          // --- Aktivitas ---
          _group([
            _MenuItem(Icons.notifications_none, 'Notifikasi', 'Riwayat pemberitahuan',
                () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerNotificationsScreen()))),
            _MenuItem(Icons.favorite_border, 'Favorit', 'Tenant yang kamu simpan',
                () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerFavoritesScreen()))),
            _MenuItem(Icons.rate_review_outlined, 'Beri ulasan', 'Booking selesai yang belum diulas',
                () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerPendingReviewsScreen()))),
          ]),
          const SizedBox(height: 14),
          // --- Menu akun ---
          _group([
            _MenuItem(Icons.manage_accounts_outlined, 'Kelola akun', 'Profil, password, nomor WhatsApp',
                () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerAccountScreen()))),
            _MenuItem(Icons.workspace_premium_outlined, 'Poin & loyalitas', 'Tier & poin kamu',
                () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomerLoyaltyScreen()))),
          ]),
          const SizedBox(height: 14),
          // --- Menu bantuan & legal ---
          _group([
            _MenuItem(Icons.help_outline, 'Bantuan', 'Hubungi customer service', () => _openHelp(context)),
            _MenuItem(Icons.description_outlined, 'Syarat & ketentuan', '', () => _openTerms(context)),
            _MenuItem(Icons.privacy_tip_outlined, 'Kebijakan privasi', '', () => _openPrivacy(context)),
            _MenuItem(Icons.info_outline, 'Tentang Bookinaja', 'Versi $_appVersion', () => _openAbout(context)),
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
          const Center(
            child: Text('Bookinaja · v$_appVersion', style: TextStyle(fontSize: 11.5, color: BK.ink3)),
          ),
        ],
      ),
    );
  }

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
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(9)),
                  child: Icon(m.icon, size: 17, color: BK.accent),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(m.title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: BK.ink)),
                      if (m.subtitle.isNotEmpty) ...[
                        const SizedBox(height: 1),
                        Text(m.subtitle, style: const TextStyle(fontSize: 12, color: BK.ink3)),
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
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Tidak bisa membuka WhatsApp. Pastikan WhatsApp terpasang.')),
      );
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
        builder: (_) => const StaticInfoScreen(
          title: 'Tentang Bookinaja',
          footer: 'Versi $_appVersion',
          sections: [
            InfoSection(
              body: 'Bookinaja adalah platform pemesanan yang menghubungkan kamu dengan berbagai tenant — '
                  'mulai dari lapangan olahraga, studio, hingga tempat usaha lainnya — dalam satu aplikasi.',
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
  const _MenuItem(this.icon, this.title, this.subtitle, this.onTap);
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
}
