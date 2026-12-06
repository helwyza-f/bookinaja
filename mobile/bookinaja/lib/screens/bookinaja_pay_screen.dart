import 'dart:io';

import 'package:flutter/material.dart';
import '../ui/responsive.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/bookinaja_pay.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/error_text.dart';
import '../ui/toast.dart';
import '../widgets/ingredient_create_form.dart' show bkFieldLabel, bkInputDecoration;

/// QRIS otomatis · Bookinaja Pay - PARITAS web /admin/settings/bookinaja-pay:
/// status verifikasi, saldo tersedia/tertahan, riwayat, & formulir penerima
/// dana (S&K, pemilik, usaha, rekening pencairan).
class BookinajaPayScreen extends StatefulWidget {
  const BookinajaPayScreen({super.key});

  @override
  State<BookinajaPayScreen> createState() => _BookinajaPayScreenState();
}

class _BookinajaPayScreenState extends State<BookinajaPayScreen> {
  SettingsRepository get _repo => context.read<SettingsRepository>();
  BPayOverview? _ov;
  List<BPayLedgerItem> _ledger = const [];
  List<BPayWithdrawal> _withdrawals = const [];
  bool _editing = false;
  String? _error;
  // Toggle channel (lokal, optimistik); sumber: overview.
  bool _online = true, _kasir = true, _savingCh = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final ov = await _repo.bpayOverview();
      final ledger = await _repo.bpayLedger().catchError((_) => <BPayLedgerItem>[]);
      final wds = await _repo.bpayWithdrawals().catchError((_) => <BPayWithdrawal>[]);
      if (!mounted) return;
      setState(() {
        _ov = ov;
        _online = ov.onlineEnabled;
        _kasir = ov.kasirEnabled;
        _ledger = ledger;
        _withdrawals = wds;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final ov = _ov;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        title: Text('QRIS otomatis', style: BKText.title),
      ),
      body: ov == null
          ? Center(
              child: _error != null
                  ? Padding(
                      padding: const EdgeInsets.all(BK.s4),
                      child: Text('Gagal memuat: $_error', textAlign: TextAlign.center),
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
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: _content(ov),
                      ),
                    ),
                  ),
                ],
              ),
            ),
    );
  }

  List<Widget> _content(BPayOverview ov) {
    final st = ov.account.status;
    final showForm = _editing || st == 'none' || st == 'draft' || st == 'rejected';
    return [
      _statusCard(ov),
      const SizedBox(height: BK.s3),
      if (ov.active && !_editing) ...[
        _channelCard(),
        const SizedBox(height: BK.s3),
      ],
      if ((st == 'verified' || ov.balance.txCount > 0) && !_editing) ...[
        _balanceCards(ov),
        const SizedBox(height: BK.s3),
        _withdrawCard(ov),
        const SizedBox(height: BK.s3),
        _ledgerCard(ov),
        const SizedBox(height: BK.s3),
      ],
      if (showForm)
        _AccountForm(
          ov: ov,
          repo: _repo,
          onCancel: _editing ? () => setState(() => _editing = false) : null,
          onSaved: () async {
            setState(() => _editing = false);
            await _load();
          },
        )
      else
        _summary(ov),
    ];
  }

  Widget _card({required Widget child, EdgeInsets padding = const EdgeInsets.all(14)}) => Container(
        padding: padding,
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: BK.line),
        ),
        child: child,
      );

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
        BkToast.error(context, 'Gagal menyimpan setelan', subtitle: '$e');
      }
    }
    if (mounted) setState(() => _savingCh = false);
  }

  /// Toggle tenant: di mana QRIS otomatis ditampilkan (default dua-duanya nyala).
  Widget _channelCard() {
    Widget row(String title, String sub, bool on, ValueChanged<bool> set) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text(sub, style: BKText.hintN),
              ]),
            ),
            Switch(value: on, onChanged: _savingCh ? null : set),
          ]),
        );
    return _card(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Tampilkan QRIS otomatis di', style: BKText.bodyStrong),
        const SizedBox(height: 6),
        row('Pembayaran online pelanggan', 'Saat pelanggan bayar booking/pesanan dari HP.', _online,
            (v) => _saveChannels(v, _kasir)),
        row('Kasir', 'Opsi QRIS di sheet pembayaran kasir - QR tampil di layar.', _kasir,
            (v) => _saveChannels(_online, v)),
      ]),
    );
  }

  Widget _statusCard(BPayOverview ov) {
    final st = ov.account.status;
    final total = ov.mdrBps + ov.feeBps;
    var (Color color, IconData icon, String badge) = switch (st) {
      'verified' => (BK.live, Icons.verified_user_rounded, 'Terverifikasi'),
      'submitted' => (BK.accent, Icons.schedule_rounded, 'Menunggu verifikasi'),
      'rejected' => (BK.crit, Icons.gpp_maybe_rounded, 'Perlu perbaikan'),
      'suspended' => (BK.crit, Icons.gpp_maybe_rounded, 'Ditangguhkan'),
      'draft' => (BK.accent, Icons.qr_code_2_rounded, 'Draf'),
      _ => (BK.accent, Icons.qr_code_2_rounded, 'Belum daftar'),
    };
    if (st == 'verified') {
      (color, icon, badge) = ov.active
          ? (BK.live, Icons.qr_code_2_rounded, 'Aktif')
          : (BK.pend, Icons.hourglass_top_rounded, 'Belum aktif');
    }
    var headline = 'Terima pembayaran QRIS otomatis';
    var body = 'Biaya ${bpayPct(total)} per transaksi (${bpayPct(ov.mdrBps)} QRIS sesuai aturan BI + '
        '${bpayPct(ov.feeBps)} layanan Bookinaja). Saldo bisa ditarik H+${ov.settleDays}.';
    if (st == 'submitted') {
      headline = 'Data sedang diverifikasi';
      body = 'Tim Bookinaja memeriksa data & rekeningmu (biasanya 1–2 hari kerja). Kami kabari setelah selesai.';
    } else if (st == 'verified') {
      headline = ov.active ? 'QRIS otomatis aktif' : 'Terverifikasi - menunggu aktivasi';
      final where = [if (_online) 'pembayaran online pelanggan', if (_kasir) 'kasir'];
      body = ov.active
          ? (where.isEmpty
              ? 'QRIS sedang kamu matikan di semua tempat. Saldo & penarikan tetap berjalan.'
              : 'QRIS tampil di ${where.join(' & ')}. Pembayaran tercatat otomatis.')
          : 'Datamu sudah lolos verifikasi. Tinggal menunggu tim Bookinaja mengaktifkan QRIS untuk bisnismu - kamu akan dikabari.';
    } else if (st == 'rejected') {
      headline = 'Data perlu diperbaiki';
      body = ov.account.rejectionReason.isNotEmpty
          ? ov.account.rejectionReason
          : 'Periksa kembali data di bawah lalu ajukan ulang.';
    } else if (st == 'suspended') {
      headline = 'Bookinaja Pay ditangguhkan';
      body = ov.account.rejectionReason.isNotEmpty
          ? ov.account.rejectionReason
          : 'Hubungi tim Bookinaja untuk informasi lebih lanjut.';
    }
    return _card(
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.r10)),
          child: Icon(icon, color: color, size: 22),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
              Text(headline, style: BKText.bodyStrong),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(99)),
                child: Text(badge, style: BKText.micro.copyWith(color: color, fontWeight: FontWeight.w800)),
              ),
            ]),
            const SizedBox(height: 4),
            Text(body, style: BKText.bodyMdN.copyWith(color: BK.ink2, height: 1.35)),
            if (!ov.active) ...[
              const SizedBox(height: 12),
              _stepper(ov),
            ],
            if (st == 'verified' || ov.active) ...[
              const SizedBox(height: 10),
              Text(
                'Biaya ${bpayPct(total)} per transaksi (${bpayPct(ov.mdrBps)} QRIS + ${bpayPct(ov.feeBps)} layanan) · dana tersedia H+${ov.settleDays}',
                style: BKText.micro.copyWith(color: BK.ink3),
              ),
            ],
          ]),
        ),
      ]),
    );
  }

  /// Progres aktivasi: Daftar → Diverifikasi → Aktif.
  Widget _stepper(BPayOverview ov) {
    final st = ov.account.status;
    final steps = [
      ('Daftar', st != 'none' && st != 'draft'),
      ('Diverifikasi', st == 'verified'),
      ('Aktif', ov.active),
    ];
    final current = steps.indexWhere((e) => !e.$2);
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (var i = 0; i < steps.length; i++) ...[
        if (i > 0)
          Expanded(
            child: Container(
              height: 2,
              margin: const EdgeInsets.only(top: 10),
              color: steps[i - 1].$2 ? BK.live : BK.line,
            ),
          ),
        Column(mainAxisSize: MainAxisSize.min, children: [
          Container(
            width: 22,
            height: 22,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: steps[i].$2 ? BK.live : (i == current ? BK.accentSoft : BK.card2),
              border: Border.all(color: steps[i].$2 ? BK.live : (i == current ? BK.accent : BK.line)),
            ),
            child: steps[i].$2
                ? const Icon(Icons.check_rounded, size: 14, color: Colors.white)
                : Text('${i + 1}',
                    style: BKText.micro.copyWith(
                        color: i == current ? BK.accent : BK.ink3, fontWeight: FontWeight.w800)),
          ),
          const SizedBox(height: 4),
          Text(steps[i].$1,
              style: BKText.micro.copyWith(
                  color: steps[i].$2 || i == current ? BK.ink : BK.ink3, fontWeight: FontWeight.w700)),
        ]),
      ],
    ]);
  }

  /// Kartu dompet: saldo tersedia (hero) + Tarik, lalu tertahan & total.
  Widget _balanceCards(BPayOverview ov) {
    final b = ov.balance;
    final avail = b.available < 0 ? 0 : b.available;
    final can = ov.account.status == 'verified' && avail >= ov.minWithdraw;
    Widget mini(String label, int value, String sub) => Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: BKText.micro.copyWith(color: BK.ink3, fontWeight: FontWeight.w700)),
            const SizedBox(height: 2),
            Text('Rp${rupiah(value)}', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w900)),
            Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.micro.copyWith(color: BK.ink3)),
          ]),
        );
    return _card(
      padding: EdgeInsets.zero,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Container(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 14),
          decoration: const BoxDecoration(color: BK.accentSoft),
          child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  const Icon(Icons.account_balance_wallet_rounded, size: 16, color: BK.accent),
                  const SizedBox(width: 6),
                  Text('Saldo tersedia', style: BKText.small.copyWith(color: BK.ink2, fontWeight: FontWeight.w700)),
                ]),
                const SizedBox(height: 6),
                Text('Rp${rupiah(avail)}',
                    style: BKText.title.copyWith(fontSize: 30, fontWeight: FontWeight.w900, height: 1.1)),
                const SizedBox(height: 4),
                Text(
                  can
                      ? '${b.reserved > 0 ? 'Rp${rupiah(b.reserved)} sedang diproses · ' : ''}Siap ditarik ke rekeningmu'
                      : 'Bisa ditarik mulai Rp${rupiah(ov.minWithdraw)}',
                  style: BKText.micro.copyWith(color: BK.ink2),
                ),
              ]),
            ),
            FilledButton.icon(
              onPressed: can ? () => _openWithdraw(ov, avail) : null,
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              icon: const Icon(Icons.north_east_rounded, size: 18),
              label: const Text('Tarik'),
            ),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
          child: Row(children: [
            mini('Tertahan (H+${ov.settleDays})', b.pending, 'Masuk saldo setelah settlement'),
            Container(width: 1, height: 36, color: BK.line, margin: const EdgeInsets.symmetric(horizontal: 12)),
            mini('Total diterima', b.totalNet, '${b.txCount} transaksi · biaya Rp${rupiah(b.totalMdr + b.totalFee)}'),
          ]),
        ),
      ]),
    );
  }

  String _fmtDate(DateTime? d) {
    if (d == null) return '-';
    const m = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return '${d.day} ${m[d.month - 1]} ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  }

  /// Ekspor riwayat saldo ke CSV lalu bagikan (paritas tombol CSV web).
  Future<void> _exportCsv() async {
    try {
      final items = await _repo.bpayLedger(limit: 1000);
      String q(Object v) => '"${'$v'.replaceAll('"', '""')}"';
      final b = StringBuffer('tanggal,jenis,keterangan,referensi,dibayar,mdr,fee,bersih\n');
      for (final it in items) {
        b.writeln([
          it.createdAt?.toIso8601String() ?? '',
          it.direction == 'debit' ? 'keluar' : 'masuk',
          it.label,
          it.reference,
          it.gross,
          it.mdr,
          it.fee,
          it.net,
        ].map(q).join(','));
      }
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/bookinaja-pay-riwayat.csv');
      await file.writeAsString(b.toString());
      await SharePlus.instance.share(ShareParams(files: [XFile(file.path, mimeType: 'text/csv')], subject: 'Riwayat saldo Bookinaja Pay'));
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal ekspor CSV', subtitle: '$e');
    }
  }

  Widget _ledgerCard(BPayOverview ov) {
    final now = DateTime.now();
    return _card(
      padding: EdgeInsets.zero,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 6, 6, 2),
          child: Row(children: [
            Expanded(child: Text('Riwayat saldo', style: BKText.bodyStrong)),
            if (_ledger.isNotEmpty)
              TextButton.icon(
                onPressed: _exportCsv,
                icon: const Icon(Icons.download_rounded, size: 16),
                label: const Text('CSV'),
              ),
          ]),
        ),
        const Divider(height: 1, color: BK.line),
        if (_ledger.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 14),
            child: Column(children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r14)),
                child: const Icon(Icons.receipt_long_rounded, color: BK.accent, size: 22),
              ),
              const SizedBox(height: 10),
              Text('Belum ada transaksi', style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text('Pembayaran QRIS pelanggan akan muncul di sini.',
                  textAlign: TextAlign.center, style: BKText.bodyMdN.copyWith(color: BK.ink3)),
            ]),
          )
        else
          for (final it in _ledger) ...[
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(it.label, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyMd),
                    Text(
                      '${_fmtDate(it.createdAt)}${it.isCredit ? ' · dibayar Rp${rupiah(it.gross)} · biaya Rp${rupiah(it.mdr + it.fee)}' : ''}',
                      style: BKText.micro.copyWith(color: BK.ink3),
                    ),
                  ]),
                ),
                Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Text('${it.isCredit ? '+' : '−'}Rp${rupiah(it.net)}',
                      style: BKText.bodyStrong.copyWith(color: it.isCredit ? BK.live : BK.crit)),
                  if (it.isCredit && it.availableAt != null && it.availableAt!.isAfter(now))
                    Text('tersedia ${_fmtDate(it.availableAt)}', style: BKText.micro.copyWith(color: BK.ink3)),
                  if (it.refunded > 0)
                    Text('di-refund Rp${rupiah(it.refunded)}', style: BKText.micro.copyWith(color: BK.crit)),
                  if (it.refundable > 0)
                    GestureDetector(
                      onTap: () => _openRefund(it),
                      child: Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text('Refund',
                            style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
                      ),
                    ),
                ]),
              ]),
            ),
            const Divider(height: 1, color: BK.line),
          ],
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 8, 14, 10),
          child: Text('Dana tiap transaksi tersedia H+${ov.settleDays} setelah dibayar.',
              style: BKText.micro.copyWith(color: BK.ink3)),
        ),
      ]),
    );
  }

  Widget _withdrawCard(BPayOverview ov) {
    final a = ov.account;
    Color tone(String st) => switch (st) {
          'paid' => BK.live,
          'rejected' => BK.crit,
          'cancelled' => BK.ink3,
          _ => BK.accent,
        };
    return _card(
      padding: EdgeInsets.zero,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Penarikan', style: BKText.bodyStrong),
            const SizedBox(height: 2),
            Text('Ke ${a.bankName} ${a.bankAccountNumber} a.n. ${a.bankAccountName}',
                maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.micro.copyWith(color: BK.ink3)),
          ]),
        ),
        const Divider(height: 1, color: BK.line),
        if (_withdrawals.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 18),
            child: Text('Belum ada penarikan.',
                textAlign: TextAlign.center, style: BKText.bodyMdN.copyWith(color: BK.ink3)),
          )
        else
          for (final w in _withdrawals) ...[
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('Rp${rupiah(w.amount)}', style: BKText.bodyStrong),
                    Text(
                      [
                        _fmtDate(w.requestedAt),
                        if (w.transferRef.isNotEmpty) 'ref ${w.transferRef}',
                        if (w.reason.isNotEmpty) w.reason,
                      ].join(' · '),
                      style: BKText.micro.copyWith(color: BK.ink3),
                    ),
                  ]),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(
                      color: tone(w.status).withValues(alpha: 0.12), borderRadius: BorderRadius.circular(99)),
                  child: Text(w.statusLabel,
                      style: BKText.micro.copyWith(color: tone(w.status), fontWeight: FontWeight.w800)),
                ),
                if (w.status == 'requested')
                  TextButton(
                    onPressed: () async {
                      try {
                        await _repo.bpayCancelWithdrawal(w.id);
                        if (mounted) BkToast.success(context, 'Penarikan dibatalkan');
                        await _load();
                      } catch (e) {
                        if (mounted) BkToast.error(context, 'Gagal membatalkan', subtitle: friendlyError(e));
                      }
                    },
                    child: const Text('Batal'),
                  ),
              ]),
            ),
            const Divider(height: 1, color: BK.line),
          ],
      ]),
    );
  }

  Future<void> _openRefund(BPayLedgerItem it) async {
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _RefundSheet(item: it, repo: _repo),
    );
    if (ok == true) {
      if (mounted) BkToast.success(context, 'Refund diproses', subtitle: 'Dana dikembalikan ke pelanggan melalui Midtrans.');
      await _load();
    }
  }

  Future<void> _openWithdraw(BPayOverview ov, int avail) async {
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _WithdrawSheet(ov: ov, available: avail, repo: _repo),
    );
    if (ok == true) {
      if (mounted) BkToast.success(context, 'Penarikan diajukan', subtitle: 'Dana ditransfer setelah diproses tim Bookinaja.');
      await _load();
    }
  }

  Widget _summary(BPayOverview ov) {
    final a = ov.account;
    final rows = <(String, String)>[
      ('Pemilik', '${a.ownerName} · NIK ••••${a.ownerNikLast4}'),
      ('Usaha', [a.businessName, if (a.businessNib.isNotEmpty) 'NIB ${a.businessNib}'].join(' · ')),
      ('Rekening', '${a.bankName} ${a.bankAccountNumber} · a.n. ${a.bankAccountName}'),
      ('Diajukan', _fmtDate(a.submittedAt)),
      if (a.verifiedAt != null) ('Terverifikasi', _fmtDate(a.verifiedAt)),
    ];
    return _card(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text('Data penerima dana', style: BKText.bodyStrong)),
          OutlinedButton(
            onPressed: () => setState(() => _editing = true),
            style: OutlinedButton.styleFrom(foregroundColor: BK.ink, side: const BorderSide(color: BK.line)),
            child: const Text('Ubah data'),
          ),
        ]),
        const SizedBox(height: 8),
        for (final r in rows)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: 100, child: Text(r.$1, style: BKText.bodyMdN.copyWith(color: BK.ink3))),
              Expanded(child: Text(r.$2.isEmpty ? '-' : r.$2, style: BKText.bodyMd)),
            ]),
          ),
        if (a.status == 'verified')
          Text('Mengubah pemilik atau rekening akan menonaktifkan QRIS sementara sampai diverifikasi ulang.',
              style: BKText.micro.copyWith(color: BK.ink3)),
      ]),
    );
  }
}

