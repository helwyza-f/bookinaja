import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/bookinaja_pay.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/error_text.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../utils/money_input.dart';
import '../widgets/ingredient_create_form.dart' show bkFieldLabel, bkInputDecoration;
import '../widgets/adaptive_page.dart';
import 'kasir_order_detail.dart';

/// Bookinaja Pay (QiosPay) - PARITAS web /admin/settings/bookinaja-pay.
/// Layar: Kenalan → Tujuan cair (bank/e-wallet + nomor, tanpa nama/NIK) →
/// Beranda (saldo cair H+1 ≤ 12.00, transaksi, pencairan) → Detail pencairan.
class BookinajaPayScreen extends StatefulWidget {
  const BookinajaPayScreen({super.key});

  @override
  State<BookinajaPayScreen> createState() => _BookinajaPayScreenState();
}

class _BookinajaPayScreenState extends State<BookinajaPayScreen> {
  SettingsRepository get _repo => context.read<SettingsRepository>();
  BPayOverview? _ov;
  List<BPayLedgerItem> _ledger = const [];
  List<BPayWithdrawal> _payouts = const [];
  String? _error;
  String? _step; // intro | form | null (beranda)
  bool _online = true, _kasir = true, _savingCh = false;
  bool _tabPayout = false;
  bool _withdrawing = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final ov = await _repo.bpayOverview();
      final ledger = await _repo.bpayLedger(limit: 100).catchError((_) => <BPayLedgerItem>[]);
      final wds = await _repo.bpayWithdrawals().catchError((_) => <BPayWithdrawal>[]);
      if (!mounted) return;
      setState(() {
        _ov = ov;
        _online = ov.onlineEnabled;
        _kasir = ov.kasirEnabled;
        _ledger = ledger;
        _payouts = wds;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  int get _feeBps => (_ov?.mdrBps ?? 0) + (_ov?.feeBps ?? 0);

  @override
  Widget build(BuildContext context) {
    final ov = _ov;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(backgroundColor: BK.bg, elevation: 0, title: Text('Bookinaja Pay', style: BKText.title)),
      body: ov == null
          ? Center(
              child: _error != null
                  ? Padding(
                      padding: const EdgeInsets.all(BK.s4),
                      child: Text('Gagal memuat: ${friendlyError(_error)}', textAlign: TextAlign.center),
                    )
                  : const CircularProgressIndicator(),
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(BK.s4, BK.s2, BK.s4, 40),
                children: [
                  Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: kContentMaxWidth),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: _content(ov)),
                    ),
                  ),
                ],
              ),
            ),
    );
  }

  List<Widget> _content(BPayOverview ov) {
    final st = ov.account.status;
    final registered = st == 'submitted' || st == 'verified' || st == 'suspended';
    final screen = _step ?? (registered ? 'home' : 'intro');
    if (!ov.programEnabled && !registered) {
      return [
        _card(
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.schedule_rounded, color: BK.pend),
            const SizedBox(width: BK.s3),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Belum tersedia untuk bisnismu', style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text('Bookinaja Pay dibuka bertahap. Hubungi tim Bookinaja kalau ingin ikut lebih awal.',
                    style: BKText.bodySmN),
              ]),
            ),
          ]),
        ),
      ];
    }
    if (screen == 'intro') return [_intro(ov)];
    if (screen == 'form') {
      return [
        _PayoutForm(
          ov: ov,
          repo: _repo,
          onCancel: () => setState(() => _step = registered ? null : 'intro'),
          onSaved: () async {
            setState(() => _step = null);
            await _load();
          },
        ),
      ];
    }
    return [
      // Program dinonaktifkan platform sesudah terdaftar: pembayaran baru
      // berhenti, saldo/pencairan/riwayat tetap jalan.
      if (!ov.programEnabled && registered) ...[
        Container(
          padding: const EdgeInsets.all(BK.s3),
          decoration: BoxDecoration(
            color: BK.pend.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(BK.r14),
            border: Border.all(color: BK.pend.withValues(alpha: 0.3)),
          ),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.pause_circle_outline_rounded, color: BK.pend),
            const SizedBox(width: BK.s3),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Bookinaja Pay sedang dinonaktifkan', style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text(
                    'Untuk sementara pembayaran baru lewat Bookinaja Pay belum bisa diterima, jadi opsi ini '
                    'disembunyikan dari kasir dan halaman pesan. Saldo dan pencairanmu tetap aman dan berjalan seperti biasa.',
                    style: BKText.bodySmN),
              ]),
            ),
          ]),
        ),
        const SizedBox(height: BK.s3),
      ],
      ..._home(ov),
    ];
  }

  Widget _card({required Widget child, EdgeInsets padding = const EdgeInsets.all(14), Color? color, Color? border}) =>
      Container(
        padding: padding,
        decoration: BoxDecoration(
          color: color ?? BK.card,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: border ?? BK.line),
        ),
        child: child,
      );

  Widget _row(String k, String v, {bool strong = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(children: [
          Expanded(child: Text(k, style: strong ? BKText.bodyStrong : BKText.bodySmN)),
          Text(v, style: strong ? BKText.bodyStrong.copyWith(fontWeight: FontWeight.w900) : BKText.bodySm),
        ]),
      );

  // ---------- Kenalan ----------
  Widget _intro(BPayOverview ov) {
    const example = 100000;
    final fee = (example * _feeBps / 10000).ceil();
    final rejected = ov.account.status == 'rejected';
    final steps = [
      ('Pelanggan scan & bayar', 'QRIS muncul di HP pelanggan atau layar kasir. Pesanan langsung tercatat lunas.'),
      ('Biaya ${bpayPct(_feeBps)} per transaksi', 'Tanpa biaya daftar, bulanan, atau pencairan.'),
      ('Uang cair H+1, sebelum 12.00', 'H+1 = sehari setelah transaksi. Total transaksi hari ini dikirim ke rekening/e-wallet kamu besok, paling lambat pukul 12.00 WIB.'),
    ];
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (rejected) ...[
        _card(
          color: BK.critSoft,
          border: BK.crit.withValues(alpha: 0.3),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.gpp_maybe_rounded, color: BK.crit),
            const SizedBox(width: BK.s3),
            Expanded(
              child: Text(
                'Tujuan cair belum bisa disetujui. ${ov.account.rejectionReason.isEmpty ? 'Periksa lagi nomornya.' : ov.account.rejectionReason}',
                style: BKText.bodySm.copyWith(color: BK.crit),
              ),
            ),
          ]),
        ),
        const SizedBox(height: BK.s3),
      ],
      _card(
        padding: const EdgeInsets.all(BK.s4),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
              child: const Icon(Icons.qr_code_2_rounded, color: BK.accent),
            ),
            const SizedBox(width: BK.s3),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Terima QRIS, lunas otomatis', style: BKText.t145),
                Text('Tanpa cek mutasi, tanpa bukti transfer.', style: BKText.hintN),
              ]),
            ),
          ]),
          const SizedBox(height: BK.s4),
          for (var i = 0; i < steps.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: BK.s3),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                CircleAvatar(
                  radius: 12,
                  backgroundColor: BK.card2,
                  child: Text('${i + 1}', style: BKText.small),
                ),
                const SizedBox(width: BK.s3),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(steps[i].$1, style: BKText.bodyStrong),
                    Text(steps[i].$2, style: BKText.bodySmN),
                  ]),
                ),
              ]),
            ),
          Container(
            padding: const EdgeInsets.all(BK.s3),
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
            child: Column(children: [
              _row('Pelanggan bayar pesanan', 'Rp${rupiah(example)}'),
              _row('Biaya Bookinaja Pay (${bpayPct(_feeBps)})', '− Rp${rupiah(fee)}'),
              const Divider(height: 12),
              _row('Kamu terima', 'Rp${rupiah(example - fee)}', strong: true),
            ]),
          ),
          const SizedBox(height: BK.s3),
          Container(
            padding: const EdgeInsets.all(BK.s3),
            decoration: BoxDecoration(
              color: BK.pendSoft,
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: Text(
              'Kalau pesanan dibatalkan: kembalikan uang langsung ke pelanggan (tunai/transfer) dari kasir. '
              'Uang yang sudah masuk tetap dicairkan ke kamu, dan biaya ${bpayPct(_feeBps)} tidak dikembalikan.',
              style: BKText.hint.copyWith(color: BK.ink2),
            ),
          ),
          const SizedBox(height: BK.s4),
          FilledButton(
            onPressed: () => setState(() => _step = 'form'),
            child: Text(rejected ? 'Perbaiki tujuan cair' : 'Aktifkan Bookinaja Pay'),
          ),
        ]),
      ),
    ]);
  }

  // ---------- Beranda ----------
  List<Widget> _home(BPayOverview ov) {
    final a = ov.account;
    if (a.status == 'submitted') {
      return [
        _card(
          padding: const EdgeInsets.all(BK.s5),
          child: Column(children: [
            const CircleAvatar(
              radius: 24,
              backgroundColor: BK.accentSoft,
              child: Icon(Icons.schedule_rounded, color: BK.accent),
            ),
            const SizedBox(height: BK.s3),
            Text('Sedang diverifikasi', style: BKText.t145),
            const SizedBox(height: 4),
            Text(
              'Tim Bookinaja sedang mengecek ${bpayDest(a.bankName, a.bankAccountNumber)}. Biasanya selesai di hari '
              'yang sama; kamu dapat notifikasi saat aktif.',
              textAlign: TextAlign.center,
              style: BKText.bodySmN,
            ),
            const SizedBox(height: BK.s3),
            OutlinedButton(onPressed: () => setState(() => _step = 'form'), child: const Text('Ubah nomor')),
          ]),
        ),
      ];
    }
    final b = ov.balance;
    final total = b.available + b.pending;
    final minPay = ov.minWithdraw > 0 ? ov.minWithdraw : 10000;
    final belowMin = total > 0 && total < minPay;
    final activeReq = _payouts.where((p) => p.status == 'requested' || p.status == 'approved').firstOrNull;
    final credits = _ledger.where((l) => l.isCredit && !l.label.startsWith('Refund')).toList();
    final payouts = _payouts.where((p) => p.status == 'paid' || p.status == 'requested' || p.status == 'approved').toList();
    return [
      if (a.status == 'suspended') ...[
        _card(
          color: BK.critSoft,
          border: BK.crit.withValues(alpha: 0.3),
          child: Text('Bookinaja Pay ditangguhkan. ${a.rejectionReason.isEmpty ? 'Hubungi tim Bookinaja.' : a.rejectionReason}',
              style: BKText.bodySm.copyWith(color: BK.crit)),
        ),
        const SizedBox(height: BK.s3),
      ],
      ClipRRect(
        borderRadius: BorderRadius.circular(BK.r14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Container(
            padding: const EdgeInsets.all(BK.s4),
            decoration: const BoxDecoration(
              gradient: LinearGradient(colors: BK.heroGradient, begin: Alignment.topLeft, end: Alignment.bottomRight),
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Saldo Bookinaja Pay', style: BKText.hint.copyWith(color: BK.onImage)),
              const SizedBox(height: 4),
              Text('Rp${rupiah(total)}',
                  style: BKText.h1.copyWith(color: BK.card, fontSize: 28, fontWeight: FontWeight.w900)),
              Text(
                activeReq != null
                    ? 'Rp${rupiah(activeReq.amount)} sedang ditarik, menunggu transfer'
                    : belowMin
                        ? 'Bisa dicairkan setelah saldo minimal Rp${rupiah(minPay)}'
                        : 'Otomatis dicairkan setiap hari sebelum 12.00, atau tarik kapan saja',
                style: BKText.hintN.copyWith(color: BK.onImage),
              ),
              if (activeReq == null && total >= minPay && a.status == 'verified') ...[
                const SizedBox(height: BK.s3),
                FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.card, foregroundColor: BK.accent),
                  onPressed: _withdrawing ? null : () => _withdrawNow(total, minPay, '${bpayDest(a.bankName, a.bankAccountNumber)}${a.maskedName.isEmpty ? '' : ' a.n. ${a.maskedName}'}'),
                  child: Text(_withdrawing ? 'Mengajukan...' : 'Tarik sekarang'),
                ),
              ],
            ]),
          ),
          Material(
            color: BK.card,
            child: InkWell(
              onTap: () => setState(() => _step = 'form'),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(children: [
                  Icon(a.payoutType == 'ewallet' ? Icons.smartphone_rounded : Icons.account_balance_rounded,
                      size: 20, color: BK.ink3),
                  const SizedBox(width: BK.s3),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(
                        '${bpayDest(a.bankName, a.bankAccountNumber)}${a.maskedName.isEmpty ? '' : ' a.n. ${a.maskedName}'}',
                        style: BKText.bodyStrong,
                      ),
                      Text(
                        a.pendingNumber.isNotEmpty
                            ? 'Ganti ke ${bpayDest(a.pendingBank, a.pendingNumber)} sedang dicek - pencairan ditahan'
                            : 'Tujuan cair · ketuk untuk ganti',
                        style: BKText.hintN.copyWith(color: a.pendingNumber.isNotEmpty ? BK.pend : BK.ink3),
                      ),
                    ]),
                  ),
                  const Icon(Icons.chevron_right_rounded, color: BK.ink3),
                ]),
              ),
            ),
          ),
        ]),
      ),
      const SizedBox(height: BK.s3),
      if (ov.active) ...[_channelCard(), const SizedBox(height: BK.s3)],
      _card(
        padding: EdgeInsets.zero,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.all(6),
            child: Row(children: [
              for (final t in [(false, 'Transaksi'), (true, 'Pencairan')])
                Expanded(
                  child: InkWell(
                    borderRadius: BorderRadius.circular(BK.r10),
                    onTap: () => setState(() => _tabPayout = t.$1),
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: _tabPayout == t.$1 ? BK.card2 : null,
                        borderRadius: BorderRadius.circular(BK.r10),
                      ),
                      child: Text(t.$2, style: _tabPayout == t.$1 ? BKText.bodyMd : BKText.bodySm),
                    ),
                  ),
                ),
            ]),
          ),
          const Divider(height: 1),
          if (!_tabPayout)
            credits.isEmpty
                ? _empty('Belum ada transaksi QRIS. Transaksi lunas muncul di sini otomatis.')
                : Column(children: [for (final l in credits) _txRow(l)])
          else
            Column(children: [
              if (belowMin)
                _scheduledRow('Menunggu saldo minimal Rp${rupiah(minPay)}', total, label: 'Belum cair'),
              if (!belowMin && b.available > 0)
                _scheduledRow('Hari ini, sebelum 12.00', b.available),
              if (!belowMin && b.pending > 0)
                _scheduledRow('Besok, sebelum 12.00', b.pending),
              if (payouts.isEmpty && total <= 0)
                _empty('Belum ada pencairan. Saldo dicairkan otomatis setiap hari, atau tarik kapan saja.'),
              for (final w in payouts) _payoutRow(w),
            ]),
        ]),
      ),
      const SizedBox(height: BK.s3),
      _card(
        padding: EdgeInsets.zero,
        child: ListTile(
          leading: const Icon(Icons.menu_book_outlined, color: BK.ink2),
          title: Text('Cara kerja & ketentuan', style: BKText.bodyStrong),
          subtitle: Text('Alur dana, biaya, pencairan, refund & S&K', style: BKText.hintN),
          trailing: const Icon(Icons.chevron_right_rounded, color: BK.ink3),
          onTap: () => _openTerms(ov),
        ),
      ),
      const SizedBox(height: BK.s3),
      Text(
        'Angka penjualan di sini sama dengan Laporan & Z-Report. Biaya ${bpayPct(_feeBps)} per transaksi, tanpa biaya lain.',
        textAlign: TextAlign.center,
        style: BKText.hintN,
      ),
    ];
  }

  Widget _empty(String t) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: BK.s5, vertical: BK.s6),
        child: Text(t, textAlign: TextAlign.center, style: BKText.bodySmN),
      );

  Widget _txRow(BPayLedgerItem l) => InkWell(
      onTap: () => _openTx(l),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        child: Row(children: [
          const CircleAvatar(
            radius: 17,
            backgroundColor: BK.accentSoft,
            child: Icon(Icons.qr_code_2_rounded, size: 17, color: BK.accent),
          ),
          const SizedBox(width: BK.s3),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(l.label.isEmpty ? 'Pembayaran' : l.label,
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd),
              Text(
                '${_fmt(l.createdAt)} · dibayar Rp${rupiah(l.gross)} · biaya Rp${rupiah(l.mdr + l.fee)}'
                '${l.refunded > 0 ? ' · dikembalikan Rp${rupiah(l.refunded)}' : ''}',
                style: BKText.hintN,
              ),
            ]),
          ),
          const SizedBox(width: BK.s2),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('Rp${rupiah(l.net)}', style: BKText.bodyStrong),
          ]),
          const SizedBox(width: 2),
          const Icon(Icons.chevron_right_rounded, size: 18, color: BK.ink3),
        ]),
      ));

  /// Cara kerja + S&K yang sudah disetujui - bisa dibaca ulang kapan saja.
  void _openTerms(BPayOverview ov) {
    const example = 100000;
    final fee = (example * _feeBps / 10000).ceil();
    Widget step(int n, String title, String sub) => Padding(
          padding: const EdgeInsets.only(bottom: BK.s3),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            CircleAvatar(
              radius: 12,
              backgroundColor: BK.accentSoft,
              child: Text('$n', style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
            ),
            const SizedBox(width: BK.s3),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text(sub, style: BKText.bodySmN),
              ]),
            ),
          ]),
        );
    final a = ov.account;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
      builder: (ctx) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.85,
        maxChildSize: 0.95,
        builder: (_, sc) => ListView(
          controller: sc,
          padding: const EdgeInsets.fromLTRB(BK.s4, BK.s4, BK.s4, BK.s6),
          children: [
            Text('Cara kerja', style: BKText.h2),
            const SizedBox(height: BK.s3),
            step(1, 'Pelanggan scan & bayar', 'QRIS muncul di HP pelanggan atau layar kasir. Pesanan langsung tercatat lunas, tanpa cek mutasi.'),
            step(2, 'Uang masuk saldo', 'Dana diterima di rekening Bookinaja lalu dicatat sebagai saldo bisnismu, dipotong biaya ${bpayPct(_feeBps)}.'),
            step(3, 'Cair otomatis H+1', 'H+1 = sehari setelah transaksi. Total transaksi hari ini dikirim ke tujuan cairmu besok, paling lambat 12.00 WIB.'),
            step(4, 'Kalau perlu refund', 'Kembalikan uang langsung ke pelanggan (tunai/transfer), lalu catat dari detail pesanan: Batalkan & refund, atau kembalikan kelebihan bayar. Biaya transaksi tidak dikembalikan.'),
            Container(
              padding: const EdgeInsets.all(BK.s3),
              decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
              child: Column(children: [
                _row('Pelanggan bayar', 'Rp${rupiah(example)}'),
                _row('Biaya (${bpayPct(_feeBps)})', '− Rp${rupiah(fee)}'),
                const Divider(height: 14),
                _row('Kamu terima', 'Rp${rupiah(example - fee)}', strong: true),
              ]),
            ),
            const SizedBox(height: BK.s5),
            Text('Syarat & ketentuan', style: BKText.h2),
            const SizedBox(height: BK.s2),
            for (final t in ov.terms)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('•  ', style: BKText.bodySm),
                  Expanded(child: Text(t, style: BKText.bodySm)),
                ]),
              ),
            if (a.termsAcceptedAt != null) ...[
              const SizedBox(height: BK.s2),
              Text(
                'Disetujui ${_fmt(a.termsAcceptedAt)}${a.termsVersion.isEmpty ? '' : ' · versi ${a.termsVersion}'}',
                style: BKText.hintN,
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Transaksi pesanan (atau refund-nya) → buka detail pesanan: refund &
  /// pembatalan diurus di sana sesuai keadaan pesanan. Booking → rincian ringkas.
  Future<void> _openTx(BPayLedgerItem l) async {
    if ((l.sourceType == 'bpay_order' || l.sourceType == 'bpay_refund') && l.sourceId.isNotEmpty) {
      await Navigator.of(context).push(adaptiveRoute(KasirOrderDetailScreen(orderId: l.sourceId)));
      if (mounted) await _load();
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
      builder: (ctx) => SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.all(BK.s4),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(l.label.isEmpty ? 'Pembayaran QRIS' : l.label, style: BKText.title),
            const SizedBox(height: 2),
            Text(_fmt(l.createdAt), style: BKText.hintN),
            const SizedBox(height: BK.s3),
            _row('Dibayar pelanggan', 'Rp${rupiah(l.gross)}'),
            _row('Biaya', '− Rp${rupiah(l.mdr + l.fee)}'),
            _row('Masuk saldo', 'Rp${rupiah(l.net)}', strong: true),
            if (l.availableAt != null) _row('Bisa dicairkan', _fmt(l.availableAt)),
          ]),
        ),
      ),
    );
  }

  Widget _payoutRow(BPayWithdrawal w) => InkWell(
        onTap: () => _openPayout(w),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Row(children: [
            const CircleAvatar(
              radius: 17,
              backgroundColor: BK.liveSoft,
              child: Icon(Icons.payments_rounded, size: 17, color: BK.live),
            ),
            const SizedBox(width: BK.s3),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Rp${rupiah(w.amount)}', style: BKText.bodyStrong),
                Text(
                  '${w.status == 'paid' ? 'Terkirim ${_fmt(w.processedAt)}' : 'Diminta, menunggu transfer'} · '
                  '${bpayDest(w.bankName, w.bankAccountNumber)}${w.kind == 'manual' ? ' · di luar jadwal' : ''}',
                  style: BKText.hintN,
                ),
              ]),
            ),
            Icon(Icons.verified_rounded, size: 18, color: w.status == 'paid' ? BK.live : BK.line),
          ]),
        ),
      );

  Widget _scheduledRow(String when, int amount, {String label = 'Terjadwal'}) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        child: Row(children: [
          const CircleAvatar(
            radius: 17,
            backgroundColor: BK.pendSoft,
            child: Icon(Icons.schedule_rounded, size: 17, color: BK.pend),
          ),
          const SizedBox(width: BK.s3),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Rp${rupiah(amount)}', style: BKText.bodyStrong),
              Text('$label · $when', style: BKText.hintN),
            ]),
          ),
        ]),
      );

  Future<void> _withdrawNow(int max, int minPay, String dest) async {
    final ctrl = TextEditingController(text: rupiah(max));
    final amount = await showModalBottomSheet<int>(
      context: context,
      isScrollControlled: true,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
      builder: (ctx) => StatefulBuilder(builder: (ctx, setS) {
        final v = parseThousands(ctrl.text);
        final err = v <= 0
            ? 'Isi nominal penarikan'
            : v < minPay
                ? 'Minimal Rp${rupiah(minPay)}'
                : v > max
                ? 'Melebihi saldo Rp${rupiah(max)}'
                : null;
        void setAmt(int n) => setS(() => ctrl.text = rupiah(n));
        Widget chip(String label, int n) {
          final on = v == n;
          return Padding(
            padding: const EdgeInsets.only(right: BK.s2),
            child: ChoiceChip(
              label: Text(label),
              selected: on,
              showCheckmark: false,
              onSelected: (_) => setAmt(n),
              labelStyle: BKText.small.copyWith(color: on ? BK.accent : BK.ink2, fontWeight: FontWeight.w700),
              selectedColor: BK.accentSoft,
              backgroundColor: BK.card2,
              side: BorderSide(color: on ? BK.accent : BK.line),
            ),
          );
        }

        return Padding(
          padding: EdgeInsets.fromLTRB(BK.s5, BK.s3, BK.s5, MediaQuery.of(ctx).viewInsets.bottom + BK.s5),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Center(
              child: Container(
                width: 36,
                height: 4,
                decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(2)),
              ),
            ),
            const SizedBox(height: BK.s4),
            Text('Tarik saldo', style: BKText.title),
            const SizedBox(height: 2),
            Text('Saldo tersedia Rp${rupiah(max)}', style: BKText.hintN),
            const SizedBox(height: BK.s5),
            Center(child: Text('Nominal penarikan', style: BKText.hintN)),
            const SizedBox(height: 4),
            Row(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic, children: [
              Text('Rp', style: BKText.h2.copyWith(color: BK.ink3)),
              const SizedBox(width: 6),
              IntrinsicWidth(
                child: TextField(
                  controller: ctrl,
                  autofocus: true,
                  enableInteractiveSelection: false,
                  textAlign: TextAlign.center,
                  keyboardType: TextInputType.number,
                  inputFormatters: [const ThousandsInputFormatter()],
                  onChanged: (_) => setS(() {}),
                  style: BKText.h1.copyWith(fontSize: 34, fontWeight: FontWeight.w900, color: err == null || ctrl.text.isEmpty ? BK.ink : BK.crit),
                  decoration: const InputDecoration(
                    border: InputBorder.none,
                    isDense: true,
                    contentPadding: EdgeInsets.zero,
                    hintText: '0',
                  ),
                ),
              ),
            ]),
            const SizedBox(height: 4),
            Center(
              child: Text(
                ctrl.text.isNotEmpty && err != null ? err : 'Gratis · minimal Rp${rupiah(minPay)}',
                style: BKText.hintN.copyWith(color: ctrl.text.isNotEmpty && err != null ? BK.crit : BK.ink3),
              ),
            ),
            const SizedBox(height: BK.s4),
            Center(
              child: Wrap(children: [
                chip('Semua', max),
                if (max ~/ 2 >= minPay) chip('Setengah', max ~/ 2),
              ]),
            ),
            const SizedBox(height: BK.s4),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: BK.card2,
                borderRadius: BorderRadius.circular(BK.r14),
                border: Border.all(color: BK.line),
              ),
              child: Row(children: [
                const Icon(Icons.account_balance_rounded, size: 20, color: BK.ink2),
                const SizedBox(width: BK.s3),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(dest, style: BKText.bodyMd),
                    Text('Dikirim tim Bookinaja. Sisa saldo ikut pencairan otomatis.', style: BKText.hintN),
                  ]),
                ),
              ]),
            ),
            const SizedBox(height: BK.s4),
            FilledButton(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              onPressed: err == null ? () => Navigator.pop(ctx, v) : null,
              child: Text(err == null ? 'Tarik Rp${rupiah(v)}' : 'Tarik'),
            ),
          ]),
        );
      }),
    );
    final ok = amount != null;
    if (ok != true || !mounted) return;
    setState(() => _withdrawing = true);
    try {
      await _repo.bpayRequestWithdrawal(amount!);
      if (mounted) BkToast.success(context, 'Penarikan diajukan');
      await _load();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mengajukan penarikan', subtitle: friendlyError(e));
    } finally {
      if (mounted) setState(() => _withdrawing = false);
    }
  }

  Future<void> _openPayout(BPayWithdrawal w) async {
    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
      builder: (_) => _PayoutDetail(w: w, repo: _repo, fmt: _fmt),
    );
  }

  Future<void> _saveChannels(bool online, bool kasir) async {
    final prev = (_online, _kasir);
    setState(() {
      _online = online;
      _kasir = kasir;
      _savingCh = true;
    });
    try {
      await _repo.bpaySetChannels(online: online, kasir: kasir);
      if (mounted) BkToast.success(context, 'Setelan QRIS disimpan');
    } catch (e) {
      if (mounted) {
        setState(() {
          _online = prev.$1;
          _kasir = prev.$2;
        });
        BkToast.error(context, 'Gagal menyimpan setelan', subtitle: friendlyError(e));
      }
    } finally {
      if (mounted) setState(() => _savingCh = false);
    }
  }

  Widget _channelCard() => _card(
        padding: EdgeInsets.zero,
        child: Column(children: [
          SwitchListTile.adaptive(
            value: _online,
            onChanged: _savingCh ? null : (v) => _saveChannels(v, _kasir),
            title: Text('Bayar online pelanggan', style: BKText.bodyStrong),
            subtitle: Text('QRIS muncul saat pelanggan bayar dari HP.', style: BKText.hintN),
          ),
          const Divider(height: 1),
          SwitchListTile.adaptive(
            value: _kasir,
            onChanged: _savingCh ? null : (v) => _saveChannels(_online, v),
            title: Text('Kasir', style: BKText.bodyStrong),
            subtitle: Text('QRIS tampil di layar kasir, pelanggan scan di tempat.', style: BKText.hintN),
          ),
        ]),
      );

  static String _fmt(DateTime? d) {
    if (d == null) return '-';
    const m = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    final hh = d.hour.toString().padLeft(2, '0'), mm = d.minute.toString().padLeft(2, '0');
    return '${d.day} ${m[d.month - 1]} $hh.$mm';
  }
}

