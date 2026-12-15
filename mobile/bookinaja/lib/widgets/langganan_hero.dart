import '../app_policy.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/subscription_view.dart';
import '../screens/subscription_screen.dart';
import '../state/auth_controller.dart';
import '../theme.dart';

/// Hero langganan di puncak hub "Lainnya" - pintu utama ke [SubscriptionScreen].
/// Semua copy & state dari [SubView] (satu sumber kebenaran). Aktif = kartu
/// putih tenang; trial/non-aktif = hero berwarna (non-aktif merah, sisanya biru).
class LanggananHero extends StatelessWidget {
  /// Override state (mis. di layar Langganan yg memakai data /billing lebih
  /// otoritatif). Null → pakai [AuthController.subView].
  final SubView? view;

  /// Tombol "Pilih paket →". Dimatikan saat hero dipakai sebagai header di
  /// layar Langganan (daftar paket sudah ada tepat di bawahnya).
  final bool showCta;

  /// Tap membuka [SubscriptionScreen]. Dimatikan saat sudah di layar itu.
  final bool interactive;

  const LanggananHero({
    super.key,
    this.view,
    this.showCta = true,
    this.interactive = true,
  });

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final v = view ?? auth.subView;

    final VoidCallback? open = interactive
        ? () => Navigator.of(
            context,
          ).push(MaterialPageRoute(builder: (_) => const SubscriptionScreen()))
        : null;

    if (v.lifetime) {
      return _LifetimeHero(view: v, onTap: open, showCta: showCta);
    }
    if (v.isActive) {
      return _ActiveHero(view: v, onTap: open, showCta: showCta);
    }

    // Warna kartu naik bertingkat sesuai fase grace (soft→friksi→lock).
    final Color bg = switch (v.tone) {
      SubTone.soft => BK.pend, // amber - langganan berakhir, fitur masih penuh
      SubTone.friction => BK.friction, // orange - kenyamanan dicabut
      SubTone.locked => BK.crit, // merah - operasi dikunci
      _ => BK.accent, // trial/unknown - biru netral
    };
    final IconData chipIcon = switch (v.tone) {
      SubTone.soft => Icons.lock_clock_outlined,
      SubTone.friction => Icons.warning_amber_rounded,
      SubTone.locked => Icons.lock_outline,
      _ => Icons.access_time,
    };
    // Trial/normal → gradient hero brand (senada hero omzet dashboard). Fase
    // grace (soft/friction/locked) tetap warna peringatan flat.
    final bool brandHero =
        v.tone != SubTone.soft &&
        v.tone != SubTone.friction &&
        v.tone != SubTone.locked;

