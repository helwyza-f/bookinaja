import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../ui/skeletons.dart';
import '../../ui/mascot.dart';
import '../../state/auth_controller.dart';
import '../../models/point_event.dart';
import '../../repositories/loyalty_repository.dart';

/// Ringkasan loyalitas customer: tier saat ini, total poin, penjelasan
/// tingkatan, dan riwayat poin lintas-tenant.
class CustomerLoyaltyScreen extends StatefulWidget {
  const CustomerLoyaltyScreen({super.key});

  @override
  State<CustomerLoyaltyScreen> createState() => _CustomerLoyaltyScreenState();
}

class _CustomerLoyaltyScreenState extends State<CustomerLoyaltyScreen> {
  List<PointEvent> _history = [];
  bool _loadingHistory = true;
  List<StampCard> _cards = [];

  @override
  void initState() {
    super.initState();
    _loadHistory();
    _loadCards();
  }

  Future<void> _loadHistory() async {
    try {
      final items = await context.read<LoyaltyRepository>().pointHistory();
      if (!mounted) return;
      setState(() {
        _history = items;
        _loadingHistory = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loadingHistory = false);
    }
  }

  Future<void> _loadCards() async {
    try {
      final items = await context.read<LoyaltyRepository>().memberships();
      if (!mounted) return;
      setState(() => _cards = items);
    } catch (_) {
      /* diam: bagian stempel disembunyikan bila gagal/tak ada */
    }
  }

  static const _tiers = <_TierInfo>[
    _TierInfo('NEW', 'Baru', 'Pelanggan baru bergabung.', BK.ink3),
    _TierInfo('REGULAR', 'Reguler', 'Sudah beberapa kali bertransaksi.', BK.accent),
    _TierInfo('GOLD', 'Gold', 'Pelanggan setia dengan transaksi rutin.', BK.gold),
    _TierInfo('VIP', 'VIP', 'Pelanggan prioritas dengan nilai tertinggi.', Color(0xFF7C3AED)), // design-ok: aksen varian one-off
  ];

  @override
  Widget build(BuildContext context) {
    final c = context.watch<AuthController>().customer;
    final tierCode = (c?.tier ?? 'NEW').toUpperCase();
    final points = c?.loyaltyPoints ?? 0;
    final active = _tiers.firstWhere(
      (t) => t.code == tierCode,
      orElse: () => _tiers.first,
    );

    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Poin & Loyalitas', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // --- Kartu poin ---
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(BK.radius),
              gradient: LinearGradient(
                colors: [active.color, active.color.withValues(alpha: 0.72)],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.workspace_premium, color: Colors.white, size: 20),
                    const SizedBox(width: 8),
                    Text('Tier ${active.label}',
                        style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
                  ],
                ),
                const SizedBox(height: 18),
                Text('$points',
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 40, height: 1)),
                const SizedBox(height: 2),
                Text('poin loyalitas', style: BKText.bodyMdN.copyWith(color: Colors.white70)),
              ],
            ),
          ),
          const SizedBox(height: 20),
          // --- Kartu stempel per tenant (Fase 2) ---
          if (_cards.isNotEmpty) ...[
            Text('Kartu stempel',
                style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 10),
            for (final card in _cards) _stampCard(card),
            const SizedBox(height: 22),
          ],
          Text('Cara mengumpulkan poin',
              style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Text(
            'Setiap transaksi yang selesai di tenant Bookinaja menambah poin dan '
            'membantu kamu naik tier. Poin bisa dimanfaatkan untuk benefit yang '
            'ditawarkan tenant terkait.',
            style: BKText.bodyMdN.copyWith(height: 1.55),
          ),
          const SizedBox(height: 22),
          Text('Tingkatan', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          for (final t in _tiers) _tierRow(t, isActive: t.code == tierCode),
          const SizedBox(height: 22),
          Text('Riwayat poin', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          if (_loadingHistory)
            const BKInlineListSkeleton()
          else if (_history.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 14),
              decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
              child: Column(children: [
                Mascot(pose: MascotPose.empty, size: 72, tint: BK.accent),
                const SizedBox(height: 10),
                Text('Belum ada aktivitas poin', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                const Text('Poin bertambah tiap kamu selesai booking atau pesan.',
                    textAlign: TextAlign.center, style: BKText.captionN),
              ]),
            )
          else
            for (final e in _history) _historyRow(e),
        ],
      ),
    );
  }

  Widget _stampCard(StampCard card) {
    final total = card.threshold > 0 ? card.threshold : 1;
    final filled = card.progress.clamp(0, total);
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(card.tenantName.isEmpty ? card.programName : card.tenantName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
              ),
              if (card.rewardAvailable > 0)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: BK.live.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(BK.rSm),
                  ),
                  child: Text('${card.rewardAvailable} reward siap',
                      style: BKText.captionN
                          .copyWith(color: BK.live, fontWeight: FontWeight.w800)),
                ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (int i = 0; i < total; i++)
                Container(
                  width: 28,
                  height: 28,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: i < filled ? BK.accent : BK.card2,
                    border: Border.all(
                        color: i < filled ? BK.accent : BK.line, width: 1.4),
                  ),
                  child: i < filled
                      ? const Icon(Icons.check_rounded, size: 16, color: Colors.white)
                      : null,
                ),
            ],
          ),
          const SizedBox(height: 8),
          Text('$filled / $total stempel — kumpulkan untuk reward',
              style: BKText.captionN),
        ],
      ),
    );
  }

  Widget _historyRow(PointEvent e) {
    final positive = e.points >= 0;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(e.description.isNotEmpty ? e.description : (e.tenantName.isNotEmpty ? e.tenantName : 'Aktivitas poin'),
                    maxLines: 2, overflow: TextOverflow.ellipsis,
                    style: BKText.bodyMd),
                const SizedBox(height: 2),
                Text('${e.tenantName.isNotEmpty ? '${e.tenantName} · ' : ''}${e.createdAt.day}/${e.createdAt.month}/${e.createdAt.year}',
                    style: BKText.hintN),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Text('${positive ? '+' : ''}${e.points}',
              style: BKText.titleSm.copyWith(fontWeight: FontWeight.w900, color: positive ? BK.live : BK.crit)),
        ],
      ),
    );
  }

  Widget _tierRow(_TierInfo t, {required bool isActive}) => Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(
          color: isActive ? t.color.withValues(alpha: 0.10) : BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: isActive ? t.color.withValues(alpha: 0.5) : BK.line),
        ),
        child: Row(
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(color: t.color.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(BK.rSm)),
              child: Icon(Icons.star_rounded, color: t.color, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Text(t.label, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
                      if (isActive) ...[
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(color: t.color, borderRadius: BorderRadius.circular(BK.rPill)),
                          child: const Text('Kamu di sini',
                              style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Colors.white)),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(t.desc, style: BKText.captionN),
                ],
              ),
            ),
          ],
        ),
      );
}

class _TierInfo {
  const _TierInfo(this.code, this.label, this.desc, this.color);
  final String code;
  final String label;
  final String desc;
  final Color color;
}
