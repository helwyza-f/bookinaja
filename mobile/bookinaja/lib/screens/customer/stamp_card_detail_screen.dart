import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../repositories/loyalty_repository.dart';
import '../../theme.dart';
import '../../ui/skeletons.dart';

/// Detail satu kartu stempel (per bisnis): progres besar, reward, & histori.
class StampCardDetailScreen extends StatefulWidget {
  const StampCardDetailScreen({super.key, required this.card});
  final StampCard card;

  @override
  State<StampCardDetailScreen> createState() => _StampCardDetailScreenState();
}

class _StampCardDetailScreenState extends State<StampCardDetailScreen> {
  List<StampEvent> _events = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final items = await context
          .read<LoyaltyRepository>()
          .membershipHistory(widget.card.membershipId);
      if (!mounted) return;
      setState(() {
        _events = items;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  String _ago(DateTime? d) {
    if (d == null) return '';
    final days = DateTime.now().difference(d).inDays;
    if (days <= 0) return 'hari ini';
    if (days == 1) return 'kemarin';
    if (days < 30) return '$days hari lalu';
    final m = (days / 30).floor();
    return m < 12 ? '$m bln lalu' : '${(m / 12).floor()} thn lalu';
  }

  @override
  Widget build(BuildContext context) {
    final card = widget.card;
    final total = card.threshold > 0 ? card.threshold : 1;
    final filled = card.progress.clamp(0, total);
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: Text(card.tenantName.isEmpty ? card.programName : card.tenantName,
            style: const TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.radius),
              border: Border.all(
                  color: card.rewardAvailable > 0 ? BK.live : BK.line,
                  width: card.rewardAvailable > 0 ? 1.6 : 1),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(card.programName,
                    style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 14),
                Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    for (int i = 0; i < total; i++)
                      Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: i < filled ? BK.accent : BK.card2,
                          border: Border.all(
                              color: i < filled ? BK.accent : BK.line, width: 1.5),
                        ),
                        child: i < filled
                            ? const Icon(Icons.check_rounded, size: 18, color: Colors.white)
                            : null,
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                Text('$filled / $total stempel siklus berjalan', style: BKText.captionN),
                if (card.rewardAvailable > 0) ...[
                  const SizedBox(height: 12),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 12),
                    decoration: BoxDecoration(
                      color: BK.live.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(BK.rSm),
                    ),
                    child: Row(children: [
                      const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.live),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text('${card.rewardAvailable} reward siap dipakai — tunjukkan ke kasir saat transaksi berikutnya.',
                            style: BKText.captionN.copyWith(color: BK.live, fontWeight: FontWeight.w700)),
                      ),
                    ]),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 22),
          Text('Riwayat', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          if (_loading)
            const BKInlineListSkeleton()
          else if (_events.isEmpty)
            Text('Belum ada aktivitas.', style: BKText.bodyMdN.copyWith(color: BK.ink3))
          else
            for (final e in _events)
              Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                    color: BK.card,
                    borderRadius: BorderRadius.circular(BK.rSm),
                    border: Border.all(color: BK.line)),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(e.label, style: BKText.bodyMd),
                          if (e.at != null) ...[
                            const SizedBox(height: 2),
                            Text(_ago(e.at), style: BKText.hintN),
                          ],
                        ],
                      ),
                    ),
                    if (e.eventType == 'purchase_earned')
                      const Icon(Icons.add_circle_outline, size: 18, color: BK.accent)
                    else if (e.eventType == 'reward_issued')
                      const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.live),
                  ],
                ),
              ),
        ],
      ),
    );
  }
}
