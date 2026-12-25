import 'package:flutter/material.dart';

import '../theme.dart';
import '../data/feedback_settings.dart';
import '../ui/haptics.dart';
import '../ui/sound.dart';

/// Pengaturan umpan balik lokal-perangkat: getah taktil (haptic) & suara efek.
class FeedbackSettingsScreen extends StatelessWidget {
  const FeedbackSettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final fx = BkFeedbackSettings.instance;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Umpan balik & suara',
            style: BKText.title),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          Text('Atur getar, suara & pop-up saat kamu memakai aplikasi. Preferensi ini tersimpan di perangkat ini saja.',
              style: BKText.bodyMdN.copyWith(height: 1.4)),
          const SizedBox(height: 16),
          ValueListenableBuilder<bool>(
            valueListenable: fx.haptics,
            builder: (_, on, _) => _switchTile(
              icon: Icons.vibration_rounded,
              title: 'Getar (haptic)',
              subtitle: 'Getar tipis saat menekan tombol, checkout, & error.',
              value: on,
              onChanged: (v) {
                fx.setHaptics(v);
                if (v) BkHaptic.success();
              },
            ),
          ),
          const SizedBox(height: 10),
          ValueListenableBuilder<bool>(
            valueListenable: fx.alerts,
            builder: (_, on, _) => _switchTile(
              icon: Icons.notifications_active_rounded,
              title: 'Bunyi pesanan masuk',
              subtitle: 'Bunyi keras saat pesanan, booking, atau pembayaran masuk selama aplikasi terbuka. Musik di HP dijeda sebentar.',
              value: on,
              onChanged: (v) {
                fx.setAlerts(v);
                if (v) BkSound.alert(BkSoundEvent.paymentReceived);
              },
            ),
          ),
          const SizedBox(height: 10),
          ValueListenableBuilder<bool>(
            valueListenable: fx.popup,
            builder: (_, on, _) => _switchTile(
              icon: Icons.web_asset_rounded,
              title: 'Pop-up pesanan masuk',
              subtitle: 'Muncul di atas layar saat ada pesanan atau booking baru. Kalau dimatikan, tetap tercatat di daftar.',
              value: on,
              onChanged: fx.setPopup,
            ),
          ),
          const SizedBox(height: 10),
          ValueListenableBuilder<bool>(
            valueListenable: fx.sound,
            builder: (_, on, _) => _switchTile(
              icon: Icons.volume_up_rounded,
              title: 'Suara efek',
              subtitle: 'Bunyi pendek saat transaksi sukses, gagal, atau scan.',
              value: on,
              onChanged: (v) {
                fx.setSound(v);
                if (v) BkSound.play(BkSoundEvent.success);
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _switchTile({
    required IconData icon,
    required String title,
    required String subtitle,
    required bool value,
    required ValueChanged<bool> onChanged,
  }) {
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      child: Row(children: [
        Container(
          width: 40, height: 40,
          decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
          child: Icon(icon, color: BK.accent, size: 20),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: 2),
            Text(subtitle, style: BKText.hintN.copyWith(height: 1.3)),
          ]),
        ),
        Switch.adaptive(value: value, activeThumbColor: BK.accent, onChanged: onChanged),
      ]),
    );
  }
}
