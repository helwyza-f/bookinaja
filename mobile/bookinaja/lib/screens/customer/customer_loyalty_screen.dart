import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../ui/skeletons.dart';
import '../../ui/mascot.dart';
import '../../repositories/loyalty_repository.dart';
import 'loyalty_card_detail_screen.dart';

/// Kartu loyalti customer (modul loyalti terpadu, per-bisnis). Dompet bertumpuk:
/// satu kartu per tenant yang punya program loyalti. Tier CRM global lama tidak
/// lagi ditampilkan di sini - loyalti kini murni per-tenant.
class CustomerLoyaltyScreen extends StatefulWidget {
  const CustomerLoyaltyScreen({super.key});

  @override
  State<CustomerLoyaltyScreen> createState() => _CustomerLoyaltyScreenState();
}

class _CustomerLoyaltyScreenState extends State<CustomerLoyaltyScreen> {
  List<LoyaltyCardView> _cards = [];
  bool _loadingCards = true;
  String _query = '';

  @override
  void initState() {
    super.initState();
    _loadCards();
  }

  Future<void> _loadCards() async {
    try {
      final items = await context.read<LoyaltyRepository>().cards();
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

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Kartu Loyalti', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // Kartu loyalti per-bisnis (reward yang bisa ditebus).
          Text('Kumpulkan reward di bisnis yang punya program loyalti - tiap kartu penuh, dapat hadiah.',
              style: BKText.bodyMdN.copyWith(color: BK.ink2, height: 1.5)),
          const SizedBox(height: 14),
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
                Text('Belum ada kartu loyalti', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                const Text('Kartu muncul otomatis saat kamu bertransaksi di bisnis yang punya program loyalti.',
                    textAlign: TextAlign.center, style: BKText.captionN),
              ]),
            )
          else
            ..._stampSection(),
        ],
      ),
    );
  }

  List<Widget> _stampSection() {
    final q = _query.trim().toLowerCase();
    final filtered = _cards.where((c) {
      if (q.isEmpty) return true;
      return c.tenantName.toLowerCase().contains(q);
    }).toList();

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
      if (filtered.isEmpty)
        Text('Tak ada bisnis yang cocok.',
            style: BKText.bodyMdN.copyWith(color: BK.ink3)),
      for (final card in filtered) _stampCard(card),
    ];
  }

  Widget _stampCard(LoyaltyCardView card) {
    final total = (card.progressTarget ?? 1).round().clamp(1, 1 << 30);
    final filled = (card.progressCurrent ?? 0).round().clamp(0, total);
    final ready = card.rewardReady;
    final content = Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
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
                child: Text(card.tenantName,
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
                  child: Text('Hadiah siap',
                      style: BKText.captionN
                          .copyWith(color: BK.live, fontWeight: FontWeight.w800)),
                )
              else
                const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
            ],
          ),
          const SizedBox(height: 10),
          if (card.kind == 'stamp')
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (int i = 0; i < (total > 20 ? 20 : total); i++)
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
          Text(
              card.kind == 'points'
                  ? '${card.primaryValue} poin - ketuk untuk QR & detail'
                  : '$filled / $total stempel - ketuk untuk QR & detail',
              style: BKText.captionN),
        ],
      ),
    );
    return InkWell(
      borderRadius: BorderRadius.circular(BK.rSm),
      onTap: () => Navigator.of(context).push(MaterialPageRoute(
          builder: (_) => LoyaltyCardDetailScreen(card: card))),
      child: content,
    );
  }

}