// ---------- Tujuan cair ----------

class _PayoutForm extends StatefulWidget {
  final BPayOverview ov;
  final SettingsRepository repo;
  final VoidCallback onCancel;
  final Future<void> Function() onSaved;
  const _PayoutForm({required this.ov, required this.repo, required this.onCancel, required this.onSaved});

  @override
  State<_PayoutForm> createState() => _PayoutFormState();
}

class _PayoutFormState extends State<_PayoutForm> {
  late String _type, _bank;
  late final TextEditingController _number;
  late bool _agree;
  bool _busy = false;

  BPayAccount get _a => widget.ov.account;
  bool get _verified => _a.status == 'verified';

  @override
  void initState() {
    super.initState();
    final pending = _a.pendingNumber.isNotEmpty;
    _type = pending ? (_a.pendingType == 'ewallet' ? 'ewallet' : 'bank') : _a.payoutType;
    _bank = pending ? _a.pendingBank : _a.bankName;
    _number = TextEditingController(text: pending ? _a.pendingNumber : _a.bankAccountNumber);
    _agree = _a.termsCurrent;
  }

  @override
  void dispose() {
    _number.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      await widget.repo.bpaySaveAccount({
        'payout_type': _type,
        'bank_name': _bank,
        'bank_account_number': _number.text.replaceAll(RegExp(r'\D'), ''),
        'accept_terms': _agree && !_a.termsCurrent,
      });
      if (!mounted) return;
      BkToast.success(context, _verified ? 'Ganti tujuan cair diajukan' : 'Terkirim, tim Bookinaja akan memverifikasi');
      await widget.onSaved();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _chip(String label, bool on, VoidCallback onTap) => InkWell(
        borderRadius: BorderRadius.circular(BK.rPill),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          decoration: BoxDecoration(
            color: on ? BK.accent : BK.card,
            borderRadius: BorderRadius.circular(BK.rPill),
            border: Border.all(color: on ? BK.accent : BK.line),
          ),
          child: Text(label, style: BKText.small.copyWith(color: on ? BK.card : BK.ink)),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final ewallet = _type == 'ewallet';
    final options = ewallet ? bpayEwallets : bpayBanks;
    final digits = _number.text.replaceAll(RegExp(r'\D'), '');
    return Container(
      padding: const EdgeInsets.all(BK.s4),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Uang dicairkan ke mana?', style: BKText.t145),
        const SizedBox(height: 2),
        Text('Cukup nomor tujuan. Kami tidak meminta nama lengkap atau NIK.', style: BKText.hintN),
        const SizedBox(height: BK.s4),
        Row(children: [
          for (final t in [('bank', 'Rekening bank', Icons.account_balance_rounded), ('ewallet', 'E-wallet', Icons.smartphone_rounded)]) ...[
            Expanded(
              child: InkWell(
                borderRadius: BorderRadius.circular(BK.rSm),
                onTap: () => setState(() {
                  _type = t.$1;
                  _bank = '';
                }),
                child: Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: _type == t.$1 ? BK.accentSoft : BK.card,
                    borderRadius: BorderRadius.circular(BK.rSm),
                    border: Border.all(color: _type == t.$1 ? BK.accent : BK.line),
                  ),
                  child: Row(children: [
                    Icon(t.$3, size: 18, color: _type == t.$1 ? BK.accent : BK.ink3),
                    const SizedBox(width: 8),
                    Flexible(child: Text(t.$2, style: BKText.bodyMd)),
                  ]),
                ),
              ),
            ),
            if (t.$1 == 'bank') const SizedBox(width: BK.s2),
          ],
        ]),
        const SizedBox(height: BK.s4),
        bkFieldLabel(ewallet ? 'E-wallet' : 'Bank', required: true),
        Wrap(spacing: 6, runSpacing: 6, children: [
          for (final o in options) _chip(o, _bank == o, () => setState(() => _bank = o)),
        ]),
        const SizedBox(height: BK.s4),
        bkFieldLabel(ewallet ? 'Nomor HP e-wallet' : 'Nomor rekening', required: true),
        TextField(
          controller: _number,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          onChanged: (_) => setState(() {}),
          decoration: bkInputDecoration(ewallet ? '08xxxxxxxxxx' : '1234567890'),
        ),
        const SizedBox(height: 6),
        Text(
          'Tim Bookinaja mengecek nomor ini sebelum aktif. Nama penerima tampil tersamar supaya kamu bisa memastikan nomornya benar.',
          style: BKText.hintN,
        ),
        if (_verified) ...[
          const SizedBox(height: BK.s3),
          Container(
            padding: const EdgeInsets.all(BK.s3),
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
            child: Text('QRIS tetap berjalan. Pencairan ditahan sebentar sampai nomor baru selesai dicek.',
                style: BKText.hintN),
          ),
        ],
        if (!_a.termsCurrent) ...[
          const SizedBox(height: BK.s3),
          InkWell(
            onTap: () => setState(() => _agree = !_agree),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Checkbox(value: _agree, onChanged: (v) => setState(() => _agree = v ?? false)),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const SizedBox(height: 12),
                  Text('Saya setuju dengan ketentuan Bookinaja Pay:', style: BKText.bodySm),
                  for (final t in widget.ov.terms) Text('• $t', style: BKText.hintN),
                ]),
              ),
            ]),
          ),
        ],
        const SizedBox(height: BK.s4),
        Row(children: [
          Expanded(child: OutlinedButton(onPressed: _busy ? null : widget.onCancel, child: const Text('Batal'))),
          const SizedBox(width: BK.s2),
          Expanded(
            child: FilledButton(
              onPressed: _busy || _bank.isEmpty || digits.length < 6 || !_agree ? null : _save,
              child: _busy
                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                  : Text(_verified ? 'Ajukan ganti' : 'Simpan'),
            ),
          ),
        ]),
      ]),
    );
  }
}

