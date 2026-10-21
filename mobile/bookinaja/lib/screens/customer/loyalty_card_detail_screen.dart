import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../repositories/loyalty_repository.dart';
import '../../theme.dart';

/// Detail satu kartu loyalti customer: QR untuk ditunjukkan ke kasir (token
/// kartu) + ringkasan progres. Poin → tampilan gamified (saldo, nilai rupiah,
/// cara dapat & tukar); stempel → grid stempel + status hadiah. Keduanya
/// menampilkan Riwayat (ledger) di bawah.
class LoyaltyCardDetailScreen extends StatefulWidget {
  const LoyaltyCardDetailScreen({super.key, required this.card});
  final LoyaltyCardView card;

  @override
  State<LoyaltyCardDetailScreen> createState() => _LoyaltyCardDetailScreenState();
}

class _LoyaltyCardDetailScreenState extends State<LoyaltyCardDetailScreen> {
  late Future<List<LoyaltyLedgerEntry>> _history;

  LoyaltyCardView get card => widget.card;
  bool get _isPoints => card.kind == 'points';

  @override
  void initState() {
    super.initState();
    _history = card.tenantId.isEmpty
        ? Future.value(const <LoyaltyLedgerEntry>[])
        : context.read<LoyaltyRepository>().ledger(card.tenantId);
  }

