import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../repositories/dinein_repository.dart';
import '../models/pricing_preview.dart';

/// Banner pengumuman aturan harga fleksibel (happy hour / jam sibuk) yang sedang
/// aktif untuk tenant. Dipasang di entry screen customer (booking flow & dine-in
/// menu) agar SADAR MODE — rule berlaku ke booking (harga baris dasar) maupun
/// F&B (subtotal keranjang), jadi bannernya bukan milik satu surface saja.
///
/// Deteksi via /public/pricing/preview dengan subtotal probe (scope 'all').
/// Angka pastinya tetap tampil di ringkasan booking / keranjang.
class ActivePricingBanner extends StatefulWidget {
  final String tenantId;
  final EdgeInsetsGeometry? margin;
  const ActivePricingBanner({super.key, required this.tenantId, this.margin});

  @override
  State<ActivePricingBanner> createState() => _ActivePricingBannerState();
}

class _ActivePricingBannerState extends State<ActivePricingBanner> {
  CartPricingPreview? _preview;

  @override
  void initState() {
    super.initState();
    _probe();
  }

  Future<void> _probe() async {
    if (widget.tenantId.isEmpty) return;
    try {
      final res = await context.read<DineInRepository>().pricingPreview(
            tenantId: widget.tenantId,
            subtotal: 1000000,
          );
      if (mounted) setState(() => _preview = res);
    } catch (_) {
      /* diam-diam: banner opsional */
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = _preview;
    if (p == null || !p.hasRuleEffect) return const SizedBox.shrink();
    final isSurcharge = p.ruleDiscount > 0;
    final names = p.appliedRules.map((r) => r.name).where((n) => n.isNotEmpty).join(' • ');
    if (names.isEmpty) return const SizedBox.shrink();

    return Container(
      margin: widget.margin ?? const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: isSurcharge ? BK.card2 : BK.accentSoft,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(
          color: isSurcharge ? BK.line : BK.accent.withValues(alpha: 0.35),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(isSurcharge ? '🕒' : '🔥', style: const TextStyle(fontSize: 18)),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '$names aktif',
                  style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 2),
                Text(
                  isSurcharge
                      ? 'Harga menyesuaikan jam ini. Rincian saat pesan.'
                      : 'Harga spesial otomatis diterapkan saat pesan.',
                  style: BKText.captionN,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
