import 'package:flutter/material.dart';
import '../theme.dart';
import '../ui/auth_kit.dart';
import 'login_screen.dart';
import 'customer/customer_auth_screen.dart';

/// Pintu masuk aplikasi sebelum login. Default ke jalur pelanggan (volume jauh
/// lebih besar); jalur staff tenant hanya link kecil di bawah.
class LandingScreen extends StatelessWidget {
  const LandingScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return BkAuthScaffold(
      title: 'Booking tempat & layanan\nfavoritmu, sekali ketuk',
      subtitle: 'Temukan tenant, pesan slot, bayar — semua dari sini.',
      mascotSize: 112,
      fields: [
        BkAuthButton(
          label: 'Masuk sebagai pelanggan',
          onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const CustomerAuthScreen())),
        ),
        const SizedBox(height: 10),
        BkAuthButton(
          label: 'Daftar akun baru',
          filled: false,
          onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const CustomerRegisterScreen())),
        ),
      ],
      footer: Column(
        children: [
          const Divider(color: BK.line, height: 1),
          const SizedBox(height: 6),
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: BK.ink3),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const LoginScreen())),
            icon: const Icon(Icons.store_mall_directory_outlined, size: 18),
            label: const Text('Masuk sebagai tenant staff', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
          ),
        ],
      ),
    );
  }
}
