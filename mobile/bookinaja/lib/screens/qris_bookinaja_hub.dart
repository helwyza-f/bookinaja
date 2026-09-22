import 'package:flutter/material.dart';

import '../theme.dart';
import '../widgets/adaptive_page.dart';
import 'qris_bookinaja_screen.dart';
import 'saldo_bookinaja_screen.dart';

/// Sub-hub QRIS Bookinaja: menyatukan pintu masuk pengaturan/aktivasi metode
/// dan saldo/penarikan agar hub Pembayaran tidak terlalu padat.
class QrisBookinajaHubScreen extends StatelessWidget {
  const QrisBookinajaHubScreen({super.key});

  @override
  Widget build(BuildContext context) {
    void push(Widget page) => Navigator.of(context).push(adaptiveRoute(page));
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('QRIS Bookinaja', style: BKText.title),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          _tile(context, Icons.qr_code_2_rounded, 'Pengaturan & aktivasi',
              'Biaya, rekening payout, T&C, aktifkan metode',
              () => push(const QrisBookinajaScreen())),
          _tile(context, Icons.account_balance_wallet_rounded,
              'Saldo & penarikan', 'Saldo payable, transaksi & auto-tarik',
              () => push(const SaldoBookinajaScreen())),
        ],
      ),
    );
  }

  Widget _tile(BuildContext context, IconData icon, String title, String sub,
      VoidCallback onTap) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: onTap,
        child: BKCard(
          child: Row(children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm)),
              child: Icon(icon, color: BK.accent, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title,
                        style:
                            BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                    Text(sub, style: BKText.hintN),
                  ]),
            ),
            const Icon(Icons.chevron_right, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}
