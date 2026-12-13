import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/permissions.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../widgets/adaptive_page.dart';
import 'app_mode_settings.dart';
import 'owner_account_settings.dart';
import 'feedback_settings_screen.dart';
import 'activity_log_screen.dart';

/// Kumpulan setelan yang jarang dibuka, diciutkan dari hub "Lainnya" agar hub
/// utama tetap ringkas: mode aplikasi, akun owner, umpan balik, dan log.
class AdvancedSettingsScreen extends StatelessWidget {
  const AdvancedSettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final owner = auth.isOwner;
    void push(Widget page) =>
        Navigator.of(context).push(adaptiveRoute(page));

    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Pengaturan lanjutan', style: BKText.title),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          if (owner)
            _tile(context, Icons.dashboard_customize_outlined, 'Mode Aplikasi',
                'Booking, kasir, atau keduanya',
                () => push(const AppModeSettingsScreen())),
          // Sesi demo tak punya akun Bookinaja → menu akun disembunyikan.
          if (owner && !auth.isDemo)
            _tile(context, Icons.person_outline, 'Akun owner',
                'Password, email, linked accounts',
                () => push(const OwnerAccountSettingsScreen())),
          if (owner)
            _tile(context, Icons.notifications_active_outlined,
                'Umpan balik & suara', 'Getar (haptic) & suara efek',
                () => push(const FeedbackSettingsScreen())),
          if (auth.can(Perm.staffManage))
            _tile(context, Icons.history, 'Log aktivitas',
                'Siapa mengubah apa & kapan',
                () => push(const ActivityLogScreen())),
        ],
      ),
    );
  }

  Widget _tile(BuildContext context, IconData icon, String title, String sub,
      VoidCallback onTap) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: onTap,
        child: BKCard(
          child: Row(children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm)),
              child: Icon(icon, color: BK.accent, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title,
                        style:
                            BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                    Text(sub, style: BKText.hintN),
                  ]),
            ),
            const Icon(Icons.chevron_right, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}
