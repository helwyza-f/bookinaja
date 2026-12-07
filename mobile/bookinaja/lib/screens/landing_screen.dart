import '../app_policy.dart';
import 'package:flutter/material.dart';
import '../config.dart';
import '../theme.dart';
import '../ui/auth_kit.dart';
import 'login_screen.dart';
import 'signup_screen.dart';
import 'customer/customer_auth_screen.dart';
import 'customer/discover_screen.dart';

/// Pintu masuk sebelum login. Prinsip: cold-open langsung ke NILAI (browse),
/// bukan tembok pilihan. Satu aksi utama "Jelajah"; auth dikumpulkan di satu
/// tombol → bottom sheet (bukan banyak tombol setara); jalur bisnis kecil di
/// bawah. Mayoritas customer nyatanya masuk lewat QR/link tenant (deep-link),
/// jadi layar ini cukup tenang & tak memaksa daftar.
class LandingScreen extends StatelessWidget {
  const LandingScreen({super.key});

  void _openBrowse(BuildContext context) => Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const DiscoverScreen(isGuest: true)));

  /// Semua opsi masuk/daftar dikumpulkan di satu sheet - Landing tetap tenang.
  void _openAuthSheet(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.bg,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      builder: (sheetCtx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 10, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 40, height: 4,
                  decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill)),
                ),
              ),
              const SizedBox(height: 16),
              const Text('Masuk atau daftar', style: BKText.title),
              const SizedBox(height: 4),
              Text('Simpan pesanan, riwayat, & tempat favoritmu.',
                  style: BKText.captionN.copyWith(color: BK.ink2)),
              const SizedBox(height: 18),
              const CustomerGoogleButton(),
              if (AppConfig.googleEnabled) ...[
                const SizedBox(height: 12),
                const BkAuthDivider(),
                const SizedBox(height: 12),
              ],
              BkAuthButton(
                label: 'Masuk / Daftar pakai WhatsApp',
                filled: !AppConfig.googleEnabled,
                onPressed: () {
                  Navigator.of(sheetCtx).pop();
                  Navigator.of(context).push(
                      MaterialPageRoute(builder: (_) => const CustomerAuthScreen()));
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return BkAuthScaffold(
      title: 'Pesan tempat & makanan,\ntanpa antre',
      subtitle: 'Lihat tempat, pesan slot atau menu, bayar, semua dari sini.',
      mascotSize: 112,
      fields: [
        // Aksi utama tunggal: langsung ke nilai (browse) tanpa daftar.
        FilledButton.icon(
          style: FilledButton.styleFrom(
            backgroundColor: BK.accent,
            minimumSize: const Size.fromHeight(52),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
          ),
          onPressed: () => _openBrowse(context),
          icon: const Icon(Icons.explore_outlined, size: 20),
          label: Text('Jelajah tempat sekarang', style: BKText.title.copyWith(color: Colors.white)),
        ),
      ],
      footer: Column(
        children: [
          // Auth = satu aksi sekunder (buka sheet), bukan deretan tombol.
          TextButton(
            style: TextButton.styleFrom(foregroundColor: BK.ink2),
            onPressed: () => _openAuthSheet(context),
            child: const Text.rich(TextSpan(children: [
              TextSpan(text: 'Sudah punya akun? '),
              TextSpan(text: 'Masuk / Daftar', style: TextStyle(fontWeight: FontWeight.w800, color: BK.accent)),
            ])),
          ),
          const SizedBox(height: 2),
          const Divider(color: BK.line, height: 1),
          const SizedBox(height: 4),
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: BK.ink3),
            // Arahkan ke DAFTAR bisnis (Signup: Google + email). Owner lama tinggal
            // ketuk "Masuk" di footer Signup - tak perlu dua pintu di Landing.
            // Daftar bisnis hanya lewat web (AppPolicy) → di app cukup Masuk.
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                builder: (_) => AppPolicy.inAppBusinessSignup ? const SignupScreen() : const LoginScreen())),
            icon: const Icon(Icons.store_mall_directory_outlined, size: 16),
            label: Text(AppPolicy.inAppBusinessSignup ? 'Punya bisnis? Daftar / Masuk sebagai tenant' : 'Punya bisnis? Masuk sebagai tenant',
                style: BKText.bodySm),
          ),
        ],
      ),
    );
  }
}
