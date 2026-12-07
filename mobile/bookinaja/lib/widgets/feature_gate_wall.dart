import '../app_policy.dart';
import 'web_managed_note.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../ui/mascot.dart';
import '../state/auth_controller.dart';
import '../screens/paywall_screen.dart';

/// Wall konsisten untuk fitur yang belum aktif di plan tenant. Maskot + benefit
/// singkat + CTA ke paywall (owner) atau imbauan (staff). Dipakai di semua layar
/// terkunci agar seragam. Penegakan asli tetap 403 server; ini layar penjelas.
class FeatureGateWall extends StatelessWidget {
  const FeatureGateWall({
    super.key,
    required this.title,
    required this.description,
    this.planLabel = 'Pro',
  });

  /// Judul benefit yang dikunci, mis. "Kelola stok & stock opname".
  final String title;

  /// Satu kalimat manfaat / apa yang didapat setelah upgrade.
  final String description;

  /// Nama paket minimum, mis. "Pro" / "Scale".
  final String planLabel;

  @override
  Widget build(BuildContext context) {
    final isOwner = context.select<AuthController, bool>((a) => a.isOwner);
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Mascot(pose: MascotPose.upgrade, size: 148),
            const SizedBox(height: 18),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.rPill),
              ),
              child: Text(
                'PAKET ${planLabel.toUpperCase()}',
                style: BKText.hintN.copyWith(
                  color: BK.accent,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.6,
                  fontSize: 11,
                ),
              ),
            ),
            const SizedBox(height: 12),
            Text(title, textAlign: TextAlign.center, style: BKText.h2),
            const SizedBox(height: 6),
            Text(
              description,
              textAlign: TextAlign.center,
              style: BKText.bodyN.copyWith(height: 1.45, color: BK.ink2),
            ),
            const SizedBox(height: 24),
            if (isOwner && !AppPolicy.inAppSubscriptionPurchase)
              const WebManagedNote()
            else if (isOwner)
              BKButton(
                'Lihat paket $planLabel',
                icon: Icons.workspace_premium_outlined,
                size: BKSize.lg,
                expand: true,
                onPressed: () => PaywallScreen.show(context),
              )
            else
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: BK.card,
                  borderRadius: BorderRadius.circular(BK.r16),
                  border: Border.all(color: BK.line),
                ),
                child: Text(
                  'Minta owner workspace untuk upgrade paket agar fitur ini aktif.',
                  textAlign: TextAlign.center,
                  style: BKText.bodySmN,
                ),
              ),
          ],
        ),
      ),
    );
  }
}
