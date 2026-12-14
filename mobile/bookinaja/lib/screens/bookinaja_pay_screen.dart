import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/bookinaja_pay.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/error_text.dart';
import '../ui/responsive.dart';
import '../ui/toast.dart';
import '../widgets/ingredient_create_form.dart' show bkFieldLabel, bkInputDecoration;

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
    return _home(ov);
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
      ('Uang cair besok, sebelum 12.00', 'Total transaksi hari ini dikirim ke rekening/e-wallet kamu besok siang.'),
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
    final dueNow = b.available > 0;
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
              Text(dueNow ? 'Dicairkan hari ini, sebelum 12.00' : 'Cair besok, sebelum 12.00',
                  style: BKText.hint.copyWith(color: BK.onImage)),
              const SizedBox(height: 4),
              Text('Rp${rupiah(dueNow ? b.available : b.pending)}',
                  style: BKText.h1.copyWith(color: BK.card, fontSize: 28, fontWeight: FontWeight.w900)),
              if (dueNow && b.pending > 0)
                Text('+ Rp${rupiah(b.pending)} transaksi hari ini, cair besok',
                    style: BKText.hintN.copyWith(color: BK.onImage)),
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
            payouts.isEmpty
                ? _empty('Belum ada pencairan. Pencairan pertama dikirim H+1 setelah transaksi pertama.')
                : Column(children: [for (final w in payouts) _payoutRow(w)]),
        ]),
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

  /// Rincian satu transaksi QRIS; "Catat refund" hanya di sini (jarang dipakai).
  Future<void> _openTx(BPayLedgerItem l) async {
    final refund = await showModalBottomSheet<bool>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
      builder: (ctx) => SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(BK.s4, BK.s4, BK.s4, BK.s4),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(l.label.isEmpty ? 'Pembayaran QRIS' : l.label, style: BKText.title),
            const SizedBox(height: 2),
            Text(_fmt(l.createdAt), style: BKText.hintN),
            const SizedBox(height: BK.s3),
            Container(
              padding: const EdgeInsets.all(BK.s3),
              decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
              child: Column(children: [
                _row('Dibayar pelanggan', 'Rp${rupiah(l.gross)}'),
                _row('Biaya', '− Rp${rupiah(l.mdr + l.fee)}'),
                if (l.refunded > 0) _row('Sudah dikembalikan', 'Rp${rupiah(l.refunded)}'),
                const Divider(height: 14),
                _row('Masuk saldo', 'Rp${rupiah(l.net)}', strong: true),
                if (l.availableAt != null) _row('Bisa dicairkan', _fmt(l.availableAt)),
                if (l.reference.isNotEmpty) _row('Referensi', l.reference),
              ]),
            ),
            if (l.refundable > 0) ...[
              const SizedBox(height: BK.s3),
              OutlinedButton.icon(
                onPressed: () => Navigator.pop(ctx, true),
                icon: const Icon(Icons.undo_rounded, size: 18),
                label: const Text('Catat refund'),
              ),
              const SizedBox(height: 4),
              Text('Untuk mencatat uang yang kamu kembalikan sendiri ke pelanggan.',
                  textAlign: TextAlign.center, style: BKText.hintN),
            ],
          ]),
        ),
      ),
    );
    if (refund == true && mounted) await _openRefund(l);
  }

  Future<void> _openRefund(BPayLedgerItem l) async {
    final done = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg))),
      builder: (_) => _RefundSheet(l: l, repo: _repo),
    );
    if (done == true && mounted) await _load();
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
                  '${w.status == 'paid' ? 'Terkirim ${_fmt(w.processedAt)}' : 'Diproses'} · '
                  '${bpayDest(w.bankName, w.bankAccountNumber)}${w.kind == 'manual' ? ' · di luar jadwal' : ''}',
                  style: BKText.hintN,
                ),
              ]),
            ),
            Icon(Icons.verified_rounded, size: 18, color: w.status == 'paid' ? BK.live : BK.line),
          ]),
        ),
      );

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


// Catat refund. QiosPay tak punya API refund: kasir mengembalikan uang langsung
// ke pelanggan, sistem hanya mencatat. Saldo & pencairan tak berubah; biaya
// transaksi tetap berlaku.
class _RefundSheet extends StatefulWidget {
  final BPayLedgerItem l;
  final SettingsRepository repo;
  const _RefundSheet({required this.l, required this.repo});

  @override
  State<_RefundSheet> createState() => _RefundSheetState();
}

class _RefundSheetState extends State<_RefundSheet> {
  late final _amount = TextEditingController(text: '${widget.l.refundable}');
  final _reason = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _amount.dispose();
    _reason.dispose();
    super.dispose();
  }

  int get _n => int.tryParse(_amount.text.replaceAll(RegExp(r'\D'), '')) ?? 0;
  bool get _valid => _n > 0 && _n <= widget.l.refundable && _reason.text.trim().isNotEmpty;

  Future<void> _submit() async {
    if (!_valid || _busy) return;
    setState(() => _busy = true);
    try {
      await widget.repo.bpayRefund(ledgerId: widget.l.id, amount: _n, reason: _reason.text.trim());
      if (!mounted) return;
      BkToast.success(context, 'Refund Rp${rupiah(_n)} dicatat');
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal mencatat refund', subtitle: friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.l;
    return Padding(
      padding: EdgeInsets.fromLTRB(BK.s4, BK.s4, BK.s4, BK.s4 + MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        top: false,
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Catat refund', style: BKText.title),
          const SizedBox(height: 2),
          Text('${l.label.isEmpty ? 'Pembayaran' : l.label} · dibayar Rp${rupiah(l.gross)}', style: BKText.hintN),
          const SizedBox(height: BK.s3),
          Container(
            padding: const EdgeInsets.all(BK.s3),
            decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.r14)),
            child: Text(
              'Kembalikan uangnya langsung ke pelanggan (tunai atau transfer dari kasir). Bookinaja hanya mencatat refund ini. '
              'Saldo dan pencairan Bookinaja Pay tidak berubah, dan biaya transaksi tetap berlaku.',
              style: BKText.bodySm,
            ),
          ),
          const SizedBox(height: BK.s3),
          bkFieldLabel('Nominal refund', required: true),
          TextField(
            controller: _amount,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            decoration: bkInputDecoration('0'),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 4),
          Text('Maksimal Rp${rupiah(l.refundable)}', style: BKText.hintN),
          const SizedBox(height: BK.s3),
          bkFieldLabel('Alasan', required: true),
          TextField(
            controller: _reason,
            decoration: bkInputDecoration('Mis. pesanan dibatalkan'),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: BK.s4),
          FilledButton(
            onPressed: _valid && !_busy ? _submit : null,
            child: _busy
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : const Text('Catat refund'),
          ),
        ]),
      ),
    );
  }
}
