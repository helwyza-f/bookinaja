import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/bookinaja_pay.dart';
import '../models/permissions.dart';
import '../repositories/settings_repository.dart';
import '../screens/bookinaja_pay_screen.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import 'adaptive_page.dart';

/// Kartu ringkas saldo QRIS otomatis (Bookinaja Pay) di Beranda: saldo bisa
/// dicairkan, masuk hari ini & jumlah transaksi. Ketuk → halaman Bookinaja Pay
/// (saldo, riwayat transaksi, pencairan). Tersembunyi bila tenant belum
/// terdaftar / tak punya izin pembayaran / gagal memuat.
class QrisBalanceCard extends StatefulWidget {
  const QrisBalanceCard({super.key});

  @override
  State<QrisBalanceCard> createState() => _QrisBalanceCardState();
}

class _QrisBalanceCardState extends State<QrisBalanceCard> {
  BPayOverview? _ov;
  int _todayNet = 0, _todayCount = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (!mounted) return;
    final auth = context.read<AuthController>();
    if (!auth.can(Perm.settingsPayments)) return;
    final repo = context.read<SettingsRepository>();
    try {
      final ov = await repo.bpayOverview();
      final st = ov.account.status;
      // Belum terverifikasi → kartu tak tampil di Beranda.
      final registered = st == 'verified' || st == 'suspended';
      if (!registered) return;
      final ledger = await repo
          .bpayLedger(limit: 100)
          .catchError((_) => <BPayLedgerItem>[]);
      final now = DateTime.now();
      var net = 0, count = 0;
      for (final l in ledger) {
        final d = l.createdAt;
        if (l.direction != 'credit' || d == null) continue;
        if (d.year == now.year && d.month == now.month && d.day == now.day) {
          net += l.net;
          count++;
        }
      }
      if (!mounted) return;
      setState(() {
        _ov = ov;
        _todayNet = net;
        _todayCount = count;
      });
    } catch (_) {
      // Diam: kartu tak tampil.
    }
  }

  Future<void> _open() async {
    await Navigator.of(context).push(adaptiveRoute(const BookinajaPayScreen()));
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final ov = _ov;
    if (ov == null) return const SizedBox.shrink();
    final b = ov.balance;
    final st = ov.account.status;
    final waiting = st == 'submitted';
    final off = !waiting && !ov.onlineEnabled && !ov.kasirEnabled;
    // Belum terverifikasi: belum ada saldo → tampilkan status, bukan Rp0.
    final title = waiting ? 'QRIS otomatis' : 'Saldo QRIS otomatis';
    final value = waiting ? 'Menunggu verifikasi' : 'Rp${rupiah(b.available)}';
    final sub = waiting
        ? 'Tim Bookinaja sedang mengecek tujuan pencairanmu. QRIS aktif setelah terverifikasi.'
        : [
            if (off) 'Nonaktif',
            _todayCount > 0
                ? 'Hari ini +Rp${rupiah(_todayNet)} · $_todayCount transaksi'
                : 'Belum ada transaksi hari ini',
            if (b.pending > 0) 'Tertahan Rp${rupiah(b.pending)}',
          ].join(' · ');
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Material(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.rLg),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.rLg),
          onTap: _open,
          child: Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(BK.rLg),
              border: Border.all(color: BK.line),
            ),
            child: Row(
              children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(
                    color: BK.accentSoft,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: const Icon(
                    Icons.account_balance_wallet_rounded,
                    color: BK.accent,
                    size: 22,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: BKText.hintN),
                      const SizedBox(height: 2),
                      Text(
                        value,
                        style: BKText.title.copyWith(
                          fontWeight: FontWeight.w900,
                          color: waiting ? BK.pend : null,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        sub,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: BKText.smallN.copyWith(
                          color: off ? BK.crit : null,
                        ),
                      ),
                    ],
                  ),
                ),
                const Icon(Icons.chevron_right_rounded, color: BK.ink3),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
