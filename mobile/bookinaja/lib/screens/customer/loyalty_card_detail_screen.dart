import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../repositories/loyalty_repository.dart';
import '../../theme.dart';

/// Detail satu kartu loyalti customer: QR untuk ditunjukkan ke kasir (token
/// kartu), progress stempel, dan status hadiah. Kasir memindai QR ini untuk
/// menambah stempel / menebus hadiah.
class LoyaltyCardDetailScreen extends StatelessWidget {
  const LoyaltyCardDetailScreen({super.key, required this.card});
  final LoyaltyCardView card;

  @override
  Widget build(BuildContext context) {
    final total = (card.progressTarget ?? 1).round().clamp(1, 1 << 30);
    final filled = (card.progressCurrent ?? 0).round().clamp(0, total);
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        iconTheme: const IconThemeData(color: BK.ink),
        title: Text(card.tenantName.isEmpty ? 'Kartu Loyalti' : card.tenantName,
            style: const TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // Kartu QR
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.radius),
              border: Border.all(color: card.rewardReady ? BK.live : BK.line, width: card.rewardReady ? 1.5 : 1),
            ),
            child: Column(children: [
              if (card.rewardReady)
                Container(
                  margin: const EdgeInsets.only(bottom: 14),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  decoration: BoxDecoration(
                    color: BK.live.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(BK.rPill),
                  ),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    const Icon(Icons.card_giftcard_rounded, size: 16, color: BK.live),
                    const SizedBox(width: 6),
                    Text('Hadiah siap ditebus',
                        style: BKText.captionN
                            .copyWith(color: BK.live, fontWeight: FontWeight.w800)),
                  ]),
                ),
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: QrImageView(
                  data: card.qrToken,
                  version: QrVersions.auto,
                  size: 200,
                  backgroundColor: Colors.white,
                ),
              ),
              const SizedBox(height: 12),
              Text(
                  card.kind == 'points'
                      ? 'Tunjukkan ke kasir untuk tukar poin jadi diskon'
                      : 'Tunjukkan ke kasir untuk tambah stempel / tebus hadiah',
                  textAlign: TextAlign.center,
                  style: BKText.captionN.copyWith(color: BK.ink2)),
            ]),
          ),
          const SizedBox(height: 20),
          // Progress
          Text('${card.primaryValue}${card.secondary.isNotEmpty ? ' ${card.secondary}' : ''} ${card.primaryLabel.toLowerCase()}',
              style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          if (card.kind == 'stamp')
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (int i = 0; i < total; i++)
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: i < filled ? BK.accent : BK.card2,
                      border: Border.all(
                          color: i < filled ? BK.accent : BK.line, width: 1.4),
                    ),
                    child: i < filled
                        ? const Icon(Icons.check_rounded, size: 17, color: Colors.white)
                        : (i == total - 1
                            ? const Icon(Icons.card_giftcard_rounded, size: 15, color: BK.ink3)
                            : null),
                  ),
              ],
            ),
          if (card.rewardLabel.isNotEmpty) ...[
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: BK.gold.withValues(alpha: 0.10),
                borderRadius: BorderRadius.circular(BK.rSm),
                border: Border.all(color: BK.gold.withValues(alpha: 0.4)),
              ),
              child: Row(children: [
                const Icon(Icons.redeem_rounded, size: 18, color: BK.gold),
                const SizedBox(width: 10),
                Expanded(
                  child: Text('Hadiah: ${card.rewardLabel}',
                      style: BKText.bodyStrong.copyWith(color: BK.ink)),
                ),
              ]),
            ),
          ],
        ],
      ),
    );
  }
}
