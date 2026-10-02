import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../repositories/loyalty_repository.dart';
import '../../theme.dart';
import '../../ui/skeletons.dart';

/// Detail satu kartu stempel (per bisnis): kartu progres "gamified" + histori.
class StampCardDetailScreen extends StatefulWidget {
  const StampCardDetailScreen({super.key, required this.card});
  final StampCard card;

  @override
  State<StampCardDetailScreen> createState() => _StampCardDetailScreenState();
}

class _StampCardDetailScreenState extends State<StampCardDetailScreen>
    with SingleTickerProviderStateMixin {
  List<StampEvent> _events = [];
  bool _loading = true;

  // Denyut halus untuk slot stempel "berikutnya" → terasa hidup/gamified.
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1100),
  )..repeat(reverse: true);

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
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

  String get _rewardLabel {
    switch (widget.card.rewardType) {
      case 'free_item':
        return 'Gratis 1 item';
      case 'discount':
        return 'Diskon spesial';
      default:
        return 'Hadiah spesial';
    }
  }

  @override
  Widget build(BuildContext context) {
    final card = widget.card;
    final total = card.threshold > 0 ? card.threshold : 1;
    final filled = card.progress.clamp(0, total);
    final rem = (total - filled).clamp(0, total);
    final hasReward = card.rewardAvailable > 0;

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
          _heroCard(card, total: total, filled: filled, rem: rem, hasReward: hasReward),
          const SizedBox(height: 14),
          _rewardGoal(hasReward: hasReward, rewardCount: card.rewardAvailable),
          const SizedBox(height: 24),
          Text('Riwayat', style: BKText.h3),
          const SizedBox(height: 12),
          if (_loading)
            const BKInlineListSkeleton()
          else if (_events.isEmpty)
            Text('Belum ada aktivitas.', style: BKText.bodyMdN.copyWith(color: BK.ink3))
          else
            for (int i = 0; i < _events.length; i++)
              _timelineRow(_events[i], isLast: i == _events.length - 1),
        ],
      ),
    );
  }

  // --- Kartu utama "gamified": gradient + koleksi koin stempel + progress bar ---
  Widget _heroCard(StampCard card,
      {required int total, required int filled, required int rem, required bool hasReward}) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: BK.heroGradient,
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(BK.radius),
        boxShadow: BK.elev2,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: const Icon(Icons.local_activity_rounded, size: 18, color: Colors.white),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(card.programName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                        fontSize: 15, fontWeight: FontWeight.w800, color: Colors.white)),
              ),
            ],
          ),
          const SizedBox(height: 18),
          // Angka besar progres.
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text('$filled',
                  style: const TextStyle(
                      fontSize: 44, fontWeight: FontWeight.w900, color: Colors.white, height: 1)),
              Text(' / $total',
                  style: TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w700,
                      color: Colors.white.withValues(alpha: 0.72))),
              const SizedBox(width: 8),
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text('stempel',
                    style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: Colors.white.withValues(alpha: 0.72))),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            hasReward
                ? 'Hadiah siap ditukar! 🎉'
                : (rem == 1 ? '1 stempel lagi menuju hadiah 🎁' : '$rem stempel lagi menuju hadiah 🎁'),
            style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: Colors.white.withValues(alpha: 0.92)),
          ),
          const SizedBox(height: 18),
          // Koleksi koin stempel.
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [for (int i = 0; i < total; i++) _stampCoin(i, filled)],
          ),
          const SizedBox(height: 18),
          // Progress bar.
          ClipRRect(
            borderRadius: BorderRadius.circular(BK.rPill),
            child: LinearProgressIndicator(
              value: total == 0 ? 0 : filled / total,
              minHeight: 8,
              backgroundColor: Colors.white.withValues(alpha: 0.22),
              valueColor: const AlwaysStoppedAnimation(Colors.white),
            ),
          ),
        ],
      ),
    );
  }

  /// Satu koin stempel. Terisi = putih solid + centang; berikutnya = berdenyut
  /// dengan cincin putih; sisanya = samar.
  Widget _stampCoin(int i, int filled) {
    const size = 38.0;
    final isFilled = i < filled;
    final isNext = i == filled;
    if (isFilled) {
      return Container(
        width: size,
        height: size,
        decoration: const BoxDecoration(shape: BoxShape.circle, color: Colors.white),
        child: const Icon(Icons.check_rounded, size: 20, color: BK.accent),
      );
    }
    if (isNext) {
      return ScaleTransition(
        scale: Tween(begin: 0.92, end: 1.06).animate(
          CurvedAnimation(parent: _pulse, curve: Curves.easeInOut),
        ),
        child: Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: Colors.white.withValues(alpha: 0.16),
            border: Border.all(color: Colors.white, width: 2),
          ),
          child: Icon(Icons.star_rounded, size: 18, color: Colors.white.withValues(alpha: 0.95)),
        ),
      );
    }
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: Colors.white.withValues(alpha: 0.08),
        border: Border.all(color: Colors.white.withValues(alpha: 0.28), width: 1.5),
      ),
    );
  }

  // --- Tujuan hadiah / status reward ---
  Widget _rewardGoal({required bool hasReward, required int rewardCount}) {
    if (hasReward) {
      return Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.liveSoft,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.live.withValues(alpha: 0.35)),
        ),
        child: Row(children: [
          Container(
            width: 40,
            height: 40,
            decoration: const BoxDecoration(shape: BoxShape.circle, color: BK.live),
            child: const Icon(Icons.card_giftcard_rounded, size: 20, color: Colors.white),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('$rewardCount reward siap dipakai',
                  style: BKText.bodyMd.copyWith(color: BK.live)),
              const SizedBox(height: 2),
              Text('Tunjukkan ke kasir saat transaksi berikutnya.',
                  style: BKText.hintN.copyWith(color: BK.live.withValues(alpha: 0.9))),
            ]),
          ),
        ]),
      );
    }
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
      ),
      child: Row(children: [
        Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.rSm)),
          child: const Icon(Icons.card_giftcard_rounded, size: 20, color: BK.pend),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Hadiahmu', style: BKText.hintN),
            const SizedBox(height: 2),
            Text(_rewardLabel, style: BKText.bodyMd),
          ]),
        ),
      ]),
    );
  }

  // --- Baris timeline histori: node berwarna + garis penghubung ---
  Widget _timelineRow(StampEvent e, {required bool isLast}) {
    final (icon, color) = _eventStyle(e.eventType);
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Column(
            children: [
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: color.withValues(alpha: 0.12),
                  border: Border.all(color: color.withValues(alpha: 0.35)),
                ),
                child: Icon(icon, size: 17, color: color),
              ),
              if (!isLast)
                Expanded(
                  child: Container(width: 2, color: BK.line),
                ),
            ],
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: isLast ? 0 : 18, top: 5),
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
          ),
        ],
      ),
    );
  }

  (IconData, Color) _eventStyle(String type) {
    switch (type) {
      case 'purchase_earned':
        return (Icons.add_rounded, BK.accent);
      case 'reward_issued':
        return (Icons.card_giftcard_rounded, BK.live);
      case 'reward_redeemed':
        return (Icons.redeem_rounded, BK.pend);
      default:
        return (Icons.circle, BK.ink3);
    }
  }
}