  @override
  Widget build(BuildContext context) {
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
          ...(_isPoints ? _pointsBody() : _stampBody()),
          const SizedBox(height: 20),
          _historySection(),
        ],
      ),
    );
  }

  // ---- RIWAYAT (ledger) ---------------------------------------------------
  Widget _historySection() {
    return FutureBuilder<List<LoyaltyLedgerEntry>>(
      future: _history,
      builder: (context, snap) {
        final items = snap.data ?? const <LoyaltyLedgerEntry>[];
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Riwayat', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          if (snap.connectionState == ConnectionState.waiting)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 16),
              child: Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4))),
            )
          else if (items.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), boxShadow: BK.elev1),
              child: Text(
                _isPoints ? 'Belum ada aktivitas poin.' : 'Belum ada aktivitas.',
                style: BKText.captionN.copyWith(color: BK.ink2),
              ),
            )
          else
            Container(
              decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), boxShadow: BK.elev1),
              child: Column(children: [
                for (int i = 0; i < items.length; i++) ...[
                  if (i > 0) const Divider(height: 1, color: BK.line, indent: 56),
                  _historyRow(items[i]),
                ],
              ]),
            ),
        ]);
      },
    );
  }

  Widget _historyRow(LoyaltyLedgerEntry e) {
    final pos = e.isPositive;
    final unit = _isPoints ? 'poin' : 'stempel';
    final amount = '${pos ? '+' : '−'}${e.delta.abs().round()} $unit';
    return Padding(
      padding: const EdgeInsets.all(14),
      child: Row(children: [
        Container(
          width: 32, height: 32,
          decoration: BoxDecoration(
            color: (pos ? BK.live : BK.gold).withValues(alpha: 0.14),
            borderRadius: BorderRadius.circular(BK.rSm),
          ),
          child: Icon(
            pos ? Icons.add_rounded : Icons.redeem_rounded,
            size: 18,
            color: pos ? BK.live : BK.gold,
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(e.labelFor(_isPoints), style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
            if (e.at != null) ...[
              const SizedBox(height: 2),
              Text(_fmtDate(e.at!), style: BKText.captionN.copyWith(color: BK.ink3)),
            ],
          ]),
        ),
        Text(amount, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: pos ? BK.live : BK.ink)),
      ]),
    );
  }

  static const _mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  String _fmtDate(DateTime d) =>
      '${d.day} ${_mon[d.month - 1]} ${d.year} · ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

  // ---- POIN: gamified -----------------------------------------------------
  List<Widget> _pointsBody() {
    final bal = card.pointsBalance;
    final valueRp = card.pointsValueRp;
    return [
      // Hero saldo poin + nilai rupiah.
      Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(20, 22, 20, 20),
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: [BK.goldSoft, BK.gold],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: BorderRadius.circular(BK.radius),
          boxShadow: [BoxShadow(color: BK.gold.withValues(alpha: 0.35), blurRadius: 22, offset: const Offset(0, 10))],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(children: [
              Container(
                width: 34, height: 34,
                decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.35), borderRadius: BorderRadius.circular(BK.rSm)),
                child: const Icon(Icons.stars_rounded, size: 20, color: BK.ink),
              ),
              const SizedBox(width: 10),
              Text('Poinmu ✨', style: BKText.bodyStrong.copyWith(color: BK.ink, fontWeight: FontWeight.w800)),
            ]),
            const SizedBox(height: 16),
            Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, children: [
              Text('$bal', style: BKText.h1.copyWith(color: BK.ink, fontSize: 44, fontWeight: FontWeight.w900, height: 1)),
              const SizedBox(width: 6),
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text('poin', style: BKText.bodyLg.copyWith(color: BK.ink, fontWeight: FontWeight.w700)),
              ),
            ]),
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.45), borderRadius: BorderRadius.circular(BK.rPill)),
              child: Text(
                valueRp > 0 ? '≈ Rp${rupiah(valueRp)} buat diskon' : 'Belanja untuk mulai kumpulkan poin',
                style: BKText.captionN.copyWith(color: BK.ink, fontWeight: FontWeight.w800),
              ),
            ),
            const SizedBox(height: 18),
            // Tombol tukar → buka QR di bottom sheet (QR tak lagi nongol permanen).
            _redeemButton(bal),
          ],
        ),
      ),
      const SizedBox(height: 16),
      // Cara kerja (earn + tukar).
      Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), boxShadow: BK.elev1),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Cara kerja', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          if (card.earnPerAmount > 0)
            _howRow(Icons.shopping_bag_rounded, 'Dapat poin',
                'Tiap belanja Rp${rupiah(card.earnPerAmount)} → ${card.earnPoints} poin'),
          if (card.rpPerPoint > 0) ...[
            const SizedBox(height: 10),
            _howRow(Icons.redeem_rounded, 'Tukar poin',
                '1 poin = Rp${rupiah(card.rpPerPoint)} diskon, dipakai saat bayar'),
          ],
        ]),
      ),
    ];
  }

  // Tombol di hero: buka QR tukar poin. Nonaktif bila poin belum cukup
  // (di bawah minimum / saldo 0) — threshold dari backend (minRedeemPoints).
  Widget _redeemButton(int bal) {
    final min = card.minRedeemPoints;
    final canRedeem = bal > 0 && bal >= min;
    final label = canRedeem
        ? 'Tukar poin'
        : (bal <= 0 ? 'Belum ada poin' : 'Min. $min poin buat tukar');
    return SizedBox(
      width: double.infinity,
      child: Material(
        color: canRedeem ? BK.ink : Colors.white.withValues(alpha: 0.4),
        borderRadius: BorderRadius.circular(BK.rSm),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.rSm),
          onTap: canRedeem ? () => _showQrSheet(min) : null,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 13),
            child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              Icon(canRedeem ? Icons.qr_code_rounded : Icons.lock_outline_rounded,
                  size: 18, color: canRedeem ? Colors.white : BK.ink2),
              const SizedBox(width: 8),
              Text(label,
                  style: BKText.bodyStrong.copyWith(
                      color: canRedeem ? Colors.white : BK.ink2, fontWeight: FontWeight.w800)),
            ]),
          ),
        ),
      ),
    );
  }

  // Bottom sheet berisi QR kartu untuk ditunjukkan ke kasir.
  void _showQrSheet(int min) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.radius)),
      ),
      builder: (_) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Container(
              width: 40, height: 4,
              decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill)),
            ),
            const SizedBox(height: 18),
            Text('Tukar poin di kasir',
                style: BKText.h3.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
            const SizedBox(height: 6),
            Text(
              min > 1
                  ? 'Tunjukkan QR ini ke kasir. Minimal $min poin per penukaran.'
                  : 'Tunjukkan QR ini ke kasir untuk tukar poin jadi diskon.',
              textAlign: TextAlign.center,
              style: BKText.captionN.copyWith(color: BK.ink2, height: 1.45),
            ),
            const SizedBox(height: 20),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(BK.rSm)),
              child: QrImageView(
                data: card.qrToken,
                version: QrVersions.auto,
                size: 220,
                backgroundColor: Colors.white,
              ),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _howRow(IconData icon, String title, String desc) {
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Container(
        width: 34, height: 34,
        decoration: BoxDecoration(color: BK.goldSoft, borderRadius: BorderRadius.circular(BK.rSm)),
        child: Icon(icon, size: 18, color: BK.gold),
      ),
      const SizedBox(width: 12),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
          const SizedBox(height: 2),
          Text(desc, style: BKText.captionN.copyWith(color: BK.ink2)),
        ]),
      ),
    ]);
  }

  // ---- STEMPEL (tetap) ----------------------------------------------------
  List<Widget> _stampBody() {
    final total = (card.progressTarget ?? 1).round().clamp(1, 1 << 30);
    final filled = (card.progressCurrent ?? 0).round().clamp(0, total);
    return [
      _qrCard('Tunjukkan ke kasir untuk tambah stempel / tebus hadiah',
          rewardReady: card.rewardReady),
      const SizedBox(height: 20),
      Text('$filled / $total ${card.primaryLabel.toLowerCase()}',
          style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 12),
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
                border: Border.all(color: i < filled ? BK.accent : BK.line, width: 1.4),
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
    ];
  }

  // ---- QR card (dipakai kedua kind) ---------------------------------------
  Widget _qrCard(String caption, {bool rewardReady = false}) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: rewardReady ? BK.live : BK.line, width: rewardReady ? 1.5 : 1),
      ),
      child: Column(children: [
        if (rewardReady)
          Container(
            margin: const EdgeInsets.only(bottom: 14),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(color: BK.live.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(BK.rPill)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              const Icon(Icons.card_giftcard_rounded, size: 16, color: BK.live),
              const SizedBox(width: 6),
              Text('Hadiah siap ditebus',
                  style: BKText.captionN.copyWith(color: BK.live, fontWeight: FontWeight.w800)),
            ]),
          ),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(BK.rSm)),
          child: QrImageView(
            data: card.qrToken,
            version: QrVersions.auto,
            size: 200,
            backgroundColor: Colors.white,
          ),
        ),
        const SizedBox(height: 12),
        Text(caption, textAlign: TextAlign.center, style: BKText.captionN.copyWith(color: BK.ink2)),
      ]),
    );
  }
}
