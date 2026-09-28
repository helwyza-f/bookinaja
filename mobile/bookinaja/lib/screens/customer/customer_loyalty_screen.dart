import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../ui/skeletons.dart';
import '../../ui/mascot.dart';
import '../../state/auth_controller.dart';
import '../../repositories/loyalty_repository.dart';
import 'stamp_card_detail_screen.dart';

/// Ringkasan loyalitas customer: tier saat ini, kartu stempel lintas-tenant, dan
/// penjelasan tingkatan. (Poin global lama diparkir — tak ditampilkan, D1b.)
class CustomerLoyaltyScreen extends StatefulWidget {
  const CustomerLoyaltyScreen({super.key});

  @override
  State<CustomerLoyaltyScreen> createState() => _CustomerLoyaltyScreenState();
}

class _CustomerLoyaltyScreenState extends State<CustomerLoyaltyScreen> {
  List<StampCard> _cards = [];
  bool _loadingCards = true;
  String _query = '';
  bool _showOld = false; // tampilkan kartu lama tak aktif?

  @override
  void initState() {
    super.initState();
    _loadCards();
  }

  Future<void> _loadCards() async {
    try {
      final items = await context.read<LoyaltyRepository>().memberships();
      if (!mounted) return;
      setState(() {
        _cards = items;
        _loadingCards = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loadingCards = false);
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
    final active = _tiers.firstWhere(
      (t) => t.code == tierCode,
      orElse: () => _tiers.first,
    );

    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Loyalitas & Reward', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // --- Kartu tier (status, bukan saldo poin) ---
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
                const SizedBox(height: 14),
                Text(active.desc,
                    style: BKText.bodyMdN.copyWith(color: Colors.white, height: 1.4)),
              ],
            ),
          ),
          const SizedBox(height: 22),
          // --- Kartu stempel per tenant (reward yang bisa ditebus) ---
          Text('Kartu stempel',
              style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Text('Kumpulkan stempel di tenant yang punya program reward — tiap kartu penuh, dapat hadiah.',
              style: BKText.bodyMdN.copyWith(color: BK.ink2, height: 1.5)),
          const SizedBox(height: 12),
          if (_loadingCards)
            const BKInlineListSkeleton()
          else if (_cards.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 14),
              decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.rSm), border: Border.all(color: BK.line)),
              child: Column(children: [
                Mascot(pose: MascotPose.empty, size: 72, tint: BK.accent),
                const SizedBox(height: 10),
                Text('Belum ada kartu stempel', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                const Text('Kartu muncul otomatis saat kamu bertransaksi di tenant yang punya program stempel.',
                    textAlign: TextAlign.center, style: BKText.captionN),
              ]),
            )
          else
            ..._stampSection(),
          const SizedBox(height: 22),
          // --- Tingkatan (tier dari jumlah transaksi) ---
          Text('Tingkatan', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Text('Makin sering bertransaksi di tenant Bookinaja, makin tinggi tier kamu.',
              style: BKText.bodyMdN.copyWith(color: BK.ink2, height: 1.5)),
          const SizedBox(height: 10),
          for (final t in _tiers) _tierRow(t, isActive: t.code == tierCode),
        ],
      ),
    );
  }

  List<Widget> _stampSection() {
    final q = _query.trim().toLowerCase();
    final filtered = _cards.where((c) {
      if (q.isEmpty) return true;
      return c.tenantName.toLowerCase().contains(q) ||
          c.programName.toLowerCase().contains(q);
    }).toList();
    final active = filtered.where((c) => c.isActive).toList();
    final old = filtered.where((c) => !c.isActive).toList();

    return [
      // Cari muncul saat kartu banyak.
      if (_cards.length >= 6)
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: TextField(
            onChanged: (v) => setState(() => _query = v),
            decoration: InputDecoration(
              hintText: 'Cari bisnis…',
              hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
              prefixIcon: const Icon(Icons.search, size: 18, color: BK.ink3),
              isDense: true,
              filled: true,
              fillColor: BK.card2,
              contentPadding: const EdgeInsets.symmetric(vertical: 12, horizontal: 12),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(BK.rSm),
                borderSide: BorderSide.none,
              ),
            ),
          ),
        ),
      if (active.isEmpty && old.isEmpty)
        Text('Tak ada bisnis yang cocok.',
            style: BKText.bodyMdN.copyWith(color: BK.ink3)),
      for (final card in active) _stampCard(card),
      // Kartu lama (tak aktif > 6 bln) disembunyikan di balik toggle.
      if (old.isNotEmpty) ...[
        const SizedBox(height: 4),
        InkWell(
          onTap: () => setState(() => _showOld = !_showOld),
          borderRadius: BorderRadius.circular(BK.rSm),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
            child: Row(children: [
              Icon(_showOld ? Icons.expand_less : Icons.expand_more,
                  size: 20, color: BK.ink2),
              const SizedBox(width: 6),
              Text(_showOld
                  ? 'Sembunyikan kartu lama'
                  : '${old.length} kartu lama tak aktif',
                  style: BKText.captionN.copyWith(fontWeight: FontWeight.w700)),
            ]),
          ),
        ),
        if (_showOld) for (final card in old) _stampCard(card, dim: true),
      ],
    ];
  }

  Widget _stampCard(StampCard card, {bool dim = false}) {
    final total = card.threshold > 0 ? card.threshold : 1;
    final filled = card.progress.clamp(0, total);
    final ready = card.rewardAvailable > 0;
    final content = Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        // Reward siap → menonjol (border + latar hijau lembut).
        color: ready ? BK.live.withValues(alpha: 0.06) : BK.card,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: ready ? BK.live : BK.line, width: ready ? 1.5 : 1),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (ready) ...[
                const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.live),
                const SizedBox(width: 6),
              ],
              Expanded(
                child: Text(card.tenantName.isEmpty ? card.programName : card.tenantName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
              ),
              if (ready)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: BK.live.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(BK.rSm),
                  ),
                  child: Text('${card.rewardAvailable} reward siap',
                      style: BKText.captionN
                          .copyWith(color: BK.live, fontWeight: FontWeight.w800)),
                )
              else
                const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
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
          Text('$filled / $total stempel — ketuk untuk detail',
              style: BKText.captionN),
        ],
      ),
    );
    final tappable = InkWell(
      borderRadius: BorderRadius.circular(BK.rSm),
      onTap: card.membershipId.isEmpty
          ? null
          : () => Navigator.of(context).push(MaterialPageRoute(
              builder: (_) => StampCardDetailScreen(card: card))),
      child: content,
    );
    return dim ? Opacity(opacity: 0.6, child: tappable) : tappable;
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