class _AccountForm extends StatefulWidget {
  const _AccountForm({required this.ov, required this.repo, required this.onSaved, this.onCancel});
  final BPayOverview ov;
  final SettingsRepository repo;
  final Future<void> Function() onSaved;
  final VoidCallback? onCancel;

  @override
  State<_AccountForm> createState() => _AccountFormState();
}

class _AccountFormState extends State<_AccountForm> {
  late final BPayAccount a = widget.ov.account;
  late final _ownerName = TextEditingController(text: a.ownerName);
  final _nik = TextEditingController();
  late final _phone = TextEditingController(text: a.ownerPhone);
  late final _bizName = TextEditingController(text: a.businessName);
  late final _nib = TextEditingController(text: a.businessNib);
  late final _address = TextEditingController(text: a.businessAddress);
  late String _bank = a.bankName;
  late final _accNo = TextEditingController(text: a.bankAccountNumber);
  late final _accName = TextEditingController(text: a.bankAccountName);
  late bool _accept = a.termsCurrent;
  String? _busy;

  @override
  void dispose() {
    for (final c in [_ownerName, _nik, _phone, _bizName, _nib, _address, _accNo, _accName]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save(bool submit) async {
    setState(() => _busy = submit ? 'submit' : 'draft');
    try {
      await widget.repo.bpaySaveAccount({
        'owner_name': _ownerName.text.trim(),
        'owner_nik': _nik.text.trim(),
        'owner_phone': _phone.text.trim(),
        'business_name': _bizName.text.trim(),
        'business_nib': _nib.text.trim(),
        'business_address': _address.text.trim(),
        'bank_name': _bank,
        'bank_account_number': _accNo.text.trim(),
        'bank_account_name': _accName.text.trim(),
        'accept_terms': _accept,
        'submit': submit,
      });
      if (!mounted) return;
      BkToast.success(context, submit ? 'Data diajukan untuk verifikasi' : 'Draf tersimpan');
      await widget.onSaved();
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Widget _field(String label, TextEditingController c,
      {bool required = false, String hint = '', String? helper, TextInputType? kb, int maxLines = 1}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        bkFieldLabel(label, required: required),
        TextField(
          controller: c,
          keyboardType: kb,
          maxLines: maxLines,
          inputFormatters: kb == TextInputType.number ? [FilteringTextInputFormatter.digitsOnly] : null,
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: bkInputDecoration(hint),
        ),
        if (helper != null) ...[
          const SizedBox(height: 4),
          Text(helper, style: BKText.micro.copyWith(color: BK.ink3)),
        ],
      ]),
    );
  }

  Widget _section(String t) => Padding(
        padding: const EdgeInsets.only(top: 6, bottom: 8),
        child: Text(t.toUpperCase(),
            style: BKText.micro.copyWith(color: BK.ink3, fontWeight: FontWeight.w800, letterSpacing: 1)),
      );

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: BK.line),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Data penerima dana', style: BKText.bodyStrong),
        const SizedBox(height: 2),
        Text('Dipakai untuk verifikasi & mencairkan saldo. Rekening sebaiknya atas nama pemilik atau usaha.',
            style: BKText.small.copyWith(color: BK.ink3)),
        const SizedBox(height: 10),
        _section('Pemilik'),
        _field('Nama sesuai KTP', _ownerName, required: true, hint: 'Nama lengkap'),
        _field('NIK', _nik,
            required: true,
            kb: TextInputType.number,
            hint: a.ownerNikLast4.isNotEmpty ? '••••••••••••${a.ownerNikLast4}' : '16 digit',
            helper: a.ownerNikLast4.isNotEmpty
                ? 'Tersimpan ••••${a.ownerNikLast4}. Kosongkan bila tidak berubah.'
                : 'Disimpan terenkripsi.'),
        _field('No. HP / WhatsApp', _phone, required: true, kb: TextInputType.phone, hint: '08xxxxxxxxxx'),
        _section('Usaha'),
        _field('Nama usaha', _bizName, required: true),
        _field('NIB', _nib, kb: TextInputType.number, helper: 'Nomor Induk Berusaha, bila ada.'),
        _field('Alamat usaha', _address, maxLines: 2),
        _section('Rekening pencairan'),
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            bkFieldLabel('Bank', required: true),
            DropdownButtonFormField<String>(
              initialValue: bpayBanks.contains(_bank) ? _bank : null,
              isExpanded: true,
              hint: const Text('Pilih bank'),
              items: [for (final b in bpayBanks) DropdownMenuItem(value: b, child: Text(b))],
              onChanged: (v) => setState(() => _bank = v ?? ''),
              decoration: bkInputDecoration(''),
            ),
          ]),
        ),
        _field('Nomor rekening', _accNo, required: true, kb: TextInputType.number),
        _field('Atas nama', _accName, required: true),
        const SizedBox(height: 4),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(BK.rSm)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Syarat & ketentuan Bookinaja Pay', style: BKText.small.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 6),
            for (var i = 0; i < widget.ov.terms.length; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text('${i + 1}. ${widget.ov.terms[i]}', style: BKText.micro.copyWith(color: BK.ink2, height: 1.35)),
              ),
            const SizedBox(height: 4),
            InkWell(
              onTap: () => setState(() => _accept = !_accept),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Checkbox(
                  value: _accept,
                  onChanged: (v) => setState(() => _accept = v ?? false),
                  visualDensity: VisualDensity.compact,
                  activeColor: BK.accent,
                ),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Text('Saya sudah membaca dan menyetujui syarat & ketentuan di atas.', style: BKText.bodyMdN),
                  ),
                ),
              ]),
            ),
          ]),
        ),
        const SizedBox(height: 14),
        Row(children: [
          if (widget.onCancel != null)
            TextButton(onPressed: _busy == null ? widget.onCancel : null, child: const Text('Batal')),
          const Spacer(),
          OutlinedButton(
            onPressed: _busy == null ? () => _save(false) : null,
            style: OutlinedButton.styleFrom(foregroundColor: BK.ink, side: const BorderSide(color: BK.line)),
            child: Text(_busy == 'draft' ? 'Menyimpan…' : 'Simpan draf'),
          ),
          const SizedBox(width: 8),
          FilledButton(
            onPressed: _busy == null && _accept ? () => _save(true) : null,
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            child: Text(_busy == 'submit' ? 'Mengajukan…' : 'Ajukan verifikasi'),
          ),
        ]),
      ]),
    );
  }
}