// ---------- Detail pencairan ----------

class _PayoutDetail extends StatefulWidget {
  final BPayWithdrawal w;
  final SettingsRepository repo;
  final String Function(DateTime?) fmt;
  const _PayoutDetail({required this.w, required this.repo, required this.fmt});

  @override
  State<_PayoutDetail> createState() => _PayoutDetailState();
}

class _PayoutDetailState extends State<_PayoutDetail> {
  List<BPayLedgerItem>? _items;

  @override
  void initState() {
    super.initState();
    widget.repo
        .bpayPayoutTransactions(widget.w.id)
        .then((r) => mounted ? setState(() => _items = r) : null)
        .catchError((_) => mounted ? setState(() => _items = const []) : null);
  }

  @override
  Widget build(BuildContext context) {
    final w = widget.w;
    final items = _items;
    final gross = (items ?? const []).fold<int>(0, (s, l) => s + l.gross);
    final fee = (items ?? const []).fold<int>(0, (s, l) => s + l.mdr + l.fee);
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.7,
      maxChildSize: 0.92,
      builder: (_, sc) => ListView(
        controller: sc,
        padding: const EdgeInsets.fromLTRB(BK.s4, BK.s4, BK.s4, BK.s6),
        children: [
          Text('Pencairan Rp${rupiah(w.amount)}', style: BKText.h2),
          const SizedBox(height: 2),
          Text(
            '${w.status == 'paid' ? 'Terkirim ${widget.fmt(w.processedAt)}' : 'Sedang diproses'} ke ${bpayDest(w.bankName, w.bankAccountNumber)}',
            style: BKText.bodySmN,
          ),
          const SizedBox(height: BK.s4),
          if (items == null)
            const Center(child: CircularProgressIndicator())
          else ...[
            if (items.isNotEmpty)
              Container(
                padding: const EdgeInsets.all(BK.s3),
                decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
                child: Column(children: [
                  _line('Penjualan (${items.length} transaksi)', 'Rp${rupiah(gross)}'),
                  _line('Biaya Bookinaja Pay', '− Rp${rupiah(fee)}'),
                  const Divider(height: 12),
                  _line('Dikirim', 'Rp${rupiah(w.amount)}', strong: true),
                ]),
              ),
            if (w.transferRef.isNotEmpty) ...[
              const SizedBox(height: BK.s2),
              Text('Ref. transfer: ${w.transferRef}', style: BKText.hintN),
            ],
            if (w.proofUrl.isNotEmpty) ...[
              const SizedBox(height: BK.s3),
              ClipRRect(
                borderRadius: BorderRadius.circular(BK.rSm),
                child: Image.network(w.proofUrl, fit: BoxFit.cover, errorBuilder: (_, _, _) => const SizedBox()),
              ),
            ],
            const SizedBox(height: BK.s3),
            for (final l in items)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(l.label.isEmpty ? 'Pembayaran' : l.label, style: BKText.bodyMd),
                      Text('${widget.fmt(l.createdAt)} · dibayar Rp${rupiah(l.gross)}', style: BKText.hintN),
                    ]),
                  ),
                  Text('Rp${rupiah(l.net)}', style: BKText.bodyStrong),
                ]),
              ),
          ],
        ],
      ),
    );
  }

  Widget _line(String k, String v, {bool strong = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(children: [
          Expanded(child: Text(k, style: strong ? BKText.bodyStrong : BKText.bodySmN)),
          Text(v, style: strong ? BKText.bodyStrong : BKText.bodySm),
        ]),
      );
}
