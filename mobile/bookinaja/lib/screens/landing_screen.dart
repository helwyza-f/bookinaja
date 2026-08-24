import 'package:flutter/material.dart';
import '../config.dart';
import '../theme.dart';
import '../ui/auth_kit.dart';
import 'login_screen.dart';
import 'customer/customer_auth_screen.dart';

/// Pintu masuk aplikasi sebelum login. Default ke jalur pelanggan (volume jauh
/// lebih besar): Google paling menonjol (login = daftar sekaligus), lalu
/// WhatsApp/Email. Jalur bisnis/tenant sebagai link di bawah.
class LandingScreen extends StatelessWidget {
  const LandingScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return BkAuthScaffold(
      title: 'Booking tempat & layanan\nfavoritmu, sekali ketuk',
      subtitle: 'Temukan tenant, pesan slot, bayar — semua dari sini.',
      mascotSize: 112,
      fields: [
        // Google paling atas: tercepat, dan otomatis daftar bila akun baru.
        const CustomerGoogleButton(),
        if (AppConfig.googleEnabled) ...[
          const SizedBox(height: 14),
          const BkAuthDivider(),
          const SizedBox(height: 14),
        ],
        BkAuthButton(
          label: 'Masuk / Daftar pakai WhatsApp',
          filled: !AppConfig.googleEnabled,
          onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const CustomerAuthScreen())),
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
            label: const Text('Punya bisnis? Masuk sebagai tenant', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
          ),
        ],
      ),
    );
  }
}