class _WithdrawSheet extends StatefulWidget {
  const _WithdrawSheet({required this.ov, required this.available, required this.repo});
  final BPayOverview ov;
  final int available;
  final SettingsRepository repo;

  @override
  State<_WithdrawSheet> createState() => _WithdrawSheetState();
}

class _WithdrawSheetState extends State<_WithdrawSheet> {
  final _amount = TextEditingController();
  bool _busy = false;

  int get _n => int.tryParse(_amount.text.replaceAll(RegExp(r'\D'), '')) ?? 0;

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      await widget.repo.bpayRequestWithdrawal(_n);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mengajukan', subtitle: friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.ov.account;
    final min = widget.ov.minWithdraw;
    final n = _n;
    final err = n > 0 && n < min
        ? 'Minimal Rp${rupiah(min)}'
        : n > widget.available
            ? 'Melebihi saldo tersedia'
            : null;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
        decoration: const BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        child: SafeArea(
          top: false,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Tarik saldo', style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
            const SizedBox(height: 2),
            Text('Tersedia Rp${rupiah(widget.available)} · ke ${a.bankName} ${a.bankAccountNumber}',
                style: BKText.small.copyWith(color: BK.ink3)),
            const SizedBox(height: 14),
            TextField(
              controller: _amount,
              autofocus: true,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              onChanged: (_) => setState(() {}),
              style: BKText.title.copyWith(fontWeight: FontWeight.w900),
              decoration: bkInputDecoration('0', prefix: 'Rp'),
            ),
            const SizedBox(height: 8),
            Wrap(spacing: 6, runSpacing: 6, children: [
              ActionChip(
                label: const Text('Semua'),
                onPressed: () => setState(() => _amount.text = '${widget.available}'),
              ),
              for (final v in const [100000, 500000, 1000000])
                if (v <= widget.available)
                  ActionChip(
                    label: Text('Rp${rupiah(v)}'),
                    onPressed: () => setState(() => _amount.text = '$v'),
                  ),
            ]),
            if (err != null) ...[
              const SizedBox(height: 6),
              Text(err, style: BKText.micro.copyWith(color: BK.crit, fontWeight: FontWeight.w700)),
            ],
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _busy || n < min || n > widget.available ? null : _submit,
              style: FilledButton.styleFrom(backgroundColor: BK.accent, minimumSize: const Size.fromHeight(48)),
              child: Text(_busy ? 'Mengajukan…' : (n > 0 ? 'Ajukan Rp${rupiah(n)}' : 'Ajukan penarikan')),
            ),
          ]),
        ),
      ),
    );
  }
}