    return GestureDetector(
      onTap: open,
      child: Container(
        padding: const EdgeInsets.all(15),
        decoration: BoxDecoration(
          gradient: brandHero
              ? const LinearGradient(
                  colors: BK.heroGradient,
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                )
              : null,
          color: brandHero ? null : bg,
          borderRadius: BorderRadius.circular(BK.r16),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'LANGGANAN',
                    style: BKText.small.copyWith(
                      color: Colors.white70,
                      letterSpacing: 1,
                    ),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.2),
                    borderRadius: BorderRadius.circular(BK.r20),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(chipIcon, size: 12, color: Colors.white),
                      const SizedBox(width: 4),
                      Text(
                        v.pill,
                        style: BKText.small.copyWith(color: Colors.white),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(v.headline, style: BKText.t20.copyWith(color: Colors.white)),
            if (v.countdown != null) ...[
              const SizedBox(height: 2),
              Text(
                v.countdown!,
                style: BKText.bodySm.copyWith(
                  fontWeight: FontWeight.w700,
                  color: Colors.white,
                ),
              ),
            ],
            const SizedBox(height: 4),
            Text(
              v.meaning,
              style: BKText.bodySmN.copyWith(color: Colors.white, height: 1.4),
            ),
            if (showCta) ...[
              const SizedBox(height: 13),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: Colors.white,
                    foregroundColor: brandHero ? BK.heroTop : bg,
                    padding: const EdgeInsets.symmetric(vertical: 11),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(BK.rSm),
                    ),
                  ),
                  onPressed: open,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        AppPolicy.inAppSubscriptionPurchase
                            ? v.cta
                            : 'Lihat langganan',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(width: 6),
                      const Icon(Icons.arrow_forward, size: 16),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _ActiveHero extends StatelessWidget {
  final SubView view;
  final VoidCallback? onTap;
  final bool showCta;
  const _ActiveHero({
    required this.view,
    required this.onTap,
    this.showCta = true,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: BKCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'LANGGANAN',
                    style: BKText.small.copyWith(
                      color: BK.ink3,
                      letterSpacing: 1,
                    ),
                  ),
                ),
                Pill.live('Aktif'),
              ],
            ),
            const SizedBox(height: 8),
            Text(view.headline, style: BKText.t20),
            if (view.countdown != null) ...[
              const SizedBox(height: 3),
              Text(
                view.countdown!,
                style: BKText.bodySmN.copyWith(color: BK.ink2),
              ),
            ],
            if (showCta) ...[
              const SizedBox(height: 13),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: BK.ink,
                    backgroundColor: BK.card2,
                    side: const BorderSide(color: BK.line),
                    padding: const EdgeInsets.symmetric(vertical: 11),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(BK.rSm),
                    ),
                  ),
                  onPressed: onTap,
                  child: Text(
                    AppPolicy.inAppSubscriptionPurchase
                        ? view.cta
                        : 'Lihat langganan',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Hero Lifetime Deal - gradasi hero brand + aksen emas, ikon ∞,
/// dan ringkasan benefit. Beda jelas dari langganan bulanan biasa.
class _LifetimeHero extends StatelessWidget {
  final SubView view;
  final VoidCallback? onTap;
  final bool showCta;
  const _LifetimeHero({
    required this.view,
    required this.onTap,
    this.showCta = true,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: BK.heroGradient,
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(color: BK.goldSoft.withValues(alpha: 0.35)),
          boxShadow: const [
            BoxShadow(
              color: BK.shadowHero,
              blurRadius: 18,
              offset: Offset(0, 8),
            ),
          ],
        ),
        child: Stack(
          children: [
            // Watermark ∞ besar di pojok - penanda "selamanya".
            Positioned(
              right: -18,
              bottom: -34,
              child: Icon(
                Icons.all_inclusive,
                size: 140,
                color: BK.goldSoft.withValues(alpha: 0.08),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(BK.s4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'LANGGANAN',
                          style: BKText.small.copyWith(
                            color: Colors.white60,
                            letterSpacing: 1,
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          gradient: const LinearGradient(
                            colors: [BK.goldSoft, BK.pend],
                          ),
                          borderRadius: BorderRadius.circular(BK.r20),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.workspace_premium,
                              size: 12,
                              color: BK.ink,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              'LIFETIME',
                              style: BKText.micro.copyWith(
                                color: BK.ink,
                                letterSpacing: 0.8,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: BK.s3),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.center,
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        decoration: BoxDecoration(
                          color: BK.goldSoft.withValues(alpha: 0.15),
                          borderRadius: BorderRadius.circular(BK.rSm),
                        ),
                        child: const Icon(
                          Icons.all_inclusive,
                          color: BK.goldSoft,
                          size: 26,
                        ),
                      ),
                      const SizedBox(width: BK.s3),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Pro Selamanya',
                              style: BKText.t20.copyWith(color: Colors.white),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              'Lifetime Deal · sekali bayar',
                              style: BKText.bodySm.copyWith(color: BK.goldSoft),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: BK.s3),
                  Wrap(
                    spacing: BK.s2,
                    runSpacing: BK.s2,
                    children: const [
                      _Perk('Semua fitur Pro'),
                      _Perk('Tanpa perpanjangan'),
                      _Perk('Update gratis'),
                    ],
                  ),
                  if (view.lifetimeDue && view.countdown != null) ...[
                    const SizedBox(height: BK.s3),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.10),
                        borderRadius: BorderRadius.circular(BK.rSm),
                      ),
                      child: Text(
                        view.countdown!,
                        style: BKText.bodySm.copyWith(
                          color: BK.goldSoft,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                  if (showCta) ...[
                    const SizedBox(height: BK.s4),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        style: FilledButton.styleFrom(
                          backgroundColor: BK.goldSoft,
                          foregroundColor: BK.ink,
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(BK.rSm),
                          ),
                        ),
                        onPressed: onTap,
                        child: Text(
                          AppPolicy.inAppSubscriptionPurchase
                              ? view.cta
                              : 'Lihat langganan',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Perk extends StatelessWidget {
  final String text;
  const _Perk(this.text);

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(BK.r20),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.check_circle, size: 13, color: BK.goldSoft),
          const SizedBox(width: 5),
          Text(text, style: BKText.hint.copyWith(color: Colors.white)),
        ],
      ),
    );
  }
}