class _RefundSheet extends StatefulWidget {
  const _RefundSheet({required this.item, required this.repo});
  final BPayLedgerItem item;
  final SettingsRepository repo;

  @override
  State<_RefundSheet> createState() => _RefundSheetState();
}

class _RefundSheetState extends State<_RefundSheet> {
  late final _amount = TextEditingController(text: '${widget.item.refundable}');
  final _reason = TextEditingController();
  bool _busy = false;

  int get _n => int.tryParse(_amount.text.replaceAll(RegExp(r'\D'), '')) ?? 0;

  @override
  void dispose() {
    _amount.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      await widget.repo.bpayRefund(ledgerId: widget.item.id, amount: _n, reason: _reason.text.trim());
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Refund gagal', subtitle: friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final it = widget.item;
    final max = it.refundable;
    final n = _n;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
        decoration: const BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        child: SafeArea(
          top: false,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Refund ke pelanggan', style: BKText.title.copyWith(fontWeight: FontWeight.w900)),
            const SizedBox(height: 2),
            Text('${it.label} · dibayar Rp${rupiah(it.gross)}', style: BKText.small.copyWith(color: BK.ink3)),
            const SizedBox(height: 14),
            bkFieldLabel('Nominal', required: true),
            TextField(
              controller: _amount,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              onChanged: (_) => setState(() {}),
              decoration: bkInputDecoration('0', prefix: 'Rp'),
            ),
            if (n > max) ...[
              const SizedBox(height: 4),
              Text('Maksimal Rp${rupiah(max)}', style: BKText.micro.copyWith(color: BK.crit)),
            ],
            const SizedBox(height: 12),
            bkFieldLabel('Alasan', required: true),
            TextField(
              controller: _reason,
              onChanged: (_) => setState(() {}),
              decoration: bkInputDecoration('mis. pesanan dibatalkan'),
            ),
            const SizedBox(height: 8),
            Text(
              'Saldo bisnismu berkurang Rp${rupiah(n)}. Biaya QRIS transaksi awal tidak dikembalikan. '
              'Status booking/pesanan tidak berubah otomatis.',
              style: BKText.micro.copyWith(color: BK.ink3),
            ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _busy || n <= 0 || n > max || _reason.text.trim().isEmpty ? null : _submit,
              style: FilledButton.styleFrom(backgroundColor: BK.crit, minimumSize: const Size.fromHeight(48)),
              child: Text(_busy ? 'Memproses…' : 'Refund Rp${rupiah(n)}'),
            ),
          ]),
        ),
      ),
    );
  }
}
